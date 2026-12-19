import { describe, expect, it } from 'vitest';
import {
  buildInitialSkillMarkdown,
  buildNpxSkillsAddCommand,
  detectSkillConflicts,
  extractSkillMetadataFromMarkdown,
  resolveCategoryFolderAndLabel,
  type SkillSummary,
  STANDARD_SKILL_CATEGORIES,
  slugifySkillSegment,
} from '../../src/core/domain/skills';
import { stripAnsiSequences } from '../../src/shared/utils/ansi';

describe('skills domain (Fase 5)', () => {
  it('slugifica segmentos e rejeita vazios, excessivos e reservados do Windows', () => {
    expect(slugifySkillSegment('Revisão de Código')).toBe('revisao-de-codigo');
    expect(slugifySkillSegment('  React 19 + UI/UX!  ')).toBe('react-19-ui-ux');
    expect(slugifySkillSegment('')).toBe(null);
    expect(slugifySkillSegment('---')).toBe(null);
    expect(slugifySkillSegment('a'.repeat(65))).toBe(null);
    expect(slugifySkillSegment('CON')).toBe(null);
    expect(slugifySkillSegment('nul')).toBe(null);
    expect(slugifySkillSegment('COM1')).toBe(null);
  });

  it('resolve as 10 categorias padrao e categorias personalizadas', () => {
    expect(STANDARD_SKILL_CATEGORIES).toHaveLength(10);
    expect(resolveCategoryFolderAndLabel('UI/UX')).toEqual({
      folderSlug: 'ui-ux',
      label: 'UI/UX',
    });
    expect(resolveCategoryFolderAndLabel('testing-qa')).toEqual({
      folderSlug: 'testing-qa',
      label: 'Testing & QA',
    });
    expect(resolveCategoryFolderAndLabel('Data Science')).toEqual({
      folderSlug: 'data-science',
      label: 'Data Science',
    });
    expect(resolveCategoryFolderAndLabel('   ')).toBe(null);
  });

  it('gera template inicial e extrai metadados de frontmatter e heading', () => {
    const md = buildInitialSkillMarkdown({
      name: 'Audit A11y',
      categoryLabel: 'Frontend',
      description: 'Verifica acessibilidade WCAG.',
    });
    expect(md).toContain('name: "Audit A11y"');
    expect(md).toContain('category: "Frontend"');
    expect(md).toContain('# Audit A11y');

    expect(extractSkillMetadataFromMarkdown(md, 'fallback')).toEqual({
      displayName: 'Audit A11y',
      description: 'Verifica acessibilidade WCAG.',
      frontmatterCategory: 'Frontend',
    });

    expect(
      extractSkillMetadataFromMarkdown(
        '# Apenas Titulo\n\nPrimeiro paragrafo util.\n',
        'my-skill',
      ),
    ).toEqual({
      displayName: 'Apenas Titulo',
      description: 'Primeiro paragrafo util.',
    });
  });

  it('detecta colisoes no mesmo escopo e duplicidade provavel entre Global e Projeto', () => {
    const make = (
      scope: 'project' | 'global',
      relativePath: string,
      slug: string,
      displayName = slug,
    ): SkillSummary => ({
      scope,
      relativePath,
      slug,
      displayName,
      description: '',
      categoryLabel: 'Frontend',
      categoryFolder: 'frontend',
      sizeBytes: 20,
      updatedAt: '2026-12-18T00:00:00.000Z',
      hasExtraFiles: false,
    });

    const projectSkills = [
      make('project', 'frontend/auth/SKILL.md', 'auth'),
      make('project', 'security/auth/SKILL.md', 'auth'),
      make('project', 'backend/db/SKILL.md', 'db', 'Database Guide'),
    ];
    const globalSkills = [
      make('global', 'workflow/db-alt/SKILL.md', 'db-alt', 'Database Guide'),
    ];

    const conflicts = detectSkillConflicts(
      'project',
      projectSkills,
      globalSkills,
    );
    expect(conflicts.map((c) => c.kind)).toEqual([
      'slug_duplicate_same_scope',
      'cross_scope_duplicate',
    ]);
  });

  it('constroi comando npx skills add valido e rejeita metacaracteres de injecao', () => {
    expect(buildNpxSkillsAddCommand('vercel-labs/agent-skills')).toBe(
      'npx skills add vercel-labs/agent-skills',
    );
    expect(buildNpxSkillsAddCommand('https://github.com/org/repo')).toBe(
      'npx skills add https://github.com/org/repo',
    );
    for (const bad of [
      '',
      '-y',
      'org/repo; rm -rf /',
      'org/repo && calc',
      'org/repo | whoami',
      'org/repo $(id)',
    ]) {
      expect(buildNpxSkillsAddCommand(bad), bad).toBe(null);
    }
  });

  it('remove sequencias ANSI CSI/OSC e carriage return preservando quebras de linha', () => {
    const esc = String.fromCharCode(0x1b);
    const bel = String.fromCharCode(0x07);
    const raw = `${esc}[32mOK${esc}[0m\r\n${esc}]0;title${bel}linha 2\tok`;
    expect(stripAnsiSequences(raw)).toBe('OK\nlinha 2\tok');
  });

  it('M-08: faz round-trip de escapes YAML, exige --- de fechamento, suporta bloco >/| e ignora chaves aninhadas/fences', () => {
    const md = buildInitialSkillMarkdown({
      name: 'Skill "Quoted" \\ Path',
      categoryLabel: 'Workflow',
      description: 'Desc com "aspas" e \\ barra',
    });
    const parsed = extractSkillMetadataFromMarkdown(md, 'fallback');
    expect(parsed.displayName).toBe('Skill "Quoted" \\ Path');
    expect(parsed.description).toBe('Desc com "aspas" e \\ barra');

    const blockYaml = [
      '---',
      'name: Block Skill',
      'meta:',
      '  name: NestedShouldBeIgnored',
      'description: >',
      '  Primeira linha',
      '  segunda linha',
      '---',
      '',
      '~~~md',
      '# Fake Heading Inside Fence',
      '~~~',
    ].join('\n');
    const blockParsed = extractSkillMetadataFromMarkdown(blockYaml, 'fb');
    expect(blockParsed.displayName).toBe('Block Skill');
    expect(blockParsed.description).toBe('Primeira linha segunda linha');

    const unclosed = '---\nname: Ignored\nSem fechamento\n\n# Real Heading';
    expect(extractSkillMetadataFromMarkdown(unclosed, 'fb').displayName).toBe(
      'Real Heading',
    );
  });
});
