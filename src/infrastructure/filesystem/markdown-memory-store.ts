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
import { StringDecoder } from 'node:string_decoder';
import {
  analyzeMemoryConsistency,
  buildGlobalOnboardingPrompt,
  buildProjectOnboardingPrompt,
  type ConsistencyReport,
  GLOBAL_RECOMMENDED_MEMORY_FILES,
  type MemoryDocument,
  type MemoryFileDescriptor,
  type MemoryScope,
  type MemorySlotCheck,
  type MemorySlotKind,
  type MemorySlotSpec,
  type MemoryStatusReport,
  OPTIONAL_PROJECT_MEMORY_FILES,
  type PackageJsonSnapshot,
  PROJECT_MEMORY_DIRECTORIES,
  REQUIRED_PROJECT_MEMORY_FILES,
} from '../../core/domain/context-memory';
import type { ProjectRecord } from '../../core/domain/project';

export const MAX_MARKDOWN_BYTES = 512 * 1024;
const MAX_PACKAGE_JSON_BYTES = 256 * 1024;
const MAX_MEMORY_TREE_FILES = 300;
const MAX_MEMORY_DEPTH = 4;
const MAX_REL_PATH_LENGTH = 512;
const MAX_PROJECT_DOCS_SCAN = 50;
const MAX_SRC_SCAN_DEPTH = 6;
const SAFE_PROJECT_ID_REGEX = /^[a-zA-Z0-9_-]+$/;
const WINDOWS_RESERVED_NAME_REGEX =
  /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i;
const NOFOLLOW_FLAG = fsConstants.O_NOFOLLOW ?? 0;
const WHITESPACE_PROBE_BYTES = 4_096;

function hasAsciiControlChar(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) {
      return true;
    }
  }
  return false;
}

export class MemoryStoreError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'MemoryStoreError';
    this.code = code;
  }
}

export class MemoryFileExistsError extends MemoryStoreError {
  constructor(relativePath: string) {
    super(
      'FILE_ALREADY_EXISTS',
      `O arquivo "${relativePath}" já existe na memória.`,
    );
    this.name = 'MemoryFileExistsError';
  }
}

function isNodeError(error: unknown): error is NodeJS.ErrnoException {
  return error instanceof Error && 'code' in error;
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
      throw new MemoryStoreError(
        'SYMLINK_BLOCKED',
        'Links simbólicos não são permitidos no diretório de memória.',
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

function resolveRealProjectRoot(rootPath: string): string {
  const abs = resolve(rootPath);
  const stats = assertNoSymlinkIfExists(abs);
  if (!stats?.isDirectory()) {
    throw new MemoryStoreError(
      'INVALID_PROJECT_ROOT',
      'Raiz do projeto inválida ou inexistente.',
    );
  }
  return realpathSync.native(abs);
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
      throw new MemoryStoreError(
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

function openNoFollow(filePath: string, flags: number): number {
  try {
    return openSync(filePath, flags | NOFOLLOW_FLAG);
  } catch (error) {
    if (
      isNodeError(error) &&
      (error.code === 'ELOOP' || error.code === 'EMLINK')
    ) {
      throw new MemoryStoreError(
        'SYMLINK_BLOCKED',
        'Links simbólicos não são permitidos no diretório de memória.',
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
      throw new MemoryStoreError(
        'NOT_A_FILE',
        'O caminho informado não corresponde a um arquivo regular.',
      );
    }
    if (stats.size > maxBytes) {
      throw new MemoryStoreError(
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

function probeSlotStatus(filePath: string): {
  readonly status: 'present' | 'empty' | 'too_large';
  readonly stats: Stats;
} {
  const fd = openNoFollow(filePath, fsConstants.O_RDONLY);
  try {
    const stats = fstatSync(fd);
    if (!stats.isFile()) {
      throw new MemoryStoreError(
        'NOT_A_FILE',
        'O caminho informado não corresponde a um arquivo regular.',
      );
    }
    if (stats.size === 0) {
      return { status: 'empty', stats };
    }
    if (stats.size > MAX_MARKDOWN_BYTES) {
      return { status: 'too_large', stats };
    }
    const decoder = new StringDecoder('utf8');
    const chunk = Buffer.allocUnsafe(
      Math.min(stats.size, WHITESPACE_PROBE_BYTES),
    );
    let offset = 0;
    while (offset < stats.size) {
      const toRead = Math.min(chunk.length, stats.size - offset);
      const bytesRead = readSync(fd, chunk, 0, toRead, offset);
      if (bytesRead === 0) {
        break;
      }
      if (decoder.write(chunk.subarray(0, bytesRead)).trim().length > 0) {
        return { status: 'present', stats };
      }
      offset += bytesRead;
    }
    if (decoder.end().trim().length > 0) {
      return { status: 'present', stats };
    }
    return { status: 'empty', stats };
  } finally {
    closeSync(fd);
  }
}

export function validateMarkdownRelativePath(raw: string): string | null {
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
  if (!posix.toLowerCase().endsWith('.md')) {
    return null;
  }
  const segments = posix.split('/');
  if (segments.length > MAX_MEMORY_DEPTH) {
    return null;
  }
  for (const segment of segments) {
    if (
      segment.length === 0 ||
      segment === '.' ||
      segment === '..' ||
      segment.toLowerCase() === '.md' ||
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

function validateSafeRelativePath(raw: string): string | null {
  if (
    raw.length === 0 ||
    raw.length > MAX_REL_PATH_LENGTH ||
    raw.includes('\0') ||
    raw.includes(':') ||
    raw.startsWith('/') ||
    raw.startsWith('\\') ||
    isAbsolute(raw)
  ) {
    return null;
  }
  const posix = raw.replace(/\\/g, '/');
  const segments = posix.split('/');
  for (const segment of segments) {
    if (segment.length === 0 || segment === '.' || segment === '..') {
      return null;
    }
  }
  return posix;
}

function pathExistsSafelyInside(realRoot: string, relPosix: string): boolean {
  const clean = validateSafeRelativePath(relPosix);
  if (!clean) {
    return false;
  }
  try {
    const segments = clean.split('/');
    let current = realRoot;
    for (const segment of segments) {
      current = join(current, segment);
      const stats = lstatSync(current);
      if (stats.isSymbolicLink()) {
        return false;
      }
    }
    const resolved = realpathSync.native(current);
    return isContainedInside(realRoot, resolved);
  } catch {
    return false;
  }
}

function buildSlotKindLookup(
  slots: readonly MemorySlotSpec[],
): ReadonlyMap<string, MemorySlotKind> {
  const map = new Map<string, MemorySlotKind>();
  for (const slot of slots) {
    map.set(slot.relativePath, slot.kind);
  }
  return map;
}

function listMarkdownFiles(
  realRoot: string,
  slotKinds: ReadonlyMap<string, MemorySlotKind>,
): {
  readonly files: readonly MemoryFileDescriptor[];
  readonly entriesTruncated: boolean;
  readonly depthTruncated: boolean;
} {
  const files: MemoryFileDescriptor[] = [];
  let entriesTruncated = false;
  let depthTruncated = false;

  const walk = (dirAbs: string, relPrefix: string, depth: number): void => {
    let entries: Dirent[];
    try {
      entries = readdirSync(dirAbs, { withFileTypes: true });
    } catch {
      return;
    }
    entries.sort((a, b) => a.name.localeCompare(b.name));

    for (const entry of entries) {
      if (entry.isSymbolicLink()) {
        continue;
      }
      const entryAbs = join(dirAbs, entry.name);
      const entryRel = relPrefix ? `${relPrefix}/${entry.name}` : entry.name;

      if (entry.isDirectory()) {
        if (depth + 1 >= MAX_MEMORY_DEPTH) {
          depthTruncated = true;
          continue;
        }
        walk(entryAbs, entryRel, depth + 1);
        continue;
      }

      if (!entry.isFile() || !entry.name.toLowerCase().endsWith('.md')) {
        continue;
      }

      if (files.length >= MAX_MEMORY_TREE_FILES) {
        entriesTruncated = true;
        return;
      }

      try {
        const stats = lstatSync(entryAbs);
        if (stats.isSymbolicLink() || !stats.isFile()) {
          continue;
        }
        const realEntry = realpathSync.native(entryAbs);
        if (!isContainedInside(realRoot, realEntry)) {
          continue;
        }
        files.push({
          relativePath: entryRel,
          name: basename(entryRel),
          sizeBytes: stats.size,
          updatedAt: stats.mtime.toISOString(),
          slotKind: slotKinds.get(entryRel) ?? 'custom',
        });
      } catch {
        // Ignora arquivos inacessíveis ou removidos durante a varredura.
      }
    }
  };

  walk(realRoot, '', 0);
  files.sort((a, b) => a.relativePath.localeCompare(b.relativePath));
  return { files, entriesTruncated, depthTruncated };
}

function detectProjectDocs(realProjectRoot: string): readonly string[] {
  const found: string[] = [];
  if (pathExistsSafelyInside(realProjectRoot, 'README.md')) {
    found.push('README.md');
  }

  const docsRoot = join(realProjectRoot, 'docs');
  let docsStats: Stats | null = null;
  try {
    docsStats = assertNoSymlinkIfExists(docsRoot);
  } catch {
    return found;
  }
  if (!docsStats?.isDirectory()) {
    return found;
  }

  const walk = (dirAbs: string, relPrefix: string, depth: number): void => {
    if (found.length >= MAX_PROJECT_DOCS_SCAN || depth > 4) {
      return;
    }
    let entries: Dirent[];
    try {
      entries = readdirSync(dirAbs, { withFileTypes: true });
    } catch {
      return;
    }
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      if (found.length >= MAX_PROJECT_DOCS_SCAN) {
        return;
      }
      if (entry.isSymbolicLink()) {
        continue;
      }
      const nextRel = `${relPrefix}/${entry.name}`;
      if (entry.isDirectory()) {
        walk(join(dirAbs, entry.name), nextRel, depth + 1);
      } else if (entry.isFile() && entry.name.toLowerCase().endsWith('.md')) {
        found.push(nextRel);
      }
    }
  };

  walk(docsRoot, 'docs', 1);
  return found;
}

function detectHasSourceFiles(realProjectRoot: string): boolean {
  const srcRoot = join(realProjectRoot, 'src');
  let srcStats: Stats | null = null;
  try {
    srcStats = assertNoSymlinkIfExists(srcRoot);
  } catch {
    return false;
  }
  if (!srcStats?.isDirectory()) {
    return false;
  }

  const walk = (dirAbs: string, depth: number): boolean => {
    if (depth > MAX_SRC_SCAN_DEPTH) {
      return false;
    }
    let entries: Dirent[];
    try {
      entries = readdirSync(dirAbs, { withFileTypes: true });
    } catch {
      return false;
    }
    for (const entry of entries) {
      if (entry.isSymbolicLink()) {
        continue;
      }
      if (entry.isFile()) {
        return true;
      }
      if (entry.isDirectory() && walk(join(dirAbs, entry.name), depth + 1)) {
        return true;
      }
    }
    return false;
  };

  return walk(srcRoot, 1);
}

function readPackageJsonSnapshot(
  realProjectRoot: string,
): PackageJsonSnapshot | null {
  const pkgPath = join(realProjectRoot, 'package.json');
  try {
    const stats = assertNoSymlinkIfExists(pkgPath);
    if (!stats?.isFile()) {
      return null;
    }
    const realPkg = realpathSync.native(pkgPath);
    if (!isContainedInside(realProjectRoot, realPkg)) {
      return null;
    }
    const { content } = readBoundedUtf8File(realPkg, MAX_PACKAGE_JSON_BYTES);
    const parsed: unknown = JSON.parse(content);
    if (
      typeof parsed !== 'object' ||
      parsed === null ||
      Array.isArray(parsed)
    ) {
      return null;
    }
    const record = parsed as Record<string, unknown>;
    const toStringRecord = (
      val: unknown,
    ): Readonly<Record<string, string>> | undefined => {
      if (typeof val !== 'object' || val === null || Array.isArray(val)) {
        return undefined;
      }
      const out: Record<string, string> = {};
      for (const [k, v] of Object.entries(val)) {
        if (typeof v === 'string') {
          out[k] = v;
        }
      }
      return out;
    };
    return {
      ...(typeof record.name === 'string' ? { name: record.name } : {}),
      ...(toStringRecord(record.scripts)
        ? { scripts: toStringRecord(record.scripts) }
        : {}),
      ...(toStringRecord(record.dependencies)
        ? { dependencies: toStringRecord(record.dependencies) }
        : {}),
      ...(toStringRecord(record.devDependencies)
        ? { devDependencies: toStringRecord(record.devDependencies) }
        : {}),
      ...(toStringRecord(record.peerDependencies)
        ? { peerDependencies: toStringRecord(record.peerDependencies) }
        : {}),
    };
  } catch {
    return null;
  }
}

interface ResolvedMemoryTarget {
  readonly baseAbs: string;
  readonly segmentsFromBase: readonly string[];
  readonly memoryRootPath: string;
  readonly realProjectRoot?: string;
}

export class MarkdownMemoryStore {
  readonly #dataDir: string;

  constructor(dataDir: string) {
    this.#dataDir = resolve(dataDir);
  }

  #resolveTarget(
    scope: MemoryScope,
    project?: ProjectRecord,
  ): ResolvedMemoryTarget {
    if (scope === 'global') {
      const dataStats = assertNoSymlinkIfExists(this.#dataDir);
      if (dataStats && !dataStats.isDirectory()) {
        throw new MemoryStoreError(
          'INVALID_DATA_DIR',
          'Diretório de dados não é uma pasta válida.',
        );
      }
      const baseAbs = dataStats
        ? realpathSync.native(this.#dataDir)
        : this.#dataDir;
      const segments = ['memory', 'global'] as const;
      if (dataStats) {
        assertNoSymlinksInChain(baseAbs, segments);
      }
      return {
        baseAbs,
        segmentsFromBase: segments,
        memoryRootPath: join(baseAbs, ...segments),
      };
    }

    if (!project) {
      throw new MemoryStoreError(
        'PROJECT_REQUIRED',
        'Informe um projeto para operar na memória de projeto.',
      );
    }

    const realProjectRoot = resolveRealProjectRoot(project.rootPath);
    if (project.memoryLocation === 'project') {
      const segments = ['.agent-control'] as const;
      assertNoSymlinksInChain(realProjectRoot, segments);
      return {
        baseAbs: realProjectRoot,
        segmentsFromBase: segments,
        memoryRootPath: join(realProjectRoot, '.agent-control'),
        realProjectRoot,
      };
    }

    if (!SAFE_PROJECT_ID_REGEX.test(project.id)) {
      throw new MemoryStoreError(
        'INVALID_PROJECT_ID',
        'Identificador de projeto inválido para armazenamento central.',
      );
    }
    const dataStats = assertNoSymlinkIfExists(this.#dataDir);
    if (dataStats && !dataStats.isDirectory()) {
      throw new MemoryStoreError(
        'INVALID_DATA_DIR',
        'Diretório de dados não é uma pasta válida.',
      );
    }
    const baseAbs = dataStats
      ? realpathSync.native(this.#dataDir)
      : this.#dataDir;
    const segments = ['memory', 'projects', project.id] as const;
    if (dataStats) {
      assertNoSymlinksInChain(baseAbs, segments);
    }
    return {
      baseAbs,
      segmentsFromBase: segments,
      memoryRootPath: join(baseAbs, ...segments),
      realProjectRoot,
    };
  }

  #ensureMemoryRoot(target: ResolvedMemoryTarget): string {
    const baseStats = assertNoSymlinkIfExists(target.baseAbs);
    if (!baseStats) {
      mkdirSync(target.baseAbs, { recursive: true });
    } else if (!baseStats.isDirectory()) {
      throw new MemoryStoreError(
        'INVALID_BASE_DIR',
        'Diretório base de memória inválido.',
      );
    }
    const realBase = realpathSync.native(target.baseAbs);
    return ensureDirectoryChainSafe(realBase, target.segmentsFromBase);
  }

  getStatus(scope: MemoryScope, project?: ProjectRecord): MemoryStatusReport {
    const target = this.#resolveTarget(scope, project);
    const rootStats = assertNoSymlinkIfExists(target.memoryRootPath);
    const realRoot = rootStats?.isDirectory()
      ? realpathSync.native(target.memoryRootPath)
      : null;

    const specs: readonly MemorySlotSpec[] =
      scope === 'project'
        ? [...REQUIRED_PROJECT_MEMORY_FILES, ...OPTIONAL_PROJECT_MEMORY_FILES]
        : GLOBAL_RECOMMENDED_MEMORY_FILES;
    const slotKinds = buildSlotKindLookup(specs);

    let directoriesExist = false;
    if (realRoot) {
      if (scope === 'project') {
        directoriesExist = PROJECT_MEMORY_DIRECTORIES.every((sub) => {
          const checkPath = sub ? join(realRoot, sub) : realRoot;
          try {
            const st = assertNoSymlinkIfExists(checkPath);
            return Boolean(st?.isDirectory());
          } catch {
            return false;
          }
        });
      } else {
        directoriesExist = true;
      }
    }

    const slots: MemorySlotCheck[] = specs.map((spec) => {
      if (!realRoot) {
        return { ...spec, status: 'missing' };
      }
      const segments = spec.relativePath.split('/');
      try {
        assertNoSymlinksInChain(realRoot, segments);
        const fileAbs = join(realRoot, ...segments);
        const st = assertNoSymlinkIfExists(fileAbs);
        if (!st?.isFile()) {
          return { ...spec, status: 'missing' };
        }
        const realFile = realpathSync.native(fileAbs);
        if (!isContainedInside(realRoot, realFile)) {
          return { ...spec, status: 'missing' };
        }
        const { status: slotStatus, stats } = probeSlotStatus(realFile);
        return {
          ...spec,
          status: slotStatus,
          sizeBytes: stats.size,
          updatedAt: stats.mtime.toISOString(),
        };
      } catch {
        return { ...spec, status: 'missing' };
      }
    });

    const listing = realRoot ? listMarkdownFiles(realRoot, slotKinds) : null;
    const files = listing?.files ?? [];
    const truncated = Boolean(
      listing && (listing.entriesTruncated || listing.depthTruncated),
    );

    const requiredTotal =
      scope === 'project' ? REQUIRED_PROJECT_MEMORY_FILES.length : 0;
    const requiredPresent = slots.filter(
      (s) => s.kind === 'required' && s.status === 'present',
    ).length;
    const onboardingCompleted =
      scope === 'project'
        ? requiredPresent === requiredTotal
        : files.length > 0;

    const existingPresentPaths = slots
      .filter((s) => s.status === 'present')
      .map((s) => s.relativePath);
    const onboardingPrompt =
      scope === 'project' && project && target.realProjectRoot
        ? buildProjectOnboardingPrompt({
            projectName: project.name,
            projectRootPath: target.realProjectRoot,
            memoryRootPath: realRoot ?? target.memoryRootPath,
            memoryLocation: project.memoryLocation,
            existingProjectDocs: detectProjectDocs(target.realProjectRoot),
            existingMemoryFiles: existingPresentPaths,
          })
        : buildGlobalOnboardingPrompt({
            globalMemoryRootPath: realRoot ?? target.memoryRootPath,
            existingFiles: files.map((f) => f.relativePath),
          });

    return {
      scope,
      ...(project
        ? { projectId: project.id, memoryLocation: project.memoryLocation }
        : {}),
      memoryRootPath: realRoot ?? target.memoryRootPath,
      directoriesExist,
      onboardingCompleted,
      requiredTotal,
      requiredPresent,
      slots,
      files,
      ...(truncated ? { truncated: true } : {}),
      onboardingPrompt,
    };
  }

  initializeStructure(
    scope: MemoryScope,
    project?: ProjectRecord,
  ): MemoryStatusReport {
    const target = this.#resolveTarget(scope, project);
    const realRoot = this.#ensureMemoryRoot(target);
    if (scope === 'project') {
      for (const sub of PROJECT_MEMORY_DIRECTORIES) {
        if (sub.length > 0) {
          ensureDirectoryChainSafe(realRoot, sub.split('/'));
        }
      }
    }
    return this.getStatus(scope, project);
  }

  readDocument(
    scope: MemoryScope,
    project: ProjectRecord | undefined,
    relativePath: string,
  ): MemoryDocument {
    const cleanRel = validateMarkdownRelativePath(relativePath);
    if (!cleanRel) {
      throw new MemoryStoreError(
        'INVALID_PATH',
        'Caminho relativo de arquivo Markdown inválido.',
      );
    }
    const target = this.#resolveTarget(scope, project);
    const rootStats = assertNoSymlinkIfExists(target.memoryRootPath);
    if (!rootStats?.isDirectory()) {
      throw new MemoryStoreError(
        'MEMORY_NOT_INITIALIZED',
        'Diretório de memória ainda não existe.',
      );
    }
    const realRoot = realpathSync.native(target.memoryRootPath);
    const segments = cleanRel.split('/');
    assertNoSymlinksInChain(realRoot, segments);

    const fileAbs = join(realRoot, ...segments);
    const fileStats = assertNoSymlinkIfExists(fileAbs);
    if (!fileStats?.isFile()) {
      throw new MemoryStoreError(
        'FILE_NOT_FOUND',
        `Arquivo "${cleanRel}" não encontrado na memória.`,
      );
    }
    const realFile = realpathSync.native(fileAbs);
    if (!isContainedInside(realRoot, realFile)) {
      throw new MemoryStoreError(
        'PATH_OUTSIDE_ROOT',
        'Acesso fora do diretório de memória bloqueado.',
      );
    }
    const { content, stats } = readBoundedUtf8File(
      realFile,
      MAX_MARKDOWN_BYTES,
    );
    return {
      scope,
      ...(project ? { projectId: project.id } : {}),
      relativePath: cleanRel,
      absolutePath: realFile,
      content,
      sizeBytes: stats.size,
      updatedAt: stats.mtime.toISOString(),
    };
  }

  writeDocument(
    scope: MemoryScope,
    project: ProjectRecord | undefined,
    relativePath: string,
    content: string,
    createOnly = false,
  ): MemoryDocument {
    const cleanRel = validateMarkdownRelativePath(relativePath);
    if (!cleanRel) {
      throw new MemoryStoreError(
        'INVALID_PATH',
        'Caminho relativo de arquivo Markdown inválido.',
      );
    }
    const byteLength = Buffer.byteLength(content, 'utf8');
    if (byteLength > MAX_MARKDOWN_BYTES) {
      throw new MemoryStoreError(
        'FILE_TOO_LARGE',
        `Conteúdo excede o limite máximo de ${Math.floor(MAX_MARKDOWN_BYTES / 1024)} KB.`,
      );
    }

    const target = this.#resolveTarget(scope, project);
    const realRoot = this.#ensureMemoryRoot(target);
    const segments = cleanRel.split('/');
    const parentSegments = segments.slice(0, -1);
    const fileName = segments[segments.length - 1];
    if (!fileName) {
      throw new MemoryStoreError('INVALID_PATH', 'Nome de arquivo inválido.');
    }

    assertNoSymlinksInChain(realRoot, parentSegments);
    const realParent =
      parentSegments.length > 0
        ? ensureDirectoryChainSafe(realRoot, parentSegments)
        : realRoot;

    if (!isContainedOrEqual(realRoot, realParent)) {
      throw new MemoryStoreError(
        'PATH_OUTSIDE_ROOT',
        'Escrita fora do diretório de memória bloqueada.',
      );
    }

    const fileAbs = join(realParent, fileName);
    const existingStats = assertNoSymlinkIfExists(fileAbs);
    if (existingStats && !existingStats.isFile()) {
      throw new MemoryStoreError(
        'NOT_A_FILE',
        'O destino informado não é um arquivo regular.',
      );
    }

    let stats: Stats;
    if (createOnly) {
      let fd: number;
      try {
        fd = openNoFollow(
          fileAbs,
          fsConstants.O_WRONLY | fsConstants.O_CREAT | fsConstants.O_EXCL,
        );
      } catch (error) {
        if (isNodeError(error) && error.code === 'EEXIST') {
          throw new MemoryFileExistsError(cleanRel);
        }
        throw error;
      }
      try {
        writeFileSync(fd, content, 'utf8');
        fsyncSync(fd);
        stats = fstatSync(fd);
      } finally {
        closeSync(fd);
      }
    } else {
      const tmpPath = join(
        realParent,
        `.${basename(fileAbs)}.tmp.${randomBytes(6).toString('hex')}`,
      );
      const fd = openNoFollow(
        tmpPath,
        fsConstants.O_WRONLY | fsConstants.O_CREAT | fsConstants.O_EXCL,
      );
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
        renameSync(tmpPath, fileAbs);
      } catch (error) {
        try {
          unlinkSync(tmpPath);
        } catch {
          // Ignora falha ao remover temporário.
        }
        throw error;
      }
    }

    const realFile = realpathSync.native(fileAbs);
    if (!isContainedInside(realRoot, realFile)) {
      throw new MemoryStoreError(
        'PATH_OUTSIDE_ROOT',
        'Arquivo gravado fora do diretório de memória.',
      );
    }
    if (dirname(realFile) !== realParent) {
      throw new MemoryStoreError(
        'PATH_MISMATCH',
        'Inconsistência no caminho de gravação.',
      );
    }

    return {
      scope,
      ...(project ? { projectId: project.id } : {}),
      relativePath: cleanRel,
      absolutePath: realFile,
      content,
      sizeBytes: stats.size,
      updatedAt: stats.mtime.toISOString(),
    };
  }

  validateProjectConsistency(project: ProjectRecord): ConsistencyReport {
    const status = this.getStatus('project', project);
    const realProjectRoot = resolveRealProjectRoot(project.rootPath);
    const rootStats = assertNoSymlinkIfExists(status.memoryRootPath);
    const realMemoryRoot = rootStats?.isDirectory()
      ? realpathSync.native(status.memoryRootPath)
      : null;

    const documents: {
      readonly relativePath: string;
      readonly content: string;
    }[] = [];
    if (realMemoryRoot) {
      for (const file of status.files) {
        if (file.sizeBytes > MAX_MARKDOWN_BYTES) {
          continue;
        }
        try {
          const doc = this.readDocument('project', project, file.relativePath);
          documents.push({
            relativePath: doc.relativePath,
            content: doc.content,
          });
        } catch {
          // Ignora arquivos ilegíveis durante diagnóstico somente leitura.
        }
      }
    }

    const requiredMissingOrEmpty = status.slots
      .filter(
        (
          s,
        ): s is MemorySlotCheck & {
          readonly status: 'missing' | 'empty' | 'too_large';
        } =>
          s.kind === 'required' &&
          (s.status === 'missing' ||
            s.status === 'empty' ||
            s.status === 'too_large'),
      )
      .map((s) => ({ relativePath: s.relativePath, status: s.status }));

    return analyzeMemoryConsistency({
      projectId: project.id,
      projectName: project.name,
      memoryRootPath: status.memoryRootPath,
      documents,
      requiredMissingOrEmpty,
      packageJson: readPackageJsonSnapshot(realProjectRoot),
      hasSourceFiles: detectHasSourceFiles(realProjectRoot),
      projectPathExists: (relPosix) =>
        pathExistsSafelyInside(realProjectRoot, relPosix),
      memoryPathExists: (relPosix) =>
        realMemoryRoot
          ? pathExistsSafelyInside(realMemoryRoot, relPosix)
          : false,
      memoryIsInsideProject: project.memoryLocation === 'project',
      checkedAt: new Date().toISOString(),
    });
  }
}
