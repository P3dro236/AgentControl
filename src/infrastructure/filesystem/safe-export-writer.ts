import { randomBytes } from 'node:crypto';
import {
  closeSync,
  constants as fsConstants,
  lstatSync,
  openSync,
  realpathSync,
  renameSync,
  unlinkSync,
  writeSync,
} from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import type { PersistedEvent } from '../../core/domain/event-query';
import type { ProjectRecord } from '../../core/domain/project';
import type { SessionRecord } from '../../core/domain/session';

const NOFOLLOW_FLAG = fsConstants.O_NOFOLLOW ?? 0;

export class SafeExportError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'SafeExportError';
    this.code = code;
  }
}

function readNodeErrorCode(error: unknown): string | undefined {
  if (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    typeof (error as { code?: unknown }).code === 'string'
  ) {
    return (error as { code: string }).code;
  }
  return undefined;
}

function containsGitSegment(absPath: string): boolean {
  return absPath
    .split(/[\\/]+/)
    .some((segment) => segment.toLowerCase() === '.git');
}

function safeFileSize(filePath: string): number {
  try {
    const stats = lstatSync(filePath);
    return stats.isFile() ? stats.size : 0;
  } catch {
    return 0;
  }
}

export function inspectSqliteStorageBytes(dbFilePath: string): {
  readonly dbFileBytes: number;
  readonly walFileBytes: number;
  readonly shmFileBytes: number;
  readonly totalSqliteBytes: number;
} {
  if (!dbFilePath || dbFilePath === ':memory:') {
    return {
      dbFileBytes: 0,
      walFileBytes: 0,
      shmFileBytes: 0,
      totalSqliteBytes: 0,
    };
  }
  const dbFileBytes = safeFileSize(dbFilePath);
  const walFileBytes = safeFileSize(`${dbFilePath}-wal`);
  const shmFileBytes = safeFileSize(`${dbFilePath}-shm`);
  return {
    dbFileBytes,
    walFileBytes,
    shmFileBytes,
    totalSqliteBytes: dbFileBytes + walFileBytes + shmFileBytes,
  };
}

function assertNoSymlinkIfExists(
  targetPath: string,
): ReturnType<typeof lstatSync> | null {
  try {
    const stats = lstatSync(targetPath);
    if (stats.isSymbolicLink()) {
      throw new SafeExportError(
        'SYMLINK_BLOCKED',
        'Links simbólicos não são permitidos como destino de exportação.',
      );
    }
    return stats;
  } catch (error) {
    if (error instanceof SafeExportError) {
      throw error;
    }
    if (readNodeErrorCode(error) === 'ENOENT') {
      return null;
    }
    throw error;
  }
}

export function writeUtf8ToFd(fd: number, text: string): void {
  const buf = Buffer.from(text, 'utf8');
  let offset = 0;
  while (offset < buf.length) {
    offset += writeSync(fd, buf, offset, buf.length - offset);
  }
}

export function writeSafeExportFile(
  destAbsPath: string,
  expectedExtension: '.md' | '.json',
  writeFn: (fd: number) => void,
): string {
  const resolvedDest = resolve(destAbsPath);
  if (containsGitSegment(resolvedDest)) {
    throw new SafeExportError(
      'INVALID_PATH',
      'Não é permitido exportar diretamente para dentro de .git.',
    );
  }
  if (!resolvedDest.toLowerCase().endsWith(expectedExtension)) {
    throw new SafeExportError(
      'INVALID_PATH',
      `O arquivo de destino deve ter extensão ${expectedExtension}.`,
    );
  }

  const parentDir = dirname(resolvedDest);
  const parentStats = assertNoSymlinkIfExists(parentDir);
  if (!parentStats?.isDirectory()) {
    throw new SafeExportError(
      'PATH_NOT_DIRECTORY',
      'Diretório de destino para exportação inválido.',
    );
  }
  const realParent = realpathSync.native(parentDir);
  if (containsGitSegment(realParent)) {
    throw new SafeExportError(
      'INVALID_PATH',
      'Não é permitido exportar diretamente para dentro de .git.',
    );
  }

  const targetFile = join(realParent, basename(resolvedDest));
  const existing = assertNoSymlinkIfExists(targetFile);
  if (existing && !existing.isFile()) {
    throw new SafeExportError(
      'NOT_A_FILE',
      'O destino selecionado não é um arquivo regular.',
    );
  }

  const tempFile = join(
    realParent,
    `.${basename(resolvedDest)}.${process.pid}.${randomBytes(6).toString('hex')}.tmp`,
  );
  let fd: number;
  try {
    fd = openSync(
      tempFile,
      fsConstants.O_WRONLY |
        fsConstants.O_CREAT |
        fsConstants.O_EXCL |
        NOFOLLOW_FLAG,
      0o600,
    );
  } catch (error) {
    const code = readNodeErrorCode(error);
    if (code === 'ELOOP' || code === 'EMLINK') {
      throw new SafeExportError(
        'SYMLINK_BLOCKED',
        'Links simbólicos não são permitidos como destino de exportação.',
      );
    }
    throw error;
  }

  try {
    writeFn(fd);
  } catch (error) {
    try {
      closeSync(fd);
    } catch {
      // Ignora erro de fechamento durante cleanup.
    }
    try {
      unlinkSync(tempFile);
    } catch {
      // Ignora erro de remoção de temporário.
    }
    throw error;
  }

  closeSync(fd);
  try {
    assertNoSymlinkIfExists(targetFile);
    renameSync(tempFile, targetFile);
  } catch (error) {
    try {
      unlinkSync(tempFile);
    } catch {
      // Ignora erro de remoção de temporário.
    }
    throw error;
  }

  return realpathSync.native(targetFile);
}

export function exportMarkdownReportToPath(
  destAbsPath: string,
  markdown: string,
): string {
  return writeSafeExportFile(destAbsPath, '.md', (fd) => {
    writeUtf8ToFd(fd, markdown);
  });
}

export function exportProjectHistoryJsonToPath(params: {
  readonly destAbsPath: string;
  readonly project: ProjectRecord;
  readonly sessions: readonly SessionRecord[];
  readonly eventBatches: Iterable<readonly PersistedEvent[]>;
  readonly exportedAt?: string;
}): {
  readonly exportedPath: string;
  readonly sessionCount: number;
  readonly eventCount: number;
} {
  const exportedAt = params.exportedAt ?? new Date().toISOString();
  let eventCount = 0;

  const exportedPath = writeSafeExportFile(
    params.destAbsPath,
    '.json',
    (fd) => {
      writeUtf8ToFd(fd, '{\n');
      writeUtf8ToFd(fd, '  "schemaVersion": 1,\n');
      writeUtf8ToFd(fd, `  "exportedAt": ${JSON.stringify(exportedAt)},\n`);
      writeUtf8ToFd(fd, `  "project": ${JSON.stringify(params.project)},\n`);
      writeUtf8ToFd(fd, '  "sessions": [\n');
      for (let i = 0; i < params.sessions.length; i += 1) {
        const prefix = i === 0 ? '    ' : ',\n    ';
        writeUtf8ToFd(fd, `${prefix}${JSON.stringify(params.sessions[i])}`);
      }
      writeUtf8ToFd(fd, params.sessions.length > 0 ? '\n  ],\n' : '  ],\n');
      writeUtf8ToFd(fd, '  "events": [\n');
      let firstEvent = true;
      for (const batch of params.eventBatches) {
        for (const record of batch) {
          const prefix = firstEvent ? '    ' : ',\n    ';
          firstEvent = false;
          writeUtf8ToFd(fd, `${prefix}${JSON.stringify(record.event)}`);
          eventCount += 1;
        }
      }
      writeUtf8ToFd(fd, eventCount > 0 ? '\n  ]\n}\n' : '  ]\n}\n');
    },
  );

  return {
    exportedPath,
    sessionCount: params.sessions.length,
    eventCount,
  };
}
