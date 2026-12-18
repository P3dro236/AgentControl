import { describe, expect, it } from 'vitest';
import type { PersistencePort } from '../../src/core/ports/persistence-port';
import { GetSystemHealthUseCase } from '../../src/core/use-cases/get-system-health';

function createStubPersistence(healthy: boolean): PersistencePort {
  return {
    getHealth: () => ({
      engine: 'node:sqlite',
      journalMode: 'WAL',
      schemaVersion: healthy ? 1 : 0,
      appliedMigrations: healthy ? 1 : 0,
      healthy,
    }),
    getAppliedMigrations: () => [],
    close: () => {},
  };
}

describe('GetSystemHealthUseCase', () => {
  it('retorna resumo de saude estruturado com metadados reais de IPC', () => {
    const fixedDate = new Date('2026-12-18T01:30:00.000Z');
    const useCase = new GetSystemHealthUseCase(
      createStubPersistence(true),
      {
        appVersion: '0.1.0',
        platform: 'win32',
        electronVersion: '45.8.2',
        nodeVersion: '24.22.3',
        ipc: { contextIsolated: true, sandboxed: true },
      },
      () => fixedDate,
    );

    expect(useCase.execute()).toEqual({
      appVersion: '0.1.0',
      platform: 'win32',
      runtime: {
        electron: '45.8.2',
        node: '24.22.3',
      },
      persistence: {
        engine: 'node:sqlite',
        journalMode: 'WAL',
        schemaVersion: 1,
        appliedMigrations: 1,
        healthy: true,
      },
      ipc: {
        contextIsolated: true,
        sandboxed: true,
      },
      checkedAt: '2026-12-18T01:30:00.000Z',
    });
  });

  it('reflete estado degradado e flags de IPC desativadas sem hardcode', () => {
    const useCase = new GetSystemHealthUseCase(createStubPersistence(false), {
      appVersion: '0.1.0',
      platform: 'linux',
      electronVersion: '45.8.2',
      nodeVersion: '24.22.3',
      ipc: { contextIsolated: true, sandboxed: false },
    });

    const result = useCase.execute();
    expect(result.persistence.healthy).toBe(false);
    expect(result.persistence.schemaVersion).toBe(0);
    expect(result.ipc).toEqual({ contextIsolated: true, sandboxed: false });
  });
});
