export const SKILL_SCOPES = ['project', 'global'] as const;

export type SkillScope = (typeof SKILL_SCOPES)[number];

export interface SkillCategorySpec {
  readonly id: string;
  readonly label: string;
  readonly folderSlug: string;
}

export const STANDARD_SKILL_CATEGORIES: readonly SkillCategorySpec[] = [
  { id: 'architecture', label: 'Architecture', folderSlug: 'architecture' },
  { id: 'backend', label: 'Backend', folderSlug: 'backend' },
  { id: 'frontend', label: 'Frontend', folderSlug: 'frontend' },
  { id: 'ui-ux', label: 'UI/UX', folderSlug: 'ui-ux' },
  { id: 'design', label: 'Design', folderSlug: 'design' },
  { id: 'testing-qa', label: 'Testing & QA', folderSlug: 'testing-qa' },
  { id: 'devops', label: 'DevOps', folderSlug: 'devops' },
  { id: 'security', label: 'Security', folderSlug: 'security' },
  { id: 'documentation', label: 'Documentation', folderSlug: 'documentation' },
  { id: 'workflow', label: 'Workflow', folderSlug: 'workflow' },
] as const;

export const UNCATEGORIZED_SKILL_LABEL = 'Sem categoria';

const WINDOWS_RESERVED_SEGMENT_REGEX =
  /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;
const MAX_SLUG_LENGTH = 64;
const SAFE_NPX_SOURCE_REGEX = /^[a-zA-Z0-9._/@:-]+$/;
const MAX_NPX_SOURCE_LENGTH = 200;

export function slugifySkillSegment(raw: string): string | null {
  const normalized = raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

  if (
    normalized.length === 0 ||
    normalized.length > MAX_SLUG_LENGTH ||
    WINDOWS_RESERVED_SEGMENT_REGEX.test(normalized)
  ) {
    return null;
  }
  return normalized;
}

export function resolveCategoryFolderAndLabel(rawCategory: string): {
  readonly folderSlug: string;
  readonly label: string;
} | null {
  const trimmed = rawCategory.trim();
  if (trimmed.length === 0) {
    return null;
  }
  const lower = trimmed.toLowerCase();
  const slugCandidate = slugifySkillSegment(trimmed);
  for (const spec of STANDARD_SKILL_CATEGORIES) {
    if (
      spec.id === lower ||
      spec.folderSlug === lower ||
      spec.label.toLowerCase() === lower ||
      (slugCandidate !== null && spec.folderSlug === slugCandidate)
    ) {
      return { folderSlug: spec.folderSlug, label: spec.label };
    }
  }
  if (!slugCandidate) {
    return null;
  }
  const safeLabel = trimmed.replace(/[\r\n]/g, ' ').slice(0, 64);
  return { folderSlug: slugCandidate, label: safeLabel };
}

export function findCategoryLabelByFolder(folderSlug: string | null): string {
  if (!folderSlug) {
    return UNCATEGORIZED_SKILL_LABEL;
  }
  const match = STANDARD_SKILL_CATEGORIES.find(
    (spec) => spec.folderSlug === folderSlug.toLowerCase(),
  );
  return match ? match.label : folderSlug;
}

export interface SkillSummary {
  readonly scope: SkillScope;
  readonly projectId?: string;
  readonly relativePath: string;
  readonly slug: string;
  readonly displayName: string;
  readonly description: string;
  readonly categoryLabel: string;
  readonly categoryFolder: string | null;
  readonly sizeBytes: number;
  readonly updatedAt: string;
  readonly hasExtraFiles: boolean;
}

export interface SkillDocument extends SkillSummary {
  readonly absolutePath: string;
  readonly content: string;
}

export type SkillConflictKind =
  'slug_duplicate_same_scope' | 'cross_scope_duplicate';

export interface SkillConflict {
  readonly id: string;
  readonly kind: SkillConflictKind;
  readonly slug: string;
  readonly message: string;
  readonly paths: readonly string[];
}

export interface SkillsLibraryReport {
  readonly scope: SkillScope;
  readonly projectId?: string;
  readonly rootPath: string;
  readonly skills: readonly SkillSummary[];
  readonly conflicts: readonly SkillConflict[];
  readonly truncated?: boolean;
}

export type SkillTransferMode = 'copy' | 'move';

export interface SkillTransferResult {
  readonly mode: SkillTransferMode;
  readonly sourceScope: SkillScope;
  readonly targetScope: SkillScope;
  readonly sourceRelativePath: string;
  readonly document: SkillDocument;
}

export interface ExtractedSkillMetadata {
  readonly displayName: string;
  readonly description: string;
  readonly frontmatterCategory?: string;
}

function unquoteYaml(value: string): string {
  const trimmed = value.trim();
  if (trimmed.length >= 2 && trimmed.startsWith('"') && trimmed.endsWith('"')) {
    return trimmed
      .slice(1, -1)
      .replace(/\\(["\\])/g, '$1')
      .trim();
  }
  if (trimmed.length >= 2 && trimmed.startsWith("'") && trimmed.endsWith("'")) {
    return trimmed.slice(1, -1).replace(/''/g, "'").trim();
  }
  return trimmed;
}

const FENCE_OPEN_REGEX = /^(`{3,}|~{3,})/;

export function extractSkillMetadataFromMarkdown(
  markdown: string,
  fallbackSlug: string,
): ExtractedSkillMetadata {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  let name = '';
  let description = '';
  let frontmatterCategory: string | undefined;
  let bodyStart = 0;

  if (lines[0]?.trim() === '---') {
    let closingIdx = -1;
    for (let i = 1; i < lines.length; i += 1) {
      const trimmed = lines[i]?.trim() ?? '';
      if (trimmed === '---' || trimmed === '...') {
        closingIdx = i;
        break;
      }
    }
    if (closingIdx > 0) {
      bodyStart = closingIdx + 1;
      for (let i = 1; i < closingIdx; i += 1) {
        const line = lines[i] ?? '';
        // Aceita apenas chaves de nível 0 (ignora propriedades aninhadas).
        if (/^\s/.test(line)) {
          continue;
        }
        const colonIdx = line.indexOf(':');
        if (colonIdx <= 0) {
          continue;
        }
        const key = line.slice(0, colonIdx).trim().toLowerCase();
        const rawVal = line.slice(colonIdx + 1).trim();
        let val = '';
        if (/^[|>][+-]?$/.test(rawVal)) {
          const isFolded = rawVal.startsWith('>');
          const blockLines: string[] = [];
          while (i + 1 < closingIdx) {
            const nextLine = lines[i + 1] ?? '';
            if (/^\s+/.test(nextLine)) {
              i += 1;
              blockLines.push(nextLine.trim());
              continue;
            }
            if (nextLine.trim().length === 0) {
              // Inclui linha vazia apenas se houver continuação indentada antes do fechamento.
              let lookahead = i + 2;
              while (
                lookahead < closingIdx &&
                (lines[lookahead] ?? '').trim().length === 0
              ) {
                lookahead += 1;
              }
              if (
                lookahead < closingIdx &&
                /^\s+/.test(lines[lookahead] ?? '')
              ) {
                i += 1;
                blockLines.push('');
                continue;
              }
            }
            break;
          }
          val = (
            isFolded ? blockLines.join(' ') : blockLines.join('\n')
          ).trim();
        } else {
          val = unquoteYaml(rawVal);
        }
        if (key === 'name' && val.length > 0) {
          name = val;
        } else if (key === 'description' && val.length > 0) {
          description = val;
        } else if (key === 'category' && val.length > 0) {
          frontmatterCategory = val;
        }
      }
    }
  }

  let activeFenceChar: string | null = null;
  let activeFenceLen = 0;
  for (let i = bodyStart; i < lines.length; i += 1) {
    const trimmed = (lines[i] ?? '').trim();
    const fenceMatch = FENCE_OPEN_REGEX.exec(trimmed);
    if (fenceMatch?.[1]) {
      const marker = fenceMatch[1];
      const markerChar = marker[0] ?? '`';
      const rest = trimmed.slice(marker.length);
      if (activeFenceChar === null) {
        if (markerChar === '`' && rest.includes('`')) {
          // CommonMark: info string de fence com crase não pode conter crase.
        } else {
          activeFenceChar = markerChar;
          activeFenceLen = marker.length;
          continue;
        }
      } else if (
        markerChar === activeFenceChar &&
        marker.length >= activeFenceLen &&
        rest.trim().length === 0
      ) {
        activeFenceChar = null;
        activeFenceLen = 0;
        continue;
      }
    }
    if (activeFenceChar !== null || trimmed.length === 0) {
      continue;
    }
    if (/^[-*_]{3,}$/.test(trimmed)) {
      continue;
    }
    if (!name && trimmed.startsWith('# ')) {
      name = trimmed.slice(2).trim();
      continue;
    }
    if (!description && !trimmed.startsWith('#')) {
      description = trimmed.slice(0, 180);
      if (name) {
        break;
      }
    }
  }

  return {
    displayName: name || fallbackSlug,
    description,
    ...(frontmatterCategory ? { frontmatterCategory } : {}),
  };
}

function escapeYamlDoubleQuoted(value: string): string {
  return value
    .replace(/[\r\n]/g, ' ')
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"');
}

export function buildInitialSkillMarkdown(params: {
  readonly name: string;
  readonly categoryLabel: string;
  readonly description?: string;
}): string {
  const cleanName = params.name.trim().replace(/[\r\n]/g, ' ');
  const cleanDesc = (params.description ?? '').trim().replace(/[\r\n]/g, ' ');
  const cleanCat = params.categoryLabel.trim().replace(/[\r\n]/g, ' ');

  return [
    '---',
    `name: "${escapeYamlDoubleQuoted(cleanName)}"`,
    `category: "${escapeYamlDoubleQuoted(cleanCat)}"`,
    `description: "${escapeYamlDoubleQuoted(cleanDesc)}"`,
    '---',
    '',
    `# ${cleanName}`,
    '',
    ...(cleanDesc ? [cleanDesc, ''] : []),
    '## Quando usar',
    '',
    '- ',
    '',
    '## Instruções',
    '',
    '1. ',
    '',
  ].join('\n');
}

export function detectSkillConflicts(
  currentScope: SkillScope,
  currentSkills: readonly SkillSummary[],
  otherScopeSkills: readonly SkillSummary[] = [],
): readonly SkillConflict[] {
  const conflicts: SkillConflict[] = [];
  let seq = 0;

  // 1. Duplicidade de slug dentro do mesmo escopo.
  const bySlug = new Map<string, SkillSummary[]>();
  for (const skill of currentSkills) {
    const key = skill.slug.toLowerCase();
    const bucket = bySlug.get(key);
    if (bucket) {
      bucket.push(skill);
    } else {
      bySlug.set(key, [skill]);
    }
  }
  for (const [slug, group] of bySlug.entries()) {
    if (group.length > 1) {
      seq += 1;
      const scopeLabel = currentScope === 'global' ? 'Global' : 'Projeto';
      conflicts.push({
        id: `sc-${seq}`,
        kind: 'slug_duplicate_same_scope',
        slug,
        message: `Colisão de nome "${slug}" no escopo ${scopeLabel} (${group.length} arquivos).`,
        paths: group.map((s) => s.relativePath).sort(),
      });
    }
  }

  // 2. Duplicidade provável entre escopo Global e Projeto.
  if (otherScopeSkills.length > 0) {
    const otherBySlug = new Map<string, SkillSummary[]>();
    const otherByName = new Map<string, SkillSummary[]>();
    for (const other of otherScopeSkills) {
      const slugKey = other.slug.toLowerCase();
      const slugBucket = otherBySlug.get(slugKey);
      if (slugBucket) {
        slugBucket.push(other);
      } else {
        otherBySlug.set(slugKey, [other]);
      }
      const normName = other.displayName.trim().toLowerCase();
      if (normName.length > 0) {
        const nameBucket = otherByName.get(normName);
        if (nameBucket) {
          nameBucket.push(other);
        } else {
          otherByName.set(normName, [other]);
        }
      }
    }
    const otherLabel = currentScope === 'global' ? 'Projeto' : 'Global';
    const otherPrefix = otherLabel.toLowerCase();
    for (const skill of currentSkills) {
      const slugKey = skill.slug.toLowerCase();
      const nameKey = skill.displayName.trim().toLowerCase();
      const matchedMap = new Map<string, SkillSummary>();
      for (const candidate of otherBySlug.get(slugKey) ?? []) {
        matchedMap.set(candidate.relativePath, candidate);
      }
      for (const candidate of otherByName.get(nameKey) ?? []) {
        matchedMap.set(candidate.relativePath, candidate);
      }
      if (matchedMap.size === 0) {
        continue;
      }
      const matchedPaths = [...matchedMap.keys()].sort();
      seq += 1;
      conflicts.push({
        id: `sc-${seq}`,
        kind: 'cross_scope_duplicate',
        slug: skill.slug,
        message: `Duplicidade provável: "${skill.slug}" também existe no escopo ${otherLabel}.`,
        paths: [
          skill.relativePath,
          ...matchedPaths.map((relPath) => `${otherPrefix}:${relPath}`),
        ],
      });
    }
  }

  return conflicts;
}

export function buildNpxSkillsAddCommand(source: string): string | null {
  const trimmed = source.trim();
  if (
    trimmed.length === 0 ||
    trimmed.length > MAX_NPX_SOURCE_LENGTH ||
    trimmed.startsWith('-') ||
    !SAFE_NPX_SOURCE_REGEX.test(trimmed)
  ) {
    return null;
  }
  return `npx skills add ${trimmed}`;
}

export type SkillsTerminalStatus =
  'idle' | 'running' | 'completed' | 'failed' | 'canceled';

export interface SkillsTerminalChunk {
  readonly seq: number;
  readonly stream: 'stdout' | 'stderr' | 'system';
  readonly text: string;
  readonly timestamp: string;
}

export interface SkillsTerminalSessionSnapshot {
  readonly sessionId: string | null;
  readonly status: SkillsTerminalStatus;
  readonly scope?: SkillScope;
  readonly projectId?: string;
  readonly command: string;
  readonly cwd: string;
  readonly startedAt?: string;
  readonly finishedAt?: string;
  readonly exitCode?: number | null;
  readonly chunks: readonly SkillsTerminalChunk[];
  readonly truncated: boolean;
}

export interface SkillsTerminalStreamEvent {
  readonly snapshot: SkillsTerminalSessionSnapshot;
}
