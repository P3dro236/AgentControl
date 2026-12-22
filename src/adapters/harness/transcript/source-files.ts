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
}

export interface TranscriptSource {
  readonly sessionId: string;
  readonly transcriptPath: string;
  readonly mtimeMs: number;
  readonly fileSize: number;
  readonly parent?: TranscriptParentLink;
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

const MAX_METADATA_BYTES = 64 * 1024;

export function readSmallJsonObject(
  filePath: string,
  platform: string = process.platform,
): Record<string, unknown> | undefined {
  const opened = openSafeTranscriptFd(filePath, platform);
  if (!opened) {
    return undefined;
  }
  try {
    const size = Number(opened.stats.size);
    if (size > MAX_METADATA_BYTES) {
      return undefined;
    }
    const parsed: unknown = JSON.parse(
      readRangeFromFd(opened.fd, 0, size).toString('utf8'),
    );
    return isPlainObject(parsed) ? parsed : undefined;
  } catch {
    return undefined;
  } finally {
    closeSync(opened.fd);
  }
}
