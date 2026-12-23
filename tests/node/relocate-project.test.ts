import { cpSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createCodexAdapter } from '../../src/adapters/harness/codex';
import type { ProjectRecord } from '../../src/core/domain/project';
import { GetSessionGraphUseCase } from '../../src/core/use-cases/get-session-graph';
import { IngestEventsUseCase } from '../../src/core/use-cases/ingest-events';
import {
  RegisterProjectUseCase,
  RelocateProjectUseCase,
} from '../../src/core/use-cases/manage-projects';
import { sha256Hex } from '../../src/infrastructure/filesystem';
import {
  ALL_MIGRATIONS,
  SqlitePersistence,
} from '../../src/infrastructure/persistence';

// As fixtures foram gravadas com o projeto em `/workspace/demo-app`.
const OLD_ROOT = '/workspace/demo-app';
const NEW_ROOT = '/workspace/projects/demo-app';
const SESSION = '01a29b61-d2b6-7ea2-ade2-109d67dccab3';
const cleanups: Array<() => void> = [];

afterEach(() => {
  while (cleanups.length > 0) {
    cleanups.pop()?.();
  }
});

function setup() {
  const sandbox = mkdtempSync(join(tmpdir(), 'ac-relocate-'));
  cleanups.push(() => rmSync(sandbox, { recursive: true, force: true }));
  const day = join(sandbox, 'sessions', '2026', '12', '22');
  mkdirSync(day, { recursive: true });
  cpSync(resolve(process.cwd(), 'tests/fixtures/codex/collab-v1'), day, {
    recursive: true,
  });
  const persistence = new SqlitePersistence(join(sandbox, 'test.sqlite'));
  persistence.migrate(ALL_MIGRATIONS);
  cleanups.push(() => persistence.close());
  const registerUseCase = new RegisterProjectUseCase(
    persistence.projects,
    sha256Hex,
  );
  const ingestEvents = new IngestEventsUseCase(persistence, sha256Hex);
  return {
    persistence,
    ingestEvents,
    register: (rootPath: string, name = 'demo') =>
      registerUseCase.execute({ name, rootPath }).project,
    relocate: new RelocateProjectUseCase(persistence),
    // Um adaptador novo a cada captura equivale a reiniciar o aplicativo.
    sync: (project: ProjectRecord, enable = false) => {
      const adapter = createCodexAdapter({
        persistence,
        ingestEvents,
        codexHome: sandbox,
      });
      if (enable) {
        adapter.applyConfiguration({
          project,
          detailProfile: 'detailed',
          enableDiagnosticRule: false,
          authorized: true,
        });
      }
      return adapter.syncProject(project);
    },
    countEvents: (projectId: string) =>
      persistence.events.query({ projectId, limit: 500 }).length,
  };
}

function relocated(
  result: ReturnType<RelocateProjectUseCase['execute']>,
): ProjectRecord {
  if (result.kind !== 'relocated') {
    throw new Error(`Resultado inesperado: ${result.kind}`);
  }
  return result.project;
}

describe('troca da pasta do projeto', () => {
  it('mantém id, histórico, integração e caminhos relativos', () => {
    const context = setup();
    const project = context.register(OLD_ROOT);
    context.sync(project, true);
    const before = context.countEvents(project.id);
    expect(before).toBeGreaterThan(0);

    const moved = relocated(
      context.relocate.execute({ projectId: project.id, rootPath: NEW_ROOT }),
    );
    expect(moved).toMatchObject({
      id: project.id,
      rootPath: NEW_ROOT,
      previousRootPaths: [OLD_ROOT],
    });
    expect(context.persistence.projects.findById(project.id)).toEqual(moved);
    expect(context.sync(moved)).toMatchObject({
      sessionsDiscovered: 2,
      eventsAccepted: 0,
    });
    expect(context.countEvents(project.id)).toBe(before);

    const graph = new GetSessionGraphUseCase(context.persistence).execute({
      projectId: project.id,
      sessionId: SESSION,
    });
    expect(graph?.fileChanges.length).toBeGreaterThan(0);
    expect(graph?.fileChanges.some((file) => file.isExternalPath)).toBe(false);
  });

  it('captura sessões gravadas na pasta antiga mesmo se ativada depois da troca', () => {
    const context = setup();
    const project = context.register(OLD_ROOT);
    const moved = relocated(
      context.relocate.execute({ projectId: project.id, rootPath: NEW_ROOT }),
    );
    expect(context.sync(moved, true).sessionsDiscovered).toBe(2);
  });

  it('só junta com o projeto que já usa a pasta após confirmação, sem duplicar', () => {
    const context = setup();
    const target = context.register('/workspace/antigo', 'antigo');
    const other = context.register(OLD_ROOT, 'novo');
    context.sync(other, true);
    const events = context.countEvents(other.id);
    const readUsage = (projectId: string) =>
      context.persistence.usage.listBySessions(projectId, [SESSION]);
    const usage = readUsage(other.id);
    expect(usage.length).toBeGreaterThan(0);

    const input = { projectId: target.id, rootPath: OLD_ROOT };
    expect(context.relocate.execute(input)).toMatchObject({
      kind: 'path-in-use',
      other: { id: other.id },
    });
    expect(context.countEvents(other.id)).toBe(events);

    const result = context.relocate.execute({ ...input, mergeExisting: true });
    expect(result).toMatchObject({ mergedProjectId: other.id });
    const merged = relocated(result);
    expect(context.persistence.projects.listAll()).toEqual([merged]);
    expect(context.countEvents(target.id)).toBe(events);
    expect(readUsage(target.id)).toEqual(usage);
    expect(context.persistence.sessions.findById(SESSION)?.projectId).toBe(
      target.id,
    );
    expect(context.sync(merged)).toMatchObject({
      sessionsDiscovered: 2,
      eventsAccepted: 0,
    });
    // Mesmo sem os cursores, reler os transcripts não duplica eventos.
    for (const id of [SESSION, '01a29b61-d393-7361-a908-067ce43069bc']) {
      const key = `codex:transcript:v2:${target.id}:${id}`;
      const cursor = context.persistence.cursors.findByKey(key);
      expect(cursor).not.toBeNull();
      if (cursor) {
        context.persistence.cursors.save({
          ...cursor,
          byteOffset: 0,
          lineNumber: 0,
        });
      }
    }
    expect(context.sync(merged).eventsAccepted).toBe(0);
  });

  it('recusa juntar quando o outro projeto tem hooks do Antigravity', () => {
    const context = setup();
    const target = context.register(OLD_ROOT);
    const other = context.register(NEW_ROOT);
    context.persistence.integrations.save({
      projectId: other.id,
      harness: 'antigravity',
      enabled: true,
      detailProfile: 'essential',
      enableDiagnosticRule: false,
      authorizedAt: '2026-12-22T00:00:00.000Z',
      updatedAt: '2026-12-22T00:00:00.000Z',
    });
    expect(
      context.relocate.execute({
        projectId: target.id,
        rootPath: NEW_ROOT,
        mergeExisting: true,
      }).kind,
    ).toBe('other-has-hooks');
    expect(context.persistence.projects.listAll()).toHaveLength(2);
  });

  it('permite registrar de novo a pasta antiga como outro projeto', () => {
    const context = setup();
    const project = context.register(OLD_ROOT);
    context.relocate.execute({ projectId: project.id, rootPath: NEW_ROOT });
    const again = context.register(OLD_ROOT);
    expect(again.id).not.toBe(project.id);
    const moved = context.persistence.projects.findById(project.id);
    expect(moved?.rootPath).toBe(NEW_ROOT);
    expect(moved?.previousRootPaths).toBeUndefined();
  });
});
