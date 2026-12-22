import {
  closeSync,
  constants as fsConstants,
  fstatSync,
  lstatSync,
  openSync,
  readSync,
} from 'node:fs';
import type { IngestionCursor } from '../../../core/ports/persistence-port';
import { sha256Hex } from '../../../infrastructure/filesystem';

export const CHUNK_SIZE_BYTES = 64 * 1024;
export const MAX_BATCH_BYTES = 4 * 1024 * 1024;
const HEADER_BYTES = 512;
const NEWLINE_BYTE = 0x0a;

export function openSafeTranscriptFd(
  transcriptPath: string,
  platform: string = process.platform,
): {
  readonly fd: number;
  readonly stats: ReturnType<typeof fstatSync>;
} | null {
  let lstats: ReturnType<typeof lstatSync>;
  try {
    lstats = lstatSync(transcriptPath);
    if (lstats.isSymbolicLink() || !lstats.isFile()) {
      return null;
    }
  } catch {
    return null;
  }
  const noFollowFlag =
    platform !== 'win32' && typeof fsConstants.O_NOFOLLOW === 'number'
      ? fsConstants.O_NOFOLLOW
      : 0;
  let fd: number;
  try {
    fd = openSync(transcriptPath, fsConstants.O_RDONLY | noFollowFlag);
  } catch {
    return null;
  }
  try {
    const stats = fstatSync(fd);
    if (!stats.isFile()) {
      closeSync(fd);
      return null;
    }
    if (
      platform !== 'win32' &&
      (stats.ino !== lstats.ino || stats.dev !== lstats.dev)
    ) {
      closeSync(fd);
      return null;
    }
    return { fd, stats };
  } catch {
    closeSync(fd);
    return null;
  }
}

function readPrefixFromFd(fd: number, length: number): string | undefined {
  if (length <= 0) {
    return undefined;
  }
  const buf = Buffer.allocUnsafe(length);
  let offset = 0;
  while (offset < length) {
    const read = readSync(fd, buf, offset, length - offset, offset);
    if (read <= 0) {
      break;
    }
    offset += read;
  }
  return offset > 0 ? sha256Hex(buf.subarray(0, offset)) : undefined;
}

export function readRangeFromFd(
  fd: number,
  start: number,
  end: number,
): Buffer {
  if (end <= start) {
    return Buffer.alloc(0);
  }
  const chunks: Buffer[] = [];
  let pos = start;
  while (pos < end) {
    const toRead = Math.min(CHUNK_SIZE_BYTES, end - pos);
    const buf = Buffer.allocUnsafe(toRead);
    const read = readSync(fd, buf, 0, toRead, pos);
    if (read <= 0) {
      break;
    }
    chunks.push(buf.subarray(0, read));
    pos += read;
  }
  return Buffer.concat(chunks);
}

export interface ReadIncrementalLinesResult {
  readonly lines: readonly {
    readonly lineNumber: number;
    readonly text: string;
  }[];
  readonly nextCursor: IngestionCursor;
  readonly resetDetected: boolean;
  readonly changed: boolean;
  readonly oversizedLinesSkipped: number;
  readonly hasMoreBytes: boolean;
}

function findNextNewlineOffset(
  fd: number,
  start: number,
  fileSize: number,
): number | null {
  let pos = start;
  while (pos < fileSize) {
    const toRead = Math.min(CHUNK_SIZE_BYTES, fileSize - pos);
    const buf = Buffer.allocUnsafe(toRead);
    const read = readSync(fd, buf, 0, toRead, pos);
    if (read <= 0) {
      return null;
    }
    const idx = buf.subarray(0, read).indexOf(NEWLINE_BYTE);
    if (idx >= 0) {
      return pos + idx + 1;
    }
    pos += read;
  }
  return null;
}

export function readIncrementalLines(
  filePath: string,
  sourceKey: string,
  projectId: string,
  existingCursor: IngestionCursor | null,
  nowIso: string,
  platform: string = process.platform,
): ReadIncrementalLinesResult | null {
  let fileSize = 0;
  let fingerprint: string | undefined;
  let rawChunk: Buffer;
  let byteOffset = existingCursor?.byteOffset ?? 0;
  let lineNumber = existingCursor?.lineNumber ?? 0;
  let resetDetected = false;
  let lastNl = -1;
  let bytesConsumed = 0;
  let oversizedLinesSkipped = 0;
  let skippedOversizedChunk = false;

  const opened = openSafeTranscriptFd(filePath, platform);
  if (!opened) {
    return null;
  }
  const { fd, stats } = opened;
  try {
    fileSize = Number(stats.size);
    if (existingCursor) {
      const truncated =
        fileSize < existingCursor.byteOffset ||
        fileSize < existingCursor.fileSize;
      const prevLen = Math.min(existingCursor.fileSize, HEADER_BYTES);
      const currPrefix =
        prevLen > 0 && fileSize >= prevLen
          ? readPrefixFromFd(fd, prevLen)
          : undefined;
      const rotated =
        existingCursor.headerFingerprint !== undefined &&
        currPrefix !== undefined &&
        existingCursor.headerFingerprint !== currPrefix;
      if (truncated || rotated) {
        resetDetected = true;
        byteOffset = 0;
        lineNumber = 0;
      }
    }
    fingerprint =
      fileSize > 0
        ? readPrefixFromFd(fd, Math.min(fileSize, HEADER_BYTES))
        : undefined;
    const batchEnd = Math.min(fileSize, byteOffset + MAX_BATCH_BYTES);
    rawChunk = readRangeFromFd(fd, byteOffset, batchEnd);
    lastNl = rawChunk.lastIndexOf(NEWLINE_BYTE);
    if (lastNl >= 0) {
      bytesConsumed = lastNl + 1;
    } else if (rawChunk.length === MAX_BATCH_BYTES && batchEnd < fileSize) {
      // Registro único excede 4 MB: avança em streaming até o próximo '\n' para não travar o cursor.
      const nextLineEnd = findNextNewlineOffset(fd, batchEnd, fileSize);
      if (nextLineEnd !== null) {
        bytesConsumed = nextLineEnd - byteOffset;
        lineNumber += 1;
        oversizedLinesSkipped = 1;
        skippedOversizedChunk = true;
      }
    }
  } finally {
    closeSync(fd);
  }

  const nextByteOffset = byteOffset + bytesConsumed;
  const hasMoreBytes = nextByteOffset < fileSize;

  if (
    bytesConsumed === 0 &&
    !resetDetected &&
    existingCursor &&
    existingCursor.byteOffset === byteOffset &&
    existingCursor.fileSize === fileSize
  ) {
    return {
      lines: [],
      nextCursor: existingCursor,
      resetDetected: false,
      changed: false,
      oversizedLinesSkipped: 0,
      hasMoreBytes,
    };
  }

  const lines: Array<{ lineNumber: number; text: string }> = [];
  if (bytesConsumed > 0 && !skippedOversizedChunk) {
    const complete = rawChunk.subarray(0, bytesConsumed);
    const parts = complete.toString('utf8').split('\n');
    parts.pop();
    for (const part of parts) {
      lineNumber += 1;
      const text = part.endsWith('\r') ? part.slice(0, -1) : part;
      if (text.trim().length > 0) {
        lines.push({ lineNumber, text });
      }
    }
  }

  const nextCursor: IngestionCursor = {
    sourceKey,
    projectId,
    sourcePath: filePath,
    byteOffset: nextByteOffset,
    lineNumber,
    fileSize,
    ...(fingerprint !== undefined ? { headerFingerprint: fingerprint } : {}),
    updatedAt: nowIso,
  };

  return {
    lines,
    nextCursor,
    resetDetected,
    changed: true,
    oversizedLinesSkipped,
    hasMoreBytes,
  };
}
