import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ProjectRecord } from '../../src/core/domain/project';
import type { IngestEventsUseCase } from '../../src/core/use-cases/ingest-events';
import { LocalFileObserver } from '../../src/infrastructure/filesystem';
import { WatcherCoordinator } from '../../src/main/watcher-coordinator';

const tempDirs: string[] = [];

function createTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function makeProject(id: string, rootPath: string): ProjectRecord {
  return {
    id,
    name: `Project ${id}`,
    rootPath,
    memoryLocation: 'project',
    createdAt: '2026-12-19T00:00:00.000Z',
    updatedAt: '2026-12-19T00:00:00.000Z',
  };
}

function makeIngestUseCase(): IngestEventsUseCase {
  return {
    execute: vi.fn(() => ({
      acceptedCount: 0,
      duplicateCount: 0,
      rejected: [],
    })),
  } as unknown as IngestEventsUseCase;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe('WatcherCoordinator', () => {
  it('retorna false para caminho inexistente ou arquivo regular', () => {
    const root = createTempDir('ac-watcher-');
    const filePath = join(root, 'not-a-dir.txt');
    writeFileSync(filePath, 'hello', 'utf8');
    const onError = vi.fn();
    const coordinator = new WatcherCoordinator(makeIngestUseCase(), onError);

    try {
      expect(
        coordinator.watchProject(makeProject('missing', join(root, 'nope'))),
      ).toBe(false);
      expect(coordinator.watchProject(makeProject('file', filePath))).toBe(
        false,
      );
      expect(onError).not.toHaveBeenCalled();
    } finally {
      coordinator.stopAll();
    }
  });

  it('observa diretorio valido de forma idempotente e permite reiniciar apos stopAll()', () => {
    const root = createTempDir('ac-watcher-ok-');
    const project = makeProject('proj-1', root);
    const onError = vi.fn();
    const coordinator = new WatcherCoordinator(makeIngestUseCase(), onError);

    try {
      expect(coordinator.watchProject(project)).toBe(true);
      expect(coordinator.watchProject(project)).toBe(true);

      coordinator.stopAll();
      expect(coordinator.watchProject(project)).toBe(true);
      expect(onError).not.toHaveBeenCalled();
    } finally {
      coordinator.stopAll();
    }
  });

  it('reporta erros e retorna false quando o observador falha ao iniciar', () => {
    const root = createTempDir('ac-watcher-err-');
    const onError = vi.fn();
    const coordinator = new WatcherCoordinator(makeIngestUseCase(), onError);
    const boom = new Error('watch failed');
    const startSpy = vi
      .spyOn(LocalFileObserver.prototype, 'start')
      .mockImplementationOnce(() => {
        throw boom;
      });

    try {
      expect(coordinator.watchProject(makeProject('boom', root))).toBe(false);
      expect(onError).toHaveBeenCalledTimes(1);
      expect(onError).toHaveBeenCalledWith('boom', boom);

      expect(coordinator.watchProject(makeProject('valid', root))).toBe(true);
      coordinator.stopAll();
    } finally {
      startSpy.mockRestore();
      coordinator.stopAll();
    }
  });
});
