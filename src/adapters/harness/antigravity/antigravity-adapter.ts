import { closeSync, fstatSync, lstatSync, openSync, readSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import type {
  AdapterCapabilities,
  AdapterSyncSummary,
  ConfigurationPreview,
  DetailProfile,
  HarnessDetectionResult,
  ProjectIntegrationRecord,
} from '../../../core/domain/integration';
import type { ProjectRecord } from '../../../core/domain/project';
import {
  CANONICAL_EVENT_TYPES,
  type IngestEventInput,
} from '../../../core/events';
import type {
  ApplyAdapterConfigurationOptions,
  ConfigureAdapterOptions,
  HarnessAdapterPort,
} from '../../../core/ports/adapter-port';
import type {
  IngestionCursor,
  PersistencePort,
} from '../../../core/ports/persistence-port';
import type { IngestEventsUseCase } from '../../../core/use-cases/ingest-events';
import { sha256Hex } from '../../../infrastructure/filesystem';
import { parseAntigravityHookRecord } from './hook-parser';
import {
  applyAntigravityConfiguration,
  previewAntigravityConfiguration,
  resolveAntigravityProjectPaths,
  uninstallAntigravityConfiguration,
} from './hooks-configurator';
import {
  ANTIGRAVITY_CAPABILITIES,
  detectAntigravityInstallation,
  discoverProjectTranscripts,
  isTrustedTranscriptPath,
} from './session-discovery';
import {
  createTranscriptCorrelationState,
  parseAntigravityTranscriptRecord,
  type TranscriptCorrelationState,
} from './transcript-parser';

const CHUNK_SIZE_BYTES = 64 * 1024;
const HEADER_BYTES = 512;
const NEWLINE_BYTE = 0x0a;
const ADAPTER_VERSION = '0.2.0';

export interface AntigravityAdapterOptions {
  readonly persistence: PersistencePort;
  readonly ingestEvents: IngestEventsUseCase;
  readonly dataDir: string;
  readonly geminiHomeDir?: string;
  readonly now?: () => Date;
  readonly platform?: string;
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

function readRangeFromFd(fd: number, start: number, end: number): Buffer {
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

interface ReadIncrementalLinesResult {
  readonly lines: readonly {
    readonly lineNumber: number;
    readonly text: string;
  }[];
  readonly nextCursor: IngestionCursor;
  readonly resetDetected: boolean;
  readonly changed: boolean;
}

function readIncrementalLines(
  filePath: string,
  sourceKey: string,
  projectId: string,
  existingCursor: IngestionCursor | null,
  nowIso: string,
): ReadIncrementalLinesResult | null {
  try {
    const lstats = lstatSync(filePath);
    if (lstats.isSymbolicLink() || !lstats.isFile()) {
      return null;
    }
  } catch {
    return null;
  }

  let fileSize = 0;
  let fingerprint: string | undefined;
  let rawChunk: Buffer;
  let byteOffset = existingCursor?.byteOffset ?? 0;
  let lineNumber = existingCursor?.lineNumber ?? 0;
  let resetDetected = false;

  const fd = openSync(filePath, 'r');
  try {
    fileSize = fstatSync(fd).size;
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
    rawChunk = readRangeFromFd(fd, byteOffset, fileSize);
  } finally {
    closeSync(fd);
  }

  const lastNl = rawChunk.lastIndexOf(NEWLINE_BYTE);
  const complete =
    lastNl >= 0 ? rawChunk.subarray(0, lastNl + 1) : Buffer.alloc(0);
  const bytesConsumed = complete.length;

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
    };
  }

  const lines: Array<{ lineNumber: number; text: string }> = [];
  if (bytesConsumed > 0) {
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
    byteOffset: byteOffset + bytesConsumed,
    lineNumber,
    fileSize,
    ...(fingerprint !== undefined ? { headerFingerprint: fingerprint } : {}),
    updatedAt: nowIso,
  };

  return { lines, nextCursor, resetDetected, changed: true };
}

function inferConversationIdFromPath(transcriptPath: string): string {
  // .../<conversationId>/.system_generated/logs/transcript.jsonl
  return basename(dirname(dirname(dirname(transcriptPath)))) || 'unknown';
}

export class AntigravityAdapter implements HarnessAdapterPort {
  readonly id = 'antigravity' as const;
  readonly displayName = 'Antigravity';

  readonly #persistence: PersistencePort;
  readonly #ingestEvents: IngestEventsUseCase;
  readonly #dataDir: string;
  readonly #geminiHomeDir: string;
  readonly #now: () => Date;
  readonly #platform: string;
  readonly #transcriptStates = new Map<string, TranscriptCorrelationState>();

  constructor(options: AntigravityAdapterOptions) {
    this.#persistence = options.persistence;
    this.#ingestEvents = options.ingestEvents;
    this.#dataDir = options.dataDir;
    this.#geminiHomeDir = options.geminiHomeDir ?? join(homedir(), '.gemini');
    this.#now = options.now ?? (() => new Date());
    this.#platform = options.platform ?? process.platform;
  }

  detect(): HarnessDetectionResult {
    return detectAntigravityInstallation(this.#geminiHomeDir);
  }

  inspectCapabilities(): AdapterCapabilities {
    return ANTIGRAVITY_CAPABILITIES;
  }

  previewConfiguration(options: ConfigureAdapterOptions): ConfigurationPreview {
    return previewAntigravityConfiguration(
      options.project,
      this.#dataDir,
      options.detailProfile,
      options.enableDiagnosticRule,
    );
  }

  applyConfiguration(
    options: ApplyAdapterConfigurationOptions,
  ): ProjectIntegrationRecord {
    if (options.authorized !== true) {
      throw new Error(
        'Autorização explícita é obrigatória antes de alterar arquivos do projeto.',
      );
    }

    const applied = applyAntigravityConfiguration(
      options.project,
      this.#dataDir,
      options.detailProfile,
      options.enableDiagnosticRule,
    );

    const nowIso = this.#now().toISOString();
    const record: ProjectIntegrationRecord = {
      projectId: options.project.id,
      harness: 'antigravity',
      enabled: true,
      detailProfile: applied.detailProfile,
      enableDiagnosticRule: applied.enableDiagnosticRule,
      authorizedAt: nowIso,
      updatedAt: nowIso,
    };

    this.#persistence.integrations.save(record);
    return record;
  }

  syncProject(project: ProjectRecord): AdapterSyncSummary {
    const integration = this.#persistence.integrations.findByProjectAndHarness(
      project.id,
      'antigravity',
    );
    const detailProfile: DetailProfile =
      integration?.detailProfile ?? 'essential';
    const nowIso = this.#now().toISOString();
    const paths = resolveAntigravityProjectPaths(project, this.#dataDir);

    let eventsAccepted = 0;
    let duplicatesSkipped = 0;
    let diagnosticsEmitted = 0;
    let sourcesRead = 0;

    const linkedTranscripts = new Map<string, string>();

    // 1. Ler stream de hooks do projeto.
    const hookSourceKey = `antigravity:hooks:${project.id}`;
    const hookRead = readIncrementalLines(
      paths.streamFilePath,
      hookSourceKey,
      project.id,
      this.#persistence.cursors.findByKey(hookSourceKey),
      nowIso,
    );
    if (hookRead?.changed) {
      sourcesRead += 1;
      const hookEvents: IngestEventInput[] = [];
      for (const { lineNumber, text } of hookRead.lines) {
        try {
          const parsed: unknown = JSON.parse(text);
          const out = parseAntigravityHookRecord(parsed, {
            projectId: project.id,
            sourcePath: paths.streamFilePath,
            detailProfile,
            receivedAt: nowIso,
            lineNumber,
          });
          if (
            out.discoveredTranscriptPath &&
            isTrustedTranscriptPath(
              out.discoveredTranscriptPath,
              this.#geminiHomeDir,
              this.#platform,
            )
          ) {
            const convId = inferConversationIdFromPath(
              out.discoveredTranscriptPath,
            );
            linkedTranscripts.set(out.discoveredTranscriptPath, convId);
          }
          hookEvents.push(...out.events);
        } catch {
          diagnosticsEmitted += 1;
          hookEvents.push(
            this.#diagnosticEvent(
              project.id,
              paths.streamFilePath,
              lineNumber,
              nowIso,
              'MALFORMED_HOOK_RECORD',
            ),
          );
        }
      }
      const res = this.#ingestEvents.execute(hookEvents, {
        cursor: hookRead.nextCursor,
      });
      eventsAccepted += res.acceptedCount;
      duplicatesSkipped += res.duplicateCount;
    }

    // 2. Descobrir transcripts em andamento no diretório brain do Antigravity.
    const discovered = discoverProjectTranscripts(
      this.#geminiHomeDir,
      project.rootPath,
      this.#platform,
    );
    for (const item of discovered) {
      linkedTranscripts.set(item.transcriptPath, item.conversationId);
    }

    for (const [
      transcriptPath,
      conversationId,
    ] of linkedTranscripts.entries()) {
      const existingSession =
        this.#persistence.sessions.findById(conversationId);
      if (existingSession && existingSession.projectId !== project.id) {
        continue;
      }
      const sourceKey = `antigravity:transcript:${project.id}:${conversationId}`;
      const tRead = readIncrementalLines(
        transcriptPath,
        sourceKey,
        project.id,
        this.#persistence.cursors.findByKey(sourceKey),
        nowIso,
      );
      if (!tRead?.changed) {
        continue;
      }
      sourcesRead += 1;
      if (tRead.resetDetected || !this.#transcriptStates.has(sourceKey)) {
        this.#transcriptStates.set(
          sourceKey,
          createTranscriptCorrelationState(),
        );
      }
      const state =
        this.#transcriptStates.get(sourceKey) ??
        createTranscriptCorrelationState();

      const tEvents: IngestEventInput[] = [];
      for (const { lineNumber, text } of tRead.lines) {
        try {
          const parsed: unknown = JSON.parse(text);
          const normalized = parseAntigravityTranscriptRecord(parsed, {
            projectId: project.id,
            conversationId,
            sourcePath: transcriptPath,
            detailProfile,
            receivedAt: nowIso,
            state,
          });
          tEvents.push(...normalized);
        } catch {
          diagnosticsEmitted += 1;
          tEvents.push(
            this.#diagnosticEvent(
              project.id,
              transcriptPath,
              lineNumber,
              nowIso,
              'MALFORMED_TRANSCRIPT_RECORD',
            ),
          );
        }
      }

      const res = this.#ingestEvents.execute(tEvents, {
        cursor: tRead.nextCursor,
      });
      eventsAccepted += res.acceptedCount;
      duplicatesSkipped += res.duplicateCount;
    }

    return {
      sessionsDiscovered: linkedTranscripts.size,
      eventsAccepted,
      duplicatesSkipped,
      diagnosticsEmitted,
      sourcesRead,
    };
  }

  uninstall(project: ProjectRecord): void {
    uninstallAntigravityConfiguration(project, this.#dataDir);
    this.#persistence.integrations.deleteByProjectAndHarness(
      project.id,
      'antigravity',
    );
  }

  #diagnosticEvent(
    projectId: string,
    sourcePath: string,
    lineNumber: number,
    nowIso: string,
    code: string,
  ): IngestEventInput {
    return {
      source: {
        harness: 'agent-control',
        adapterVersion: ADAPTER_VERSION,
        sourcePath,
      },
      projectId,
      occurredAt: nowIso,
      receivedAt: nowIso,
      sequence: lineNumber,
      type: CANONICAL_EVENT_TYPES.ADAPTER_DIAGNOSTIC,
      data: { code, sourcePath, lineNumber },
      fidelity: 'derived',
    };
  }
}
