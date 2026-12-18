import { closeSync, fstatSync, openSync, readSync } from 'node:fs';
import {
  CANONICAL_EVENT_TYPES,
  type HarnessSourceId,
  type IngestEventInput,
} from '../../core/events';
import type {
  CursorRepositoryPort,
  IngestionCursor,
} from '../../core/ports/persistence-port';
import type {
  IngestBatchResult,
  IngestEventsUseCase,
} from '../../core/use-cases/ingest-events';
import { computeHeaderFingerprint } from './hash';

const CHUNK_SIZE_BYTES = 64 * 1024;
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

function readBytesFromOffset(
  filePath: string,
  startOffset: number,
  fileSize: number,
): Buffer {
  const remaining = fileSize - startOffset;
  if (remaining <= 0) {
    return Buffer.alloc(0);
  }

  const fd = openSync(filePath, 'r');
  try {
    const chunks: Buffer[] = [];
    let position = startOffset;
    while (position < fileSize) {
      const toRead = Math.min(CHUNK_SIZE_BYTES, fileSize - position);
      const buffer = Buffer.allocUnsafe(toRead);
      const read = readSync(fd, buffer, 0, toRead, position);
      if (read <= 0) {
        break;
      }
      chunks.push(buffer.subarray(0, read));
      position += read;
    }
    return Buffer.concat(chunks);
  } finally {
    closeSync(fd);
  }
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

    const fd = openSync(target.sourcePath, 'r');
    let fileSize = 0;
    try {
      const stats = fstatSync(fd);
      if (!stats.isFile()) {
        throw new Error('A fonte de ingestão deve ser um arquivo regular.');
      }
      fileSize = stats.size;
    } finally {
      closeSync(fd);
    }

    const currentFingerprint =
      fileSize >= HEADER_FINGERPRINT_BYTES
        ? computeHeaderFingerprint(target.sourcePath, HEADER_FINGERPRINT_BYTES)
        : undefined;

    const existingCursor = this.#cursors.findByKey(target.sourceKey);
    let byteOffset = existingCursor?.byteOffset ?? 0;
    let lineNumber = existingCursor?.lineNumber ?? 0;
    let truncatedOrRotated = false;

    const eventsToIngest: unknown[] = [];

    if (existingCursor) {
      const wasTruncated = fileSize < existingCursor.byteOffset;
      const wasRotated =
        existingCursor.headerFingerprint !== undefined &&
        currentFingerprint !== undefined &&
        existingCursor.headerFingerprint !== currentFingerprint;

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

    const rawChunk = readBytesFromOffset(
      target.sourcePath,
      byteOffset,
      fileSize,
    );
    const lastNewlineIndex = rawChunk.lastIndexOf(NEWLINE_BYTE);
    const completeSlice =
      lastNewlineIndex >= 0
        ? rawChunk.subarray(0, lastNewlineIndex + 1)
        : Buffer.alloc(0);

    const bytesConsumed = completeSlice.length;
    let linesProcessed = 0;

    if (bytesConsumed > 0) {
      const text = completeSlice.toString('utf8');
      const lines = text.split('\n');
      // O último elemento após o '\n' final é sempre string vazia.
      lines.pop();

      for (const rawLine of lines) {
        lineNumber += 1;
        linesProcessed += 1;
        const line = rawLine.endsWith('\r') ? rawLine.slice(0, -1) : rawLine;
        if (line.trim().length === 0) {
          continue;
        }

        try {
          const parsed: unknown = JSON.parse(line);
          if (
            typeof parsed === 'object' &&
            parsed !== null &&
            !Array.isArray(parsed)
          ) {
            const record = parsed as Record<string, unknown>;
            eventsToIngest.push({
              ...record,
              projectId: record.projectId ?? target.projectId,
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
            });
          } else {
            eventsToIngest.push(
              this.#buildMalformedDiagnostic(
                target,
                lineNumber,
                nowIso,
                'Linha JSON não é um objeto.',
              ),
            );
          }
        } catch (error) {
          const reason =
            error instanceof Error ? error.message : 'JSON inválido.';
          eventsToIngest.push(
            this.#buildMalformedDiagnostic(target, lineNumber, nowIso, reason),
          );
        }
      }
    }

    const nextByteOffset = byteOffset + bytesConsumed;
    const nextCursor: IngestionCursor = {
      sourceKey: target.sourceKey,
      projectId: target.projectId,
      sourcePath: target.sourcePath,
      byteOffset: nextByteOffset,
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

    // Converte registros rejeitados pelo validador em diagnósticos sem travar o histórico.
    if (batchResult.rejected.length > 0) {
      const diagnostics: IngestEventInput[] = batchResult.rejected.map(
        (item) => ({
          source: {
            harness: 'agent-control',
            adapterVersion: ADAPTER_VERSION,
            sourcePath: target.sourcePath,
          },
          projectId: target.projectId,
          occurredAt: nowIso,
          receivedAt: nowIso,
          sequence: lineNumber - linesProcessed + item.index + 1,
          type: CANONICAL_EVENT_TYPES.ADAPTER_DIAGNOSTIC,
          data: {
            code: 'MALFORMED_SOURCE_RECORD',
            sourcePath: target.sourcePath,
            issues: item.issues.map((issue) => `${issue.path}: ${issue.code}`),
          },
          fidelity: 'derived',
        }),
      );
      this.#ingestEvents.execute(diagnostics);
    }

    return {
      ...batchResult,
      linesProcessed,
      bytesConsumed,
      truncatedOrRotated,
      cursor: nextCursor,
    };
  }

  #buildMalformedDiagnostic(
    target: IncrementalIngestTarget,
    lineNumber: number,
    nowIso: string,
    reason: string,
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
        code: 'MALFORMED_SOURCE_RECORD',
        sourcePath: target.sourcePath,
        lineNumber,
        reason,
      },
      fidelity: 'derived',
    };
  }
}
