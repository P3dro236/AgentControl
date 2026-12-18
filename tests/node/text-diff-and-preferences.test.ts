import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { computeUnifiedTextDiff } from '../../src/core/domain/project-files';
import {
  ALL_MIGRATIONS,
  SqlitePersistence,
} from '../../src/infrastructure/persistence';

const tempDirs: string[] = [];

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe('computeUnifiedTextDiff e SqlitePreferencesRepository', () => {
  it('calcula diff unificado para adicao, remocao, modificacao, delecao total e CRLF', () => {
    const same = computeUnifiedTextDiff('a\r\nb\r\n', 'a\nb\n');
    expect(same.status).toBe('unchanged');
    expect(same.hunks).toEqual([]);

    const modified = computeUnifiedTextDiff(
      'linha 1\nlinha 2\nlinha 3\n',
      'linha 1\nlinha 2 alterada\nlinha 3\nlinha 4\n',
    );
    expect(modified.status).toBe('available');
    expect(modified.addedLines).toBe(2);
    expect(modified.removedLines).toBe(1);
    expect(modified.hunks).toHaveLength(1);
    expect(modified.hunks[0]?.header).toContain('@@');

    const deleted = computeUnifiedTextDiff('um\ndois\n', '');
    expect(deleted.status).toBe('available');
    expect(deleted.removedLines).toBe(2);
    expect(deleted.addedLines).toBe(0);
  });

  it('retorna too-large quando a matriz de linhas alteradas excede o teto', () => {
    const before = Array.from({ length: 100 }, (_, i) => `old-${i}`).join('\n');
    const after = Array.from({ length: 100 }, (_, i) => `new-${i}`).join('\n');
    const res = computeUnifiedTextDiff(before, after, {
      maxChangedMatrixCells: 500,
    });
    expect(res.status).toBe('too-large');
    expect(res.hunks).toEqual([]);
  });

  it('persiste preferencias em app_preferences entre reaberturas do banco', () => {
    const dir = mkdtempSync(join(tmpdir(), 'ac-prefs-'));
    tempDirs.push(dir);
    const dbPath = join(dir, 'test.sqlite');

    const first = new SqlitePersistence(dbPath);
    try {
      first.migrate(ALL_MIGRATIONS);
      expect(first.preferences.get('graph.layout')).toBeNull();
      first.preferences.set(
        'graph.layout',
        'swimlanes',
        '2026-12-18T10:00:00.000Z',
      );
      expect(first.preferences.get('graph.layout')).toBe('swimlanes');
      first.preferences.set(
        'graph.layout',
        'radial',
        '2026-12-18T10:01:00.000Z',
      );
    } finally {
      first.close();
    }

    const second = new SqlitePersistence(dbPath);
    try {
      expect(second.preferences.get('graph.layout')).toBe('radial');
    } finally {
      second.close();
    }
  });
});
