import {
  mkdirSync,
  mkdtempSync,
  renameSync,
  rmSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  CANONICAL_EVENT_TYPES,
  type IngestEventInput,
} from '../../src/core/events';
import { LocalFileObserver } from '../../src/infrastructure/filesystem';

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitFor(
  predicate: () => boolean,
  timeoutMs = 2000,
): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (predicate()) {
      return;
    }
    await wait(30);
  }
  throw new Error('Timeout aguardando evento do LocalFileObserver.');
}

describe('LocalFileObserver', () => {
  it('observa create, modify, suprime no-op, infere rename, observa delete e ignora pastas protegidas', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'agent-control-watch-'));
    mkdirSync(join(dir, 'node_modules'), { recursive: true });
    mkdirSync(join(dir, '.git'), { recursive: true });
    writeFileSync(join(dir, 'baseline.txt'), 'ja-existia', 'utf8');

    const collected: IngestEventInput[] = [];
    const observer = new LocalFileObserver({
      projectId: 'proj-watch',
      rootPath: dir,
      debounceMs: 40,
      onEvents: (events) => collected.push(...events),
    });

    try {
      observer.start();
      await wait(120);
      // Baseline nao deve gerar evento.
      expect(collected).toHaveLength(0);

      // Arquivos ignorados nao devem gerar evento.
      writeFileSync(join(dir, 'node_modules', 'pkg.js'), 'x', 'utf8');
      writeFileSync(join(dir, '.git', 'HEAD'), 'ref: main', 'utf8');
      writeFileSync(join(dir, 'state.sqlite-wal'), 'wal', 'utf8');
      await wait(120);
      expect(collected).toHaveLength(0);

      // Create.
      const fileA = join(dir, 'alpha.txt');
      writeFileSync(fileA, 'conteudo-inicial', 'utf8');
      await waitFor(() =>
        collected.some(
          (e) =>
            e.type === CANONICAL_EVENT_TYPES.FILE_CREATED &&
            e.data.path === 'alpha.txt',
        ),
      );

      // Modify com mesmo conteudo (deve ser suprimido).
      const countBeforeNoop = collected.length;
      writeFileSync(fileA, 'conteudo-inicial', 'utf8');
      await wait(140);
      expect(collected.length).toBe(countBeforeNoop);

      // Modify real.
      writeFileSync(fileA, 'conteudo-alterado-unico', 'utf8');
      await waitFor(() =>
        collected.some(
          (e) =>
            e.type === CANONICAL_EVENT_TYPES.FILE_MODIFIED &&
            e.data.path === 'alpha.txt' &&
            typeof e.data.beforeHash === 'string' &&
            typeof e.data.afterHash === 'string' &&
            e.data.beforeHash !== e.data.afterHash,
        ),
      );

      // Rename inferido (ou deleted+created dependendo da janela do SO; validar ambos com seguranca).
      const fileB = join(dir, 'beta.txt');
      renameSync(fileA, fileB);
      await waitFor(() =>
        collected.some(
          (e) =>
            (e.type === CANONICAL_EVENT_TYPES.FILE_RENAMED &&
              e.data.previousPath === 'alpha.txt' &&
              e.data.path === 'beta.txt' &&
              e.fidelity === 'inferred') ||
            (e.type === CANONICAL_EVENT_TYPES.FILE_CREATED &&
              e.data.path === 'beta.txt'),
        ),
      );

      // Delete.
      unlinkSync(fileB);
      await waitFor(() =>
        collected.some(
          (e) =>
            e.type === CANONICAL_EVENT_TYPES.FILE_DELETED &&
            e.data.path === 'beta.txt',
        ),
      );
    } finally {
      observer.stop();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
