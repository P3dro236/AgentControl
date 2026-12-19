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

  it('retorna unavailable para pasta sem Git e bloqueia caminhos invalidos/traversal', async () => {
    const root = makeTempDir('ac-nogit-');
    writeFileSync(join(root, 'file.txt'), 'hello\n', 'utf8');
    const project = makeProject(root);

    const noGit = await inspectProjectFileDiff(project, 'file.txt');
    expect(noGit.status).toBe('unavailable');
    expect(noGit.reason).toBe('NOT_GIT_REPOSITORY');

    for (const bad of [
      '../secret.txt',
      '-option',
      '/etc/passwd',
      'a\0b',
      'a\nb',
      'a\rb',
      'file.txt:stream',
      '',
    ]) {
      const res = await inspectProjectFileDiff(project, bad);
      expect(res.status).toBe('unavailable');
      expect(res.reason).toBe('INVALID_PATH');
    }
  });

  it('calcula diff honesto para modificado, deletado, inalterado, nao rastreado, binario, >256KB e subdiretorio de monorepo', async () => {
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

    const modified = await inspectProjectFileDiff(subProject, 'src/index.ts');
    expect(modified.status).toBe('available');
    expect(modified.addedLines).toBe(2);
    expect(modified.removedLines).toBe(1);
    expect(modified.hunks.length).toBe(1);

    const deleted = await inspectProjectFileDiff(subProject, 'src/removed.ts');
    expect(deleted.status).toBe('available');
    expect(deleted.isDeleted).toBe(true);
    expect(deleted.removedLines).toBe(1);
    expect(deleted.targetLabel).toContain('removido');

    const unchanged = await inspectProjectFileDiff(subProject, 'src/same.ts');
    expect(unchanged.status).toBe('unchanged');

    const untracked = await inspectProjectFileDiff(subProject, 'src/new.ts');
    expect(untracked.status).toBe('available');
    expect(untracked.baseLabel).toBe('Novo arquivo');
    expect(untracked.targetLabel).toBe('Working Tree');
    expect(untracked.addedLines).toBe(1);
    expect(untracked.removedLines).toBe(0);

    const missing = await inspectProjectFileDiff(
      subProject,
      'src/does-not-exist.ts',
    );
    expect(missing.status).toBe('unavailable');
    expect(missing.reason).toBe('NO_PREVIOUS_VERSION');

    const binary = await inspectProjectFileDiff(subProject, 'src/bin.dat');
    expect(binary.status).toBe('binary');

    const tooLarge = await inspectProjectFileDiff(subProject, 'src/big.txt');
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

    const removedTree = await inspectProjectFileDiff(subProject, 'old-dir');
    expect(removedTree.status).toBe('unavailable');
    expect(removedTree.reason).toBe('NO_PREVIOUS_VERSION');

    const slugDiff = await inspectProjectFileDiff(
      subProject,
      'src/[...slug].ts',
    );
    expect(slugDiff.status).toBe('available');
    expect(slugDiff.addedLines).toBe(1);
    expect(slugDiff.removedLines).toBe(1);
  }, 15_000);

  it('mostra diff do ultimo commit para alteracoes ja commitadas (modificado, criado, renomeado, removido e grande porte)', async () => {
    const repo = makeTempDir('ac-git-committed-');
    mkdirSync(join(repo, 'packages', 'app', 'src'), { recursive: true });
    const largeInitial = Array.from(
      { length: 1_200 },
      (_, i) => `export const line_${i} = ${i};`,
    ).join('\n');

    writeFileSync(
      join(repo, 'packages', 'app', 'src', 'root-only.ts'),
      'export const rootOnly = true;\n',
      'utf8',
    );
    writeFileSync(
      join(repo, 'packages', 'app', 'src', 'app.ts'),
      'export const version = 1;\n',
      'utf8',
    );
    writeFileSync(
      join(repo, 'packages', 'app', 'src', 'legacy.ts'),
      'export const legacy = 1;\n',
      'utf8',
    );
    writeFileSync(
      join(repo, 'packages', 'app', 'src', 'old-name.ts'),
      'export const label = "before";\nexport const keep = 1;\nexport const keep2 = 2;\nexport const keep3 = 3;\n',
      'utf8',
    );
    writeFileSync(
      join(repo, 'packages', 'app', 'src', 'large.ts'),
      `${largeInitial}\n`,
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

    // Segundo commit: modifica app.ts, cria added.ts, remove legacy.ts, renomeia old-name.ts -> renamed.ts,
    // e altera topo + fim de large.ts (1200 linhas -> excede 600k celulas da matriz LCS).
    writeFileSync(
      join(repo, 'packages', 'app', 'src', 'app.ts'),
      'export const version = 2;\nexport const extra = true;\n',
      'utf8',
    );
    writeFileSync(
      join(repo, 'packages', 'app', 'src', 'added.ts'),
      'export const added = 1;\nexport const added2 = 2;\n',
      'utf8',
    );
    unlinkSync(join(repo, 'packages', 'app', 'src', 'legacy.ts'));
    unlinkSync(join(repo, 'packages', 'app', 'src', 'old-name.ts'));
    writeFileSync(
      join(repo, 'packages', 'app', 'src', 'renamed.ts'),
      'export const label = "after";\nexport const keep = 1;\nexport const keep2 = 2;\nexport const keep3 = 3;\n',
      'utf8',
    );
    const largeUpdated = largeInitial
      .replace('export const line_0 = 0;', 'export const line_0 = 999;')
      .replace(
        'export const line_1199 = 1199;',
        'export const line_1199 = 2000;',
      );
    writeFileSync(
      join(repo, 'packages', 'app', 'src', 'large.ts'),
      `${largeUpdated}\n`,
      'utf8',
    );

    git(repo, ['add', '-A']);
    git(repo, [
      '-c',
      'user.name=Test',
      '-c',
      'user.email=test@example.com',
      '-c',
      'commit.gpgsign=false',
      'commit',
      '-m',
      'second commit',
    ]);

    const subProject = makeProject(join(repo, 'packages', 'app'));

    // Arquivo intocado desde o commit inicial segue unchanged.
    const rootOnly = await inspectProjectFileDiff(
      subProject,
      'src/root-only.ts',
    );
    expect(rootOnly.status).toBe('unchanged');

    // Modificado e commitado: fallback para o ultimo commit que tocou o arquivo.
    const committedMod = await inspectProjectFileDiff(subProject, 'src/app.ts');
    expect(committedMod.status).toBe('available');
    expect(committedMod.baseLabel).toMatch(/^Commit [0-9a-f]{7}$/);
    expect(committedMod.targetLabel).toMatch(/^Commit [0-9a-f]{7}$/);
    expect(committedMod.addedLines).toBe(2);
    expect(committedMod.removedLines).toBe(1);

    // Criado em commit posterior a raiz: mostra linhas adicionadas.
    const committedAdd = await inspectProjectFileDiff(
      subProject,
      'src/added.ts',
    );
    expect(committedAdd.status).toBe('available');
    expect(committedAdd.baseLabel).toBe('Novo arquivo');
    expect(committedAdd.targetLabel).toMatch(/^Commit [0-9a-f]{7}$/);
    expect(committedAdd.addedLines).toBe(2);
    expect(committedAdd.removedLines).toBe(0);

    // Removido e commitado: mostra linhas removidas do commit pai.
    const committedDel = await inspectProjectFileDiff(
      subProject,
      'src/legacy.ts',
    );
    expect(committedDel.status).toBe('available');
    expect(committedDel.isDeleted).toBe(true);
    expect(committedDel.targetLabel).toContain('(removido)');
    expect(committedDel.removedLines).toBe(1);

    // Renomeado + modificado e commitado: resolve caminho anterior e exibe diff real.
    const committedRen = await inspectProjectFileDiff(
      subProject,
      'src/renamed.ts',
    );
    expect(committedRen.status).toBe('available');
    expect(committedRen.baseLabel).toContain('old-name.ts');
    expect(committedRen.addedLines).toBe(1);
    expect(committedRen.removedLines).toBe(1);

    // Arquivo grande com edicoes no inicio e no fim (>600k celulas LCS): fallback git diff.
    const committedLarge = await inspectProjectFileDiff(
      subProject,
      'src/large.ts',
    );
    expect(committedLarge.status).toBe('available');
    expect(committedLarge.hunks).toHaveLength(2);
    expect(committedLarge.addedLines).toBe(2);
    expect(committedLarge.removedLines).toBe(2);

    // Edicao nao commitada no Working Tree tem prioridade sobre o ultimo commit.
    writeFileSync(
      join(repo, 'packages', 'app', 'src', 'app.ts'),
      'export const version = 3;\nexport const extra = true;\n',
      'utf8',
    );
    const workingTreeMod = await inspectProjectFileDiff(
      subProject,
      'src/app.ts',
    );
    expect(workingTreeMod.status).toBe('available');
    expect(workingTreeMod.baseLabel).toBe('HEAD');
    expect(workingTreeMod.targetLabel).toBe('Working Tree');
    expect(workingTreeMod.addedLines).toBe(1);
    expect(workingTreeMod.removedLines).toBe(1);

    // Fallback git diff tambem funciona para edicao extensa nao commitada no Working Tree.
    const workingLarge = largeUpdated
      .replace('export const line_0 = 999;', 'export const line_0 = 1000;')
      .replace(
        'export const line_1199 = 2000;',
        'export const line_1199 = 2001;',
      );
    writeFileSync(
      join(repo, 'packages', 'app', 'src', 'large.ts'),
      `${workingLarge}\n`,
      'utf8',
    );
    const workingLargeDiff = await inspectProjectFileDiff(
      subProject,
      'src/large.ts',
    );
    expect(workingLargeDiff.status).toBe('available');
    expect(workingLargeDiff.baseLabel).toBe('HEAD');
    expect(workingLargeDiff.targetLabel).toBe('Working Tree');
    expect(workingLargeDiff.hunks).toHaveLength(2);
  }, 15_000);

  it('suporta caminhos com espacos, colisao de prefixo, case canonico no Windows, merge --no-ff e HEAD sem commits', async () => {
    // 1. Repositorio com HEAD sem commits (unborn HEAD) e arquivo vazio (0 bytes).
    const unbornRepo = makeTempDir('ac-git-unborn-');
    git(unbornRepo, ['init']);
    writeFileSync(
      join(unbornRepo, 'draft.ts'),
      'export const x = 1;\n',
      'utf8',
    );
    writeFileSync(join(unbornRepo, 'empty.ts'), '', 'utf8');
    const unbornProject = makeProject(unbornRepo);

    const unbornDraft = await inspectProjectFileDiff(unbornProject, 'draft.ts');
    expect(unbornDraft.status).toBe('available');
    expect(unbornDraft.baseLabel).toBe('Novo arquivo');
    expect(unbornDraft.targetLabel).toBe('Working Tree');
    expect(unbornDraft.addedLines).toBe(1);

    const emptyUntracked = await inspectProjectFileDiff(
      unbornProject,
      'empty.ts',
    );
    expect(emptyUntracked.status).toBe('unchanged');

    // 2. Monorepo e nomes de arquivos com espacos + colisao de prefixo + merge --no-ff.
    const repo = makeTempDir('ac-git-spaces-');
    const subRoot = join(repo, 'packages', 'my app');
    mkdirSync(join(subRoot, 'docs'), { recursive: true });
    writeFileSync(join(subRoot, 'docs', 'meu'), 'pequeno\n', 'utf8');
    writeFileSync(
      join(subRoot, 'docs', 'meu relatorio.txt'),
      'a'.repeat(300 * 1024),
      'utf8',
    );
    writeFileSync(
      join(subRoot, 'docs', 'Meu Guia.md'),
      '# Guia\nlinha 1\nlinha 2\nlinha 3\n',
      'utf8',
    );
    writeFileSync(
      join(subRoot, 'docs', 'Antigo Nome.md'),
      'conteudo A\nlinha B\nlinha C\nlinha D\n',
      'utf8',
    );

    const gitCommit = (msg: string) =>
      git(repo, [
        '-c',
        'user.name=Test',
        '-c',
        'user.email=test@example.com',
        '-c',
        'commit.gpgsign=false',
        'commit',
        '-m',
        msg,
      ]);

    git(repo, ['init']);
    git(repo, ['add', '.']);
    gitCommit('init');

    const subProject = makeProject(subRoot);

    // Arquivo rastreado com espaco no caminho e sem alteracoes desde a raiz -> unchanged (nunca Novo arquivo).
    const unchangedWithSpace = await inspectProjectFileDiff(
      subProject,
      'docs/Meu Guia.md',
    );
    expect(unchangedWithSpace.status).toBe('unchanged');

    // Colisao de prefixo ("docs/meu" pequeno vs "docs/meu relatorio.txt" > 256 KB) deve retornar too-large.
    const prefixCollision = await inspectProjectFileDiff(
      subProject,
      'docs/meu relatorio.txt',
    );
    expect(prefixCollision.status).toBe('too-large');
    expect(prefixCollision.reason).toBe('FILE_TOO_LARGE');

    // Cria branch de feature, modifica arquivo com espaco e renomeia outro arquivo com espaco, depois faz merge --no-ff.
    git(repo, ['checkout', '-b', 'feat-space']);
    writeFileSync(
      join(subRoot, 'docs', 'Meu Guia.md'),
      '# Guia Atualizado\nlinha 1\nlinha 2\nlinha 3\n',
      'utf8',
    );
    unlinkSync(join(subRoot, 'docs', 'Antigo Nome.md'));
    writeFileSync(
      join(subRoot, 'docs', 'Novo Nome.md'),
      'conteudo A editado\nlinha B\nlinha C\nlinha D\n',
      'utf8',
    );
    git(repo, ['add', '-A']);
    gitCommit('edit and rename spaced files');

    git(repo, ['checkout', '-']);
    git(repo, [
      '-c',
      'user.name=Test',
      '-c',
      'user.email=test@example.com',
      '-c',
      'commit.gpgsign=false',
      'merge',
      '--no-ff',
      'feat-space',
      '-m',
      'merge feat-space',
    ]);

    const mergedMod = await inspectProjectFileDiff(
      subProject,
      'docs/Meu Guia.md',
    );
    expect(mergedMod.status).toBe('available');
    expect(mergedMod.baseLabel).toMatch(/^Commit [0-9a-f]{7}$/);
    expect(mergedMod.addedLines).toBe(1);
    expect(mergedMod.removedLines).toBe(1);

    const mergedRename = await inspectProjectFileDiff(
      subProject,
      'docs/Novo Nome.md',
    );
    expect(mergedRename.status).toBe('available');
    expect(mergedRename.baseLabel).toContain('Antigo Nome.md');
    expect(mergedRename.addedLines).toBe(1);
    expect(mergedRename.removedLines).toBe(1);

    // No Windows (FS case-insensitive), entrada com case divergente resolve o caminho canonico no Git.
    if (process.platform === 'win32') {
      const wrongCase = await inspectProjectFileDiff(
        subProject,
        'DOCS/MEU GUIA.MD',
      );
      expect(wrongCase.status).toBe('available');
      expect(wrongCase.baseLabel).toMatch(/^Commit [0-9a-f]{7}$/);
      expect(wrongCase.addedLines).toBe(1);
      expect(wrongCase.removedLines).toBe(1);
    }
  }, 15_000);
});
