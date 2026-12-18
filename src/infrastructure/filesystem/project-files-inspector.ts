import { execFileSync } from 'node:child_process';
import { lstatSync, readdirSync, readFileSync, realpathSync } from 'node:fs';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import type { ProjectRecord } from '../../core/domain/project';
import {
  computeUnifiedTextDiff,
  type ProjectFileDiff,
  type ProjectFileDiffReason,
  type ProjectFileTree,
  type ProjectTreeEntry,
} from '../../core/domain/project-files';

const DEFAULT_MAX_TREE_DEPTH = 6;
const DEFAULT_MAX_TREE_ENTRIES = 1_500;
const DEFAULT_MAX_DIFF_BYTES = 256 * 1024;
const BINARY_SNIFF_BYTES = 8_192;
const GIT_TIMEOUT_MS = 5_000;
const MAX_REL_PATH_LENGTH = 1_024;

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
  let truncated = false;

  const walk = (
    dirAbs: string,
    relPrefix: string,
    depth: number,
  ): ProjectTreeEntry[] => {
    if (depth > maxDepth || truncated) {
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
        truncated = true;
        break;
      }
      totalDirectories += 1;
      let children: ProjectTreeEntry[] = [];
      if (depth < maxDepth) {
        children = walk(dir.abs, dir.rel, depth + 1);
      } else {
        try {
          if (readdirSync(dir.abs).some((child) => !isIgnoredName(child))) {
            truncated = true;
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
        truncated = true;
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
    truncated,
  };
}

function runGitText(cwd: string, args: readonly string[]): string | null {
  try {
    return execFileSync('git', ['-c', 'core.quotepath=false', ...args], {
      cwd,
      encoding: 'utf8',
      timeout: GIT_TIMEOUT_MS,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch {
    return null;
  }
}

function runGitBuffer(
  cwd: string,
  args: readonly string[],
  maxBuffer: number,
): Buffer | null {
  try {
    return execFileSync('git', ['-c', 'core.quotepath=false', ...args], {
      cwd,
      encoding: 'buffer',
      maxBuffer,
      timeout: GIT_TIMEOUT_MS,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'ignore'],
    });
  } catch {
    return null;
  }
}

export interface InspectProjectFileDiffOptions {
  readonly maxBytes?: number;
}

export function inspectProjectFileDiff(
  project: ProjectRecord,
  rawRelativePath: string,
  options: InspectProjectFileDiffOptions = {},
): ProjectFileDiff {
  const maxBytes = Math.max(
    1,
    Math.trunc(options.maxBytes ?? DEFAULT_MAX_DIFF_BYTES),
  );
  const relPosix = validateRelativePath(rawRelativePath);
  if (!relPosix) {
    return {
      relativePath: rawRelativePath,
      status: 'unavailable',
      reason: 'INVALID_PATH',
      message: 'Caminho relativo inválido para inspeção de diff.',
      addedLines: 0,
      removedLines: 0,
      hunks: [],
    };
  }

  let realRoot: string;
  try {
    realRoot = resolveRealProjectRoot(project.rootPath);
  } catch {
    return {
      relativePath: relPosix,
      status: 'unavailable',
      reason: 'SYMLINK_BLOCKED',
      message: 'Raiz do projeto inválida ou protegida contra symlink.',
      addedLines: 0,
      removedLines: 0,
      hunks: [],
    };
  }

  const segments = relPosix.split('/');
  let current = realRoot;
  for (let i = 0; i < segments.length - 1; i += 1) {
    current = join(current, segments[i] ?? '');
    try {
      const stats = lstatSync(current);
      if (stats.isSymbolicLink() || !stats.isDirectory()) {
        return {
          relativePath: relPosix,
          status: 'unavailable',
          reason: 'SYMLINK_BLOCKED',
          message: 'Operação bloqueada: diretório intermediário é symlink.',
          addedLines: 0,
          removedLines: 0,
          hunks: [],
        };
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        break;
      }
      return {
        relativePath: relPosix,
        status: 'unavailable',
        reason: 'INVALID_PATH',
        message: 'Não foi possível validar o caminho do arquivo.',
        addedLines: 0,
        removedLines: 0,
        hunks: [],
      };
    }
  }

  const targetAbs = resolve(realRoot, ...segments);
  if (!isContainedInside(realRoot, targetAbs)) {
    return {
      relativePath: relPosix,
      status: 'unavailable',
      reason: 'INVALID_PATH',
      message: 'Arquivo fora do diretório raiz do projeto.',
      addedLines: 0,
      removedLines: 0,
      hunks: [],
    };
  }

  let diskExists = false;
  let diskSize = 0;
  try {
    const stats = lstatSync(targetAbs);
    if (stats.isSymbolicLink() || !stats.isFile()) {
      return {
        relativePath: relPosix,
        status: 'unavailable',
        reason: 'SYMLINK_BLOCKED',
        message: 'Operação bloqueada: alvo não é arquivo regular.',
        addedLines: 0,
        removedLines: 0,
        hunks: [],
      };
    }
    const realTarget = realpathSync.native(targetAbs);
    if (!isContainedInside(realRoot, realTarget)) {
      return {
        relativePath: relPosix,
        status: 'unavailable',
        reason: 'SYMLINK_BLOCKED',
        message: 'Operação bloqueada: caminho real escapa da raiz do projeto.',
        addedLines: 0,
        removedLines: 0,
        hunks: [],
      };
    }
    diskExists = true;
    diskSize = stats.size;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
      return {
        relativePath: relPosix,
        status: 'unavailable',
        reason: 'INVALID_PATH',
        message: 'Falha ao inspecionar o arquivo no disco.',
        addedLines: 0,
        removedLines: 0,
        hunks: [],
      };
    }
  }

  const topLevelRaw = runGitText(realRoot, ['rev-parse', '--show-toplevel']);
  if (!topLevelRaw) {
    return {
      relativePath: relPosix,
      status: 'unavailable',
      reason: 'NOT_GIT_REPOSITORY',
      message:
        'Diff indisponível: o projeto não possui repositório Git para fornecer versão anterior confiável.',
      addedLines: 0,
      removedLines: 0,
      hunks: [],
    };
  }

  let realTopLevel: string;
  try {
    realTopLevel = realpathSync.native(resolve(topLevelRaw));
  } catch {
    return {
      relativePath: relPosix,
      status: 'unavailable',
      reason: 'NOT_GIT_REPOSITORY',
      message: 'Diff indisponível: não foi possível resolver a raiz do Git.',
      addedLines: 0,
      removedLines: 0,
      hunks: [],
    };
  }

  const relFromTop = relative(realTopLevel, realRoot).replace(/\\/g, '/');
  if (relFromTop === '..' || relFromTop.startsWith('../')) {
    return {
      relativePath: relPosix,
      status: 'unavailable',
      reason: 'INVALID_PATH',
      message:
        'Diff indisponível: diretório do projeto fora do repositório Git.',
      addedLines: 0,
      removedLines: 0,
      hunks: [],
    };
  }

  const gitObjectPath =
    relFromTop.length > 0 ? `${relFromTop}/${relPosix}` : relPosix;
  if (
    gitObjectPath.startsWith('/') ||
    gitObjectPath
      .split('/')
      .some((seg) => seg.length === 0 || seg === '.' || seg === '..')
  ) {
    return unavailableDiff(relPosix, 'INVALID_PATH', 'Caminho Git inválido.');
  }

  const headType = runGitText(realRoot, [
    'cat-file',
    '-t',
    `HEAD:${gitObjectPath}`,
  ]);
  if (headType !== 'blob') {
    return unavailableDiff(
      relPosix,
      'NO_PREVIOUS_VERSION',
      'Diff indisponível: arquivo não possui versão anterior registrada no HEAD.',
    );
  }

  const headSizeRaw = runGitText(realRoot, [
    'cat-file',
    '-s',
    `HEAD:${gitObjectPath}`,
  ]);
  if (headSizeRaw === null || !/^\d+$/.test(headSizeRaw)) {
    return unavailableDiff(
      relPosix,
      'NO_PREVIOUS_VERSION',
      'Diff indisponível: arquivo não possui versão anterior registrada no HEAD.',
    );
  }

  const headSize = Number.parseInt(headSizeRaw, 10);
  if (headSize > maxBytes || (diskExists && diskSize > maxBytes)) {
    return {
      relativePath: relPosix,
      status: 'too-large',
      reason: 'FILE_TOO_LARGE',
      maxBytes,
      actualBytes: Math.max(headSize, diskSize),
      message: `Diff indisponível: arquivo excede o limite de ${Math.round(maxBytes / 1024)} KB para inspeção segura.`,
      addedLines: 0,
      removedLines: 0,
      hunks: [],
    };
  }

  const headBuffer = runGitBuffer(
    realRoot,
    ['show', `HEAD:${gitObjectPath}`],
    maxBytes + 8_192,
  );
  if (!headBuffer) {
    return {
      relativePath: relPosix,
      status: 'unavailable',
      reason: 'NO_PREVIOUS_VERSION',
      message: 'Diff indisponível: falha ao ler a versão base no HEAD.',
      addedLines: 0,
      removedLines: 0,
      hunks: [],
    };
  }

  if (hasNullByte(headBuffer)) {
    return {
      relativePath: relPosix,
      status: 'binary',
      reason: 'BINARY_FILE',
      message: 'Diff textual indisponível: arquivo binário detectado.',
      addedLines: 0,
      removedLines: 0,
      hunks: [],
    };
  }

  const headText = headBuffer.toString('utf8');
  if (!diskExists) {
    const diff = computeUnifiedTextDiff(headText, '');
    if (diff.status === 'too-large') {
      return {
        relativePath: relPosix,
        status: 'too-large',
        reason: 'DIFF_TOO_COMPLEX',
        message:
          'Diff indisponível: volume de linhas alteradas excede o limite seguro de visualização.',
        addedLines: 0,
        removedLines: 0,
        hunks: [],
      };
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

  let diskBuffer: Buffer;
  try {
    diskBuffer = readFileSync(targetAbs);
  } catch {
    return {
      relativePath: relPosix,
      status: 'unavailable',
      reason: 'INVALID_PATH',
      message: 'Falha ao ler a versão atual do arquivo no disco.',
      addedLines: 0,
      removedLines: 0,
      hunks: [],
    };
  }

  if (diskBuffer.length > maxBytes) {
    return {
      relativePath: relPosix,
      status: 'too-large',
      reason: 'FILE_TOO_LARGE',
      maxBytes,
      actualBytes: diskBuffer.length,
      message: `Diff indisponível: arquivo excede o limite de ${Math.round(maxBytes / 1024)} KB para inspeção segura.`,
      addedLines: 0,
      removedLines: 0,
      hunks: [],
    };
  }

  if (hasNullByte(diskBuffer)) {
    return {
      relativePath: relPosix,
      status: 'binary',
      reason: 'BINARY_FILE',
      message: 'Diff textual indisponível: arquivo binário detectado.',
      addedLines: 0,
      removedLines: 0,
      hunks: [],
    };
  }

  const diff = computeUnifiedTextDiff(headText, diskBuffer.toString('utf8'));
  if (diff.status === 'unchanged') {
    return {
      relativePath: relPosix,
      status: 'unchanged',
      baseLabel: 'HEAD',
      targetLabel: 'Working Tree',
      message: 'Sem diferenças pendentes em relação ao HEAD atual.',
      addedLines: 0,
      removedLines: 0,
      hunks: [],
    };
  }
  if (diff.status === 'too-large') {
    return {
      relativePath: relPosix,
      status: 'too-large',
      reason: 'DIFF_TOO_COMPLEX',
      message:
        'Diff indisponível: volume de linhas alteradas excede o limite seguro de visualização.',
      addedLines: 0,
      removedLines: 0,
      hunks: [],
    };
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
