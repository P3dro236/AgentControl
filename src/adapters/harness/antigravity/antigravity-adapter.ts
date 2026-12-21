import {
  closeSync,
  constants as fsConstants,
  fstatSync,
  lstatSync,
  openSync,
  readSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { StringDecoder } from 'node:string_decoder';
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
  buildDelegationGraph,
  hasActiveRunningDescendant,
} from '../../../core/domain/session-delegations';
import {
  extractPromptTitleFromEvent,
  isUserPromptEvent,
} from '../../../core/domain/session-turns';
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
import { loadSessionDelegations } from '../../../core/use-cases/query-events';
import { sha256Hex } from '../../../infrastructure/filesystem';
import { parseAntigravityHookRecord } from './hook-parser';
import {
  applyAntigravityConfiguration,
  previewAntigravityConfiguration,
  resolveAntigravityProjectPaths,
  uninstallAntigravityConfiguration,
} from './hooks-configurator';
import { ADAPTER_VERSION } from './parser-utils';
import {
  ANTIGRAVITY_CAPABILITIES,
  detectAntigravityInstallation,
  discoverProjectTranscripts,
  isSafeExistingTranscriptPath,
} from './session-discovery';
import {
  createTranscriptCorrelationState,
  extractSwarmRoleFromAssignment,
  parseAntigravityTranscriptRecord,
  summarizeTranscriptTailRecord,
  type TranscriptCorrelationState,
} from './transcript-parser';

const CHUNK_SIZE_BYTES = 64 * 1024;
const MAX_BATCH_BYTES = 4 * 1024 * 1024;
const HEADER_BYTES = 512;
const INITIAL_TAIL_READ_BYTES = 16 * 1024;
const MAX_TAIL_READ_BYTES = 512 * 1024;
const NEWLINE_BYTE = 0x0a;
export const FINISHED_TURN_IDLE_MS = 2 * 60 * 1000;
export const ABANDONED_SESSION_IDLE_MS = 15 * 60 * 1000;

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

function readIncrementalLines(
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

interface TranscriptTailInfo {
  readonly mtimeMs: number;
  readonly fileSize: number;
  readonly isFinishedTurn: boolean;
  readonly isWaitingOnBoard?: boolean;
  readonly lastCreatedAt?: string;
}

/**
 * Lê apenas a última linha não-vazia do transcript com janela expansiva
 * (16 KB -> 512 KB) e proteção contra TOCTOU / retrocesso em linha parcial.
 */
function inspectTranscriptTail(
  transcriptPath: string,
  platform: string = process.platform,
): TranscriptTailInfo | null {
  let lstats: ReturnType<typeof lstatSync>;
  try {
    lstats = lstatSync(transcriptPath);
    if (lstats.isSymbolicLink() || !lstats.isFile()) {
      return null;
    }
  } catch {
    return null;
  }

  let fd: number;
  try {
    const noFollowFlag =
      platform !== 'win32' && typeof fsConstants.O_NOFOLLOW === 'number'
        ? fsConstants.O_NOFOLLOW
        : 0;
    fd = openSync(transcriptPath, fsConstants.O_RDONLY | noFollowFlag);
  } catch {
    return null;
  }

  try {
    const stats = fstatSync(fd);
    if (!stats.isFile()) {
      return null;
    }
    if (
      platform !== 'win32' &&
      (stats.ino !== lstats.ino || stats.dev !== lstats.dev)
    ) {
      return null;
    }

    const fileSize = stats.size;
    const mtimeMs = stats.mtimeMs;
    if (fileSize === 0) {
      return { mtimeMs, fileSize, isFinishedTurn: false };
    }

    let windowBytes = Math.min(fileSize, INITIAL_TAIL_READ_BYTES);
    let lastNonEmptyLine: string | null = null;

    while (true) {
      const start = Math.max(0, fileSize - windowBytes);
      const tailText = readRangeFromFd(fd, start, fileSize).toString('utf8');
      const lines = tailText.split('\n');
      // Remove linhas finais em branco para localizar a última linha real do arquivo.
      while (
        lines.length > 0 &&
        (lines[lines.length - 1]?.trim().length ?? 0) === 0
      ) {
        lines.pop();
      }
      if (lines.length === 0) {
        return { mtimeMs, fileSize, isFinishedTurn: false };
      }

      const hasPrecedingNewline = lines.length >= 2;
      if (start === 0 || hasPrecedingNewline) {
        // Quando start > 0 e há ao menos 2 segmentos, o último segmento está completo após um '\n'.
        lastNonEmptyLine = lines[lines.length - 1]?.trim() ?? null;
        break;
      }

      // A última linha excede a janela atual; expande até o teto seguro.
      if (windowBytes >= MAX_TAIL_READ_BYTES || windowBytes >= fileSize) {
        return { mtimeMs, fileSize, isFinishedTurn: false };
      }
      windowBytes = Math.min(fileSize, MAX_TAIL_READ_BYTES, windowBytes * 2);
    }

    if (!lastNonEmptyLine) {
      return { mtimeMs, fileSize, isFinishedTurn: false };
    }

    try {
      const parsed: unknown = JSON.parse(lastNonEmptyLine);
      const summary = summarizeTranscriptTailRecord(parsed);
      if (!summary) {
        return { mtimeMs, fileSize, isFinishedTurn: false };
      }
      return {
        mtimeMs,
        fileSize,
        isFinishedTurn: summary.isFinishedTurn,
        ...(summary.isWaitingOnBoard ? { isWaitingOnBoard: true } : {}),
        ...(summary.createdAt ? { lastCreatedAt: summary.createdAt } : {}),
      };
    } catch {
      // Nunca retrocede para linhas anteriores quando a última linha está parcial/corrompida.
      return { mtimeMs, fileSize, isFinishedTurn: false };
    }
  } finally {
    closeSync(fd);
  }
}

function resolveCompletionTimestamp(
  sessionLastEventAt: string,
  tailCreatedAt: string | undefined,
  nowIso: string,
): string {
  const nowMs = Date.parse(nowIso);
  let bestMs = Date.parse(sessionLastEventAt);
  if (tailCreatedAt) {
    const tailMs = Date.parse(tailCreatedAt);
    if (!Number.isNaN(tailMs) && (Number.isNaN(bestMs) || tailMs > bestMs)) {
      bestMs = tailMs;
    }
  }
  if (Number.isNaN(bestMs)) {
    return nowIso;
  }
  return new Date(Math.min(bestMs, nowMs)).toISOString();
}

function inferConversationIdFromPath(transcriptPath: string): string {
  // .../<conversationId>/.system_generated/logs/transcript.jsonl
  return basename(dirname(dirname(dirname(transcriptPath)))) || 'unknown';
}

function reconstructPendingTools(
  transcriptPath: string,
  upToByteOffset: number,
  projectId: string,
  conversationId: string,
  receivedAt: string,
  initialState?: TranscriptCorrelationState,
  platform: string = process.platform,
): TranscriptCorrelationState {
  const state = initialState ?? createTranscriptCorrelationState();
  if (upToByteOffset <= 0) {
    return state;
  }
  const opened = openSafeTranscriptFd(transcriptPath, platform);
  if (!opened) {
    return state;
  }
  const { fd, stats } = opened;
  const decoder = new StringDecoder('utf8');
  let lineNumber = 0;
  const processLine = (rawPart: string) => {
    lineNumber += 1;
    const line = rawPart.endsWith('\r') ? rawPart.slice(0, -1) : rawPart;
    if (line.trim().length === 0) {
      return;
    }
    try {
      const parsed: unknown = JSON.parse(line);
      parseAntigravityTranscriptRecord(parsed, {
        projectId,
        conversationId,
        sourcePath: transcriptPath,
        detailProfile: 'essential',
        receivedAt,
        state,
        skipToolLifecycleEvents: true,
        lineNumber,
      });
    } catch {
      // Ignora linhas malformadas ao reconstruir fila pendente.
    }
  };
  try {
    const limit = Math.min(Number(stats.size), upToByteOffset);
    let pos = 0;
    let carry = '';
    let skippingOversizedLine = false;
    while (pos < limit) {
      const toRead = Math.min(CHUNK_SIZE_BYTES, limit - pos);
      const buf = Buffer.allocUnsafe(toRead);
      const read = readSync(fd, buf, 0, toRead, pos);
      if (read <= 0) {
        break;
      }
      pos += read;
      const decoded = decoder.write(buf.subarray(0, read));
      if (skippingOversizedLine) {
        const nlIdx = decoded.indexOf('\n');
        if (nlIdx < 0) {
          continue;
        }
        skippingOversizedLine = false;
        carry = decoded.slice(nlIdx + 1);
      } else {
        carry += decoded;
      }
      const parts = carry.split('\n');
      carry = parts.pop() ?? '';
      for (const part of parts) {
        processLine(part);
      }
      if (carry.length > MAX_BATCH_BYTES) {
        carry = '';
        skippingOversizedLine = true;
      }
    }
    const tail = skippingOversizedLine ? '' : carry + decoder.end();
    if (tail.trim().length > 0) {
      processLine(tail);
    }
  } finally {
    closeSync(fd);
  }
  return state;
}

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function openSafeTranscriptFd(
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

function scanTranscriptDelegationEvents(
  transcriptPath: string,
  projectId: string,
  conversationId: string,
  detailProfile: DetailProfile,
  receivedAt: string,
  platform: string = process.platform,
  maxBytes: number = MAX_BATCH_BYTES,
): IngestEventInput[] {
  const state = createTranscriptCorrelationState();
  const collected: IngestEventInput[] = [];
  const opened = openSafeTranscriptFd(transcriptPath, platform);
  if (!opened) {
    return collected;
  }
  const { fd, stats } = opened;
  const decoder = new StringDecoder('utf8');
  let lineNumber = 0;
  const processLine = (rawPart: string) => {
    lineNumber += 1;
    const line = rawPart.endsWith('\r') ? rawPart.slice(0, -1) : rawPart;
    if (line.trim().length === 0) {
      return;
    }
    try {
      const parsed: unknown = JSON.parse(line);
      const events = parseAntigravityTranscriptRecord(parsed, {
        projectId,
        conversationId,
        sourcePath: transcriptPath,
        detailProfile,
        receivedAt,
        state,
        skipToolLifecycleEvents: true,
        lineNumber,
      });
      for (const ev of events) {
        if (
          ev.type === CANONICAL_EVENT_TYPES.AGENT_DELEGATED ||
          ev.type === CANONICAL_EVENT_TYPES.AGENT_STARTED ||
          ev.type === CANONICAL_EVENT_TYPES.AGENT_COMPLETED ||
          ev.type === CANONICAL_EVENT_TYPES.SESSION_COMPLETED ||
          (ev.type === CANONICAL_EVENT_TYPES.AGENT_MESSAGE_SENT &&
            ev.nativeId?.includes(':delegation-prompt:'))
        ) {
          collected.push(ev);
        }
      }
    } catch {
      // Ignora linhas malformadas no backfill de delegações.
    }
  };
  try {
    const limit = Math.min(Number(stats.size), maxBytes);
    let pos = 0;
    let carry = '';
    while (pos < limit) {
      const toRead = Math.min(CHUNK_SIZE_BYTES, limit - pos);
      const buf = Buffer.allocUnsafe(toRead);
      const read = readSync(fd, buf, 0, toRead, pos);
      if (read <= 0) {
        break;
      }
      pos += read;
      const text = carry + decoder.write(buf.subarray(0, read));
      const parts = text.split('\n');
      carry = parts.pop() ?? '';
      for (const part of parts) {
        processLine(part);
      }
    }
    const remainingTail = carry + decoder.end();
    if (remainingTail.trim().length > 0) {
      processLine(remainingTail);
    }
  } finally {
    closeSync(fd);
  }
  return collected;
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
  readonly #transcriptStates = new Map<
    string,
    { byteOffset: number; state: TranscriptCorrelationState }
  >();
  readonly #backfillCheckedCounts = new Map<string, number>();
  readonly #delegationBackfillChecked = new Map<string, number>();
  readonly #parentSwarmBackfillOffsets = new Map<string, number>();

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
      options.locale,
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
    const nowDate = this.#now();
    const nowIso = nowDate.toISOString();
    const nowMs = nowDate.getTime();
    const paths = resolveAntigravityProjectPaths(project, this.#dataDir);

    let eventsAccepted = 0;
    let duplicatesSkipped = 0;
    let diagnosticsEmitted = 0;
    let sourcesRead = 0;

    // Deduplica por conversationId (case-insensitive no Windows) para evitar leitura dupla.
    const linkedTranscripts = new Map<
      string,
      { readonly conversationId: string; readonly transcriptPath: string }
    >();
    const normalizeConvKey = (id: string) =>
      this.#platform === 'win32' ? id.toLowerCase() : id;
    const sessionsWithHookTools = new Set<string>();
    const sessionsWithPendingTranscriptBytes = new Set<string>();

    // 1. Ler stream de hooks do projeto.
    const hookSourceKey = `antigravity:hooks:${project.id}`;
    const hookRead = readIncrementalLines(
      paths.streamFilePath,
      hookSourceKey,
      project.id,
      this.#persistence.cursors.findByKey(hookSourceKey),
      nowIso,
      this.#platform,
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
          if (out.hasToolHook && out.conversationId) {
            sessionsWithHookTools.add(out.conversationId);
          }
          if (
            out.discoveredTranscriptPath &&
            isSafeExistingTranscriptPath(
              out.discoveredTranscriptPath,
              this.#geminiHomeDir,
              this.#platform,
            )
          ) {
            const convId = inferConversationIdFromPath(
              out.discoveredTranscriptPath,
            );
            linkedTranscripts.set(normalizeConvKey(convId), {
              conversationId: convId,
              transcriptPath: out.discoveredTranscriptPath,
            });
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
      if (hookRead.oversizedLinesSkipped > 0) {
        diagnosticsEmitted += hookRead.oversizedLinesSkipped;
        hookEvents.push(
          this.#diagnosticEvent(
            project.id,
            paths.streamFilePath,
            hookRead.nextCursor.lineNumber,
            nowIso,
            'OVERSIZED_RECORD_SKIPPED',
          ),
        );
      }
      const res = this.#ingestEvents.execute(hookEvents, {
        cursor: hookRead.nextCursor,
      });
      eventsAccepted += res.acceptedCount;
      duplicatesSkipped += res.duplicateCount;
      diagnosticsEmitted += this.#recordRejectedDiagnostics(
        project.id,
        paths.streamFilePath,
        hookRead.nextCursor.lineNumber,
        nowIso,
        res.rejected.length,
      );
    }

    // 2. Descobrir transcripts em andamento no diretório brain do Antigravity.
    const discovered = discoverProjectTranscripts(
      this.#geminiHomeDir,
      project.rootPath,
      this.#platform,
    );
    for (const item of discovered) {
      const key = normalizeConvKey(item.conversationId);
      if (!linkedTranscripts.has(key)) {
        linkedTranscripts.set(key, {
          conversationId: item.conversationId,
          transcriptPath: item.transcriptPath,
        });
      }
    }

    const inspectedTranscriptBySession = new Map<string, string>();
    for (const {
      conversationId,
      transcriptPath,
    } of linkedTranscripts.values()) {
      if (
        !isSafeExistingTranscriptPath(
          transcriptPath,
          this.#geminiHomeDir,
          this.#platform,
        )
      ) {
        continue;
      }
      const existingSession =
        this.#persistence.sessions.findById(conversationId);
      if (existingSession && existingSession.projectId !== project.id) {
        continue;
      }
      inspectedTranscriptBySession.set(conversationId, transcriptPath);
      const sourceKey = `antigravity:transcript:${project.id}:${conversationId}`;
      const existingCursor = this.#persistence.cursors.findByKey(sourceKey);
      const tRead = readIncrementalLines(
        transcriptPath,
        sourceKey,
        project.id,
        existingCursor,
        nowIso,
        this.#platform,
      );
      if (!tRead?.changed) {
        continue;
      }
      if (
        tRead.hasMoreBytes &&
        (tRead.lines.length > 0 || tRead.oversizedLinesSkipped > 0)
      ) {
        sessionsWithPendingTranscriptBytes.add(conversationId);
      }
      sourcesRead += 1;
      let state: TranscriptCorrelationState;
      if (tRead.resetDetected) {
        state = createTranscriptCorrelationState();
        this.#hydrateSwarmWorkers(project.id, conversationId, state);
      } else {
        const cached = this.#transcriptStates.get(sourceKey);
        if (cached && cached.byteOffset === (existingCursor?.byteOffset ?? 0)) {
          // Clona o estado cacheado para que exceções em `execute()` nunca corrompam o cache.
          state = {
            pendingTools: [...cached.state.pendingTools],
            swarmWorkersByName: new Map(cached.state.swarmWorkersByName),
            ...(cached.state.lastStepIndex !== undefined
              ? { lastStepIndex: cached.state.lastStepIndex }
              : {}),
          };
        } else if (existingCursor && existingCursor.byteOffset > 0) {
          const hydrated = createTranscriptCorrelationState();
          this.#hydrateSwarmWorkers(project.id, conversationId, hydrated);
          state = reconstructPendingTools(
            transcriptPath,
            existingCursor.byteOffset,
            project.id,
            conversationId,
            nowIso,
            hydrated,
            this.#platform,
          );
        } else {
          state = createTranscriptCorrelationState();
          this.#hydrateSwarmWorkers(project.id, conversationId, state);
        }
      }

      const skipToolLifecycleEvents =
        sessionsWithHookTools.has(conversationId) ||
        (integration?.enabled === true &&
          this.#hasPersistedHookToolEvents(project.id, conversationId));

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
            skipToolLifecycleEvents,
            lineNumber,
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
      if (tRead.oversizedLinesSkipped > 0) {
        diagnosticsEmitted += tRead.oversizedLinesSkipped;
        tEvents.push(
          this.#diagnosticEvent(
            project.id,
            transcriptPath,
            tRead.nextCursor.lineNumber,
            nowIso,
            'OVERSIZED_RECORD_SKIPPED',
          ),
        );
      }

      const res = this.#ingestEvents.execute(tEvents, {
        cursor: tRead.nextCursor,
      });
      this.#transcriptStates.set(sourceKey, {
        byteOffset: tRead.nextCursor.byteOffset,
        state,
      });
      eventsAccepted += res.acceptedCount;
      duplicatesSkipped += res.duplicateCount;
      diagnosticsEmitted += this.#recordRejectedDiagnostics(
        project.id,
        transcriptPath,
        tRead.nextCursor.lineNumber,
        nowIso,
        res.rejected.length,
      );
    }

    // 2.5. Backfill idempotente de delegações ausentes (ex.: sessões de swarm já ingeridas antes do suporte).
    const delegationBackfill = this.#backfillMissingDelegations(
      project.id,
      inspectedTranscriptBySession,
      detailProfile,
      nowMs,
      nowIso,
    );
    eventsAccepted += delegationBackfill.acceptedCount;
    duplicatesSkipped += delegationBackfill.duplicateCount;
    diagnosticsEmitted += delegationBackfill.diagnosticsEmitted;

    // 3. Reconciliar sessões Antigravity presas em `running` (ex.: históricas sem hook `Stop`).
    const reconciled = this.#reconcileStaleRunningSessions(
      project.id,
      inspectedTranscriptBySession,
      sessionsWithPendingTranscriptBytes,
      nowMs,
      nowIso,
    );
    eventsAccepted += reconciled.acceptedCount;
    duplicatesSkipped += reconciled.duplicateCount;
    diagnosticsEmitted += reconciled.diagnosticsEmitted;

    // 4. Preencher títulos ausentes em sessões históricas a partir do primeiro prompt do usuário.
    this.#backfillMissingSessionTitles(project.id, detailProfile, nowIso);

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
    this.#clearProjectCaches(project.id);
  }

  #clearProjectCaches(projectId: string): void {
    const transcriptPrefix = `antigravity:transcript:${projectId}:`;
    for (const key of this.#transcriptStates.keys()) {
      if (key.startsWith(transcriptPrefix)) {
        this.#transcriptStates.delete(key);
      }
    }
    const projectPrefix = `${projectId}:`;
    for (const key of this.#backfillCheckedCounts.keys()) {
      if (key.startsWith(projectPrefix)) {
        this.#backfillCheckedCounts.delete(key);
      }
    }
    for (const key of this.#delegationBackfillChecked.keys()) {
      if (key.startsWith(projectPrefix)) {
        this.#delegationBackfillChecked.delete(key);
      }
    }
    for (const key of this.#parentSwarmBackfillOffsets.keys()) {
      if (key.startsWith(projectPrefix)) {
        this.#parentSwarmBackfillOffsets.delete(key);
      }
    }
  }

  #pruneProjectCache(
    cache: Map<string, number>,
    projectId: string,
    liveSessionIds: ReadonlySet<string>,
  ): void {
    const prefix = `${projectId}:`;
    for (const key of cache.keys()) {
      if (
        key.startsWith(prefix) &&
        !liveSessionIds.has(key.slice(prefix.length))
      ) {
        cache.delete(key);
      }
    }
  }

  #reconcileStaleRunningSessions(
    projectId: string,
    inspectedTranscriptBySession: ReadonlyMap<string, string>,
    sessionsWithPendingTranscriptBytes: ReadonlySet<string>,
    nowMs: number,
    nowIso: string,
  ): {
    readonly acceptedCount: number;
    readonly duplicateCount: number;
    readonly diagnosticsEmitted: number;
  } {
    const allProjectSessions =
      this.#persistence.sessions.listByProject(projectId);
    const runningSessions = allProjectSessions.filter(
      (session) =>
        session.harness === 'antigravity' && session.status === 'running',
    );
    if (runningSessions.length === 0) {
      return { acceptedCount: 0, duplicateCount: 0, diagnosticsEmitted: 0 };
    }

    const activeRunningIds = new Set<string>(
      allProjectSessions
        .filter((session) => session.status === 'running')
        .map((session) => session.id),
    );
    const delegationGraph = buildDelegationGraph(
      loadSessionDelegations(this.#persistence.events, projectId),
    );

    interface EvaluatedCandidate {
      readonly session: (typeof runningSessions)[number];
      readonly candidatePath?: string;
      readonly sourceKey: string;
      readonly cursorOffset: number;
      readonly idleMs: number;
      readonly tail: TranscriptTailInfo | null;
      reason: string | null;
      deferredPendingCheck: boolean;
    }

    const resolveDeferredPendingCheck = (
      candidate: EvaluatedCandidate,
    ): void => {
      if (!candidate.deferredPendingCheck) {
        return;
      }
      candidate.deferredPendingCheck = false;
      const { session, candidatePath, sourceKey, cursorOffset, idleMs } =
        candidate;
      const cachedEntry = this.#transcriptStates.get(sourceKey);
      let state =
        cachedEntry && cachedEntry.byteOffset === cursorOffset
          ? cachedEntry.state
          : undefined;
      if (!state && candidatePath && cursorOffset > 0) {
        const hydrated = createTranscriptCorrelationState();
        this.#hydrateSwarmWorkers(projectId, session.id, hydrated);
        state = reconstructPendingTools(
          candidatePath,
          cursorOffset,
          projectId,
          session.id,
          nowIso,
          hydrated,
          this.#platform,
        );
        this.#transcriptStates.set(sourceKey, {
          byteOffset: cursorOffset,
          state,
        });
      }
      const hasOpenPendingTools = (state?.pendingTools.length ?? 0) > 0;
      if (!hasOpenPendingTools) {
        candidate.reason = 'transcript-finished-idle';
      } else if (idleMs >= ABANDONED_SESSION_IDLE_MS) {
        candidate.reason = 'transcript-inactive';
      }
    };

    const evaluateSession = (
      session: (typeof runningSessions)[number],
    ): EvaluatedCandidate => {
      const sourceKey = `antigravity:transcript:${projectId}:${session.id}`;
      const cursor = this.#persistence.cursors.findByKey(sourceKey);
      const cursorOffset = cursor?.byteOffset ?? 0;
      const candidatePath =
        inspectedTranscriptBySession.get(session.id) ??
        (cursor?.sourcePath &&
        isSafeExistingTranscriptPath(
          cursor.sourcePath,
          this.#geminiHomeDir,
          this.#platform,
        )
          ? cursor.sourcePath
          : undefined);

      const tail = candidatePath
        ? inspectTranscriptTail(candidatePath, this.#platform)
        : null;
      const lastEventMs = Date.parse(session.lastEventAt);

      let reason: string | null = null;
      let deferredPendingCheck = false;
      let idleMs = 0;
      if (tail) {
        const lastActivityMs = Number.isNaN(lastEventMs)
          ? tail.mtimeMs
          : Math.max(tail.mtimeMs, lastEventMs);
        idleMs = nowMs - lastActivityMs;
        const hasUnreadBytes = cursorOffset < tail.fileSize;
        const activelyAdvancingBacklog = sessionsWithPendingTranscriptBytes.has(
          session.id,
        );

        if (hasUnreadBytes) {
          // Bloqueia reconciliação de fim de turno/swarm enquanto houver bytes pendentes no transcript,
          // mas permite fallback por abandono se o arquivo estiver ocioso e o cursor não avançou (ex.: cauda truncada >= 4 MB sem '\n').
          if (
            !activelyAdvancingBacklog &&
            idleMs >= ABANDONED_SESSION_IDLE_MS
          ) {
            reason = 'transcript-inactive';
          }
        } else {
          let transcriptCoversLastEvent =
            Number.isNaN(lastEventMs) || tail.mtimeMs >= lastEventMs;

          // Se o único evento após `tail.mtimeMs` for `PHASE_CHANGED(waiting)` ou `ADAPTER_DIAGNOSTIC`
          // (ex.: hook `Stop(fullyIdle: false)` gravado logo após `PLANNER_RESPONSE`), o turno segue coberto.
          if (
            !transcriptCoversLastEvent &&
            tail.isFinishedTurn &&
            idleMs >= FINISHED_TURN_IDLE_MS
          ) {
            transcriptCoversLastEvent = this.#onlyWaitingOrDiagnosticAfter(
              projectId,
              session.id,
              tail.mtimeMs,
            );
          }

          if (
            tail.isFinishedTurn &&
            transcriptCoversLastEvent &&
            idleMs >= FINISHED_TURN_IDLE_MS
          ) {
            // Adia `reconstructPendingTools` enquanto o pai aguarda subagentes ativos,
            // preservando resolução preguiçosa no loop folha-primeiro e no breaker de ciclos (`A <-> B`).
            const hasRunningDesc = hasActiveRunningDescendant(
              session.id,
              delegationGraph,
              activeRunningIds,
            );
            if (hasRunningDesc) {
              deferredPendingCheck = true;
            } else {
              const draft: EvaluatedCandidate = {
                session,
                ...(candidatePath ? { candidatePath } : {}),
                sourceKey,
                cursorOffset,
                idleMs,
                tail,
                reason: null,
                deferredPendingCheck: true,
              };
              resolveDeferredPendingCheck(draft);
              reason = draft.reason;
            }
          } else if (tail.isWaitingOnBoard && idleMs >= FINISHED_TURN_IDLE_MS) {
            const parents = delegationGraph.parentsByChild.get(session.id);
            const hasActiveParent =
              parents !== undefined &&
              [...parents].some((parentId) => activeRunningIds.has(parentId));
            if (parents && parents.size > 0 && !hasActiveParent) {
              reason = 'swarm-worker-parked';
            } else if (idleMs >= ABANDONED_SESSION_IDLE_MS) {
              reason = 'transcript-inactive';
            }
          } else if (idleMs >= ABANDONED_SESSION_IDLE_MS) {
            reason = 'transcript-inactive';
          }
        }
      } else if (
        !Number.isNaN(lastEventMs) &&
        nowMs - lastEventMs >= ABANDONED_SESSION_IDLE_MS
      ) {
        reason = 'session-inactive';
      }

      return {
        session,
        ...(candidatePath ? { candidatePath } : {}),
        sourceKey,
        cursorOffset,
        idleMs,
        tail,
        reason,
        deferredPendingCheck,
      };
    };

    const completionEvents: IngestEventInput[] = [];
    const emitCompletion = (candidate: EvaluatedCandidate): void => {
      if (!candidate.reason) {
        return;
      }
      const { session, candidatePath, tail, reason } = candidate;
      const occurredAt = resolveCompletionTimestamp(
        session.lastEventAt,
        tail?.lastCreatedAt,
        nowIso,
      );
      const watermark = tail
        ? `size:${tail.fileSize}:ev:${session.eventCount}`
        : `ev:${session.eventCount}`;

      activeRunningIds.delete(session.id);
      this.#transcriptStates.delete(candidate.sourceKey);
      completionEvents.push({
        nativeId: `ag:${session.id}:inferred-completed:${watermark}`,
        source: {
          harness: 'antigravity',
          adapterVersion: ADAPTER_VERSION,
          originalEventType: 'transcript:inferred:completed',
          ...(candidatePath ? { sourcePath: candidatePath } : {}),
        },
        projectId,
        sessionId: session.id,
        occurredAt,
        receivedAt: nowIso,
        actor: { id: session.id, kind: 'agent' },
        type: CANONICAL_EVENT_TYPES.SESSION_COMPLETED,
        data: {
          terminationReason: reason,
          inferred: true,
        },
        fidelity: 'inferred',
      });
    };

    const evaluated = new Map<string, EvaluatedCandidate>();
    for (const session of runningSessions) {
      evaluated.set(session.id, evaluateSession(session));
    }

    const remaining = new Set<string>(evaluated.keys());

    // Passos folha-primeiro: reconcilia sessões sem descendentes ativos (em qualquer profundidade).
    for (
      let pass = 0;
      pass < runningSessions.length && remaining.size > 0;
      pass += 1
    ) {
      let progressed = false;
      for (const sessionId of [...remaining]) {
        if (
          hasActiveRunningDescendant(
            sessionId,
            delegationGraph,
            activeRunningIds,
          )
        ) {
          continue;
        }
        remaining.delete(sessionId);
        const candidate = evaluated.get(sessionId);
        if (candidate) {
          resolveDeferredPendingCheck(candidate);
          if (candidate.reason) {
            emitCompletion(candidate);
            progressed = true;
          }
        }
      }
      if (!progressed) {
        break;
      }
    }

    // Quebra ciclos puros de delegação ociosa (`A <-> B`): se todas as sessões restantes elegíveis
    // não possuírem nenhum descendente realmente ativo fora do conjunto elegível, reconcilia-as.
    if (remaining.size > 0) {
      // Avalia candidatos adiados que participem de ciclo mútuo antes de montar `eligibleCycleIds`.
      const candidateCyclePool = new Set<string>();
      for (const sessionId of remaining) {
        const candidate = evaluated.get(sessionId);
        if (candidate && (candidate.reason || candidate.deferredPendingCheck)) {
          candidateCyclePool.add(sessionId);
        }
      }
      const eligibleCycleIds = new Set<string>();
      for (const sessionId of candidateCyclePool) {
        const candidate = evaluated.get(sessionId);
        if (!candidate) {
          continue;
        }
        if (
          candidate.deferredPendingCheck &&
          !hasActiveRunningDescendant(
            sessionId,
            delegationGraph,
            activeRunningIds,
            candidateCyclePool,
          )
        ) {
          resolveDeferredPendingCheck(candidate);
        }
        if (candidate.reason) {
          eligibleCycleIds.add(sessionId);
        }
      }
      for (const sessionId of eligibleCycleIds) {
        if (
          !hasActiveRunningDescendant(
            sessionId,
            delegationGraph,
            activeRunningIds,
            eligibleCycleIds,
          )
        ) {
          const candidate = evaluated.get(sessionId);
          if (candidate) {
            emitCompletion(candidate);
          }
        }
      }
    }

    if (completionEvents.length === 0) {
      return { acceptedCount: 0, duplicateCount: 0, diagnosticsEmitted: 0 };
    }

    const res = this.#ingestEvents.execute(completionEvents);
    const diagnosticsEmitted = this.#recordRejectedDiagnostics(
      projectId,
      `antigravity:reconcile:${projectId}`,
      0,
      nowIso,
      res.rejected.length,
    );
    return {
      acceptedCount: res.acceptedCount,
      duplicateCount: res.duplicateCount,
      diagnosticsEmitted,
    };
  }

  #hydrateSwarmWorkers(
    projectId: string,
    sessionId: string,
    state: TranscriptCorrelationState,
  ): void {
    // Percorre em ordem descendente e grava apenas a ocorrência mais recente de cada role,
    // suportando >200 delegações sem perder workers recentes ou nomes reutilizados.
    const seenRoles = new Set<string>();
    const delegations = this.#persistence.events.query({
      projectId,
      sessionId,
      type: CANONICAL_EVENT_TYPES.AGENT_DELEGATED,
      order: 'desc',
      limit: 500,
    });
    for (const { event } of delegations) {
      const role =
        typeof event.data.role === 'string' ? event.data.role.trim() : '';
      const childId =
        typeof event.data.toAgentId === 'string'
          ? event.data.toAgentId.trim()
          : '';
      if (
        role.length > 0 &&
        childId.length > 0 &&
        childId !== sessionId &&
        !seenRoles.has(role)
      ) {
        seenRoles.add(role);
        state.swarmWorkersByName.set(role, childId);
      }
    }
  }

  #backfillMissingDelegations(
    projectId: string,
    inspectedTranscriptBySession: ReadonlyMap<string, string>,
    detailProfile: DetailProfile,
    nowMs: number,
    nowIso: string,
  ): {
    readonly acceptedCount: number;
    readonly duplicateCount: number;
    readonly diagnosticsEmitted: number;
  } {
    const allSessions = this.#persistence.sessions.listByProject(projectId);
    const liveSessionIds = new Set(allSessions.map((session) => session.id));
    this.#pruneProjectCache(
      this.#delegationBackfillChecked,
      projectId,
      liveSessionIds,
    );
    this.#pruneProjectCache(
      this.#parentSwarmBackfillOffsets,
      projectId,
      liveSessionIds,
    );
    const transcriptPrefix = `antigravity:transcript:${projectId}:`;
    for (const key of this.#transcriptStates.keys()) {
      if (
        key.startsWith(transcriptPrefix) &&
        !liveSessionIds.has(key.slice(transcriptPrefix.length))
      ) {
        this.#transcriptStates.delete(key);
      }
    }
    const agSessions = allSessions.filter(
      (session) => session.harness === 'antigravity',
    );
    if (agSessions.length === 0) {
      return { acceptedCount: 0, duplicateCount: 0, diagnosticsEmitted: 0 };
    }

    const agSessionById = new Map(agSessions.map((s) => [s.id, s]));
    let delegationGraph = buildDelegationGraph(
      loadSessionDelegations(this.#persistence.events, projectId),
    );
    const promptEvents = this.#persistence.events.listUserPromptEvents
      ? this.#persistence.events.listUserPromptEvents(projectId)
      : [];
    const sessionsWithPrompts = new Set<string>();
    for (const record of promptEvents) {
      if (record.event.sessionId) {
        sessionsWithPrompts.add(record.event.sessionId);
      }
    }

    let acceptedCount = 0;
    let duplicateCount = 0;
    let diagnosticsEmitted = 0;
    const scannedParents = new Set<string>();

    for (const session of agSessions) {
      if (delegationGraph.delegatedSubagentIds.has(session.id)) {
        continue;
      }
      if (sessionsWithPrompts.has(session.id)) {
        continue;
      }
      const checkKey = `${projectId}:${session.id}`;
      if (
        this.#delegationBackfillChecked.get(checkKey) === session.eventCount
      ) {
        continue;
      }

      const initialEvents = this.#persistence.events.query({
        projectId,
        sessionId: session.id,
        type: CANONICAL_EVENT_TYPES.AGENT_MESSAGE_RECEIVED,
        order: 'asc',
        limit: 10,
      });
      const sysMsgRecord = initialEvents.find(
        ({ event }) =>
          event.source.originalEventType ===
            'transcript:SYSTEM:SYSTEM_MESSAGE' &&
          typeof event.data.fromAgentId === 'string' &&
          UUID_REGEX.test(event.data.fromAgentId) &&
          event.data.fromAgentId !== session.id,
      );
      if (!sysMsgRecord) {
        this.#delegationBackfillChecked.set(checkKey, session.eventCount);
        continue;
      }

      const parentId = String(sysMsgRecord.event.data.fromAgentId);
      const parentSession = agSessionById.get(parentId);
      if (!parentSession) {
        continue;
      }

      const parentSourceKey = `antigravity:transcript:${projectId}:${parentId}`;
      const parentCursor = this.#persistence.cursors.findByKey(parentSourceKey);
      const parentPath =
        inspectedTranscriptBySession.get(parentId) ??
        (parentCursor?.sourcePath &&
        isSafeExistingTranscriptPath(
          parentCursor.sourcePath,
          this.#geminiHomeDir,
          this.#platform,
        )
          ? parentCursor.sourcePath
          : undefined);
      const parentOffset = parentCursor?.byteOffset ?? 0;

      if (!scannedParents.has(parentId)) {
        scannedParents.add(parentId);
        const offsetKey = `${projectId}:${parentId}`;
        if (
          parentPath &&
          this.#parentSwarmBackfillOffsets.get(offsetKey) !== parentOffset
        ) {
          this.#parentSwarmBackfillOffsets.set(offsetKey, parentOffset);
          const scanned = scanTranscriptDelegationEvents(
            parentPath,
            projectId,
            parentId,
            detailProfile,
            nowIso,
            this.#platform,
          );
          if (scanned.length > 0) {
            const res = this.#ingestEvents.execute(scanned);
            acceptedCount += res.acceptedCount;
            duplicateCount += res.duplicateCount;
            diagnosticsEmitted += this.#recordRejectedDiagnostics(
              projectId,
              parentPath,
              0,
              nowIso,
              res.rejected.length,
            );
            delegationGraph = buildDelegationGraph(
              loadSessionDelegations(this.#persistence.events, projectId),
            );
          }
        }
      }

      if (delegationGraph.delegatedSubagentIds.has(session.id)) {
        this.#delegationBackfillChecked.set(checkKey, session.eventCount);
        continue;
      }

      // Evita duplicar `derived` + `native` durante corrida de flush normal: só emite fallback
      // derivado quando o pai não estiver mais rodando ou estiver ocioso >= FINISHED_TURN_IDLE_MS.
      const parentLastMs = Date.parse(parentSession.lastEventAt);
      const parentStillFlushing =
        parentPath !== undefined &&
        parentSession.status === 'running' &&
        !Number.isNaN(parentLastMs) &&
        nowMs - parentLastMs < FINISHED_TURN_IDLE_MS;
      if (parentStillFlushing) {
        continue;
      }

      const msgBody =
        typeof sysMsgRecord.event.data.content === 'string'
          ? sysMsgRecord.event.data.content
          : typeof sysMsgRecord.event.data.summary === 'string'
            ? sysMsgRecord.event.data.summary
            : undefined;
      const role = extractSwarmRoleFromAssignment(msgBody) ?? 'subagent';
      const fallbackEvents: IngestEventInput[] = [
        {
          nativeId: `ag:${parentId}:backfill-delegated:${session.id}`,
          source: {
            harness: 'antigravity',
            adapterVersion: ADAPTER_VERSION,
            originalEventType: 'transcript:backfill:delegation',
          },
          projectId,
          sessionId: parentId,
          occurredAt: sysMsgRecord.event.occurredAt,
          receivedAt: nowIso,
          actor: { id: parentId, kind: 'agent' },
          type: CANONICAL_EVENT_TYPES.AGENT_DELEGATED,
          data: {
            fromAgentId: parentId,
            toAgentId: session.id,
            role,
            typeName: role === 'subagent' ? 'subagent' : 'swarm-worker',
          },
          fidelity: 'derived',
        },
        {
          nativeId: `ag:${parentId}:backfill-subagent-started:${session.id}`,
          source: {
            harness: 'antigravity',
            adapterVersion: ADAPTER_VERSION,
            originalEventType: 'transcript:backfill:delegation',
          },
          projectId,
          sessionId: parentId,
          occurredAt: sysMsgRecord.event.occurredAt,
          receivedAt: nowIso,
          actor: { id: session.id, label: role, kind: 'subagent' },
          type: CANONICAL_EVENT_TYPES.AGENT_STARTED,
          data: {
            parentAgentId: parentId,
            role,
          },
          fidelity: 'derived',
        },
      ];
      const res = this.#ingestEvents.execute(fallbackEvents);
      acceptedCount += res.acceptedCount;
      duplicateCount += res.duplicateCount;
      diagnosticsEmitted += this.#recordRejectedDiagnostics(
        projectId,
        `antigravity:backfill:${projectId}`,
        0,
        nowIso,
        res.rejected.length,
      );
      delegationGraph = buildDelegationGraph(
        loadSessionDelegations(this.#persistence.events, projectId),
      );
      this.#delegationBackfillChecked.set(checkKey, session.eventCount);
    }

    return { acceptedCount, duplicateCount, diagnosticsEmitted };
  }

  #onlyWaitingOrDiagnosticAfter(
    projectId: string,
    sessionId: string,
    tailMtimeMs: number,
  ): boolean {
    const afterEvents = this.#persistence.events.query({
      projectId,
      sessionId,
      fromOccurredAt: new Date(tailMtimeMs + 1).toISOString(),
      order: 'desc',
      limit: 50,
    });
    if (afterEvents.length === 0) {
      return true;
    }
    if (afterEvents.length >= 50) {
      return false;
    }
    return afterEvents.every(
      ({ event }) =>
        event.type === CANONICAL_EVENT_TYPES.ADAPTER_DIAGNOSTIC ||
        (event.type === CANONICAL_EVENT_TYPES.PHASE_CHANGED &&
          event.data.phase === 'waiting'),
    );
  }

  #backfillMissingSessionTitles(
    projectId: string,
    detailProfile: DetailProfile,
    nowIso: string,
  ): void {
    // Perfil `essential` garante "Sem texto de mensagens" — nunca persiste texto de prompt em `sessions.title`.
    if (detailProfile === 'essential') {
      return;
    }
    const allProjectSessions =
      this.#persistence.sessions.listByProject(projectId);
    this.#pruneProjectCache(
      this.#backfillCheckedCounts,
      projectId,
      new Set(allProjectSessions.map((session) => session.id)),
    );
    const untitled = allProjectSessions.filter(
      (session) =>
        session.harness === 'antigravity' &&
        (!session.title || session.title.trim().length === 0),
    );
    for (const session of untitled) {
      const checkKey = `${projectId}:${session.id}`;
      if (this.#backfillCheckedCounts.get(checkKey) === session.eventCount) {
        continue;
      }
      const promptEvents = this.#persistence.events.listUserPromptEvents
        ? this.#persistence.events.listUserPromptEvents(projectId, session.id)
        : this.#persistence.events
            .query({
              projectId,
              sessionId: session.id,
              type: CANONICAL_EVENT_TYPES.AGENT_MESSAGE_RECEIVED,
              order: 'asc',
              limit: 20,
            })
            .filter((record) => isUserPromptEvent(record.event));
      const firstPrompt = promptEvents[0];
      const derivedTitle = firstPrompt
        ? extractPromptTitleFromEvent(firstPrompt.event)
        : undefined;
      if (!derivedTitle) {
        this.#backfillCheckedCounts.set(checkKey, session.eventCount);
        continue;
      }
      this.#backfillCheckedCounts.delete(checkKey);
      this.#persistence.sessions.save({
        ...session,
        title: derivedTitle,
        updatedAt: nowIso,
      });
    }
  }

  #hasPersistedHookToolEvents(projectId: string, sessionId: string): boolean {
    for (const type of [
      CANONICAL_EVENT_TYPES.TOOL_STARTED,
      CANONICAL_EVENT_TYPES.TOOL_COMPLETED,
      CANONICAL_EVENT_TYPES.TOOL_FAILED,
    ]) {
      const existing = this.#persistence.events.query({
        projectId,
        sessionId,
        type,
        order: 'desc',
        limit: 50,
      });
      if (
        existing.some((row) =>
          row.event.source.originalEventType?.startsWith('hook:'),
        )
      ) {
        return true;
      }
    }
    return false;
  }

  #recordRejectedDiagnostics(
    projectId: string,
    sourcePath: string,
    lineNumber: number,
    nowIso: string,
    rejectedCount: number,
  ): number {
    if (rejectedCount <= 0) {
      return 0;
    }
    this.#ingestEvents.execute([
      {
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
        data: { code: 'EVENTS_REJECTED', count: rejectedCount, sourcePath },
        fidelity: 'derived',
      },
    ]);
    return rejectedCount;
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
