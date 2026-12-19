import { randomBytes } from 'node:crypto';
import {
  closeSync,
  type Dirent,
  constants as fsConstants,
  fstatSync,
  fsyncSync,
  lstatSync,
  mkdirSync,
  openSync,
  readdirSync,
  readSync,
  realpathSync,
  renameSync,
  rmdirSync,
  type Stats,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import {
  basename,
  dirname,
  isAbsolute,
  join,
  relative,
  resolve,
  sep,
} from 'node:path';
import type { ProjectRecord } from '../../core/domain/project';
import {
  buildInitialSkillMarkdown,
  detectSkillConflicts,
  extractSkillMetadataFromMarkdown,
  findCategoryLabelByFolder,
  resolveCategoryFolderAndLabel,
  type SkillDocument,
  type SkillScope,
  type SkillSummary,
  type SkillsLibraryReport,
  type SkillTransferMode,
  type SkillTransferResult,
  slugifySkillSegment,
  UNCATEGORIZED_SKILL_LABEL,
} from '../../core/domain/skills';

export const MAX_SKILL_MARKDOWN_BYTES = 512 * 1024;
const MAX_SKILLS_SCAN = 400;
const MAX_SKILL_SCAN_DEPTH = 4;
const MAX_REL_PATH_LENGTH = 512;
const NOFOLLOW_FLAG = fsConstants.O_NOFOLLOW ?? 0;
const WINDOWS_RESERVED_NAME_REGEX =
  /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i;
const DEFAULT_IMPORT_CATEGORY = 'workflow';

export class SkillStoreError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'SkillStoreError';
    this.code = code;
  }
}

export class SkillConflictError extends SkillStoreError {
  constructor(message: string) {
    super('SKILL_CONFLICT', message);
    this.name = 'SkillConflictError';
  }
}

function isNodeError(error: unknown): error is NodeJS.ErrnoException {
  return error instanceof Error && 'code' in error;
}

function hasAsciiControlChar(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) {
      return true;
    }
  }
  return false;
}

function isContainedInside(parentAbs: string, childAbs: string): boolean {
  const rel = relative(parentAbs, childAbs);
  return (
    rel.length > 0 &&
    rel !== '..' &&
    !rel.startsWith(`..${sep}`) &&
    !isAbsolute(rel)
  );
}

function isContainedOrEqual(parentAbs: string, childAbs: string): boolean {
  const rel = relative(parentAbs, childAbs);
  return (
    rel === '' ||
    (rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel))
  );
}

function assertNoSymlinkIfExists(targetPath: string): Stats | null {
  try {
    const stats = lstatSync(targetPath);
    if (stats.isSymbolicLink()) {
      throw new SkillStoreError(
        'SYMLINK_BLOCKED',
        'Links simbólicos não são permitidos na biblioteca de skills.',
      );
    }
    return stats;
  } catch (error) {
    if (isNodeError(error) && error.code === 'ENOENT') {
      return null;
    }
    throw error;
  }
}

function assertNoSymlinksInChain(
  baseAbs: string,
  segments: readonly string[],
): void {
  let current = baseAbs;
  for (const segment of segments) {
    current = join(current, segment);
    assertNoSymlinkIfExists(current);
  }
}

function openNoFollow(filePath: string, flags: number): number {
  try {
    return openSync(filePath, flags | NOFOLLOW_FLAG);
  } catch (error) {
    if (
      isNodeError(error) &&
      (error.code === 'ELOOP' || error.code === 'EMLINK')
    ) {
      throw new SkillStoreError(
        'SYMLINK_BLOCKED',
        'Links simbólicos não são permitidos na biblioteca de skills.',
      );
    }
    throw error;
  }
}

function readBoundedUtf8File(
  filePath: string,
  maxBytes: number,
): { readonly content: string; readonly stats: Stats } {
  const fd = openNoFollow(filePath, fsConstants.O_RDONLY);
  try {
    const stats = fstatSync(fd);
    if (!stats.isFile()) {
      throw new SkillStoreError(
        'NOT_A_FILE',
        'O caminho informado não é um arquivo regular.',
      );
    }
    if (stats.size > maxBytes) {
      throw new SkillStoreError(
        'FILE_TOO_LARGE',
        `Arquivo excede o limite máximo de ${Math.floor(maxBytes / 1024)} KB.`,
      );
    }
    const buffer = Buffer.alloc(stats.size);
    let offset = 0;
    while (offset < stats.size) {
      const bytesRead = readSync(
        fd,
        buffer,
        offset,
        stats.size - offset,
        offset,
      );
      if (bytesRead === 0) {
        break;
      }
      offset += bytesRead;
    }
    return {
      content: buffer.subarray(0, offset).toString('utf8'),
      stats,
    };
  } finally {
    closeSync(fd);
  }
}

function ensureDirectoryChainSafe(
  baseAbs: string,
  segments: readonly string[],
): string {
  let current = baseAbs;
  for (const segment of segments) {
    current = join(current, segment);
    const stats = assertNoSymlinkIfExists(current);
    if (stats && !stats.isDirectory()) {
      throw new SkillStoreError(
        'PATH_NOT_DIRECTORY',
        `Esperava-se um diretório em "${segment}".`,
      );
    }
    if (!stats) {
      mkdirSync(current);
    }
  }
  return realpathSync.native(current);
}

export function validateSkillRelativePath(raw: string): string | null {
  if (
    raw.length === 0 ||
    raw.length > MAX_REL_PATH_LENGTH ||
    hasAsciiControlChar(raw) ||
    raw.includes(':') ||
    raw.startsWith('-') ||
    raw.startsWith('/') ||
    raw.startsWith('\\') ||
    isAbsolute(raw)
  ) {
    return null;
  }
  const posix = raw.replace(/\\/g, '/');
  const segments = posix.split('/');
  if (segments.length < 2 || segments.length > MAX_SKILL_SCAN_DEPTH) {
    return null;
  }
  const fileName = segments[segments.length - 1];
  if (fileName?.toLowerCase() !== 'skill.md') {
    return null;
  }
  for (const segment of segments) {
    if (
      segment.length === 0 ||
      segment === '.' ||
      segment === '..' ||
      segment.toLowerCase() === '.git' ||
      segment.startsWith('-') ||
      segment.endsWith(' ') ||
      segment.endsWith('.') ||
      WINDOWS_RESERVED_NAME_REGEX.test(segment)
    ) {
      return null;
    }
  }
  return posix;
}

function parseSkillLocation(relativePath: string): {
  readonly slug: string;
  readonly categoryFolder: string | null;
} {
  const segments = relativePath.split('/');
  if (
    segments.length === 4 &&
    segments[0] === '.agents' &&
    segments[1] === 'skills'
  ) {
    return {
      slug: segments[2] ?? 'skill',
      categoryFolder: null,
    };
  }
  if (segments.length === 3) {
    return {
      categoryFolder: segments[0] ?? null,
      slug: segments[1] ?? 'skill',
    };
  }
  return {
    categoryFolder: null,
    slug: segments[segments.length - 2] ?? 'skill',
  };
}

function folderHasExtraFiles(dirAbs: string, skillFileName: string): boolean {
  try {
    const entries = readdirSync(dirAbs, { withFileTypes: true });
    return entries.some(
      (entry) => entry.name.toLowerCase() !== skillFileName.toLowerCase(),
    );
  } catch {
    return false;
  }
}

function pruneEmptyParentDirs(
  realRoot: string,
  startDirAbs: string,
  maxLevels: number,
): void {
  let current = startDirAbs;
  for (let i = 0; i < maxLevels; i += 1) {
    if (!isContainedInside(realRoot, current)) {
      break;
    }
    try {
      rmdirSync(current);
    } catch {
      break;
    }
    current = dirname(current);
  }
}

function containsGitSegment(absPath: string): boolean {
  return absPath
    .replace(/\\/g, '/')
    .split('/')
    .some((seg) => seg.toLowerCase() === '.git');
}

interface ResolvedSkillsTarget {
  readonly baseAbs: string;
  readonly segmentsFromBase: readonly string[];
  readonly skillsRootPath: string;
}

export class MarkdownSkillsStore {
  readonly #dataDir: string;

  constructor(dataDir: string) {
    this.#dataDir = resolve(dataDir);
  }

  #resolveTarget(
    scope: SkillScope,
    project?: ProjectRecord,
  ): ResolvedSkillsTarget {
    if (scope === 'global') {
      const dataStats = assertNoSymlinkIfExists(this.#dataDir);
      if (dataStats && !dataStats.isDirectory()) {
        throw new SkillStoreError(
          'INVALID_DATA_DIR',
          'Diretório de dados inválido.',
        );
      }
      const baseAbs = dataStats
        ? realpathSync.native(this.#dataDir)
        : this.#dataDir;
      const segments = ['skills', 'global'] as const;
      if (dataStats) {
        assertNoSymlinksInChain(baseAbs, segments);
      }
      return {
        baseAbs,
        segmentsFromBase: segments,
        skillsRootPath: join(baseAbs, ...segments),
      };
    }

    if (!project) {
      throw new SkillStoreError(
        'PROJECT_REQUIRED',
        'Informe um projeto para operar nas skills do projeto.',
      );
    }
    const projectAbs = resolve(project.rootPath);
    const projectStats = assertNoSymlinkIfExists(projectAbs);
    if (!projectStats?.isDirectory()) {
      throw new SkillStoreError(
        'INVALID_PROJECT_ROOT',
        'Raiz do projeto inválida ou inexistente.',
      );
    }
    const realProjectRoot = realpathSync.native(projectAbs);
    const segments = ['.agents', 'skills'] as const;
    assertNoSymlinksInChain(realProjectRoot, segments);
    return {
      baseAbs: realProjectRoot,
      segmentsFromBase: segments,
      skillsRootPath: join(realProjectRoot, ...segments),
    };
  }

  #ensureRoot(target: ResolvedSkillsTarget): string {
    const baseStats = assertNoSymlinkIfExists(target.baseAbs);
    if (!baseStats) {
      mkdirSync(target.baseAbs, { recursive: true });
    } else if (!baseStats.isDirectory()) {
      throw new SkillStoreError(
        'INVALID_BASE_DIR',
        'Diretório base de skills inválido.',
      );
    }
    const realBase = realpathSync.native(target.baseAbs);
    return ensureDirectoryChainSafe(realBase, target.segmentsFromBase);
  }

  ensureGlobalRoot(): string {
    return this.#ensureRoot(this.#resolveTarget('global'));
  }

  resolveTerminalCwd(scope: SkillScope, project?: ProjectRecord): string {
    if (scope === 'global') {
      return this.ensureGlobalRoot();
    }
    if (!project) {
      throw new SkillStoreError(
        'PROJECT_REQUIRED',
        'Informe um projeto para executar o terminal no escopo do projeto.',
      );
    }
    const projectAbs = resolve(project.rootPath);
    const stats = assertNoSymlinkIfExists(projectAbs);
    if (!stats?.isDirectory()) {
      throw new SkillStoreError(
        'INVALID_PROJECT_ROOT',
        'Raiz do projeto inválida ou inexistente.',
      );
    }
    return realpathSync.native(projectAbs);
  }

  #scanScope(
    scope: SkillScope,
    project: ProjectRecord | undefined,
  ): {
    readonly rootPath: string;
    readonly skills: readonly SkillSummary[];
    readonly truncated: boolean;
  } {
    const target = this.#resolveTarget(scope, project);
    const rootStats = assertNoSymlinkIfExists(target.skillsRootPath);
    if (!rootStats?.isDirectory()) {
      return {
        rootPath: target.skillsRootPath,
        skills: [],
        truncated: false,
      };
    }
    const realRoot = realpathSync.native(target.skillsRootPath);
    const skills: SkillSummary[] = [];
    let truncated = false;

    const walk = (dirAbs: string, relPrefix: string, depth: number): void => {
      let entries: Dirent[];
      try {
        entries = readdirSync(dirAbs, { withFileTypes: true });
      } catch {
        return;
      }
      entries.sort((a, b) => a.name.localeCompare(b.name));

      for (const entry of entries) {
        if (entry.isSymbolicLink() || entry.name.toLowerCase() === '.git') {
          continue;
        }
        const entryAbs = join(dirAbs, entry.name);
        const entryRel = relPrefix ? `${relPrefix}/${entry.name}` : entry.name;

        if (entry.isDirectory()) {
          if (depth + 1 >= MAX_SKILL_SCAN_DEPTH) {
            truncated = true;
            continue;
          }
          walk(entryAbs, entryRel, depth + 1);
          continue;
        }

        if (
          !entry.isFile() ||
          depth === 0 ||
          entry.name.toLowerCase() !== 'skill.md'
        ) {
          continue;
        }
        if (skills.length >= MAX_SKILLS_SCAN) {
          truncated = true;
          return;
        }

        try {
          const stats = lstatSync(entryAbs);
          if (stats.isSymbolicLink() || !stats.isFile()) {
            continue;
          }
          const realFile = realpathSync.native(entryAbs);
          if (!isContainedInside(realRoot, realFile)) {
            continue;
          }
          const { slug, categoryFolder } = parseSkillLocation(entryRel);
          let displayName = slug;
          let description = '';
          let categoryLabel = categoryFolder
            ? findCategoryLabelByFolder(categoryFolder)
            : UNCATEGORIZED_SKILL_LABEL;

          if (stats.size <= MAX_SKILL_MARKDOWN_BYTES) {
            const { content } = readBoundedUtf8File(
              realFile,
              MAX_SKILL_MARKDOWN_BYTES,
            );
            const meta = extractSkillMetadataFromMarkdown(content, slug);
            displayName = meta.displayName;
            description = meta.description;
            if (!categoryFolder && meta.frontmatterCategory) {
              categoryLabel =
                resolveCategoryFolderAndLabel(meta.frontmatterCategory)
                  ?.label ?? UNCATEGORIZED_SKILL_LABEL;
            }
          }

          skills.push({
            scope,
            ...(project ? { projectId: project.id } : {}),
            relativePath: entryRel,
            slug,
            displayName,
            description,
            categoryLabel,
            categoryFolder,
            sizeBytes: stats.size,
            updatedAt: stats.mtime.toISOString(),
            hasExtraFiles: folderHasExtraFiles(dirname(realFile), entry.name),
          });
        } catch {
          // Ignora arquivos inacessíveis durante a listagem.
        }
      }
    };

    walk(realRoot, '', 0);
    skills.sort((a, b) => a.relativePath.localeCompare(b.relativePath));
    return { rootPath: realRoot, skills, truncated };
  }

  #assertNoSlugConflict(
    scope: SkillScope,
    project: ProjectRecord | undefined,
    slug: string,
    targetRelPath: string,
  ): void {
    const existing = this.#scanScope(scope, project).skills;
    const lowerSlug = slug.toLowerCase();
    const lowerPath = targetRelPath.toLowerCase();
    const collision = existing.find(
      (item) =>
        item.relativePath.toLowerCase() === lowerPath ||
        item.slug.toLowerCase() === lowerSlug,
    );
    if (collision) {
      throw new SkillConflictError(
        `Já existe uma skill com nome/caminho "${collision.relativePath}" neste escopo. Escolha outro identificador para evitar sobrescrita.`,
      );
    }
  }

  #buildDocument(
    scope: SkillScope,
    project: ProjectRecord | undefined,
    relativePath: string,
    absolutePath: string,
    content: string,
    stats: Stats,
  ): SkillDocument {
    const { slug, categoryFolder } = parseSkillLocation(relativePath);
    const meta = extractSkillMetadataFromMarkdown(content, slug);
    const categoryLabel = categoryFolder
      ? findCategoryLabelByFolder(categoryFolder)
      : meta.frontmatterCategory
        ? (resolveCategoryFolderAndLabel(meta.frontmatterCategory)?.label ??
          UNCATEGORIZED_SKILL_LABEL)
        : UNCATEGORIZED_SKILL_LABEL;
    return {
      scope,
      ...(project ? { projectId: project.id } : {}),
      relativePath,
      absolutePath,
      slug,
      displayName: meta.displayName,
      description: meta.description,
      categoryLabel,
      categoryFolder,
      sizeBytes: stats.size,
      updatedAt: stats.mtime.toISOString(),
      hasExtraFiles: folderHasExtraFiles(
        dirname(absolutePath),
        basename(absolutePath),
      ),
      content,
    };
  }

  listSkills(scope: SkillScope, project?: ProjectRecord): SkillsLibraryReport {
    const current = this.#scanScope(scope, project);
    const other =
      scope === 'project'
        ? this.#scanScope('global', undefined).skills
        : project
          ? this.#scanScope('project', project).skills
          : [];
    const conflicts = detectSkillConflicts(scope, current.skills, other);
    return {
      scope,
      ...(project ? { projectId: project.id } : {}),
      rootPath: current.rootPath,
      skills: current.skills,
      conflicts,
      ...(current.truncated ? { truncated: true } : {}),
    };
  }

  readSkill(
    scope: SkillScope,
    project: ProjectRecord | undefined,
    relativePath: string,
  ): SkillDocument {
    const cleanRel = validateSkillRelativePath(relativePath);
    if (!cleanRel) {
      throw new SkillStoreError(
        'INVALID_PATH',
        'Caminho relativo de skill inválido.',
      );
    }
    const target = this.#resolveTarget(scope, project);
    const rootStats = assertNoSymlinkIfExists(target.skillsRootPath);
    if (!rootStats?.isDirectory()) {
      throw new SkillStoreError(
        'FILE_NOT_FOUND',
        `Skill "${cleanRel}" não encontrada.`,
      );
    }
    const realRoot = realpathSync.native(target.skillsRootPath);
    const segments = cleanRel.split('/');
    assertNoSymlinksInChain(realRoot, segments);

    const fileAbs = join(realRoot, ...segments);
    const fileStats = assertNoSymlinkIfExists(fileAbs);
    if (!fileStats?.isFile()) {
      throw new SkillStoreError(
        'FILE_NOT_FOUND',
        `Skill "${cleanRel}" não encontrada.`,
      );
    }
    const realFile = realpathSync.native(fileAbs);
    if (!isContainedInside(realRoot, realFile)) {
      throw new SkillStoreError(
        'PATH_OUTSIDE_ROOT',
        'Acesso fora da biblioteca de skills bloqueado.',
      );
    }
    const { content, stats } = readBoundedUtf8File(
      realFile,
      MAX_SKILL_MARKDOWN_BYTES,
    );
    return this.#buildDocument(
      scope,
      project,
      cleanRel,
      realFile,
      content,
      stats,
    );
  }

  #writeNewSkill(
    scope: SkillScope,
    project: ProjectRecord | undefined,
    categoryFolder: string,
    slug: string,
    content: string,
  ): SkillDocument {
    if (Buffer.byteLength(content, 'utf8') > MAX_SKILL_MARKDOWN_BYTES) {
      throw new SkillStoreError(
        'FILE_TOO_LARGE',
        'Conteúdo excede o limite máximo de 512 KB.',
      );
    }
    const relPath = `${categoryFolder}/${slug}/SKILL.md`;
    this.#assertNoSlugConflict(scope, project, slug, relPath);

    const target = this.#resolveTarget(scope, project);
    const realRoot = this.#ensureRoot(target);
    const realDir = ensureDirectoryChainSafe(realRoot, [categoryFolder, slug]);
    if (!isContainedOrEqual(realRoot, realDir)) {
      throw new SkillStoreError(
        'PATH_OUTSIDE_ROOT',
        'Escrita fora da biblioteca de skills bloqueada.',
      );
    }
    const fileAbs = join(realDir, 'SKILL.md');
    assertNoSymlinkIfExists(fileAbs);

    let fd: number;
    try {
      fd = openNoFollow(
        fileAbs,
        fsConstants.O_WRONLY | fsConstants.O_CREAT | fsConstants.O_EXCL,
      );
    } catch (error) {
      if (isNodeError(error) && error.code === 'EEXIST') {
        throw new SkillConflictError(
          `A skill "${relPath}" já existe no destino.`,
        );
      }
      throw error;
    }

    let stats: Stats;
    try {
      writeFileSync(fd, content, 'utf8');
      stats = fstatSync(fd);
    } finally {
      closeSync(fd);
    }
    const realFile = realpathSync.native(fileAbs);
    if (!isContainedInside(realRoot, realFile)) {
      throw new SkillStoreError(
        'PATH_OUTSIDE_ROOT',
        'Arquivo gravado fora da biblioteca de skills.',
      );
    }
    return this.#buildDocument(
      scope,
      project,
      relPath,
      realFile,
      content,
      stats,
    );
  }

  createSkill(
    scope: SkillScope,
    project: ProjectRecord | undefined,
    input: {
      readonly name: string;
      readonly category: string;
      readonly description?: string;
    },
  ): SkillDocument {
    const slug = slugifySkillSegment(input.name);
    if (!slug) {
      throw new SkillStoreError(
        'INVALID_NAME',
        'Informe um nome válido para a skill.',
      );
    }
    const resolvedCat = resolveCategoryFolderAndLabel(input.category);
    if (!resolvedCat) {
      throw new SkillStoreError(
        'INVALID_CATEGORY',
        'Informe uma categoria válida para a skill.',
      );
    }
    const content = buildInitialSkillMarkdown({
      name: input.name,
      categoryLabel: resolvedCat.label,
      description: input.description,
    });
    return this.#writeNewSkill(
      scope,
      project,
      resolvedCat.folderSlug,
      slug,
      content,
    );
  }

  writeSkill(
    scope: SkillScope,
    project: ProjectRecord | undefined,
    relativePath: string,
    content: string,
  ): SkillDocument {
    const cleanRel = validateSkillRelativePath(relativePath);
    if (!cleanRel) {
      throw new SkillStoreError(
        'INVALID_PATH',
        'Caminho relativo de skill inválido.',
      );
    }
    if (Buffer.byteLength(content, 'utf8') > MAX_SKILL_MARKDOWN_BYTES) {
      throw new SkillStoreError(
        'FILE_TOO_LARGE',
        'Conteúdo excede o limite máximo de 512 KB.',
      );
    }
    const target = this.#resolveTarget(scope, project);
    const rootStats = assertNoSymlinkIfExists(target.skillsRootPath);
    if (!rootStats?.isDirectory()) {
      throw new SkillStoreError(
        'FILE_NOT_FOUND',
        `Skill "${cleanRel}" não encontrada.`,
      );
    }
    const realRoot = realpathSync.native(target.skillsRootPath);
    const segments = cleanRel.split('/');
    assertNoSymlinksInChain(realRoot, segments);

    const fileAbs = join(realRoot, ...segments);
    const existing = assertNoSymlinkIfExists(fileAbs);
    if (!existing?.isFile()) {
      throw new SkillStoreError(
        'FILE_NOT_FOUND',
        `Skill "${cleanRel}" não encontrada para atualização.`,
      );
    }
    const realFile = realpathSync.native(fileAbs);
    if (!isContainedInside(realRoot, realFile)) {
      throw new SkillStoreError(
        'PATH_OUTSIDE_ROOT',
        'Escrita fora da biblioteca de skills bloqueada.',
      );
    }

    const tmpPath = join(
      dirname(realFile),
      `.${basename(realFile)}.tmp.${randomBytes(6).toString('hex')}`,
    );
    const fd = openNoFollow(
      tmpPath,
      fsConstants.O_WRONLY | fsConstants.O_CREAT | fsConstants.O_EXCL,
    );
    let stats: Stats;
    try {
      writeFileSync(fd, content, 'utf8');
      fsyncSync(fd);
      stats = fstatSync(fd);
    } catch (error) {
      closeSync(fd);
      try {
        unlinkSync(tmpPath);
      } catch {
        // Ignora falha ao remover temporário.
      }
      throw error;
    }
    closeSync(fd);
    try {
      renameSync(tmpPath, realFile);
    } catch (error) {
      try {
        unlinkSync(tmpPath);
      } catch {
        // Ignora falha ao remover temporário.
      }
      throw error;
    }
    return this.#buildDocument(
      scope,
      project,
      cleanRel,
      realFile,
      content,
      stats,
    );
  }

  duplicateSkill(
    scope: SkillScope,
    project: ProjectRecord | undefined,
    relativePath: string,
    targetSlugRaw: string,
  ): SkillDocument {
    const source = this.readSkill(scope, project, relativePath);
    const targetSlug = slugifySkillSegment(targetSlugRaw);
    if (!targetSlug) {
      throw new SkillStoreError(
        'INVALID_NAME',
        'Informe um slug válido para duplicar a skill.',
      );
    }
    const categoryFolder = source.categoryFolder ?? DEFAULT_IMPORT_CATEGORY;
    return this.#writeNewSkill(
      scope,
      project,
      categoryFolder,
      targetSlug,
      source.content,
    );
  }

  deleteSkill(
    scope: SkillScope,
    project: ProjectRecord | undefined,
    relativePath: string,
  ): void {
    const cleanRel = validateSkillRelativePath(relativePath);
    if (!cleanRel) {
      throw new SkillStoreError(
        'INVALID_PATH',
        'Caminho relativo de skill inválido.',
      );
    }
    const target = this.#resolveTarget(scope, project);
    const rootStats = assertNoSymlinkIfExists(target.skillsRootPath);
    if (!rootStats?.isDirectory()) {
      throw new SkillStoreError(
        'FILE_NOT_FOUND',
        `Skill "${cleanRel}" não encontrada.`,
      );
    }
    const realRoot = realpathSync.native(target.skillsRootPath);
    const segments = cleanRel.split('/');
    assertNoSymlinksInChain(realRoot, segments);

    const fileAbs = join(realRoot, ...segments);
    const fileStats = assertNoSymlinkIfExists(fileAbs);
    if (!fileStats?.isFile()) {
      throw new SkillStoreError(
        'FILE_NOT_FOUND',
        `Skill "${cleanRel}" não encontrada.`,
      );
    }
    const realFile = realpathSync.native(fileAbs);
    if (!isContainedInside(realRoot, realFile)) {
      throw new SkillStoreError(
        'PATH_OUTSIDE_ROOT',
        'Exclusão fora da biblioteca de skills bloqueada.',
      );
    }
    unlinkSync(realFile);
    pruneEmptyParentDirs(realRoot, dirname(realFile), segments.length - 1);
  }

  transferSkill(params: {
    readonly sourceScope: SkillScope;
    readonly targetScope: SkillScope;
    readonly project: ProjectRecord;
    readonly relativePath: string;
    readonly mode: SkillTransferMode;
    readonly targetCategory?: string;
    readonly targetSlug?: string;
  }): SkillTransferResult {
    if (params.sourceScope === params.targetScope) {
      throw new SkillStoreError(
        'SAME_SCOPE',
        'Selecione um escopo de destino diferente da origem.',
      );
    }
    const source = this.readSkill(
      params.sourceScope,
      params.sourceScope === 'project' ? params.project : undefined,
      params.relativePath,
    );

    if (params.mode === 'move' && source.hasExtraFiles) {
      throw new SkillStoreError(
        'NON_EMPTY_SKILL_DIR',
        'A pasta da skill contém arquivos auxiliares além de SKILL.md; use Copiar para evitar perda silenciosa de arquivos.',
      );
    }

    const categoryFolder = params.targetCategory
      ? (resolveCategoryFolderAndLabel(params.targetCategory)?.folderSlug ??
        null)
      : (source.categoryFolder ?? DEFAULT_IMPORT_CATEGORY);
    if (!categoryFolder) {
      throw new SkillStoreError(
        'INVALID_CATEGORY',
        'Categoria de destino inválida.',
      );
    }
    const targetSlug = params.targetSlug
      ? slugifySkillSegment(params.targetSlug)
      : slugifySkillSegment(source.slug);
    if (!targetSlug) {
      throw new SkillStoreError(
        'INVALID_NAME',
        'Identificador (slug) de destino inválido.',
      );
    }

    const targetProject =
      params.targetScope === 'project' ? params.project : undefined;
    const created = this.#writeNewSkill(
      params.targetScope,
      targetProject,
      categoryFolder,
      targetSlug,
      source.content,
    );

    if (params.mode === 'move') {
      this.deleteSkill(
        params.sourceScope,
        params.sourceScope === 'project' ? params.project : undefined,
        source.relativePath,
      );
    }

    return {
      mode: params.mode,
      sourceScope: params.sourceScope,
      targetScope: params.targetScope,
      sourceRelativePath: source.relativePath,
      document: created,
    };
  }

  importSkillFromPath(
    sourceAbsPath: string,
    scope: SkillScope,
    project: ProjectRecord | undefined,
    options: {
      readonly category?: string;
      readonly targetSlug?: string;
    } = {},
  ): SkillDocument {
    const resolvedSource = resolve(sourceAbsPath);
    if (!resolvedSource.toLowerCase().endsWith('.md')) {
      throw new SkillStoreError(
        'INVALID_PATH',
        'Apenas arquivos Markdown (.md) podem ser importados.',
      );
    }
    const stats = assertNoSymlinkIfExists(resolvedSource);
    if (!stats?.isFile()) {
      throw new SkillStoreError(
        'FILE_NOT_FOUND',
        'Arquivo selecionado para importação não encontrado.',
      );
    }
    const { content } = readBoundedUtf8File(
      realpathSync.native(resolvedSource),
      MAX_SKILL_MARKDOWN_BYTES,
    );

    const fileBase = basename(resolvedSource).replace(/\.md$/i, '');
    const fallbackSlugSource =
      fileBase.toLowerCase() === 'skill'
        ? basename(dirname(resolvedSource))
        : fileBase;
    const meta = extractSkillMetadataFromMarkdown(content, fallbackSlugSource);

    const slug = slugifySkillSegment(
      options.targetSlug?.trim() || meta.displayName || fallbackSlugSource,
    );
    if (!slug) {
      throw new SkillStoreError(
        'INVALID_NAME',
        'Não foi possível derivar um identificador válido para a skill importada.',
      );
    }
    const catSource =
      options.category?.trim() ||
      meta.frontmatterCategory ||
      DEFAULT_IMPORT_CATEGORY;
    const categoryFolder =
      resolveCategoryFolderAndLabel(catSource)?.folderSlug ??
      DEFAULT_IMPORT_CATEGORY;

    return this.#writeNewSkill(scope, project, categoryFolder, slug, content);
  }

  exportSkillToPath(
    scope: SkillScope,
    project: ProjectRecord | undefined,
    relativePath: string,
    destAbsPath: string,
  ): string {
    const source = this.readSkill(scope, project, relativePath);
    const resolvedDest = resolve(destAbsPath);
    if (containsGitSegment(resolvedDest)) {
      throw new SkillStoreError(
        'INVALID_PATH',
        'Não é permitido exportar diretamente para dentro de .git.',
      );
    }
    if (!resolvedDest.toLowerCase().endsWith('.md')) {
      throw new SkillStoreError(
        'INVALID_PATH',
        'O arquivo de destino deve ter extensão .md.',
      );
    }
    const parentDir = dirname(resolvedDest);
    const parentStats = assertNoSymlinkIfExists(parentDir);
    if (!parentStats?.isDirectory()) {
      throw new SkillStoreError(
        'PATH_NOT_DIRECTORY',
        'Diretório de destino para exportação inválido.',
      );
    }
    const realParent = realpathSync.native(parentDir);
    if (containsGitSegment(realParent)) {
      throw new SkillStoreError(
        'INVALID_PATH',
        'Não é permitido exportar diretamente para dentro de .git.',
      );
    }
    const targetFile = join(realParent, basename(resolvedDest));
    const existing = assertNoSymlinkIfExists(targetFile);
    if (existing && !existing.isFile()) {
      throw new SkillStoreError(
        'NOT_A_FILE',
        'O destino selecionado não é um arquivo regular.',
      );
    }
    const tmpPath = join(
      realParent,
      `.${basename(resolvedDest)}.tmp.${randomBytes(6).toString('hex')}`,
    );
    const fd = openNoFollow(
      tmpPath,
      fsConstants.O_WRONLY | fsConstants.O_CREAT | fsConstants.O_EXCL,
    );
    try {
      writeFileSync(fd, source.content, 'utf8');
      fsyncSync(fd);
    } catch (error) {
      closeSync(fd);
      try {
        unlinkSync(tmpPath);
      } catch {
        // Ignora falha ao remover temporário.
      }
      throw error;
    }
    closeSync(fd);
    try {
      renameSync(tmpPath, targetFile);
    } catch (error) {
      try {
        unlinkSync(tmpPath);
      } catch {
        // Ignora falha ao remover temporário.
      }
      throw error;
    }
    return realpathSync.native(targetFile);
  }
}
