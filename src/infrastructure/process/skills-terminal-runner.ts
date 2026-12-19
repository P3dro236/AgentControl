import {
  type ChildProcess,
  execFile,
  execFileSync,
  spawn,
} from 'node:child_process';
import { lstatSync, realpathSync } from 'node:fs';
import { resolve } from 'node:path';
import { StringDecoder } from 'node:string_decoder';
import type {
  SkillScope,
  SkillsTerminalChunk,
  SkillsTerminalSessionSnapshot,
  SkillsTerminalStatus,
  SkillsTerminalStreamEvent,
} from '../../core/domain/skills';
import { stripAnsiSequences } from '../../shared/utils/ansi';

export type {
  SkillsTerminalChunk,
  SkillsTerminalSessionSnapshot,
  SkillsTerminalStatus,
  SkillsTerminalStreamEvent,
};

const MAX_COMMAND_LENGTH = 2_048;
const MAX_STDIN_BYTES = 512;
const MAX_TERMINAL_CHUNKS = 400;
const MAX_TERMINAL_BYTES = 256 * 1024;
const DEFAULT_TIMEOUT_MS = 300_000;
const EMIT_THROTTLE_MS = 40;

export class SkillsTerminalError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'SkillsTerminalError';
    this.code = code;
  }
}

export interface SkillsTerminalRunnerOptions {
  readonly timeoutMs?: number;
  readonly onEvent?: (event: SkillsTerminalStreamEvent) => void;
}

function buildSanitizedEnv(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env };
  delete env.AGENT_CONTROL_SMOKE_TEST;
  delete env.ELECTRON_RUN_AS_NODE;
  env.NO_COLOR = '1';
  env.FORCE_COLOR = '0';
  return env;
}

function terminateProcessTree(
  child: ChildProcess,
  sync = false,
): ReturnType<typeof setTimeout> | null {
  const pid = child.pid;
  if (!pid) {
    return null;
  }
  if (process.platform === 'win32') {
    try {
      child.stdin?.end();
    } catch {
      // Ignora erro ao fechar stdin.
    }
    if (sync) {
      try {
        execFileSync('taskkill.exe', ['/PID', String(pid), '/T', '/F'], {
          windowsHide: true,
          timeout: 2_000,
          stdio: 'ignore',
        });
      } catch {
        // Fallback direto caso taskkill falhe ou processo já tenha encerrado.
      }
      if (child.exitCode === null) {
        try {
          child.kill();
        } catch {
          // Ignora erro caso já tenha encerrado.
        }
      }
      child.stdout?.destroy();
      child.stderr?.destroy();
      return null;
    }
    execFile(
      'taskkill.exe',
      ['/PID', String(pid), '/T', '/F'],
      { windowsHide: true, timeout: 3_000 },
      () => {
        if (child.exitCode === null) {
          try {
            child.kill();
          } catch {
            // Ignora erro caso o processo já tenha encerrado.
          }
        }
        child.stdout?.destroy();
        child.stderr?.destroy();
      },
    );
    const fallbackTimer = setTimeout(() => {
      if (child.exitCode === null) {
        try {
          child.kill();
        } catch {
          // Ignora erro caso o processo já tenha encerrado.
        }
      }
      child.stdout?.destroy();
      child.stderr?.destroy();
    }, 2_000);
    fallbackTimer.unref();
    return fallbackTimer;
  }
  try {
    process.kill(-pid, sync ? 'SIGKILL' : 'SIGTERM');
  } catch {
    try {
      child.kill(sync ? 'SIGKILL' : 'SIGTERM');
    } catch {
      return null;
    }
  }
  if (sync) {
    child.stdout?.destroy();
    child.stderr?.destroy();
    return null;
  }
  const killTimer = setTimeout(() => {
    try {
      process.kill(-pid, 'SIGKILL');
    } catch {
      try {
        child.kill('SIGKILL');
      } catch {
        // Ignora erro caso já tenha encerrado.
      }
    }
  }, 2_000);
  killTimer.unref();
  return killTimer;
}

function makeIdleSnapshot(): SkillsTerminalSessionSnapshot {
  return {
    sessionId: null,
    status: 'idle',
    command: '',
    cwd: '',
    chunks: [],
    truncated: false,
  };
}

export class SkillsTerminalRunner {
  readonly #timeoutMs: number;
  readonly #onEvent?: (event: SkillsTerminalStreamEvent) => void;
  #sessionSeq = 0;
  #chunkSeq = 0;
  #activeChild: ChildProcess | null = null;
  #activeTimer: ReturnType<typeof setTimeout> | null = null;
  #killTimer: ReturnType<typeof setTimeout> | null = null;
  #emitTimer: ReturnType<typeof setTimeout> | null = null;
  #pendingListener?: (event: SkillsTerminalStreamEvent) => void;
  #stopSessionId: string | null = null;
  #stopReason: 'user' | 'timeout' | 'shutdown' | null = null;
  #chunks: SkillsTerminalChunk[] = [];
  #totalBytes = 0;
  #snapshot: SkillsTerminalSessionSnapshot = makeIdleSnapshot();

  constructor(options: SkillsTerminalRunnerOptions = {}) {
    this.#timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.#onEvent = options.onEvent;
  }

  getState(): SkillsTerminalSessionSnapshot {
    return this.#snapshot;
  }

  #flushEmit(): void {
    if (this.#emitTimer) {
      clearTimeout(this.#emitTimer);
      this.#emitTimer = null;
    }
    const event: SkillsTerminalStreamEvent = { snapshot: this.#snapshot };
    this.#pendingListener?.(event);
    this.#onEvent?.(event);
  }

  #scheduleEmit(
    extraListener?: (event: SkillsTerminalStreamEvent) => void,
    immediate = false,
  ): void {
    this.#pendingListener = extraListener;
    if (immediate) {
      this.#flushEmit();
      return;
    }
    if (!this.#emitTimer) {
      this.#emitTimer = setTimeout(() => {
        this.#flushEmit();
      }, EMIT_THROTTLE_MS);
    }
  }

  #appendChunk(
    stream: 'stdout' | 'stderr' | 'system',
    rawText: string,
    extraListener?: (event: SkillsTerminalStreamEvent) => void,
    immediate = false,
  ): void {
    const clean = stripAnsiSequences(rawText);
    if (clean.length === 0) {
      return;
    }
    this.#chunkSeq += 1;
    const chunk: SkillsTerminalChunk = {
      seq: this.#chunkSeq,
      stream,
      text: clean,
      timestamp: new Date().toISOString(),
    };
    this.#chunks.push(chunk);
    this.#totalBytes += Buffer.byteLength(clean, 'utf8');

    let truncated = this.#snapshot.truncated;
    while (
      this.#chunks.length > MAX_TERMINAL_CHUNKS ||
      this.#totalBytes > MAX_TERMINAL_BYTES
    ) {
      const dropped = this.#chunks.shift();
      if (!dropped) {
        break;
      }
      this.#totalBytes -= Buffer.byteLength(dropped.text, 'utf8');
      truncated = true;
    }

    this.#snapshot = {
      ...this.#snapshot,
      chunks: [...this.#chunks],
      truncated,
    };
    this.#scheduleEmit(extraListener, immediate);
  }

  #clearTimers(): void {
    if (this.#activeTimer) {
      clearTimeout(this.#activeTimer);
      this.#activeTimer = null;
    }
    if (this.#killTimer) {
      clearTimeout(this.#killTimer);
      this.#killTimer = null;
    }
    if (this.#emitTimer) {
      clearTimeout(this.#emitTimer);
      this.#emitTimer = null;
    }
  }

  run(params: {
    readonly scope: SkillScope;
    readonly projectId?: string;
    readonly cwd: string;
    readonly command: string;
    readonly onEvent?: (event: SkillsTerminalStreamEvent) => void;
  }): SkillsTerminalSessionSnapshot {
    if (this.#activeChild && this.#snapshot.status === 'running') {
      throw new SkillsTerminalError(
        'TERMINAL_BUSY',
        'Já existe um comando em execução no terminal de skills. Aguarde ou cancele antes de iniciar outro.',
      );
    }

    if (
      params.command.includes('\0') ||
      params.command.includes('\r') ||
      params.command.includes('\n')
    ) {
      throw new SkillsTerminalError(
        'INVALID_COMMAND',
        'O comando deve ser uma única linha sem caracteres nulos ou quebras de linha.',
      );
    }
    const command = params.command.trim();
    if (command.length === 0 || command.length > MAX_COMMAND_LENGTH) {
      throw new SkillsTerminalError(
        'INVALID_COMMAND',
        'Informe um comando válido entre 1 e 2048 caracteres.',
      );
    }

    const cwdAbs = resolve(params.cwd);
    try {
      const stats = lstatSync(cwdAbs);
      if (stats.isSymbolicLink() || !stats.isDirectory()) {
        throw new SkillsTerminalError(
          'INVALID_CWD',
          'Diretório de trabalho do terminal inválido ou link simbólico bloqueado.',
        );
      }
    } catch (error) {
      if (error instanceof SkillsTerminalError) {
        throw error;
      }
      throw new SkillsTerminalError(
        'INVALID_CWD',
        'Diretório de trabalho do terminal não encontrado.',
      );
    }
    const realCwd = realpathSync.native(cwdAbs);

    this.#sessionSeq += 1;
    this.#chunkSeq = 0;
    this.#chunks = [];
    this.#totalBytes = 0;
    this.#stopSessionId = null;
    this.#stopReason = null;
    const sessionId = `term-${this.#sessionSeq}`;

    const isWin = process.platform === 'win32';
    const child = spawn(command, [], {
      cwd: realCwd,
      env: buildSanitizedEnv(),
      stdio: ['pipe', 'pipe', 'pipe'],
      shell: true,
      windowsHide: true,
      detached: !isWin,
    });

    this.#activeChild = child;
    this.#snapshot = {
      sessionId,
      status: 'running',
      scope: params.scope,
      ...(params.projectId ? { projectId: params.projectId } : {}),
      command,
      cwd: realCwd,
      startedAt: new Date().toISOString(),
      exitCode: null,
      chunks: [],
      truncated: false,
    };
    this.#appendChunk('system', `$ ${command}\n`, params.onEvent, true);

    const stdoutDecoder = new StringDecoder('utf8');
    const stderrDecoder = new StringDecoder('utf8');
    let finalized = false;

    child.stdin?.on('error', () => {
      // Ignora EPIPE/ERR_STREAM_DESTROYED se o processo filho fechar stdin antes de gravar.
    });

    child.stdout?.on('data', (buf: Buffer) => {
      if (this.#snapshot.sessionId !== sessionId) {
        return;
      }
      this.#appendChunk('stdout', stdoutDecoder.write(buf), params.onEvent);
    });

    child.stderr?.on('data', (buf: Buffer) => {
      if (this.#snapshot.sessionId !== sessionId) {
        return;
      }
      this.#appendChunk('stderr', stderrDecoder.write(buf), params.onEvent);
    });

    const finalize = (code: number | null, signal: NodeJS.Signals | null) => {
      if (finalized || this.#snapshot.sessionId !== sessionId) {
        return;
      }
      finalized = true;
      this.#clearTimers();
      this.#activeChild = null;
      const tailOut = stdoutDecoder.end();
      const tailErr = stderrDecoder.end();
      if (tailOut) {
        this.#appendChunk('stdout', tailOut, params.onEvent);
      }
      if (tailErr) {
        this.#appendChunk('stderr', tailErr, params.onEvent);
      }
      const stopReason =
        this.#stopSessionId === sessionId ? this.#stopReason : null;
      const status: SkillsTerminalStatus =
        stopReason === 'user' || stopReason === 'shutdown'
          ? 'canceled'
          : stopReason === 'timeout'
            ? 'failed'
            : code === 0
              ? 'completed'
              : 'failed';
      this.#snapshot = {
        ...this.#snapshot,
        status,
        exitCode: code,
        finishedAt: new Date().toISOString(),
      };
      const footer =
        stopReason === 'user'
          ? '\n[Processo cancelado pelo usuário]\n'
          : stopReason === 'timeout'
            ? '\n[Processo encerrado por tempo limite]\n'
            : stopReason === 'shutdown'
              ? '\n[Processo encerrado no desligamento]\n'
              : `\n[Processo encerrado com código ${code ?? signal ?? 'desconhecido'}]\n`;
      this.#appendChunk('system', footer, params.onEvent, true);
    };

    child.on('error', (error: Error) => {
      if (this.#snapshot.sessionId !== sessionId) {
        return;
      }
      this.#appendChunk('stderr', `${error.message}\n`, params.onEvent);
      finalize(-1, null);
    });

    child.on('close', (code, signal) => {
      finalize(code, signal);
    });

    this.#activeTimer = setTimeout(() => {
      if (
        this.#activeChild === child &&
        this.#snapshot.status === 'running' &&
        this.#stopSessionId !== sessionId
      ) {
        this.#stopSessionId = sessionId;
        this.#stopReason = 'timeout';
        this.#appendChunk(
          'stderr',
          '\n[Tempo limite excedido; encerrando processo]\n',
          params.onEvent,
          true,
        );
        this.#killTimer = terminateProcessTree(child);
      }
    }, this.#timeoutMs);

    return this.#snapshot;
  }

  writeStdin(sessionId: string, data: string): void {
    if (
      !this.#activeChild ||
      this.#snapshot.status !== 'running' ||
      this.#snapshot.sessionId !== sessionId
    ) {
      throw new SkillsTerminalError(
        'SESSION_NOT_RUNNING',
        'Nenhuma sessão de terminal ativa com o identificador informado.',
      );
    }
    if (
      data.includes('\0') ||
      Buffer.byteLength(data, 'utf8') > MAX_STDIN_BYTES
    ) {
      throw new SkillsTerminalError(
        'INVALID_STDIN',
        'Entrada de terminal inválida ou excede 512 bytes.',
      );
    }
    const stdin = this.#activeChild.stdin;
    if (!stdin?.writable || stdin.destroyed) {
      throw new SkillsTerminalError(
        'SESSION_NOT_RUNNING',
        'A entrada padrão do processo já foi encerrada.',
      );
    }
    const line = data.endsWith('\n') ? data : `${data}\n`;
    stdin.write(line, 'utf8', () => {
      // Ignora erro assíncrono caso o processo encerre durante a escrita.
    });
  }

  cancel(sessionId: string): SkillsTerminalSessionSnapshot {
    if (
      this.#activeChild &&
      this.#snapshot.status === 'running' &&
      this.#snapshot.sessionId === sessionId
    ) {
      if (this.#stopSessionId === sessionId) {
        return this.#snapshot;
      }
      if (this.#activeTimer) {
        clearTimeout(this.#activeTimer);
        this.#activeTimer = null;
      }
      if (this.#killTimer) {
        clearTimeout(this.#killTimer);
        this.#killTimer = null;
      }
      this.#stopSessionId = sessionId;
      this.#stopReason = 'user';
      this.#killTimer = terminateProcessTree(this.#activeChild);
    }
    return this.#snapshot;
  }

  stopAll(): void {
    this.#clearTimers();
    if (this.#activeChild) {
      this.#stopSessionId = this.#snapshot.sessionId;
      this.#stopReason = 'shutdown';
      terminateProcessTree(this.#activeChild, true);
      this.#activeChild = null;
    }
  }
}
