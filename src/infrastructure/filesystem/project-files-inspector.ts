import { execFile } from 'node:child_process';
import {
  closeSync,
  constants as fsConstants,
  fstatSync,
  lstatSync,
  openSync,
  readdirSync,
  readSync,
  realpathSync,
} from 'node:fs';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { promisify } from 'node:util';
import type { ProjectRecord } from '../../core/domain/project';
import {
  type ComputeUnifiedTextDiffResult,
  computeUnifiedTextDiff,
  type ProjectFileDiff,
  type ProjectFileDiffReason,
  type ProjectFileTree,
  type ProjectTreeEntry,
  parseUnifiedGitDiff,
} from '../../core/domain/project-files';

const DEFAULT_MAX_TREE_DEPTH = 6;
const DEFAULT_MAX_TREE_ENTRIES = 1_500;
const DEFAULT_MAX_DIFF_BYTES = 256 * 1024;
const BINARY_SNIFF_BYTES = 8_192;
const GIT_TIMEOUT_MS = 5_000;
const MAX_REL_PATH_LENGTH = 1_024;
const GIT_BLOB_BUFFER_HEADROOM = 8_192;
const GIT_DIFF_BUFFER_HEADROOM = 65_536;

const IGNORED_DIRS = new Set([
  '.git',
  'node_modules',
  'out',
  'dist',
  'coverage',
]);
const IGNORED_SUFFIXES = ['.sqlite', '.sqlite-wal', '.sqlite-shm'];

function isIgnoredName(name: string): boolean {
  if (IGNORED_DIRS.has(name)) {
    return true;
  }
  const lower = name.toLowerCase();
  return IGNORED_SUFFIXES.some((suffix) => lower.endsWith(suffix));
}

function resolveRealProjectRoot(rootPath: string): string {
  const abs = resolve(rootPath);
  const stats = lstatSync(abs);
  if (stats.isSymbolicLink() || !stats.isDirectory()) {
    throw new Error('Raiz do projeto inválida ou link simbólico bloqueado.');
  }
  return realpathSync.native(abs);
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

function unavailableDiff(
  relativePath: string,
  reason: ProjectFileDiffReason,
  message: string,
): ProjectFileDiff {
  return {
    relativePath,
    status: 'unavailable',
    reason,
    message,
    addedLines: 0,
    removedLines: 0,
    hunks: [],
  };
}

function validateRelativePath(raw: string): string | null {
  if (
    raw.length === 0 ||
    raw.length > MAX_REL_PATH_LENGTH ||
    raw.includes('\0') ||
    raw.includes('\r') ||
    raw.includes('\n') ||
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
  for (const segment of segments) {
    if (segment.length === 0 || segment === '.' || segment === '..') {
      return null;
    }
  }
  return posix;
}

function hasNullByte(buffer: Buffer): boolean {
  const len = Math.min(buffer.length, BINARY_SNIFF_BYTES);
  for (let i = 0; i < len; i += 1) {
    if (buffer[i] === 0) {
      return true;
    }
  }
  return false;
}

export interface InspectProjectFileTreeOptions {
  readonly maxDepth?: number;
  readonly maxEntries?: number;
}

export function inspectProjectFileTree(
  project: ProjectRecord,
  options: InspectProjectFileTreeOptions = {},
): ProjectFileTree {
  const maxDepth = Math.max(
    0,
    Math.trunc(options.maxDepth ?? DEFAULT_MAX_TREE_DEPTH),
  );
  const maxEntries = Math.max(
    1,
    Math.trunc(options.maxEntries ?? DEFAULT_MAX_TREE_ENTRIES),
  );
  const realRoot = resolveRealProjectRoot(project.rootPath);

  let totalFiles = 0;
  let totalDirectories = 0;
  let entriesTruncated = false;
  let depthTruncated = false;

  const walk = (
    dirAbs: string,
    relPrefix: string,
    depth: number,
  ): ProjectTreeEntry[] => {
    if (depth > maxDepth || entriesTruncated) {
      return [];
    }
    let names: string[];
    try {
      names = readdirSync(dirAbs);
    } catch {
      return [];
    }

    const dirs: Array<{ name: string; abs: string; rel: string }> = [];
    const files: Array<{ name: string; rel: string; size: number }> = [];

    for (const name of names) {
      if (isIgnoredName(name)) {
        continue;
      }
      const abs = join(dirAbs, name);
      let stats: ReturnType<typeof lstatSync>;
      try {
        stats = lstatSync(abs);
      } catch {
        continue;
      }
      if (stats.isSymbolicLink()) {
        continue;
      }
      const rel = relPrefix.length > 0 ? `${relPrefix}/${name}` : name;
      if (stats.isDirectory()) {
        dirs.push({ name, abs, rel });
      } else if (stats.isFile()) {
        files.push({ name, rel, size: stats.size });
      }
    }

    dirs.sort((a, b) => a.name.localeCompare(b.name));
    files.sort((a, b) => a.name.localeCompare(b.name));

    const result: ProjectTreeEntry[] = [];

    for (const dir of dirs) {
      if (totalFiles + totalDirectories >= maxEntries) {
        entriesTruncated = true;
        break;
      }
      totalDirectories += 1;
      let children: ProjectTreeEntry[] = [];
      if (depth < maxDepth) {
        children = walk(dir.abs, dir.rel, depth + 1);
      } else {
        try {
          if (readdirSync(dir.abs).some((child) => !isIgnoredName(child))) {
            depthTruncated = true;
          }
        } catch {
          // Ignora erro ao inspecionar diretório além de maxDepth.
        }
      }
      result.push({
        name: dir.name,
        relativePath: dir.rel,
        kind: 'directory',
        children,
      });
    }

    for (const file of files) {
      if (totalFiles + totalDirectories >= maxEntries) {
        entriesTruncated = true;
        break;
      }
      totalFiles += 1;
      result.push({
        name: file.name,
        relativePath: file.rel,
        kind: 'file',
        sizeBytes: file.size,
      });
    }

    return result;
  };

  const entries = walk(realRoot, '', 0);
  return {
    projectId: project.id,
    rootPath: project.rootPath,
    entries,
    totalFiles,
    totalDirectories,
    truncated: entriesTruncated || depthTruncated,
  };
}

function binaryDiff(relativePath: string): ProjectFileDiff {
  return {
    relativePath,
    status: 'binary',
    reason: 'BINARY_FILE',
    message: 'Arquivo binário.',
    addedLines: 0,
    removedLines: 0,
    hunks: [],
  };
}

function tooLargeDiff(
  relativePath: string,
  maxBytes: number,
  actualBytes: number,
): ProjectFileDiff {
  return {
    relativePath,
    status: 'too-large',
    reason: 'FILE_TOO_LARGE',
    maxBytes,
    actualBytes,
    message: `Limite de ${Math.round(maxBytes / 1024)} KB excedido.`,
    addedLines: 0,
    removedLines: 0,
    hunks: [],
  };
}

function tooComplexDiff(relativePath: string): ProjectFileDiff {
  return {
    relativePath,
    status: 'too-large',
    reason: 'DIFF_TOO_COMPLEX',
    message: 'Muitas linhas alteradas para visualização.',
    addedLines: 0,
    removedLines: 0,
    hunks: [],
  };
}

function validateGitObjectPath(objectPath: string): boolean {
  if (
    objectPath.length === 0 ||
    objectPath.length > MAX_REL_PATH_LENGTH ||
    objectPath.includes('\0') ||
    objectPath.includes('\r') ||
    objectPath.includes('\n') ||
    objectPath.includes(':') ||
    objectPath.startsWith('/')
  ) {
    return false;
  }
  return !objectPath
    .split('/')
    .some((seg) => seg.length === 0 || seg === '.' || seg === '..');
}

const GIT_HASH_REGEX = /^[0-9a-f]{40,64}$/i;
const GIT_RENAME_STATUS_REGEX = /^R\d+\t([^\t]+)\t([^\t]+)$/;
const GIT_LS_TREE_BLOB_REGEX =
  /^100[0-7]{3} blob ([0-9a-f]{40,64})\s+(\d+)\t(.+)$/;

type ReadGitBlobResult =
  | { readonly kind: 'missing' }
  | { readonly kind: 'too-large'; readonly actualBytes: number }
  | { readonly kind: 'binary' }
  | {
      readonly kind: 'text';
      readonly oid: string;
      readonly text: string;
      readonly sizeBytes: number;
    };

type ReadDiskTextResult =
  | { readonly kind: 'error' }
  | { readonly kind: 'too-large'; readonly actualBytes: number }
  | { readonly kind: 'binary' }
  | {
      readonly kind: 'text';
      readonly text: string;
      readonly sizeBytes: number;
    };

type DiskTargetResolution =
  | {
      readonly ok: true;
      readonly targetAbs: string;
      readonly diskExists: boolean;
      readonly diskSize: number;
      readonly canonicalRelPosix: string;
    }
  | { readonly ok: false; readonly diff: ProjectFileDiff };

const execFileAsync = promisify(execFile);

async function runGitTextRaw(
  cwd: string,
  args: readonly string[],
): Promise<string | null> {
  try {
    const { stdout } = await execFileAsync(
      'git',
      ['--literal-pathspecs', '-c', 'core.quotepath=false', ...args],
      {
        cwd,
        encoding: 'utf8',
        timeout: GIT_TIMEOUT_MS,
        windowsHide: true,
        maxBuffer: 1024 * 1024,
      },
    );
    return stdout;
  } catch {
    return null;
  }
}

async function runGitText(
  cwd: string,
  args: readonly string[],
): Promise<string | null> {
  const raw = await runGitTextRaw(cwd, args);
  return raw === null ? null : raw.trim();
}

async function runGitBuffer(
  cwd: string,
  args: readonly string[],
  maxBuffer: number,
): Promise<Buffer | null> {
  try {
    const { stdout } = await execFileAsync(
      'git',
      ['--literal-pathspecs', '-c', 'core.quotepath=false', ...args],
      {
        cwd,
        encoding: 'buffer',
        maxBuffer,
        timeout: GIT_TIMEOUT_MS,
        windowsHide: true,
      },
    );
    return stdout;
  } catch {
    return null;
  }
}

async function readGitBlob(
  gitRoot: string,
  rev: string,
  objectPath: string,
  maxBytes: number,
): Promise<ReadGitBlobResult> {
  // `ls-tree -l` resolve tipo regular (`100xxx blob`), OID e tamanho em 1 spawn,
  // preservando espaços/tabs no caminho sem depender de stdin.
  const lsTreeRaw = await runGitTextRaw(gitRoot, [
    'ls-tree',
    '-l',
    rev,
    '--',
    objectPath,
  ]);
  if (!lsTreeRaw) {
    return { kind: 'missing' };
  }

  let oid: string | null = null;
  let sizeBytes = 0;
  for (const line of lsTreeRaw.split(/\r?\n/)) {
    if (line.length === 0) {
      continue;
    }
    const match = GIT_LS_TREE_BLOB_REGEX.exec(line);
    if (match && match[3] === objectPath) {
      oid = match[1] ?? null;
      sizeBytes = Number.parseInt(match[2] ?? '0', 10);
      break;
    }
  }
  if (!oid) {
    return { kind: 'missing' };
  }
  if (sizeBytes > maxBytes) {
    return { kind: 'too-large', actualBytes: sizeBytes };
  }

  const buffer = await runGitBuffer(
    gitRoot,
    ['cat-file', 'blob', oid],
    maxBytes + GIT_BLOB_BUFFER_HEADROOM,
  );
  if (!buffer) {
    return { kind: 'missing' };
  }
  if (buffer.length > maxBytes) {
    return { kind: 'too-large', actualBytes: buffer.length };
  }
  if (hasNullByte(buffer)) {
    return { kind: 'binary' };
  }

  return {
    kind: 'text',
    oid,
    text: buffer.toString('utf8'),
    sizeBytes: buffer.length,
  };
}

function readDiskText(
  targetAbs: string,
  diskSize: number,
  maxBytes: number,
  realRoot?: string,
): ReadDiskTextResult {
  if (diskSize > maxBytes) {
    return { kind: 'too-large', actualBytes: diskSize };
  }
  let lstats: ReturnType<typeof lstatSync>;
  try {
    lstats = lstatSync(targetAbs);
    if (lstats.isSymbolicLink() || !lstats.isFile()) {
      return { kind: 'error' };
    }
  } catch {
    return { kind: 'error' };
  }
  const noFollowFlag =
    process.platform !== 'win32' && typeof fsConstants.O_NOFOLLOW === 'number'
      ? fsConstants.O_NOFOLLOW
      : 0;
  let fd: number;
  try {
    fd = openSync(targetAbs, fsConstants.O_RDONLY | noFollowFlag);
  } catch {
    return { kind: 'error' };
  }
  try {
    const stats = fstatSync(fd);
    if (!stats.isFile()) {
      return { kind: 'error' };
    }
    if (
      process.platform !== 'win32' &&
      (stats.ino !== lstats.ino || stats.dev !== lstats.dev)
    ) {
      return { kind: 'error' };
    }
    if (realRoot) {
      const realTarget = realpathSync.native(targetAbs);
      if (!isContainedInside(realRoot, realTarget)) {
        return { kind: 'error' };
      }
    }
    if (stats.size > maxBytes) {
      return { kind: 'too-large', actualBytes: stats.size };
    }
    const readCap = maxBytes + 1;
    const buffer = Buffer.allocUnsafe(readCap);
    let totalRead = 0;
    while (totalRead < readCap) {
      const n = readSync(fd, buffer, totalRead, readCap - totalRead, null);
      if (n <= 0) {
        break;
      }
      totalRead += n;
    }
    if (totalRead > maxBytes) {
      return {
        kind: 'too-large',
        actualBytes: Math.max(stats.size, totalRead),
      };
    }
    const diskBuffer = buffer.subarray(0, totalRead);
    if (hasNullByte(diskBuffer)) {
      return { kind: 'binary' };
    }
    return {
      kind: 'text',
      text: diskBuffer.toString('utf8'),
      sizeBytes: diskBuffer.length,
    };
  } catch {
    return { kind: 'error' };
  } finally {
    closeSync(fd);
  }
}

function readDiskTextOrFailure(
  targetAbs: string,
  diskSize: number,
  maxBytes: number,
  relPosix: string,
  realRoot: string,
):
  | { readonly ok: true; readonly text: string }
  | { readonly ok: false; readonly diff: ProjectFileDiff } {
  const disk = readDiskText(targetAbs, diskSize, maxBytes, realRoot);
  if (disk.kind === 'error') {
    return {
      ok: false,
      diff: unavailableDiff(
        relPosix,
        'INVALID_PATH',
        'Falha ao ler a versão atual do arquivo no disco.',
      ),
    };
  }
  if (disk.kind === 'too-large') {
    return {
      ok: false,
      diff: tooLargeDiff(relPosix, maxBytes, disk.actualBytes),
    };
  }
  if (disk.kind === 'binary') {
    return { ok: false, diff: binaryDiff(relPosix) };
  }
  return { ok: true, text: disk.text };
}

function resolveDiskTarget(
  realRoot: string,
  relPosix: string,
): DiskTargetResolution {
  const segments = relPosix.split('/');
  let current = realRoot;
  for (let i = 0; i < segments.length - 1; i += 1) {
    current = join(current, segments[i] ?? '');
    try {
      const stats = lstatSync(current);
      if (stats.isSymbolicLink() || !stats.isDirectory()) {
        return {
          ok: false,
          diff: unavailableDiff(
            relPosix,
            'SYMLINK_BLOCKED',
            'Operação bloqueada: diretório intermediário é symlink.',
          ),
        };
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        break;
      }
      return {
        ok: false,
        diff: unavailableDiff(
          relPosix,
          'INVALID_PATH',
          'Não foi possível validar o caminho do arquivo.',
        ),
      };
    }
  }

  const targetAbs = resolve(realRoot, ...segments);
  if (!isContainedInside(realRoot, targetAbs)) {
    return {
      ok: false,
      diff: unavailableDiff(
        relPosix,
        'INVALID_PATH',
        'Arquivo fora do diretório raiz do projeto.',
      ),
    };
  }

  let diskExists = false;
  let diskSize = 0;
  let canonicalRelPosix = relPosix;
  try {
    const stats = lstatSync(targetAbs);
    if (stats.isSymbolicLink() || !stats.isFile()) {
      return {
        ok: false,
        diff: unavailableDiff(
          relPosix,
          'SYMLINK_BLOCKED',
          'Operação bloqueada: alvo não é arquivo regular.',
        ),
      };
    }
    const realTarget = realpathSync.native(targetAbs);
    if (!isContainedInside(realRoot, realTarget)) {
      return {
        ok: false,
        diff: unavailableDiff(
          relPosix,
          'SYMLINK_BLOCKED',
          'Operação bloqueada: caminho real escapa da raiz do projeto.',
        ),
      };
    }
    const resolvedRel = relative(realRoot, realTarget).replace(/\\/g, '/');
    if (validateGitObjectPath(resolvedRel)) {
      canonicalRelPosix = resolvedRel;
    }
    diskExists = true;
    diskSize = stats.size;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
      return {
        ok: false,
        diff: unavailableDiff(
          relPosix,
          'INVALID_PATH',
          'Falha ao inspecionar o arquivo no disco.',
        ),
      };
    }
  }

  return {
    ok: true,
    targetAbs,
    diskExists,
    diskSize,
    canonicalRelPosix,
  };
}

async function computeDiffWithGitFallback(
  beforeText: string,
  afterText: string,
  gitRoot: string,
  gitDiffArgs: readonly string[],
  maxBytes: number,
): Promise<ComputeUnifiedTextDiffResult> {
  const direct = computeUnifiedTextDiff(beforeText, afterText);
  if (direct.status !== 'too-large') {
    return direct;
  }

  const patchBuffer = await runGitBuffer(
    gitRoot,
    [
      'diff',
      '--text',
      '--unified=3',
      '--no-color',
      '--no-ext-diff',
      '--no-textconv',
      '--ignore-cr-at-eol',
      ...gitDiffArgs,
    ],
    maxBytes * 3 + GIT_DIFF_BUFFER_HEADROOM,
  );
  if (!patchBuffer) {
    return direct;
  }
  const parsed = parseUnifiedGitDiff(patchBuffer.toString('utf8'));
  return parsed.status === 'available' ? parsed : direct;
}

async function resolveRenamedParentPath(
  gitRoot: string,
  commitHash: string,
  gitObjectPath: string,
): Promise<string | null> {
  const statusRaw = await runGitTextRaw(gitRoot, [
    'log',
    '-n',
    '1',
    '--first-parent',
    '-m',
    '-M',
    '--follow',
    '--format=',
    '--name-status',
    commitHash,
    '--',
    gitObjectPath,
  ]);
  if (!statusRaw) {
    return null;
  }
  for (const line of statusRaw.split(/\r?\n/)) {
    const match = GIT_RENAME_STATUS_REGEX.exec(line);
    if (match && match[2] === gitObjectPath) {
      const candidate = match[1] ?? '';
      if (validateGitObjectPath(candidate)) {
        return candidate;
      }
    }
  }
  return null;
}

async function inspectLatestCommitDiff(
  gitRoot: string,
  relPosix: string,
  gitObjectPath: string,
  maxBytes: number,
  headBlob?: { readonly oid: string; readonly text: string },
): Promise<ProjectFileDiff | null> {
  const logRaw = await runGitText(gitRoot, [
    'log',
    '-n',
    '1',
    '--first-parent',
    '--format=%H%n%P',
    '--',
    gitObjectPath,
  ]);
  if (!logRaw) {
    return null;
  }

  const [commitLine = '', parentsLine = ''] = logRaw.split(/\r?\n/);
  const commitHash = commitLine.trim();
  const firstParentHash = parentsLine.trim().split(/\s+/)[0] ?? '';
  if (
    !GIT_HASH_REGEX.test(commitHash) ||
    !GIT_HASH_REGEX.test(firstParentHash)
  ) {
    // Commit inicial (raiz sem pai): não há versão anterior para comparar.
    return null;
  }

  const shortCommit = commitHash.slice(0, 7);
  const shortParent = firstParentHash.slice(0, 7);

  if (headBlob === undefined) {
    // Arquivo ausente no disco e no HEAD: verifica se foi removido nesse commit.
    const parentBlob = await readGitBlob(
      gitRoot,
      firstParentHash,
      gitObjectPath,
      maxBytes,
    );
    if (parentBlob.kind === 'missing') {
      return null;
    }
    if (parentBlob.kind === 'too-large') {
      return tooLargeDiff(relPosix, maxBytes, parentBlob.actualBytes);
    }
    if (parentBlob.kind === 'binary') {
      return binaryDiff(relPosix);
    }
    const diff = computeUnifiedTextDiff(parentBlob.text, '');
    if (diff.status === 'too-large') {
      return tooComplexDiff(relPosix);
    }
    return {
      relativePath: relPosix,
      status: 'available',
      baseLabel: `Commit ${shortParent}`,
      targetLabel: `Commit ${shortCommit} (removido)`,
      isDeleted: true,
      addedLines: diff.addedLines,
      removedLines: diff.removedLines,
      hunks: diff.hunks,
    };
  }

  let parentObjectPath = gitObjectPath;
  let parentBlob = await readGitBlob(
    gitRoot,
    firstParentHash,
    parentObjectPath,
    maxBytes,
  );
  if (parentBlob.kind === 'missing') {
    const renamedFrom = await resolveRenamedParentPath(
      gitRoot,
      commitHash,
      gitObjectPath,
    );
    if (renamedFrom) {
      parentObjectPath = renamedFrom;
      parentBlob = await readGitBlob(
        gitRoot,
        firstParentHash,
        parentObjectPath,
        maxBytes,
      );
    }
  }

  if (parentBlob.kind === 'too-large') {
    return tooLargeDiff(relPosix, maxBytes, parentBlob.actualBytes);
  }
  if (parentBlob.kind === 'binary') {
    return binaryDiff(relPosix);
  }

  if (parentBlob.kind === 'missing') {
    // Arquivo criado em commit posterior à raiz do repositório.
    const diff = computeUnifiedTextDiff('', headBlob.text);
    if (diff.status === 'unchanged') {
      return null;
    }
    if (diff.status === 'too-large') {
      return tooComplexDiff(relPosix);
    }
    return {
      relativePath: relPosix,
      status: 'available',
      baseLabel: 'Novo arquivo',
      targetLabel: `Commit ${shortCommit}`,
      addedLines: diff.addedLines,
      removedLines: diff.removedLines,
      hunks: diff.hunks,
    };
  }

  const diff = await computeDiffWithGitFallback(
    parentBlob.text,
    headBlob.text,
    gitRoot,
    [parentBlob.oid, headBlob.oid],
    maxBytes,
  );
  if (diff.status === 'unchanged') {
    return null;
  }
  if (diff.status === 'too-large') {
    return tooComplexDiff(relPosix);
  }

  return {
    relativePath: relPosix,
    status: 'available',
    baseLabel:
      parentObjectPath !== gitObjectPath
        ? `Commit ${shortParent} (${parentObjectPath})`
        : `Commit ${shortParent}`,
    targetLabel: `Commit ${shortCommit}`,
    addedLines: diff.addedLines,
    removedLines: diff.removedLines,
    hunks: diff.hunks,
  };
}

export interface InspectProjectFileDiffOptions {
  readonly maxBytes?: number;
}

export async function inspectProjectFileDiff(
  project: ProjectRecord,
  rawRelativePath: string,
  options: InspectProjectFileDiffOptions = {},
): Promise<ProjectFileDiff> {
  const maxBytes = Math.max(
    1,
    Math.trunc(options.maxBytes ?? DEFAULT_MAX_DIFF_BYTES),
  );
  const relPosix = validateRelativePath(rawRelativePath);
  if (!relPosix) {
    return unavailableDiff(
      rawRelativePath,
      'INVALID_PATH',
      'Caminho relativo inválido para inspeção de diff.',
    );
  }

  let realRoot: string;
  try {
    realRoot = resolveRealProjectRoot(project.rootPath);
  } catch {
    return unavailableDiff(
      relPosix,
      'SYMLINK_BLOCKED',
      'Raiz do projeto inválida ou protegida contra symlink.',
    );
  }

  const diskTarget = resolveDiskTarget(realRoot, relPosix);
  if (!diskTarget.ok) {
    return diskTarget.diff;
  }
  const { targetAbs, diskExists, diskSize, canonicalRelPosix } = diskTarget;

  const topLevelRaw = await runGitText(realRoot, [
    'rev-parse',
    '--show-toplevel',
  ]);
  if (!topLevelRaw) {
    return unavailableDiff(
      relPosix,
      'NOT_GIT_REPOSITORY',
      'Repositório Git não detectado.',
    );
  }

  let realTopLevel: string;
  try {
    realTopLevel = realpathSync.native(resolve(topLevelRaw));
  } catch {
    return unavailableDiff(
      relPosix,
      'NOT_GIT_REPOSITORY',
      'Raiz do Git indisponível.',
    );
  }

  const relFromTop = relative(realTopLevel, realRoot).replace(/\\/g, '/');
  if (
    relFromTop === '..' ||
    relFromTop.startsWith('../') ||
    isAbsolute(relFromTop)
  ) {
    return unavailableDiff(
      relPosix,
      'INVALID_PATH',
      'Diretório fora do repositório Git.',
    );
  }

  const gitObjectPath =
    relFromTop.length > 0
      ? `${relFromTop}/${canonicalRelPosix}`
      : canonicalRelPosix;
  if (!validateGitObjectPath(gitObjectPath)) {
    return unavailableDiff(relPosix, 'INVALID_PATH', 'Caminho Git inválido.');
  }

  const headBlob = await readGitBlob(
    realTopLevel,
    'HEAD',
    gitObjectPath,
    maxBytes,
  );
  if (headBlob.kind === 'too-large') {
    return tooLargeDiff(
      relPosix,
      maxBytes,
      Math.max(headBlob.actualBytes, diskSize),
    );
  }
  if (diskExists && diskSize > maxBytes) {
    return tooLargeDiff(
      relPosix,
      maxBytes,
      Math.max(headBlob.kind === 'text' ? headBlob.sizeBytes : 0, diskSize),
    );
  }
  if (headBlob.kind === 'binary') {
    return binaryDiff(relPosix);
  }

  if (headBlob.kind === 'missing') {
    if (!diskExists) {
      const committedDeletion = await inspectLatestCommitDiff(
        realTopLevel,
        relPosix,
        gitObjectPath,
        maxBytes,
      );
      if (committedDeletion) {
        return committedDeletion;
      }
      return unavailableDiff(
        relPosix,
        'NO_PREVIOUS_VERSION',
        'Sem versão anterior no HEAD.',
      );
    }

    const disk = readDiskTextOrFailure(
      targetAbs,
      diskSize,
      maxBytes,
      relPosix,
      realRoot,
    );
    if (!disk.ok) {
      return disk.diff;
    }

    const diff = computeUnifiedTextDiff('', disk.text);
    if (diff.status === 'unchanged') {
      return {
        relativePath: relPosix,
        status: 'unchanged',
        baseLabel: 'Novo arquivo',
        targetLabel: 'Working Tree',
        message: 'Sem alterações.',
        addedLines: 0,
        removedLines: 0,
        hunks: [],
      };
    }
    if (diff.status === 'too-large') {
      return tooComplexDiff(relPosix);
    }
    return {
      relativePath: relPosix,
      status: 'available',
      baseLabel: 'Novo arquivo',
      targetLabel: 'Working Tree',
      addedLines: diff.addedLines,
      removedLines: diff.removedLines,
      hunks: diff.hunks,
    };
  }

  if (!diskExists) {
    const diff = computeUnifiedTextDiff(headBlob.text, '');
    if (diff.status === 'too-large') {
      return tooComplexDiff(relPosix);
    }
    return {
      relativePath: relPosix,
      status: 'available',
      baseLabel: 'HEAD',
      targetLabel: 'Working Tree (removido)',
      isDeleted: true,
      addedLines: diff.addedLines,
      removedLines: diff.removedLines,
      hunks: diff.hunks,
    };
  }

  const disk = readDiskTextOrFailure(
    targetAbs,
    diskSize,
    maxBytes,
    relPosix,
    realRoot,
  );
  if (!disk.ok) {
    return disk.diff;
  }

  const diff = await computeDiffWithGitFallback(
    headBlob.text,
    disk.text,
    realTopLevel,
    ['HEAD', '--', gitObjectPath],
    maxBytes,
  );
  if (diff.status === 'unchanged') {
    const latestCommitDiff = await inspectLatestCommitDiff(
      realTopLevel,
      relPosix,
      gitObjectPath,
      maxBytes,
      { oid: headBlob.oid, text: headBlob.text },
    );
    if (latestCommitDiff) {
      return latestCommitDiff;
    }
    return {
      relativePath: relPosix,
      status: 'unchanged',
      baseLabel: 'HEAD',
      targetLabel: 'Working Tree',
      message: 'Sem alterações.',
      addedLines: 0,
      removedLines: 0,
      hunks: [],
    };
  }
  if (diff.status === 'too-large') {
    return tooComplexDiff(relPosix);
  }

  return {
    relativePath: relPosix,
    status: 'available',
    baseLabel: 'HEAD',
    targetLabel: 'Working Tree',
    addedLines: diff.addedLines,
    removedLines: diff.removedLines,
    hunks: diff.hunks,
  };
}
