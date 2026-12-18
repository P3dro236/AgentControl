import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { ProjectRecord } from '../../src/core/domain/project';
import {
  MAX_SKILL_MARKDOWN_BYTES,
  MarkdownSkillsStore,
  SkillConflictError,
  SkillStoreError,
  validateSkillRelativePath,
} from '../../src/infrastructure/filesystem';

const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function makeProject(rootPath: string, id = 'proj_skills_1'): ProjectRecord {
  return {
    id,
    name: 'SkillsRepo',
    rootPath,
    memoryLocation: 'project',
    createdAt: '2026-12-18T00:00:00.000Z',
    updatedAt: '2026-12-18T00:00:00.000Z',
  };
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe('validateSkillRelativePath', () => {
  it('aceita caminhos SKILL.md validos e rejeita invalidos', () => {
    expect(validateSkillRelativePath('frontend/a11y/SKILL.md')).toBe(
      'frontend/a11y/SKILL.md',
    );
    expect(validateSkillRelativePath('flat-skill\\skill.md')).toBe(
      'flat-skill/skill.md',
    );
    expect(validateSkillRelativePath('.agents/skills/cli-one/SKILL.md')).toBe(
      '.agents/skills/cli-one/SKILL.md',
    );

    for (const bad of [
      '',
      'SKILL.md',
      'frontend/a11y/README.md',
      '../escape/SKILL.md',
      'frontend/CON/SKILL.md',
      '-flag/a/SKILL.md',
      'a:b/c/SKILL.md',
      'a/b/c/d/SKILL.md',
      'bad\u0007/a/SKILL.md',
      'frontend/.git/SKILL.md',
      '.git/a/SKILL.md',
    ]) {
      expect(validateSkillRelativePath(bad), bad).toBe(null);
    }
  });
});

describe('MarkdownSkillsStore', () => {
  it('executa CRUD completo, descobre skills planas de CLI e bloqueia colisao O_EXCL', () => {
    const dataDir = makeTempDir('ac-sk-data-');
    const repoDir = makeTempDir('ac-sk-repo-');
    const store = new MarkdownSkillsStore(dataDir);
    const project = makeProject(repoDir);

    const created = store.createSkill('project', project, {
      name: 'React Accessibility',
      category: 'Frontend',
      description: 'Garante WCAG.',
    });
    expect(created.relativePath).toBe('frontend/react-accessibility/SKILL.md');
    expect(created.categoryLabel).toBe('Frontend');
    expect(created.slug).toBe('react-accessibility');

    expect(() =>
      store.createSkill('project', project, {
        name: 'React Accessibility',
        category: 'UI/UX',
      }),
    ).toThrow(SkillConflictError);

    const updated = store.writeSkill(
      'project',
      project,
      created.relativePath,
      '# React Accessibility\nAtualizado.\n',
    );
    expect(updated.content).toContain('Atualizado.');

    const dup = store.duplicateSkill(
      'project',
      project,
      created.relativePath,
      'react-a11y-v2',
    );
    expect(dup.relativePath).toBe('frontend/react-a11y-v2/SKILL.md');

    // Simula skill plana instalada por `npx skills add`.
    const cliDir = join(repoDir, '.agents', 'skills', 'cli-installed');
    mkdirSync(cliDir, { recursive: true });
    writeFileSync(
      join(cliDir, 'SKILL.md'),
      '# CLI Skill\nInstalada via CLI.\n',
    );

    // Simula skill com mesmo slug no escopo Global para conflito cross-scope.
    store.createSkill('global', undefined, {
      name: 'CLI Skill',
      category: 'Workflow',
    });

    const report = store.listSkills('project', project);
    expect(report.skills.map((s) => s.slug)).toEqual([
      'cli-installed',
      'react-a11y-v2',
      'react-accessibility',
    ]);
    expect(
      report.conflicts.some((c) => c.kind === 'cross_scope_duplicate'),
    ).toBe(true);

    // Exclusão remove SKILL.md e poda pastas vazias.
    store.deleteSkill('project', project, dup.relativePath);
    expect(
      existsSync(
        join(repoDir, '.agents', 'skills', 'frontend', 'react-a11y-v2'),
      ),
    ).toBe(false);
    expect(existsSync(join(repoDir, '.agents', 'skills', 'frontend'))).toBe(
      true,
    );
    // Exclusão com arquivo auxiliar preserva a pasta.
    const keepDir = join(repoDir, '.agents', 'skills', 'workflow', 'keep-me');
    mkdirSync(keepDir, { recursive: true });
    writeFileSync(join(keepDir, 'SKILL.md'), '# Keep\n');
    writeFileSync(join(keepDir, 'asset.txt'), 'keep');
    store.deleteSkill('project', project, 'workflow/keep-me/SKILL.md');
    expect(existsSync(join(keepDir, 'SKILL.md'))).toBe(false);
    expect(existsSync(join(keepDir, 'asset.txt'))).toBe(true);

    // writeSkill em arquivo inexistente -> FILE_NOT_FOUND.
    expect(() =>
      store.writeSkill('project', project, 'frontend/nope/SKILL.md', '# X'),
    ).toThrow(SkillStoreError);
  });

  it('suporta copy e move entre escopos, recusando move quando ha arquivos auxiliares', () => {
    const dataDir = makeTempDir('ac-sk-data-');
    const repoDir = makeTempDir('ac-sk-repo-');
    const store = new MarkdownSkillsStore(dataDir);
    const project = makeProject(repoDir);

    const created = store.createSkill('project', project, {
      name: 'Deploy Check',
      category: 'DevOps',
    });

    // Copy para global mantém origem.
    const copied = store.transferSkill({
      sourceScope: 'project',
      targetScope: 'global',
      project,
      relativePath: created.relativePath,
      mode: 'copy',
    });
    expect(copied.document.scope).toBe('global');
    expect(store.readSkill('project', project, created.relativePath).slug).toBe(
      'deploy-check',
    );

    // Novo copy com mesmo slug no destino gera conflito.
    expect(() =>
      store.transferSkill({
        sourceScope: 'project',
        targetScope: 'global',
        project,
        relativePath: created.relativePath,
        mode: 'copy',
      }),
    ).toThrow(SkillConflictError);

    // Move com arquivo auxiliar é recusado.
    const extraSkill = store.createSkill('project', project, {
      name: 'With Assets',
      category: 'Design',
    });
    writeFileSync(
      join(repoDir, '.agents', 'skills', 'design', 'with-assets', 'notes.txt'),
      'extra',
    );
    expect(() =>
      store.transferSkill({
        sourceScope: 'project',
        targetScope: 'global',
        project,
        relativePath: extraSkill.relativePath,
        mode: 'move',
      }),
    ).toThrow(SkillStoreError);
    expect(
      existsSync(
        join(repoDir, '.agents', 'skills', 'design', 'with-assets', 'SKILL.md'),
      ),
    ).toBe(true);

    // Move sem arquivos auxiliares para outro slug remove origem e pasta vazia.
    store.transferSkill({
      sourceScope: 'project',
      targetScope: 'global',
      project,
      relativePath: created.relativePath,
      mode: 'move',
      targetSlug: 'deploy-check-global',
    });
    expect(
      existsSync(
        join(
          repoDir,
          '.agents',
          'skills',
          'devops',
          'deploy-check',
          'SKILL.md',
        ),
      ),
    ).toBe(false);
    expect(existsSync(join(repoDir, '.agents', 'skills', 'devops'))).toBe(
      false,
    );
  });

  it('importa e exporta Markdown respeitando limite de 512 KB, .git e symlinks', () => {
    const dataDir = makeTempDir('ac-sk-data-');
    const repoDir = makeTempDir('ac-sk-repo-');
    const externalDir = makeTempDir('ac-sk-ext-');
    const store = new MarkdownSkillsStore(dataDir);
    const project = makeProject(repoDir);

    const srcFile = join(externalDir, 'custom-guide.md');
    writeFileSync(
      srcFile,
      '---\nname: "Imported Guide"\ncategory: "Security"\n---\n# Guide\n',
    );
    const imported = store.importSkillFromPath(srcFile, 'project', project);
    expect(imported.relativePath).toBe('security/imported-guide/SKILL.md');

    // Importação de SKILL.MD (extensão maiúscula) deriva slug da pasta pai.
    const upperDir = join(externalDir, 'UpperCase-Folder');
    mkdirSync(upperDir, { recursive: true });
    const upperFile = join(upperDir, 'SKILL.MD');
    writeFileSync(upperFile, 'Sem titulo.\n');
    const upperImported = store.importSkillFromPath(
      upperFile,
      'project',
      project,
    );
    expect(upperImported.slug).toBe('uppercase-folder');

    const destFile = join(externalDir, 'exported.md');
    store.exportSkillToPath(
      'project',
      project,
      imported.relativePath,
      destFile,
    );
    expect(readFileSync(destFile, 'utf8')).toContain('Imported Guide');

    expect(() =>
      store.exportSkillToPath(
        'project',
        project,
        imported.relativePath,
        join(repoDir, '.git', 'hooks.md'),
      ),
    ).toThrow(SkillStoreError);

    expect(() =>
      store.writeSkill(
        'project',
        project,
        imported.relativePath,
        'x'.repeat(MAX_SKILL_MARKDOWN_BYTES + 1),
      ),
    ).toThrow(SkillStoreError);

    const linkPath = join(externalDir, 'link.md');
    try {
      symlinkSync(srcFile, linkPath, 'file');
      expect(() =>
        store.importSkillFromPath(linkPath, 'project', project),
      ).toThrow(SkillStoreError);
    } catch {
      // Symlinks indisponíveis sem Developer Mode no Windows.
    }
  });
});
