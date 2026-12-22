import { closeSync, lstatSync, readdirSync, realpathSync } from 'node:fs';
import { posix, win32 } from 'node:path';
import { openSafeTranscriptFd, readRangeFromFd } from './jsonl-reader';
import { isPlainObject } from './shaping';

const MAX_HEAD_BYTES = 1024 * 1024;
const NEWLINE_BYTE = 0x0a;

/** Vínculo explícito de um transcript de subagente com a sessão que o criou. */
export interface TranscriptParentLink {
  readonly parentSessionId: string;
  readonly role: string;
  readonly typeName?: string;
  readonly occurredAt?: string;
  /** Chamada de ferramenta que criou o subagente. */
  readonly invocationId?: string;
  /** Os metadados do subagente ainda não existiam; `role` pode mudar em instantes. */
  readonly provisional?: boolean;
}

export interface TranscriptSource {
  readonly sessionId: string;
  readonly transcriptPath: string;
  readonly mtimeMs: number;
  readonly fileSize: number;
  readonly parent?: TranscriptParentLink;
  /** Pasta de trabalho da sessão, usada para escolher entre projetos aninhados. */
  readonly cwd?: string;
  /** O harness declarou que o agente terminou ou foi interrompido. */
  readonly ended?: 'finished' | 'stopped';
  /** Arquivo zstd: imutável e lido de uma só vez. */
  readonly compressed?: boolean;
}

export interface RegularFileInfo {
  readonly mtimeMs: number;
  readonly fileSize: number;
}

export function isRealDirectory(targetPath: string): boolean {
  try {
    const stats = lstatSync(targetPath);
    return !stats.isSymbolicLink() && stats.isDirectory();
  } catch {
    return false;
  }
}

export function statRegularFile(targetPath: string): RegularFileInfo | null {
  try {
    const stats = lstatSync(targetPath);
    return stats.isSymbolicLink() || !stats.isFile()
      ? null
      : { mtimeMs: stats.mtimeMs, fileSize: stats.size };
  } catch {
    return null;
  }
}

export function listDirectory(targetPath: string): readonly string[] {
  if (!isRealDirectory(targetPath)) {
    return [];
  }
  try {
    return readdirSync(targetPath);
  } catch {
    return [];
  }
}

/**
 * Lista a pasta principal do harness. Ausente significa sem registros; sem permissão de
 * leitura é uma falha que precisa aparecer na interface.
 */
export function listHarnessDirectory(targetPath: string): readonly string[] {
  return isRealDirectory(targetPath) ? readdirSync(targetPath) : [];
}

/**
 * Lê os primeiros registros completos de um JSONL (até 1 MB), sem seguir symlinks.
 * Interrompe assim que `accept` devolver um valor.
 */
export function findInTranscriptHead<T>(
  transcriptPath: string,
  accept: (record: Record<string, unknown>) => T | undefined,
  platform: string = process.platform,
): T | undefined {
  const opened = openSafeTranscriptFd(transcriptPath, platform);
  if (!opened) {
    return undefined;
  }
  let head: Buffer;
  try {
    head = readRangeFromFd(
      opened.fd,
      0,
      Math.min(Number(opened.stats.size), MAX_HEAD_BYTES),
    );
  } catch {
    return undefined;
  } finally {
    closeSync(opened.fd);
  }

  let start = 0;
  while (start < head.length) {
    const end = head.indexOf(NEWLINE_BYTE, start);
    if (end < 0) {
      return undefined;
    }
    try {
      const parsed: unknown = JSON.parse(head.toString('utf8', start, end));
      if (isPlainObject(parsed)) {
        const found = accept(parsed);
        if (found !== undefined) {
          return found;
        }
      }
    } catch {
      // Linha malformada no cabeçalho: segue para o próximo registro.
    }
    start = end + 1;
  }
  return undefined;
}

function normalizePath(value: string, platform: string): string {
  if (platform !== 'win32') {
    return posix.resolve(value);
  }
  return win32
    .resolve(value.replace(/^\\\\\?\\/, ''))
    .replace(/\\/g, '/')
    .toLowerCase();
}

/** Caminho registrado do projeto e, quando diferente, seu caminho real (symlinks resolvidos). */
export function projectRootCandidates(rootPath: string): readonly string[] {
  try {
    const real = realpathSync(rootPath);
    return real === rootPath ? [rootPath] : [rootPath, real];
  } catch {
    return [rootPath];
  }
}

export function isPathWithinRoots(
  candidate: string,
  roots: readonly string[],
  platform: string = process.platform,
): boolean {
  if (candidate.trim().length === 0) {
    return false;
  }
  const target = normalizePath(candidate, platform);
  return roots.some((root) => {
    const base = normalizePath(root, platform).replace(/\/+$/, '');
    return (
      base.length > 0 && (target === base || target.startsWith(`${base}/`))
    );
  });
}

/** Tamanho da raiz mais específica que contém `candidate`; `-1` quando nenhuma contém. */
export function matchedRootLength(
  candidate: string,
  roots: readonly string[],
  platform: string = process.platform,
): number {
  return Math.max(
    -1,
    ...roots
      .filter((root) => isPathWithinRoots(candidate, [root], platform))
      .map((root) => normalizePath(root, platform).length),
  );
}

const WORKTREE_GITDIR_REGEX = /^gitdir:\s*(.+?)[\\/]\.git[\\/]worktrees[\\/]/;
const MAX_WORKTREE_PARENT_LEVELS = 8;

/** Pasta principal do repositório quando `cwd` está em um worktree do Git. */
export function resolveMainWorktree(
  cwd: string,
  platform: string = process.platform,
): string | undefined {
  const { dirname, join } = platform === 'win32' ? win32 : posix;
  let current = cwd;
  for (let level = 0; level < MAX_WORKTREE_PARENT_LEVELS; level += 1) {
    const gitPath = join(current, '.git');
    if (isRealDirectory(gitPath)) {
      return undefined;
    }
    const content = readSmallText(gitPath, platform);
    if (content !== undefined) {
      return WORKTREE_GITDIR_REGEX.exec(content)?.[1];
    }
    const parent = dirname(current);
    if (parent === current) {
      return undefined;
    }
    current = parent;
  }
  return undefined;
}

const MAX_METADATA_BYTES = 64 * 1024;

function readSmallText(filePath: string, platform: string): string | undefined {
  const opened = openSafeTranscriptFd(filePath, platform);
  if (!opened) {
    return undefined;
  }
  try {
    const size = Number(opened.stats.size);
    return size > MAX_METADATA_BYTES
      ? undefined
      : readRangeFromFd(opened.fd, 0, size).toString('utf8');
  } catch {
    return undefined;
  } finally {
    closeSync(opened.fd);
  }
}

export function readSmallJsonObject(
  filePath: string,
  platform: string = process.platform,
): Record<string, unknown> | undefined {
  try {
    const parsed: unknown = JSON.parse(readSmallText(filePath, platform) ?? '');
    return isPlainObject(parsed) ? parsed : undefined;
  } catch {
    return undefined;
  }
}
