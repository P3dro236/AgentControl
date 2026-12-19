import { randomBytes } from 'node:crypto';
import {
  closeSync,
  fchmodSync,
  constants as fsConstants,
  fstatSync,
  fsyncSync,
  lstatSync,
  openSync,
  renameSync,
  type Stats,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { basename, dirname, join } from 'node:path';

/**
 * Grava `content` de forma atômica via arquivo temporário único (`O_CREAT | O_EXCL` +
 * `O_NOFOLLOW` em POSIX) e `renameSync`, preservando o modo POSIX de arquivos existentes.
 */
export function writeFileAtomicNoFollow(
  targetPath: string,
  content: string,
  platform: string = process.platform,
): Stats {
  let existingMode: number | undefined;
  if (platform !== 'win32') {
    try {
      const existing = lstatSync(targetPath);
      if (existing.isFile()) {
        existingMode = existing.mode & 0o777;
      }
    } catch {
      // Arquivo ainda não existe; usa modo padrão do sistema.
    }
  }

  const tmpPath = join(
    dirname(targetPath),
    `.${basename(targetPath)}.tmp.${randomBytes(6).toString('hex')}`,
  );
  const noFollowFlag =
    platform !== 'win32' && typeof fsConstants.O_NOFOLLOW === 'number'
      ? fsConstants.O_NOFOLLOW
      : 0;
  const fd = openSync(
    tmpPath,
    fsConstants.O_WRONLY |
      fsConstants.O_CREAT |
      fsConstants.O_EXCL |
      noFollowFlag,
  );
  let stats: Stats;
  try {
    writeFileSync(fd, content, 'utf8');
    if (existingMode !== undefined) {
      fchmodSync(fd, existingMode);
    }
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
    renameSync(tmpPath, targetPath);
  } catch (error) {
    try {
      unlinkSync(tmpPath);
    } catch {
      // Ignora falha ao remover temporário.
    }
    throw error;
  }
  return stats;
}
