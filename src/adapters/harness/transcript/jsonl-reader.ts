import {
  closeSync,
  constants as fsConstants,
  fstatSync,
  lstatSync,
  openSync,
  readSync,
} from 'node:fs';
import { constants as zlibConstants, zstdDecompressSync } from 'node:zlib';
import type { IngestionCursor } from '../../../core/ports/persistence-port';
import { sha256Hex } from '../../../infrastructure/filesystem';

export const CHUNK_SIZE_BYTES = 64 * 1024;
export const MAX_BATCH_BYTES = 4 * 1024 * 1024;
const MAX_DECOMPRESSED_BYTES = 256 * 1024 * 1024;
const COMPRESSED_HEAD_BYTES = 256 * 1024;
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

/** Primeira linha de um transcript compactado, sem descompactar o resto; `null` se não puder ser lida. */
export function readCompressedFirstLine(
  filePath: string,
  platform: string = process.platform,
): string | null {
  const opened = openSafeTranscriptFd(filePath, platform);
  if (!opened) {
    return null;
  }
  try {
    const size = Math.min(Number(opened.stats.size), COMPRESSED_HEAD_BYTES);
    const head = zstdDecompressSync(readRangeFromFd(opened.fd, 0, size), {
      finishFlush: zlibConstants.ZSTD_e_flush,
      maxOutputLength: MAX_DECOMPRESSED_BYTES,
    });
    const lineEnd = head.indexOf(NEWLINE_BYTE);
    return lineEnd < 0 ? null : head.toString('utf8', 0, lineEnd);
  } catch {
    return null;
  } finally {
    closeSync(opened.fd);
  }
}

/** Lê por inteiro um transcript compactado com zstd; `null` se não puder ser lido. */
export function readCompressedLines(
  filePath: string,
  platform: string = process.platform,
): readonly string[] | null {
  const opened = openSafeTranscriptFd(filePath, platform);
  if (!opened) {
    return null;
  }
  try {
    const raw = readRangeFromFd(opened.fd, 0, Number(opened.stats.size));
    return zstdDecompressSync(raw, { maxOutputLength: MAX_DECOMPRESSED_BYTES })
      .toString('utf8')
      .split('\n');
  } catch {
    return null;
  } finally {
    closeSync(opened.fd);
  }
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

export interface ReadLimits {
  readonly batchBytes: number;
  /** Registros maiores que isto são pulados. */
  readonly maxLineBytes: number;
}

const DEFAULT_READ_LIMITS: ReadLimits = {
  batchBytes: MAX_BATCH_BYTES,
  maxLineBytes: MAX_BATCH_BYTES,
};

/** `null` quando o arquivo não pôde ser lido agora (ausente, bloqueado por outro programa…). */
export function readIncrementalLines(
  filePath: string,
  sourceKey: string,
  projectId: string,
  existingCursor: IngestionCursor | null,
  nowIso: string,
  platform: string = process.platform,
  limits: ReadLimits = DEFAULT_READ_LIMITS,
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
    const batchEnd = Math.min(fileSize, byteOffset + limits.batchBytes);
    rawChunk = readRangeFromFd(fd, byteOffset, batchEnd);
    lastNl = rawChunk.lastIndexOf(NEWLINE_BYTE);
    if (lastNl >= 0) {
      bytesConsumed = lastNl + 1;
    } else if (rawChunk.length === limits.batchBytes && batchEnd < fileSize) {
      // Registro maior que o lote: avança em streaming até o próximo '\n' para não travar o cursor.
      const nextLineEnd = findNextNewlineOffset(fd, batchEnd, fileSize);
      if (nextLineEnd !== null) {
        bytesConsumed = nextLineEnd - byteOffset;
        if (bytesConsumed <= limits.maxLineBytes) {
          rawChunk = readRangeFromFd(fd, byteOffset, nextLineEnd);
        } else {
          lineNumber += 1;
          oversizedLinesSkipped = 1;
          skippedOversizedChunk = true;
        }
      }
    }
  } catch {
    // Outro programa pode bloquear um trecho do arquivo; o cursor não anda e a leitura se repete.
    return null;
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
