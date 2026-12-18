import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  SkillsTerminalError,
  SkillsTerminalRunner,
  type SkillsTerminalSessionSnapshot,
} from '../../src/infrastructure/process';

const tempDirs: string[] = [];
const runners: SkillsTerminalRunner[] = [];

function makeTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'ac-term-'));
  tempDirs.push(dir);
  return dir;
}

function waitForText(
  runner: SkillsTerminalRunner,
  needle: string,
  timeoutMs = 5_000,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const start = Date.now();
    const timer = setInterval(() => {
      const state = runner.getState();
      if (state.chunks.some((c) => c.text.includes(needle))) {
        clearInterval(timer);
        resolve();
        return;
      }
      if (state.status !== 'running' && state.status !== 'idle') {
        clearInterval(timer);
        reject(new Error(`Processo encerrou antes de emitir "${needle}".`));
        return;
      }
      if (Date.now() - start > timeoutMs) {
        clearInterval(timer);
        reject(new Error(`Timeout aguardando "${needle}" no terminal.`));
      }
    }, 20);
  });
}

function waitForDone(
  runner: SkillsTerminalRunner,
  timeoutMs = 10_000,
): Promise<SkillsTerminalSessionSnapshot> {
  return new Promise((resolve, reject) => {
    const start = Date.now();
    const timer = setInterval(() => {
      const state = runner.getState();
      if (state.status !== 'running' && state.status !== 'idle') {
        clearInterval(timer);
        resolve(state);
        return;
      }
      if (Date.now() - start > timeoutMs) {
        clearInterval(timer);
        reject(new Error(`Timeout aguardando terminal: ${state.status}`));
      }
    }, 30);
  });
}

afterEach(() => {
  while (runners.length > 0) {
    runners.pop()?.stopAll();
  }
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      rmSync(dir, {
        recursive: true,
        force: true,
        maxRetries: 10,
        retryDelay: 100,
      });
    }
  }
});

describe('SkillsTerminalRunner', () => {
  it('rejeita comandos vazios, com quebra de linha ou byte nulo', () => {
    const cwd = makeTempDir();
    const runner = new SkillsTerminalRunner();
    runners.push(runner);

    for (const bad of [
      '',
      '   ',
      'echo a\necho b',
      'echo a\recho b',
      'echo \0',
    ]) {
      expect(
        () => runner.run({ scope: 'global', cwd, command: bad }),
        JSON.stringify(bad),
      ).toThrow(SkillsTerminalError);
    }
  });

  it('executa comando real, captura stdout/stderr e codigo de saida', async () => {
    const cwd = makeTempDir();
    const runner = new SkillsTerminalRunner({ timeoutMs: 10_000 });
    runners.push(runner);

    runner.run({
      scope: 'global',
      cwd,
      command:
        "node -e \"console.log('hello-out'); console.error('hello-err');\"",
    });

    const done = await waitForDone(runner);
    expect(done.status).toBe('completed');
    expect(done.exitCode).toBe(0);
    const combined = done.chunks.map((c) => c.text).join('');
    expect(combined).toContain('hello-out');
    expect(combined).toContain('hello-err');
  });

  it('bloqueia execucao concorrente (TERMINAL_BUSY) e cancela processo ativo', async () => {
    const cwd = makeTempDir();
    const runner = new SkillsTerminalRunner({ timeoutMs: 10_000 });
    runners.push(runner);

    const started = runner.run({
      scope: 'global',
      cwd,
      command: 'node -e "console.log(\'READY\'); setTimeout(() => {}, 15000)"',
    });
    expect(started.status).toBe('running');
    expect(started.sessionId).toBeTruthy();

    await waitForText(runner, 'READY');

    expect(() =>
      runner.run({ scope: 'global', cwd, command: 'node -v' }),
    ).toThrow(SkillsTerminalError);

    runner.cancel(started.sessionId as string);
    const done = await waitForDone(runner);
    expect(done.status).toBe('canceled');
  }, 15_000);

  it('suporta writeStdin e encerra com mensagem clara ao atingir timeout', async () => {
    const cwd = makeTempDir();
    const runner = new SkillsTerminalRunner({ timeoutMs: 10_000 });
    runners.push(runner);

    const started = runner.run({
      scope: 'global',
      cwd,
      command:
        "node -e \"process.stdin.once('data', (d) => { console.log('GOT:' + d.toString().trim()); process.exit(0); });\"",
    });
    runner.writeStdin(started.sessionId as string, 'ping-stdin');
    const done = await waitForDone(runner);
    expect(done.status).toBe('completed');
    expect(done.chunks.map((c) => c.text).join('')).toContain('GOT:ping-stdin');

    // Timeout curto.
    const slowRunner = new SkillsTerminalRunner({ timeoutMs: 350 });
    runners.push(slowRunner);
    slowRunner.run({
      scope: 'global',
      cwd,
      command: 'node -e "setTimeout(() => {}, 10000)"',
    });
    const timedOut = await waitForDone(slowRunner);
    expect(timedOut.status).toBe('failed');
    expect(timedOut.chunks.map((c) => c.text).join('')).toContain(
      '[Processo encerrado por tempo limite]',
    );
  }, 15_000);
});
