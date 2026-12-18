import { appendFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { CANONICAL_EVENT_TYPES } from '../../src/core/events';
import { IngestEventsUseCase } from '../../src/core/use-cases/ingest-events';
import { RegisterProjectUseCase } from '../../src/core/use-cases/manage-projects';
import {
  IncrementalJsonlIngestor,
  sha256Hex,
} from '../../src/infrastructure/filesystem';
import {
  ALL_MIGRATIONS,
  SqlitePersistence,
} from '../../src/infrastructure/persistence';

const tempDirs: string[] = [];

function createTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'agent-control-ingest-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

function makeJsonLine(nativeId: string, toolName: string): string {
  return JSON.stringify({
    nativeId,
    source: { harness: 'antigravity', adapterVersion: '0.1.0' },
    occurredAt: '2026-12-18T02:00:00.000Z',
    type: CANONICAL_EVENT_TYPES.TOOL_STARTED,
    data: { toolName, status: 'running' },
    fidelity: 'native',
  });
}

describe('IncrementalJsonlIngestor', () => {
  it('le incrementalmente, aguarda linha final incompleta e retoma do cursor sem duplicar', () => {
    const dir = createTempDir();
    const logPath = join(dir, 'events.jsonl');
    const persistence = new SqlitePersistence(join(dir, 'db.sqlite'));
    persistence.migrate(ALL_MIGRATIONS);

    try {
      const { project } = new RegisterProjectUseCase(
        persistence.projects,
        sha256Hex,
      ).execute({ name: 'Ingest', rootPath: dir });

      const ingestUseCase = new IngestEventsUseCase(persistence, sha256Hex);
      const ingestor = new IncrementalJsonlIngestor(
        persistence.cursors,
        ingestUseCase,
      );

      const line1 = `${makeJsonLine('id-1', 'read_file')}\n`;
      const line2 = `${makeJsonLine('id-2', 'edit_file')}\n`;
      const line2FirstHalf = line2.slice(0, 25);
      const line2SecondHalf = line2.slice(25);

      writeFileSync(logPath, line1 + line2FirstHalf, 'utf8');

      const r1 = ingestor.ingestFile({
        sourceKey: 'src-1',
        projectId: project.id,
        sourcePath: logPath,
      });
      expect(r1.acceptedCount).toBe(1);
      expect(r1.linesProcessed).toBe(1);
      expect(r1.cursor.byteOffset).toBe(Buffer.byteLength(line1, 'utf8'));

      // Completa a linha 2 e adiciona linha 3 com CRLF.
      const line3 = `${makeJsonLine('id-3', 'run_command')}\r\n`;
      appendFileSync(logPath, line2SecondHalf + line3, 'utf8');

      const r2 = ingestor.ingestFile({
        sourceKey: 'src-1',
        projectId: project.id,
        sourcePath: logPath,
      });
      expect(r2.acceptedCount).toBe(2);
      expect(r2.duplicateCount).toBe(0);
      expect(r2.linesProcessed).toBe(2);

      // Reexecucao sem novos dados nao reprocessa nada.
      const r3 = ingestor.ingestFile({
        sourceKey: 'src-1',
        projectId: project.id,
        sourcePath: logPath,
      });
      expect(r3.acceptedCount).toBe(0);
      expect(r3.linesProcessed).toBe(0);
      expect(persistence.events.query({ projectId: project.id })).toHaveLength(
        3,
      );
    } finally {
      persistence.close();
    }
  });

  it('emite adapter.diagnostic para linha JSON corrompida e para truncamento/rotacao', () => {
    const dir = createTempDir();
    const logPath = join(dir, 'events.jsonl');
    const persistence = new SqlitePersistence(join(dir, 'db.sqlite'));
    persistence.migrate(ALL_MIGRATIONS);

    try {
      const { project } = new RegisterProjectUseCase(
        persistence.projects,
        sha256Hex,
      ).execute({ name: 'Diag', rootPath: dir });

      const ingestor = new IncrementalJsonlIngestor(
        persistence.cursors,
        new IngestEventsUseCase(persistence, sha256Hex),
      );

      writeFileSync(
        logPath,
        `${makeJsonLine('ok-1', 'a')}\n{broken json\n${makeJsonLine('ok-2', 'b')}\n`,
        'utf8',
      );
      const r1 = ingestor.ingestFile({
        sourceKey: 'src-diag',
        projectId: project.id,
        sourcePath: logPath,
      });
      expect(r1.acceptedCount).toBe(3); // 2 validos + 1 diagnostico

      // Trunca o arquivo para simular rotacao.
      writeFileSync(logPath, `${makeJsonLine('ok-3', 'c')}\n`, 'utf8');
      const r2 = ingestor.ingestFile({
        sourceKey: 'src-diag',
        projectId: project.id,
        sourcePath: logPath,
      });
      expect(r2.truncatedOrRotated).toBe(true);

      const all = persistence.events.query({ projectId: project.id });
      const diagnosticCodes = all
        .filter(
          (e) => e.event.type === CANONICAL_EVENT_TYPES.ADAPTER_DIAGNOSTIC,
        )
        .map((e) => e.event.data.code);
      expect(diagnosticCodes).toContain('MALFORMED_SOURCE_RECORD');
      expect(diagnosticCodes).toContain('SOURCE_TRUNCATED_OR_ROTATED');
    } finally {
      persistence.close();
    }
  });

  it('detecta rotacao em arquivo < 512 bytes, rejeita projectId divergente e preserva sequence com linha em branco', () => {
    const dir = createTempDir();
    const logPath = join(dir, 'small.jsonl');
    const persistence = new SqlitePersistence(join(dir, 'db.sqlite'));
    persistence.migrate(ALL_MIGRATIONS);

    try {
      const { project } = new RegisterProjectUseCase(
        persistence.projects,
        sha256Hex,
      ).execute({ name: 'Small', rootPath: dir });

      const ingestor = new IncrementalJsonlIngestor(
        persistence.cursors,
        new IngestEventsUseCase(persistence, sha256Hex),
      );

      // Arquivo < 512 bytes inicial.
      const firstLine = `${makeJsonLine('s-1', 'a')}\n`;
      expect(Buffer.byteLength(firstLine, 'utf8')).toBeLessThan(512);
      writeFileSync(logPath, firstLine, 'utf8');
      ingestor.ingestFile({
        sourceKey: 'src-small',
        projectId: project.id,
        sourcePath: logPath,
      });

      // Substitui por arquivo ligeiramente maior (< 512 bytes) com conteudo diferente (rotacao!).
      const mismatchLine = JSON.stringify({
        projectId: 'proj-outro',
        source: { harness: 'antigravity', adapterVersion: '0.1.0' },
        occurredAt: '2026-12-18T02:00:00.000Z',
        type: CANONICAL_EVENT_TYPES.TOOL_STARTED,
        data: { toolName: 'evil', status: 'running' },
        fidelity: 'native',
      });
      const rotated = `${makeJsonLine('s-2', 'rotated-longer-name')}\n\n${mismatchLine}\n`;
      writeFileSync(logPath, rotated, 'utf8');

      const r2 = ingestor.ingestFile({
        sourceKey: 'src-small',
        projectId: project.id,
        sourcePath: logPath,
      });
      expect(r2.truncatedOrRotated).toBe(true);

      const events = persistence.events.query({ projectId: project.id });
      const mismatch = events.find(
        (e) => e.event.data.code === 'PROJECT_ID_MISMATCH',
      );
      expect(mismatch?.event.sequence).toBe(3); // linha 3 apos linha em branco na linha 2
    } finally {
      persistence.close();
    }
  });
});
