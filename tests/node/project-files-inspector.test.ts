import { execFileSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { ProjectRecord } from '../../src/core/domain/project';
import {
  inspectProjectFileDiff,
  inspectProjectFileTree,
} from '../../src/infrastructure/filesystem';

const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function makeProject(rootPath: string): ProjectRecord {
  return {
    id: 'proj-test',
    name: 'repo',
    rootPath,
    memoryLocation: 'project',
    createdAt: '2026-12-18T00:00:00.000Z',
    updatedAt: '2026-12-18T00:00:00.000Z',
  };
}

function git(cwd: string, args: readonly string[]): void {
  execFileSync('git', args, {
    cwd,
    stdio: 'ignore',
    windowsHide: true,
    timeout: 10_000,
  });
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe('project-files-inspector (arvore e diffs honestos)', () => {
  it('lista arvore respeitando diretorios ignorados, ordenacao e limite maxEntries', () => {
    const root = makeTempDir('ac-tree-');
    mkdirSync(join(root, 'node_modules', 'pkg'), { recursive: true });
    mkdirSync(join(root, 'src'), { recursive: true });
    writeFileSync(join(root, 'node_modules', 'pkg', 'index.js'), 'x', 'utf8');
    writeFileSync(join(root, 'src', 'a.ts'), 'export const a = 1;\n', 'utf8');
    writeFileSync(join(root, 'README.md'), '# hi\n', 'utf8');
    writeFileSync(join(root, 'local.sqlite'), 'db', 'utf8');

    const project = makeProject(root);
    const tree = inspectProjectFileTree(project);
    expect(tree.truncated).toBe(false);
    expect(tree.entries.map((e) => e.name)).toEqual(['src', 'README.md']);
    expect(tree.totalDirectories).toBe(1);
    expect(tree.totalFiles).toBe(2);

    const capped = inspectProjectFileTree(project, { maxEntries: 2 });
    expect(capped.truncated).toBe(true);
    expect(capped.totalDirectories + capped.totalFiles).toBe(2);

    const depthCapped = inspectProjectFileTree(project, { maxDepth: 0 });
    expect(depthCapped.truncated).toBe(true);

    // Truncamento por maxDepth em pasta profunda 'a' nao deve abortar pasta irma 'b'.
    const deepRoot = makeTempDir('ac-deep-');
    mkdirSync(join(deepRoot, 'a', '1', '2'), { recursive: true });
    mkdirSync(join(deepRoot, 'b'), { recursive: true });
    writeFileSync(join(deepRoot, 'a', '1', '2', 'deep.txt'), 'd', 'utf8');
    writeFileSync(join(deepRoot, 'b', 'keep.txt'), 'k', 'utf8');
    const deepTree = inspectProjectFileTree(makeProject(deepRoot), {
      maxDepth: 1,
    });
    expect(deepTree.truncated).toBe(true);
    const dirB = deepTree.entries.find((e) => e.name === 'b');
    expect(dirB?.children?.some((c) => c.name === 'keep.txt')).toBe(true);
  });

  it('retorna unavailable para pasta sem Git e bloqueia caminhos invalidos/traversal', () => {
    const root = makeTempDir('ac-nogit-');
    writeFileSync(join(root, 'file.txt'), 'hello\n', 'utf8');
    const project = makeProject(root);

    const noGit = inspectProjectFileDiff(project, 'file.txt');
    expect(noGit.status).toBe('unavailable');
    expect(noGit.reason).toBe('NOT_GIT_REPOSITORY');

    for (const bad of [
      '../secret.txt',
      '-option',
      '/etc/passwd',
      'a\0b',
      'file.txt:stream',
      '',
    ]) {
      const res = inspectProjectFileDiff(project, bad);
      expect(res.status).toBe('unavailable');
      expect(res.reason).toBe('INVALID_PATH');
    }
  });

  it('calcula diff honesto para modificado, deletado, inalterado, nao rastreado, binario, >256KB e subdiretorio de monorepo', () => {
    const repo = makeTempDir('ac-git-');
    mkdirSync(join(repo, 'packages', 'app', 'src'), { recursive: true });
    writeFileSync(
      join(repo, 'packages', 'app', 'src', 'index.ts'),
      'const a = 1;\nconst b = 2;\n',
      'utf8',
    );
    writeFileSync(
      join(repo, 'packages', 'app', 'src', 'removed.ts'),
      'export const gone = true;\n',
      'utf8',
    );
    writeFileSync(
      join(repo, 'packages', 'app', 'src', 'same.ts'),
      'export const same = 1;\n',
      'utf8',
    );
    writeFileSync(
      join(repo, 'packages', 'app', 'src', 'bin.dat'),
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00, 0x01]),
    );
    writeFileSync(
      join(repo, 'packages', 'app', 'src', 'big.txt'),
      'x'.repeat(300 * 1024),
      'utf8',
    );

    git(repo, ['init']);
    git(repo, ['add', '.']);
    git(repo, [
      '-c',
      'user.name=Test',
      '-c',
      'user.email=test@example.com',
      '-c',
      'commit.gpgsign=false',
      'commit',
      '-m',
      'init',
    ]);

    // Modifica, deleta e cria arquivo nao rastreado.
    writeFileSync(
      join(repo, 'packages', 'app', 'src', 'index.ts'),
      'const a = 1;\nconst b = 3;\nconst c = 4;\n',
      'utf8',
    );
    unlinkSync(join(repo, 'packages', 'app', 'src', 'removed.ts'));
    writeFileSync(
      join(repo, 'packages', 'app', 'src', 'new.ts'),
      'export const fresh = 1;\n',
      'utf8',
    );

    // Registra o subdiretorio packages/app como projeto para testar --show-toplevel.
    const subProject = makeProject(join(repo, 'packages', 'app'));

    const modified = inspectProjectFileDiff(subProject, 'src/index.ts');
    expect(modified.status).toBe('available');
    expect(modified.addedLines).toBe(2);
    expect(modified.removedLines).toBe(1);
    expect(modified.hunks.length).toBe(1);

    const deleted = inspectProjectFileDiff(subProject, 'src/removed.ts');
    expect(deleted.status).toBe('available');
    expect(deleted.isDeleted).toBe(true);
    expect(deleted.removedLines).toBe(1);
    expect(deleted.targetLabel).toContain('removido');

    const unchanged = inspectProjectFileDiff(subProject, 'src/same.ts');
    expect(unchanged.status).toBe('unchanged');

    const untracked = inspectProjectFileDiff(subProject, 'src/new.ts');
    expect(untracked.status).toBe('unavailable');
    expect(untracked.reason).toBe('NO_PREVIOUS_VERSION');

    const binary = inspectProjectFileDiff(subProject, 'src/bin.dat');
    expect(binary.status).toBe('binary');

    const tooLarge = inspectProjectFileDiff(subProject, 'src/big.txt');
    expect(tooLarge.status).toBe('too-large');

    // Diretorio (tree em HEAD) removido do disco nao pode ser tratado como blob.
    mkdirSync(join(repo, 'packages', 'app', 'old-dir'), { recursive: true });
    writeFileSync(
      join(repo, 'packages', 'app', 'old-dir', 'x.ts'),
      '1\n',
      'utf8',
    );
    writeFileSync(
      join(repo, 'packages', 'app', 'src', '[...slug].ts'),
      'export const slug = 1;\n',
      'utf8',
    );
    git(repo, ['add', '.']);
    git(repo, [
      '-c',
      'user.name=Test',
      '-c',
      'user.email=test@example.com',
      '-c',
      'commit.gpgsign=false',
      'commit',
      '-m',
      'add slug and old-dir',
    ]);
    rmSync(join(repo, 'packages', 'app', 'old-dir'), {
      recursive: true,
      force: true,
    });
    writeFileSync(
      join(repo, 'packages', 'app', 'src', '[...slug].ts'),
      'export const slug = 2;\n',
      'utf8',
    );

    const removedTree = inspectProjectFileDiff(subProject, 'old-dir');
    expect(removedTree.status).toBe('unavailable');
    expect(removedTree.reason).toBe('NO_PREVIOUS_VERSION');

    const slugDiff = inspectProjectFileDiff(subProject, 'src/[...slug].ts');
    expect(slugDiff.status).toBe('available');
    expect(slugDiff.addedLines).toBe(1);
    expect(slugDiff.removedLines).toBe(1);
  });
});
