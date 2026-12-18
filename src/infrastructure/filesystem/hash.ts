import { createHash } from 'node:crypto';
import { closeSync, fstatSync, openSync, readSync } from 'node:fs';

const DEFAULT_MAX_HASH_BYTES = 5 * 1024 * 1024;
const DEFAULT_HEADER_BYTES = 512;
const CHUNK_SIZE_BYTES = 64 * 1024;

export function sha256Hex(content: string | Uint8Array): string {
  return createHash('sha256').update(content).digest('hex');
}

export function computeFileSha256(
  filePath: string,
  maxBytes: number = DEFAULT_MAX_HASH_BYTES,
): string | undefined {
  let fd: number | undefined;
  try {
    fd = openSync(filePath, 'r');
    const stats = fstatSync(fd);
    if (!stats.isFile() || stats.size > maxBytes) {
      return undefined;
    }

    const hash = createHash('sha256');
    const buffer = Buffer.allocUnsafe(
      Math.min(CHUNK_SIZE_BYTES, stats.size || 1),
    );
    let bytesRead = 0;

    while (true) {
      bytesRead = readSync(fd, buffer, 0, buffer.length, null);
      if (bytesRead === 0) {
        break;
      }
      hash.update(buffer.subarray(0, bytesRead));
    }

    return hash.digest('hex');
  } catch {
    return undefined;
  } finally {
    if (fd !== undefined) {
      try {
        closeSync(fd);
      } catch {
        // Ignora erro ao fechar descritor já invalidado.
      }
    }
  }
}

export function computeHeaderFingerprint(
  filePath: string,
  maxHeaderBytes: number = DEFAULT_HEADER_BYTES,
): string | undefined {
  let fd: number | undefined;
  try {
    fd = openSync(filePath, 'r');
    const stats = fstatSync(fd);
    if (!stats.isFile() || stats.size === 0) {
      return undefined;
    }

    const length = Math.min(maxHeaderBytes, stats.size);
    const buffer = Buffer.allocUnsafe(length);
    const bytesRead = readSync(fd, buffer, 0, length, 0);
    if (bytesRead <= 0) {
      return undefined;
    }
    return sha256Hex(buffer.subarray(0, bytesRead));
  } catch {
    return undefined;
  } finally {
    if (fd !== undefined) {
      try {
        closeSync(fd);
      } catch {
        // Ignora erro ao fechar descritor já invalidado.
      }
    }
  }
}
