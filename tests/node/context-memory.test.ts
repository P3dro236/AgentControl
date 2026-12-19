import { describe, expect, it } from 'vitest';
import {
  analyzeMemoryConsistency,
  buildGlobalOnboardingPrompt,
  buildProjectOnboardingPrompt,
  OPTIONAL_PROJECT_MEMORY_FILES,
  REQUIRED_PROJECT_MEMORY_FILES,
} from '../../src/core/domain/context-memory';

describe('context-memory domain (Fase 4)', () => {
  it('define 7 arquivos minimos obrigatorios e 4 complementares e gera prompts com caminho absoluto e confirmacao', () => {
    expect(REQUIRED_PROJECT_MEMORY_FILES).toHaveLength(7);
    expect(OPTIONAL_PROJECT_MEMORY_FILES).toHaveLength(4);

    const prompt = buildProjectOnboardingPrompt({
      projectName: 'DemoApp',
      projectRootPath: '/workspace/demo',
      memoryRootPath: '/workspace/demo/.agent-control',
      memoryLocation: 'project',
      existingProjectDocs: ['README.md', 'docs/README.md'],
      existingMemoryFiles: [],
    });

    expect(prompt).toContain('/workspace/demo/.agent-control');
    expect(prompt).toContain('confirmação explícita');
    expect(prompt).toContain('README.md');
    expect(prompt).toContain('logs/activity.md');

    const globalPrompt = buildGlobalOnboardingPrompt({
      globalMemoryRootPath: '/data/memory/global',
      existingFiles: ['README.md'],
    });
    expect(globalPrompt).toContain('/data/memory/global');
    expect(globalPrompt).toContain('confirmação');
  });

  it('diagnostica broken_path, divergent_command, dependency_mismatch e code_incompatibility sem falsos positivos em globs/URLs', () => {
    const existingProject = new Set([
      'README.md',
      'src/index.ts',
      'package.json',
    ]);
    const existingMemory = new Set(['README.md', 'CURRENT_STATE.md']);

    const report = analyzeMemoryConsistency({
      projectId: 'p1',
      projectName: 'Demo',
      memoryRootPath: '/workspace/demo/.agent-control',
      documents: [
        {
          relativePath: 'CURRENT_STATE.md',
          content: [
            '# Estado Atual',
            'O repositório ainda tem zero código-fonte.',
            'Veja [Docs](../docs/missing.md) e [Site](https://example.com) e [Glob](../src/*).',
            'Link interno quebrado: [Nada](MISSING.md).',
            'Arquivo existente: `src/index.ts`. Arquivo inexistente: `src/ghost.ts`.',
            'Glob ignorado: `src/core/*` e placeholder `src/<mod>/index.ts`.',
            'Execute `npm run test` e `npm run deploy-prod`.',
            'Stack: `react@19.3.1`, `vite@7.0.0`, `lodash@4.17.21`.',
            '```bash',
            'npm run fake-inside-fence',
            '```',
          ].join('\n'),
        },
        {
          relativePath: 'IMPLEMENTATION_HISTORY.md',
          content:
            'Historico antigo: `src/removed-in-phase-0.ts` foi apagado e tinha zero código-fonte.',
        },
      ],
      requiredMissingOrEmpty: [
        { relativePath: 'TODO.md', status: 'missing' },
        { relativePath: 'DECISIONS.md', status: 'empty' },
      ],
      packageJson: {
        name: 'demo',
        scripts: { test: 'vitest run' },
        dependencies: { react: '^19.3.1' },
        devDependencies: { vite: '^8.4.4' },
      },
      hasSourceFiles: true,
      projectPathExists: (p) => existingProject.has(p),
      memoryPathExists: (p) => existingMemory.has(p),
      memoryIsInsideProject: true,
      checkedAt: '2026-12-18T12:00:00.000Z',
    });

    const categories = new Set(report.findings.map((f) => f.category));
    expect(categories.has('broken_path')).toBe(true);
    expect(categories.has('divergent_command')).toBe(true);
    expect(categories.has('dependency_mismatch')).toBe(true);
    expect(categories.has('code_incompatibility')).toBe(true);

    // Verifica alvos especificos e ausencia de falsos positivos.
    expect(
      report.findings.some((f) => f.reference === '../docs/missing.md'),
    ).toBe(true);
    expect(report.findings.some((f) => f.reference === 'MISSING.md')).toBe(
      true,
    );
    expect(report.findings.some((f) => f.reference === 'src/ghost.ts')).toBe(
      true,
    );
    expect(report.findings.some((f) => f.reference === 'src/index.ts')).toBe(
      false,
    );
    expect(
      report.findings.some((f) => f.reference === 'npm run deploy-prod'),
    ).toBe(true);
    expect(report.findings.some((f) => f.reference === 'npm run test')).toBe(
      false,
    );
    expect(
      report.findings.some((f) => f.reference === 'npm run fake-inside-fence'),
    ).toBe(false);
    expect(report.findings.some((f) => f.reference === 'vite@7.0.0')).toBe(
      true,
    );
    expect(report.findings.some((f) => f.reference === 'lodash@4.17.21')).toBe(
      true,
    );
    expect(report.findings.some((f) => f.reference === 'react@19.3.1')).toBe(
      false,
    );
    expect(
      report.findings.some((f) => f.reference === 'src/removed-in-phase-0.ts'),
    ).toBe(false);
    expect(report.reconciliationPrompt).toContain('confirmação');
  });

  it('M-10: respeita precedencia dependencies > dev > peer, faixas ||, cercas ~~~ e links com barra invertida', () => {
    const report = analyzeMemoryConsistency({
      projectId: 'p1',
      projectName: 'demo',
      memoryRootPath: '/repo/.agent-control',
      documents: [
        {
          relativePath: 'STACK.md',
          content: [
            'Usamos `react@19`, `node-lib@20` e `win-link` [doc](..\\docs\\ok.md).',
            '~~~~md',
            '```',
            'Não deve vazar `npm run ghost-in-tilde-fence`',
            '```',
            '~~~~',
          ].join('\n'),
        },
      ],
      requiredMissingOrEmpty: [],
      packageJson: {
        name: 'demo',
        scripts: { test: 'vitest' },
        dependencies: { react: '^19.0.0' },
        devDependencies: { react: '^18.0.0' },
        peerDependencies: { react: '^17.0.0', 'node-lib': '^18 || ^20' },
      },
      hasSourceFiles: true,
      projectPathExists: (rel) => rel === 'docs/ok.md',
      memoryPathExists: () => false,
      memoryIsInsideProject: true,
      checkedAt: '2026-12-19T00:00:00.000Z',
    });

    expect(report.findings.some((f) => f.reference === 'react@19')).toBe(false);
    expect(report.findings.some((f) => f.reference === 'node-lib@20')).toBe(
      false,
    );
    expect(
      report.findings.some(
        (f) => f.reference === 'npm run ghost-in-tilde-fence',
      ),
    ).toBe(false);
    expect(report.findings.some((f) => f.category === 'broken_path')).toBe(
      false,
    );

    // CommonMark: ```inline``` nao abre fence; //host e faixa ^18 || * nao geram falsos positivos.
    const edge = analyzeMemoryConsistency({
      projectId: 'p1',
      projectName: 'demo',
      memoryRootPath: '/repo/.agent-control',
      documents: [
        {
          relativePath: 'NOTE.md',
          content: [
            '```inline``` e `npm run missing-after-inline`',
            'Veja [cdn](//cdn.example.com/a.js) e `flex-lib@99`.',
          ].join('\n'),
        },
      ],
      requiredMissingOrEmpty: [],
      packageJson: {
        name: 'demo',
        scripts: { test: 'vitest' },
        dependencies: { 'flex-lib': '^18 || *' },
      },
      hasSourceFiles: true,
      projectPathExists: () => false,
      memoryPathExists: () => false,
      memoryIsInsideProject: true,
      checkedAt: '2026-12-19T00:00:00.000Z',
    });
    expect(
      edge.findings.some((f) => f.reference === 'npm run missing-after-inline'),
    ).toBe(true);
    expect(
      edge.findings.some((f) => f.reference === '//cdn.example.com/a.js'),
    ).toBe(false);
    expect(edge.findings.some((f) => f.reference === 'flex-lib@99')).toBe(
      false,
    );
  });
});
