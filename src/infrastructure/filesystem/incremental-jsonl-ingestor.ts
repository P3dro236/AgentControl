import {
  closeSync,
  constants as fsConstants,
  fstatSync,
  lstatSync,
  openSync,
  readSync,
} from 'node:fs';
import {
  CANONICAL_EVENT_TYPES,
  type HarnessSourceId,
  type IngestEventInput,
  validateIngestEventInput,
} from '../../core/events';
import type {
  CursorRepositoryPort,
  IngestionCursor,
} from '../../core/ports/persistence-port';
import type {
  IngestBatchResult,
  IngestEventsUseCase,
  RejectedEventRecord,
} from '../../core/use-cases/ingest-events';
import { sha256Hex } from './hash';

const CHUNK_SIZE_BYTES = 64 * 1024;
const MAX_BATCH_BYTES = 4 * 1024 * 1024;
const HEADER_FINGERPRINT_BYTES = 512;
const ADAPTER_VERSION = '0.1.0';
const NEWLINE_BYTE = 0x0a;

export interface IncrementalIngestTarget {
  readonly sourceKey: string;
  readonly projectId: string;
  readonly sourcePath: string;
  readonly harness?: HarnessSourceId;
}

export interface IncrementalIngestResult extends IngestBatchResult {
  readonly linesProcessed: number;
  readonly bytesConsumed: number;
  readonly truncatedOrRotated: boolean;
  readonly cursor: IngestionCursor;
}

function readExactPrefixFromFd(fd: number, length: number): string | undefined {
  if (length <= 0) {
    return undefined;
  }
  const buffer = Buffer.allocUnsafe(length);
  let offset = 0;
  while (offset < length) {
    const read = readSync(fd, buffer, offset, length - offset, offset);
    if (read <= 0) {
      break;
    }
    offset += read;
  }
  return offset > 0 ? sha256Hex(buffer.subarray(0, offset)) : undefined;
}

function readBytesFromFd(
  fd: number,
  startOffset: number,
  fileSize: number,
): Buffer {
  const endOffset = Math.min(fileSize, startOffset + MAX_BATCH_BYTES);
  const remaining = endOffset - startOffset;
  if (remaining <= 0) {
    return Buffer.alloc(0);
  }

  const chunks: Buffer[] = [];
  let position = startOffset;
  while (position < endOffset) {
    const toRead = Math.min(CHUNK_SIZE_BYTES, endOffset - position);
    const buffer = Buffer.allocUnsafe(toRead);
    const read = readSync(fd, buffer, 0, toRead, position);
    if (read <= 0) {
      break;
    }
    chunks.push(buffer.subarray(0, read));
    position += read;
  }
  return Buffer.concat(chunks);
}

export class IncrementalJsonlIngestor {
  readonly #cursors: CursorRepositoryPort;
  readonly #ingestEvents: IngestEventsUseCase;
  readonly #now: () => Date;

  constructor(
    cursors: CursorRepositoryPort,
    ingestEvents: IngestEventsUseCase,
    now: () => Date = () => new Date(),
  ) {
    this.#cursors = cursors;
    this.#ingestEvents = ingestEvents;
    this.#now = now;
  }

  ingestFile(target: IncrementalIngestTarget): IncrementalIngestResult {
    const nowIso = this.#now().toISOString();
    const harness: HarnessSourceId = target.harness ?? 'agent-control';
    const existingCursor = this.#cursors.findByKey(target.sourceKey);

    let fileSize = 0;
    let skippedOversizedBytes = 0;
    let skippedOversizedPartial = false;
    let currentFingerprint: string | undefined;
    let rawChunk: Buffer;
    let byteOffset = existingCursor?.byteOffset ?? 0;
    let lineNumber = existingCursor?.lineNumber ?? 0;
    let truncatedOrRotated = false;

    const eventsToIngest: unknown[] = [];

    const lstats = lstatSync(target.sourcePath);
    if (lstats.isSymbolicLink() || !lstats.isFile()) {
      throw new Error('A fonte de ingestão deve ser um arquivo regular.');
    }
    const noFollowFlag =
      process.platform !== 'win32' && typeof fsConstants.O_NOFOLLOW === 'number'
        ? fsConstants.O_NOFOLLOW
        : 0;
    const fd = openSync(target.sourcePath, fsConstants.O_RDONLY | noFollowFlag);
    try {
      const stats = fstatSync(fd);
      if (!stats.isFile()) {
        throw new Error('A fonte de ingestão deve ser um arquivo regular.');
      }
      if (
        process.platform !== 'win32' &&
        (stats.ino !== lstats.ino || stats.dev !== lstats.dev)
      ) {
        throw new Error('Fonte de ingestão alterada durante abertura.');
      }
      fileSize = Number(stats.size);

      if (existingCursor) {
        const wasTruncated =
          fileSize < existingCursor.byteOffset ||
          fileSize < existingCursor.fileSize;
        const previousPrefixLen = Math.min(
          existingCursor.fileSize,
          HEADER_FINGERPRINT_BYTES,
        );
        const currentPrefixMatchingPrev =
          previousPrefixLen > 0 && fileSize >= previousPrefixLen
            ? readExactPrefixFromFd(fd, previousPrefixLen)
            : undefined;
        const wasRotated =
          existingCursor.headerFingerprint !== undefined &&
          currentPrefixMatchingPrev !== undefined &&
          existingCursor.headerFingerprint !== currentPrefixMatchingPrev;

        if (wasTruncated || wasRotated) {
          truncatedOrRotated = true;
          byteOffset = 0;
          lineNumber = 0;
          eventsToIngest.push({
            source: {
              harness: 'agent-control',
              adapterVersion: ADAPTER_VERSION,
              sourcePath: target.sourcePath,
            },
            projectId: target.projectId,
            occurredAt: nowIso,
            receivedAt: nowIso,
            type: CANONICAL_EVENT_TYPES.ADAPTER_DIAGNOSTIC,
            data: {
              code: 'SOURCE_TRUNCATED_OR_ROTATED',
              sourcePath: target.sourcePath,
              previousByteOffset: existingCursor.byteOffset,
              currentFileSize: fileSize,
            },
            fidelity: 'derived',
          } satisfies IngestEventInput);
        }
      }

      currentFingerprint =
        fileSize > 0
          ? readExactPrefixFromFd(
              fd,
              Math.min(fileSize, HEADER_FINGERPRINT_BYTES),
            )
          : undefined;
      rawChunk = readBytesFromFd(fd, byteOffset, fileSize);
      if (
        rawChunk.length === MAX_BATCH_BYTES &&
        rawChunk.lastIndexOf(NEWLINE_BYTE) === -1
      ) {
        let scanPos = byteOffset + rawChunk.length;
        let foundEnd = fileSize;
        let foundNewline = false;
        while (scanPos < fileSize) {
          const toRead = Math.min(CHUNK_SIZE_BYTES, fileSize - scanPos);
          const scanBuf = Buffer.allocUnsafe(toRead);
          const read = readSync(fd, scanBuf, 0, toRead, scanPos);
          if (read <= 0) {
            break;
          }
          const nlIdx = scanBuf.subarray(0, read).indexOf(NEWLINE_BYTE);
          if (nlIdx >= 0) {
            foundEnd = scanPos + nlIdx + 1;
            foundNewline = true;
            break;
          }
          scanPos += read;
        }
        // Trade-off intencional: mesmo sem '\n' no EOF, avança até fileSize para não
        // travar/reler arquivos gigantes malformados; sinaliza `partial: true` no diagnóstico.
        skippedOversizedBytes = foundEnd - byteOffset;
        skippedOversizedPartial = !foundNewline;
      }
    } finally {
      closeSync(fd);
    }

    const lastNewlineIndex = rawChunk.lastIndexOf(NEWLINE_BYTE);
    const completeSlice =
      skippedOversizedBytes === 0 && lastNewlineIndex >= 0
        ? rawChunk.subarray(0, lastNewlineIndex + 1)
        : Buffer.alloc(0);

    const bytesConsumed =
      skippedOversizedBytes > 0 ? skippedOversizedBytes : completeSlice.length;
    let linesProcessed = 0;
    const rejected: RejectedEventRecord[] = [];

    if (skippedOversizedBytes > 0) {
      lineNumber += 1;
      linesProcessed = 1;
      eventsToIngest.push(
        this.#buildDiagnostic(
          target,
          lineNumber,
          nowIso,
          'OVERSIZED_SOURCE_RECORD',
          {
            lineNumber,
            skippedBytes: skippedOversizedBytes,
            partial: skippedOversizedPartial,
          },
        ),
      );
    }

    if (
      bytesConsumed === 0 &&
      !truncatedOrRotated &&
      eventsToIngest.length === 0 &&
      existingCursor &&
      existingCursor.byteOffset === byteOffset &&
      existingCursor.fileSize === fileSize
    ) {
      return {
        acceptedCount: 0,
        duplicateCount: 0,
        rejected: [],
        linesProcessed: 0,
        bytesConsumed: 0,
        truncatedOrRotated: false,
        cursor: existingCursor,
      };
    }

    if (completeSlice.length > 0) {
      const text = completeSlice.toString('utf8');
      const lines = text.split('\n');
      lines.pop();

      for (const rawLine of lines) {
        lineNumber += 1;
        linesProcessed += 1;
        const line = rawLine.endsWith('\r') ? rawLine.slice(0, -1) : rawLine;
        if (line.trim().length === 0) {
          continue;
        }

        let parsed: unknown;
        try {
          parsed = JSON.parse(line);
        } catch (error) {
          const reason =
            error instanceof Error ? error.message : 'JSON inválido.';
          eventsToIngest.push(
            this.#buildDiagnostic(
              target,
              lineNumber,
              nowIso,
              'MALFORMED_SOURCE_RECORD',
              {
                lineNumber,
                reason,
              },
            ),
          );
          continue;
        }

        if (
          typeof parsed !== 'object' ||
          parsed === null ||
          Array.isArray(parsed)
        ) {
          eventsToIngest.push(
            this.#buildDiagnostic(
              target,
              lineNumber,
              nowIso,
              'MALFORMED_SOURCE_RECORD',
              {
                lineNumber,
                reason: 'Linha JSON não é um objeto.',
              },
            ),
          );
          continue;
        }

        const record = parsed as Record<string, unknown>;
        if (
          record.projectId !== undefined &&
          record.projectId !== target.projectId
        ) {
          eventsToIngest.push(
            this.#buildDiagnostic(
              target,
              lineNumber,
              nowIso,
              'PROJECT_ID_MISMATCH',
              {
                lineNumber,
                expectedProjectId: target.projectId,
              },
            ),
          );
          continue;
        }

        const candidate: Record<string, unknown> = {
          ...record,
          projectId: target.projectId,
          sequence: record.sequence ?? lineNumber,
          receivedAt: record.receivedAt ?? nowIso,
          source:
            typeof record.source === 'object' &&
            record.source !== null &&
            !Array.isArray(record.source)
              ? {
                  ...(record.source as Record<string, unknown>),
                  sourcePath:
                    (record.source as Record<string, unknown>).sourcePath ??
                    target.sourcePath,
                }
              : {
                  harness,
                  adapterVersion: ADAPTER_VERSION,
                  sourcePath: target.sourcePath,
                },
        };

        const validation = validateIngestEventInput(candidate, nowIso);
        if (!validation.ok) {
          rejected.push({ index: lineNumber - 1, issues: validation.issues });
          eventsToIngest.push(
            this.#buildDiagnostic(
              target,
              lineNumber,
              nowIso,
              'MALFORMED_SOURCE_RECORD',
              {
                lineNumber,
                issues: validation.issues.map(
                  (issue) => `${issue.path}: ${issue.code}`,
                ),
              },
            ),
          );
          continue;
        }

        eventsToIngest.push(candidate);
      }
    }

    const nextCursor: IngestionCursor = {
      sourceKey: target.sourceKey,
      projectId: target.projectId,
      sourcePath: target.sourcePath,
      byteOffset: byteOffset + bytesConsumed,
      lineNumber,
      fileSize,
      ...(currentFingerprint !== undefined
        ? { headerFingerprint: currentFingerprint }
        : {}),
      updatedAt: nowIso,
    };

    const batchResult = this.#ingestEvents.execute(eventsToIngest, {
      cursor: nextCursor,
    });

    return {
      acceptedCount: batchResult.acceptedCount,
      duplicateCount: batchResult.duplicateCount,
      rejected: [...rejected, ...batchResult.rejected],
      linesProcessed,
      bytesConsumed,
      truncatedOrRotated,
      cursor: nextCursor,
    };
  }

  #buildDiagnostic(
    target: IncrementalIngestTarget,
    lineNumber: number,
    nowIso: string,
    code: string,
    extra: Record<string, unknown>,
  ): IngestEventInput {
    return {
      source: {
        harness: 'agent-control',
        adapterVersion: ADAPTER_VERSION,
        sourcePath: target.sourcePath,
      },
      projectId: target.projectId,
      occurredAt: nowIso,
      receivedAt: nowIso,
      sequence: lineNumber,
      type: CANONICAL_EVENT_TYPES.ADAPTER_DIAGNOSTIC,
      data: {
        code,
        sourcePath: target.sourcePath,
        ...extra,
      },
      fidelity: 'derived',
    };
  }
}
