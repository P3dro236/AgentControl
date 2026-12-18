import { type ChildProcess, execFile, spawn } from 'node:child_process';
import { lstatSync, realpathSync } from 'node:fs';
import { resolve } from 'node:path';
import { StringDecoder } from 'node:string_decoder';
import type { SkillScope } from '../../core/domain/skills';
import { stripAnsiSequences } from '../../shared/utils/ansi';

const MAX_COMMAND_LENGTH = 2_048;
const MAX_STDIN_BYTES = 512;
const MAX_TERMINAL_CHUNKS = 400;
const MAX_TERMINAL_BYTES = 256 * 1024;
const DEFAULT_TIMEOUT_MS = 300_000;

export type SkillsTerminalStatus =
  'idle' | 'running' | 'completed' | 'failed' | 'canceled';

export interface SkillsTerminalChunk {
  readonly seq: number;
  readonly stream: 'stdout' | 'stderr' | 'system';
  readonly text: string;
  readonly timestamp: string;
}

export interface SkillsTerminalSessionSnapshot {
  readonly sessionId: string | null;
  readonly status: SkillsTerminalStatus;
  readonly scope?: SkillScope;
  readonly projectId?: string;
  readonly command: string;
  readonly cwd: string;
  readonly startedAt?: string;
  readonly finishedAt?: string;
  readonly exitCode?: number | null;
  readonly chunks: readonly SkillsTerminalChunk[];
  readonly truncated: boolean;
}

export interface SkillsTerminalStreamEvent {
  readonly snapshot: SkillsTerminalSessionSnapshot;
}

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

function terminateProcessTree(child: ChildProcess): void {
  const pid = child.pid;
  if (!pid) {
    return;
  }
  if (process.platform === 'win32') {
    try {
      child.kill();
    } catch {
      // Ignora caso já encerrado.
    }
    execFile(
      'taskkill',
      ['/PID', String(pid), '/T', '/F'],
      { windowsHide: true },
      () => {
        // Ignora erro caso o processo já tenha encerrado.
      },
    );
    return;
  }
  try {
    process.kill(-pid, 'SIGTERM');
  } catch {
    try {
      child.kill('SIGTERM');
    } catch {
      // Ignora erro caso o processo já tenha encerrado.
    }
  }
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
  #canceledSessionId: string | null = null;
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

  #emit(extraListener?: (event: SkillsTerminalStreamEvent) => void): void {
    const event: SkillsTerminalStreamEvent = { snapshot: this.#snapshot };
    extraListener?.(event);
    this.#onEvent?.(event);
  }

  #appendChunk(
    stream: 'stdout' | 'stderr' | 'system',
    rawText: string,
    extraListener?: (event: SkillsTerminalStreamEvent) => void,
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
    this.#emit(extraListener);
  }

  #clearTimer(): void {
    if (this.#activeTimer) {
      clearTimeout(this.#activeTimer);
      this.#activeTimer = null;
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
    this.#canceledSessionId = null;
    const sessionId = `term-${this.#sessionSeq}`;

    const isWin = process.platform === 'win32';
    const child = isWin
      ? spawn(
          'powershell.exe',
          ['-NoLogo', '-NoProfile', '-Command', command],
          {
            cwd: realCwd,
            env: buildSanitizedEnv(),
            stdio: ['pipe', 'pipe', 'pipe'],
            windowsHide: true,
          },
        )
      : spawn('/bin/sh', ['-c', command], {
          cwd: realCwd,
          env: buildSanitizedEnv(),
          stdio: ['pipe', 'pipe', 'pipe'],
          detached: true,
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
    this.#appendChunk('system', `$ ${command}\n`, params.onEvent);

    const stdoutDecoder = new StringDecoder('utf8');
    const stderrDecoder = new StringDecoder('utf8');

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
      if (this.#snapshot.sessionId !== sessionId) {
        return;
      }
      this.#clearTimer();
      this.#activeChild = null;
      const tailOut = stdoutDecoder.end();
      const tailErr = stderrDecoder.end();
      if (tailOut) {
        this.#appendChunk('stdout', tailOut, params.onEvent);
      }
      if (tailErr) {
        this.#appendChunk('stderr', tailErr, params.onEvent);
      }
      const wasCanceled = this.#canceledSessionId === sessionId;
      const status: SkillsTerminalStatus = wasCanceled
        ? 'canceled'
        : code === 0
          ? 'completed'
          : 'failed';
      this.#snapshot = {
        ...this.#snapshot,
        status,
        exitCode: code,
        finishedAt: new Date().toISOString(),
      };
      this.#appendChunk(
        'system',
        wasCanceled
          ? '\n[Processo cancelado pelo usuário]\n'
          : `\n[Processo encerrado com código ${code ?? signal ?? 'desconhecido'}]\n`,
        params.onEvent,
      );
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
      if (this.#activeChild === child && this.#snapshot.status === 'running') {
        this.#canceledSessionId = sessionId;
        this.#appendChunk(
          'stderr',
          '\n[Tempo limite excedido; encerrando processo]\n',
          params.onEvent,
        );
        terminateProcessTree(child);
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
    const line = data.endsWith('\n') ? data : `${data}\n`;
    this.#activeChild.stdin?.write(line, 'utf8');
  }

  cancel(sessionId: string): SkillsTerminalSessionSnapshot {
    if (
      this.#activeChild &&
      this.#snapshot.status === 'running' &&
      this.#snapshot.sessionId === sessionId
    ) {
      this.#canceledSessionId = sessionId;
      terminateProcessTree(this.#activeChild);
    }
    return this.#snapshot;
  }

  stopAll(): void {
    this.#clearTimer();
    if (this.#activeChild) {
      this.#canceledSessionId = this.#snapshot.sessionId;
      terminateProcessTree(this.#activeChild);
      this.#activeChild = null;
    }
  }
}
