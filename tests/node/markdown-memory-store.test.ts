import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { REQUIRED_PROJECT_MEMORY_FILES } from '../../src/core/domain/context-memory';
import type { ProjectRecord } from '../../src/core/domain/project';
import {
  MAX_MARKDOWN_BYTES,
  MarkdownMemoryStore,
  MemoryFileExistsError,
  MemoryStoreError,
  validateMarkdownRelativePath,
} from '../../src/infrastructure/filesystem';

const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function makeProject(
  rootPath: string,
  memoryLocation: 'project' | 'central' = 'project',
  id = 'proj_test_1',
): ProjectRecord {
  return {
    id,
    name: 'DemoRepo',
    rootPath,
    memoryLocation,
    createdAt: '2026-12-18T00:00:00.000Z',
    updatedAt: '2026-12-18T00:00:00.000Z',
  };
}

function countFilesRecursive(dir: string): number {
  let count = 0;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      count += countFilesRecursive(join(dir, entry.name));
    } else {
      count += 1;
    }
  }
  return count;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe('validateMarkdownRelativePath', () => {
  it('aceita caminhos .md relativos validos e normaliza separadores', () => {
    expect(validateMarkdownRelativePath('README.md')).toBe('README.md');
    expect(validateMarkdownRelativePath('design\\DESIGN_SYSTEM.md')).toBe(
      'design/DESIGN_SYSTEM.md',
    );
    expect(validateMarkdownRelativePath('a/b/c/note.MD')).toBe('a/b/c/note.MD');
  });

  it('rejeita extensoes nao-md, traversal, ADS, flags e profundidade excessiva', () => {
    for (const bad of [
      '',
      'notes.txt',
      'README.md.bak',
      '../secret.md',
      'a/../../b.md',
      '/etc/passwd.md',
      'C:\\file.md',
      'foo:bar.md',
      '-flag.md',
      'dir/-flag.md',
      'a//b.md',
      'a/./b.md',
      'a/b/c/d/e.md',
      'null\0.md',
      '.md',
      'CON.md',
      'nul.md',
      'dir/LPT1.md',
      'bad\u0007name.md',
      'dir /note.md',
      'dir./note.md',
    ]) {
      expect(validateMarkdownRelativePath(bad), `expected reject: ${bad}`).toBe(
        null,
      );
    }
  });
});

describe('MarkdownMemoryStore', () => {
  it('inicializa apenas diretorios em project, central e global sem criar nenhum .md', () => {
    const dataDir = makeTempDir('ac-mem-data-');
    const repoDir = makeTempDir('ac-mem-repo-');
    const store = new MarkdownMemoryStore(dataDir);

    const localProject = makeProject(repoDir, 'project');
    const localStatus = store.initializeStructure('project', localProject);
    expect(localStatus.directoriesExist).toBe(true);
    expect(localStatus.onboardingCompleted).toBe(false);
    expect(localStatus.requiredTotal).toBe(7);
    expect(localStatus.requiredPresent).toBe(0);
    expect(localStatus.files).toEqual([]);
    expect(existsSync(join(repoDir, '.agent-control', 'design'))).toBe(true);
    expect(existsSync(join(repoDir, '.agent-control', 'logs'))).toBe(true);
    expect(countFilesRecursive(join(repoDir, '.agent-control'))).toBe(0);

    const centralProject = makeProject(repoDir, 'central', 'proj_abc_123');
    const centralStatus = store.initializeStructure('project', centralProject);
    expect(centralStatus.directoriesExist).toBe(true);
    expect(centralStatus.memoryRootPath).toContain(
      join('memory', 'projects', 'proj_abc_123'),
    );
    expect(countFilesRecursive(centralStatus.memoryRootPath)).toBe(0);

    const globalStatus = store.initializeStructure('global');
    expect(globalStatus.directoriesExist).toBe(true);
    expect(globalStatus.onboardingCompleted).toBe(false);
    expect(globalStatus.requiredTotal).toBe(0);
    expect(countFilesRecursive(globalStatus.memoryRootPath)).toBe(0);
  });

  it('detecta arquivos minimos (present/empty/missing), respeita createOnly e limite de 512 KB', () => {
    const dataDir = makeTempDir('ac-mem-data-');
    const repoDir = makeTempDir('ac-mem-repo-');
    const store = new MarkdownMemoryStore(dataDir);
    const project = makeProject(repoDir, 'project');

    store.initializeStructure('project', project);
    store.writeDocument('project', project, 'README.md', '   \n\t  ', true);
    expect(() =>
      store.writeDocument('project', project, 'README.md', '# Dup', true),
    ).toThrow(MemoryFileExistsError);

    let status = store.getStatus('project', project);
    expect(
      status.slots.find((s) => s.relativePath === 'README.md')?.status,
    ).toBe('empty');
    expect(status.requiredPresent).toBe(0);

    for (const slot of REQUIRED_PROJECT_MEMORY_FILES) {
      store.writeDocument(
        'project',
        project,
        slot.relativePath,
        `# ${slot.label}\nConteúdo válido.\n`,
      );
    }

    status = store.getStatus('project', project);
    expect(status.requiredPresent).toBe(7);
    expect(status.onboardingCompleted).toBe(true);

    const readBack = store.readDocument('project', project, 'logs/activity.md');
    expect(readBack.content).toContain('# Log de Atividades');

    const oversized = 'a'.repeat(MAX_MARKDOWN_BYTES + 1);
    expect(() =>
      store.writeDocument('project', project, 'BIG.md', oversized),
    ).toThrow(MemoryStoreError);

    writeFileSync(join(repoDir, '.agent-control', 'README.md'), oversized);
    const bigStatus = store.getStatus('project', project);
    expect(
      bigStatus.slots.find((s) => s.relativePath === 'README.md')?.status,
    ).toBe('too_large');
    expect(() => store.readDocument('project', project, 'README.md')).toThrow(
      MemoryStoreError,
    );
    const bigReport = store.validateProjectConsistency(project);
    expect(
      bigReport.findings.some((f) =>
        f.message.includes('excede o limite máximo de 512 KB'),
      ),
    ).toBe(true);

    const badCentral = makeProject(repoDir, 'central', '../bad');
    expect(() => store.getStatus('project', badCentral)).toThrow(
      MemoryStoreError,
    );
  });

  it('bloqueia symlinks validos e quebrados', () => {
    const dataDir = makeTempDir('ac-mem-data-');
    const repoDir = makeTempDir('ac-mem-repo-');
    const outsideDir = makeTempDir('ac-mem-out-');
    const outsideFile = join(outsideDir, 'secret.md');
    writeFileSync(outsideFile, '# Secret\n', 'utf8');

    const store = new MarkdownMemoryStore(dataDir);
    const project = makeProject(repoDir, 'project');
    store.initializeStructure('project', project);

    const validLink = join(repoDir, '.agent-control', 'link.md');
    const brokenLink = join(repoDir, '.agent-control', 'broken.md');
    let symlinksSupported = true;
    try {
      symlinkSync(outsideFile, validLink, 'file');
      symlinkSync(join(outsideDir, 'does-not-exist.md'), brokenLink, 'file');
    } catch {
      symlinksSupported = false;
    }

    if (!symlinksSupported) {
      return;
    }

    expect(() => store.readDocument('project', project, 'link.md')).toThrow(
      MemoryStoreError,
    );
    expect(() =>
      store.writeDocument('project', project, 'link.md', '# overwrite'),
    ).toThrow(MemoryStoreError);
    expect(() =>
      store.writeDocument('project', project, 'broken.md', '# hijack'),
    ).toThrow(MemoryStoreError);
    const status = store.getStatus('project', project);
    expect(status.files.some((f) => f.relativePath === 'link.md')).toBe(false);
    expect(status.files.some((f) => f.relativePath === 'broken.md')).toBe(
      false,
    );
  });

  it('executa validacao de consistencia em projeto temporario sem editar arquivos', () => {
    const dataDir = makeTempDir('ac-mem-data-');
    const repoDir = makeTempDir('ac-mem-repo-');
    mkdirSync(join(repoDir, 'src'), { recursive: true });
    writeFileSync(join(repoDir, 'src', 'index.ts'), 'export const x = 1;\n');
    writeFileSync(
      join(repoDir, 'package.json'),
      JSON.stringify({
        name: 'demo-repo',
        scripts: { test: 'vitest' },
        dependencies: { react: '^19.0.0' },
      }),
    );

    const store = new MarkdownMemoryStore(dataDir);
    const project = makeProject(repoDir, 'project');
    store.initializeStructure('project', project);
    const original = [
      '# Estado Atual',
      'Ainda não contém código-fonte.',
      'Veja [guia](../docs/inexistente.md) e `src/missing.ts`.',
      'Execute `npm run build` com `react@18`.',
    ].join('\n');
    store.writeDocument('project', project, 'CURRENT_STATE.md', original);

    const report = store.validateProjectConsistency(project);
    const categories = new Set(report.findings.map((f) => f.category));
    expect(categories.has('broken_path')).toBe(true);
    expect(categories.has('divergent_command')).toBe(true);
    expect(categories.has('dependency_mismatch')).toBe(true);
    expect(categories.has('code_incompatibility')).toBe(true);
    expect(
      store.readDocument('project', project, 'CURRENT_STATE.md').content,
    ).toBe(original);
  });

  it('reconhece a propria memoria .agent-control/ do AgentControl como concluida', () => {
    const dataDir = makeTempDir('ac-mem-self-data-');
    const store = new MarkdownMemoryStore(dataDir);
    const selfProject = makeProject(process.cwd(), 'project', 'proj_self');

    const status = store.getStatus('project', selfProject);
    expect(status.onboardingCompleted).toBe(true);
    expect(status.requiredPresent).toBe(7);

    const report = store.validateProjectConsistency(selfProject);
    expect(report.filesChecked).toBeGreaterThanOrEqual(7);
    expect(report.findings).toEqual([]);
  });
});
