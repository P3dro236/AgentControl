import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  computeUnifiedTextDiff,
  parseUnifiedGitDiff,
} from '../../src/core/domain/project-files';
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

  it('parseUnifiedGitDiff converte patch unificado com multiplos hunks, contagem implicita e CRLF', () => {
    expect(parseUnifiedGitDiff('').status).toBe('unchanged');

    const patch = [
      'diff --git a/src/demo.ts b/src/demo.ts',
      'index 1111111..2222222 100644',
      '--- a/src/demo.ts',
      '+++ b/src/demo.ts',
      '@@ -1 +1,2 @@',
      '-const a = 1;',
      '+const a = 2;',
      '+const b = 3;',
      '@@ -100,3 +101,3 @@ function tail() {',
      '   const x = 1;',
      '-  return x;',
      '+  return x + 1;',
      ' }',
      '\\ No newline at end of file',
      '',
    ].join('\r\n');

    const parsed = parseUnifiedGitDiff(patch);
    expect(parsed.status).toBe('available');
    expect(parsed.addedLines).toBe(3);
    expect(parsed.removedLines).toBe(2);
    expect(parsed.hunks).toHaveLength(2);
    expect(parsed.hunks[0]?.header).toBe('@@ -1,1 +1,2 @@');
    expect(parsed.hunks[0]?.lines.map((l) => l.kind)).toEqual([
      'remove',
      'add',
      'add',
    ]);
    expect(parsed.hunks[1]?.header).toBe('@@ -100,3 +101,3 @@');
    expect(parsed.hunks[1]?.lines[1]).toEqual({
      kind: 'remove',
      oldLineNumber: 101,
      content: '  return x;',
    });
    expect(parsed.hunks[1]?.lines[2]).toEqual({
      kind: 'add',
      newLineNumber: 102,
      content: '  return x + 1;',
    });

    // Casos de borda: insercao pura, delecao pura, linha de contexto vazia,
    // marcador "\ No newline" no meio do hunk e saida de arquivo binario.
    const pureInsert = parseUnifiedGitDiff(
      ['@@ -0,0 +1,2 @@', '+linha A', '+linha B'].join('\n'),
    );
    expect(pureInsert.status).toBe('available');
    expect(pureInsert.addedLines).toBe(2);
    expect(pureInsert.removedLines).toBe(0);

    const pureDelete = parseUnifiedGitDiff(
      ['@@ -1,2 +0,0 @@', '-linha A', '-linha B'].join('\n'),
    );
    expect(pureDelete.status).toBe('available');
    expect(pureDelete.addedLines).toBe(0);
    expect(pureDelete.removedLines).toBe(2);

    const midHunkNoNewlineAndEmptyContext = parseUnifiedGitDiff(
      [
        '@@ -1,4 +1,4 @@',
        ' ',
        '',
        '-old',
        '\\ No newline at end of file',
        '+new',
        '\\ No newline at end of file',
        ' tail',
      ].join('\n'),
    );
    expect(midHunkNoNewlineAndEmptyContext.status).toBe('available');
    expect(midHunkNoNewlineAndEmptyContext.addedLines).toBe(1);
    expect(midHunkNoNewlineAndEmptyContext.removedLines).toBe(1);
    expect(
      midHunkNoNewlineAndEmptyContext.hunks[0]?.lines.map((l) => [
        l.kind,
        l.content,
      ]),
    ).toEqual([
      ['context', ''],
      ['context', ''],
      ['remove', 'old'],
      ['add', 'new'],
      ['context', 'tail'],
    ]);

    expect(
      parseUnifiedGitDiff('Binary files a/img.png and b/img.png differ\n')
        .status,
    ).toBe('unchanged');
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
        'hierarchy',
        '2026-12-18T10:00:00.000Z',
      );
      expect(first.preferences.get('graph.layout')).toBe('hierarchy');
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
