import type {
  AdapterCapabilities,
  AdapterSyncSummary,
  ConfigurationPreview,
  DetailProfile,
  HarnessDetectionResult,
  IntegrationHarnessId,
  ProjectIntegrationRecord,
} from '../../../core/domain/integration';
import type { ProjectRecord } from '../../../core/domain/project';
import {
  buildDelegationGraph,
  hasActiveRunningDescendant,
} from '../../../core/domain/session-delegations';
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
import { readIncrementalLines } from './jsonl-reader';
import { isRealDirectory, type TranscriptSource } from './source-files';

const FINISHED_TURN_IDLE_MS = 2 * 60 * 1000;
const ABANDONED_SESSION_IDLE_MS = 15 * 60 * 1000;
/** Limita o trabalho síncrono de cada ciclo; o restante continua no próximo a partir do cursor. */
const MAX_SYNC_BYTES = 32 * 1024 * 1024;

export interface TranscriptRecordContext {
  readonly projectId: string;
  readonly source: TranscriptSource;
  readonly detailProfile: DetailProfile;
  readonly receivedAt: string;
  readonly lineNumber: number;
}

/** Parte específica de cada harness: onde estão os transcripts e como traduzi-los. */
export interface TranscriptHarness<State> {
  readonly id: Exclude<IntegrationHarnessId, 'antigravity'>;
  readonly displayName: string;
  readonly adapterVersion: string;
  readonly capabilities: AdapterCapabilities;
  /** Diretórios locais cuja existência indica instalação do harness. */
  readonly installationPaths: readonly string[];
  discover(project: ProjectRecord): readonly TranscriptSource[];
  createState(source: TranscriptSource): State;
  /** Traduz um registro e atualiza `state`. */
  parse(
    record: unknown,
    state: State,
    context: TranscriptRecordContext,
  ): IngestEventInput[];
  /** Verdadeiro quando o último turno terminou e não há ferramenta em aberto. */
  isTurnFinished(state: State): boolean;
}

export interface PassiveTranscriptAdapterOptions {
  readonly persistence: PersistencePort;
  readonly ingestEvents: IngestEventsUseCase;
  readonly now?: () => Date;
  readonly platform?: string;
}

interface SyncTotals {
  eventsAccepted: number;
  duplicatesSkipped: number;
  diagnosticsEmitted: number;
  sourcesRead: number;
}

/**
 * Adaptador somente leitura: acompanha os transcripts que o próprio harness grava,
 * sem alterar arquivos do projeto ou do harness.
 */
export class PassiveTranscriptAdapter<State> implements HarnessAdapterPort {
  readonly id: IntegrationHarnessId;
  readonly displayName: string;

  readonly #harness: TranscriptHarness<State>;
  readonly #persistence: PersistencePort;
  readonly #ingestEvents: IngestEventsUseCase;
  readonly #now: () => Date;
  readonly #platform: string;
  readonly #states = new Map<string, { byteOffset: number; state: State }>();
  readonly #linkedSessions = new Set<string>();

  constructor(
    harness: TranscriptHarness<State>,
    options: PassiveTranscriptAdapterOptions,
  ) {
    this.id = harness.id;
    this.displayName = harness.displayName;
    this.#harness = harness;
    this.#persistence = options.persistence;
    this.#ingestEvents = options.ingestEvents;
    this.#now = options.now ?? (() => new Date());
    this.#platform = options.platform ?? process.platform;
  }

  detect(): HarnessDetectionResult {
    const detectedPaths =
      this.#harness.installationPaths.filter(isRealDirectory);
    return {
      detected: detectedPaths.length > 0,
      detectedPaths,
      capabilities: this.#harness.capabilities,
    };
  }

  inspectCapabilities(): AdapterCapabilities {
    return this.#harness.capabilities;
  }

  previewConfiguration(options: ConfigureAdapterOptions): ConfigurationPreview {
    return {
      harness: this.id,
      projectId: options.project.id,
      detailProfile: options.detailProfile,
      enableDiagnosticRule: false,
      mayIncreaseTokens: false,
      files: [],
      structuredPrompt: '',
    };
  }

  applyConfiguration(
    options: ApplyAdapterConfigurationOptions,
  ): ProjectIntegrationRecord {
    if (options.authorized !== true) {
      throw new Error(
        `Autorização explícita é obrigatória antes de ler os registros do ${this.displayName}.`,
      );
    }
    const nowIso = this.#now().toISOString();
    const record: ProjectIntegrationRecord = {
      projectId: options.project.id,
      harness: this.id,
      enabled: true,
      detailProfile: options.detailProfile,
      enableDiagnosticRule: false,
      authorizedAt: nowIso,
      updatedAt: nowIso,
    };
    this.#persistence.integrations.save(record);
    return record;
  }

  uninstall(project: ProjectRecord): void {
    this.#persistence.integrations.deleteByProjectAndHarness(
      project.id,
      this.id,
    );
    const prefix = this.#sourceKey(project.id, '');
    for (const key of this.#states.keys()) {
      if (key.startsWith(prefix)) {
        this.#states.delete(key);
      }
    }
  }

  syncProject(project: ProjectRecord): AdapterSyncSummary {
    const totals: SyncTotals = {
      eventsAccepted: 0,
      duplicatesSkipped: 0,
      diagnosticsEmitted: 0,
      sourcesRead: 0,
    };
    const integration = this.#persistence.integrations.findByProjectAndHarness(
      project.id,
      this.id,
    );
    // Sem autorização registrada, nenhum transcript é aberto.
    if (!integration?.enabled) {
      return { sessionsDiscovered: 0, ...totals };
    }

    const nowDate = this.#now();
    const nowIso = nowDate.toISOString();
    const sources = this.#harness.discover(project).filter((source) => {
      const existing = this.#persistence.sessions.findById(source.sessionId);
      return !existing || existing.projectId === project.id;
    });
    const pendingSessions = new Set<string>();
    let remainingBytes = MAX_SYNC_BYTES;

    for (const source of sources) {
      const cursor = this.#persistence.cursors.findByKey(
        this.#sourceKey(project.id, source.sessionId),
      );
      const fullyRead =
        cursor !== null &&
        cursor.byteOffset === source.fileSize &&
        cursor.fileSize === source.fileSize;
      if (fullyRead) {
        continue;
      }
      if (remainingBytes <= 0) {
        pendingSessions.add(source.sessionId);
        continue;
      }
      const consumed = this.#syncSource(
        project.id,
        source,
        cursor,
        integration.detailProfile,
        nowIso,
        totals,
        pendingSessions,
      );
      remainingBytes -= consumed;
    }

    this.#linkSubagents(project.id, sources, nowIso, totals);
    this.#reconcileStaleSessions(
      project.id,
      sources,
      pendingSessions,
      integration.detailProfile,
      nowDate.getTime(),
      nowIso,
      totals,
    );

    return { sessionsDiscovered: sources.length, ...totals };
  }

  #sourceKey(projectId: string, sessionId: string): string {
    return `${this.id}:transcript:${projectId}:${sessionId}`;
  }

  #syncSource(
    projectId: string,
    source: TranscriptSource,
    cursor: IngestionCursor | null,
    detailProfile: DetailProfile,
    nowIso: string,
    totals: SyncTotals,
    pendingSessions: Set<string>,
  ): number {
    const sourceKey = this.#sourceKey(projectId, source.sessionId);
    const read = readIncrementalLines(
      source.transcriptPath,
      sourceKey,
      projectId,
      cursor,
      nowIso,
      this.#platform,
    );
    if (!read?.changed) {
      return 0;
    }
    totals.sourcesRead += 1;
    const progressed = read.lines.length > 0 || read.oversizedLinesSkipped > 0;
    if (read.hasMoreBytes && progressed) {
      pendingSessions.add(source.sessionId);
    }

    const state = read.resetDetected
      ? this.#harness.createState(source)
      : this.#loadState(projectId, source, cursor, detailProfile, nowIso);
    // O parser altera o estado; só volta ao cache depois que o lote for persistido.
    this.#states.delete(sourceKey);

    const events: IngestEventInput[] = [];
    for (const { lineNumber, text } of read.lines) {
      let record: unknown;
      try {
        record = JSON.parse(text);
      } catch {
        totals.diagnosticsEmitted += 1;
        events.push(
          this.#diagnostic(
            projectId,
            source.transcriptPath,
            lineNumber,
            nowIso,
            {
              code: 'MALFORMED_TRANSCRIPT_RECORD',
            },
          ),
        );
        continue;
      }
      events.push(
        ...this.#harness.parse(record, state, {
          projectId,
          source,
          detailProfile,
          receivedAt: nowIso,
          lineNumber,
        }),
      );
    }
    if (read.oversizedLinesSkipped > 0) {
      totals.diagnosticsEmitted += read.oversizedLinesSkipped;
      events.push(
        this.#diagnostic(
          projectId,
          source.transcriptPath,
          read.nextCursor.lineNumber,
          nowIso,
          { code: 'OVERSIZED_RECORD_SKIPPED' },
        ),
      );
    }

    this.#ingest(
      projectId,
      source.transcriptPath,
      events,
      nowIso,
      totals,
      read.nextCursor,
    );
    this.#states.set(sourceKey, {
      byteOffset: read.nextCursor.byteOffset,
      state,
    });
    return (
      read.nextCursor.byteOffset -
      (read.resetDetected ? 0 : (cursor?.byteOffset ?? 0))
    );
  }

  /** Recupera o estado de correlação; após reinício, relê o trecho já ingerido sem emitir eventos. */
  #loadState(
    projectId: string,
    source: TranscriptSource,
    cursor: IngestionCursor | null,
    detailProfile: DetailProfile,
    nowIso: string,
  ): State {
    const sourceKey = this.#sourceKey(projectId, source.sessionId);
    const targetOffset = cursor?.byteOffset ?? 0;
    const cached = this.#states.get(sourceKey);
    if (cached && cached.byteOffset === targetOffset) {
      return cached.state;
    }

    const state = this.#harness.createState(source);
    let replayCursor: IngestionCursor | null = null;
    while ((replayCursor?.byteOffset ?? 0) < targetOffset) {
      const previousOffset: number = replayCursor?.byteOffset ?? 0;
      const read = readIncrementalLines(
        source.transcriptPath,
        sourceKey,
        projectId,
        replayCursor,
        nowIso,
        this.#platform,
      );
      if (!read || read.nextCursor.byteOffset <= previousOffset) {
        break;
      }
      for (const { lineNumber, text } of read.lines) {
        if (lineNumber > (cursor?.lineNumber ?? 0)) {
          break;
        }
        try {
          this.#harness.parse(JSON.parse(text), state, {
            projectId,
            source,
            detailProfile,
            receivedAt: nowIso,
            lineNumber,
          });
        } catch {
          // Linha malformada já gerou diagnóstico na primeira leitura.
        }
      }
      replayCursor = read.nextCursor;
    }
    this.#states.set(sourceKey, { byteOffset: targetOffset, state });
    return state;
  }

  #linkSubagents(
    projectId: string,
    sources: readonly TranscriptSource[],
    nowIso: string,
    totals: SyncTotals,
  ): void {
    const events: IngestEventInput[] = [];
    const linked: string[] = [];
    for (const { sessionId, parent, transcriptPath } of sources) {
      const key = `${projectId}:${sessionId}`;
      if (
        !parent ||
        this.#linkedSessions.has(key) ||
        // Não cria uma sessão-pai fictícia quando o transcript dela não está disponível.
        !this.#persistence.sessions.findById(parent.parentSessionId)
      ) {
        continue;
      }
      linked.push(key);
      const base = {
        source: {
          harness: this.id,
          adapterVersion: this.#harness.adapterVersion,
          originalEventType: 'transcript:subagent-link',
          sourcePath: transcriptPath,
        },
        projectId,
        sessionId: parent.parentSessionId,
        occurredAt: parent.occurredAt ?? nowIso,
        receivedAt: nowIso,
        fidelity: 'native' as const,
      };
      events.push(
        {
          ...base,
          nativeId: `${this.id}:${parent.parentSessionId}:delegated:${sessionId}`,
          actor: { id: parent.parentSessionId, kind: 'agent' },
          type: CANONICAL_EVENT_TYPES.AGENT_DELEGATED,
          data: {
            fromAgentId: parent.parentSessionId,
            toAgentId: sessionId,
            role: parent.role,
            ...(parent.typeName ? { typeName: parent.typeName } : {}),
          },
        },
        {
          ...base,
          nativeId: `${this.id}:${parent.parentSessionId}:subagent-started:${sessionId}`,
          actor: { id: sessionId, label: parent.role, kind: 'subagent' },
          type: CANONICAL_EVENT_TYPES.AGENT_STARTED,
          data: { parentAgentId: parent.parentSessionId, role: parent.role },
        },
      );
    }
    this.#ingest(projectId, `${this.id}:links`, events, nowIso, totals);
    for (const key of linked) {
      this.#linkedSessions.add(key);
    }
  }

  /** Encerra (como inferência) sessões cujo transcript parou sem registrar fim de turno. */
  #reconcileStaleSessions(
    projectId: string,
    sources: readonly TranscriptSource[],
    pendingSessions: ReadonlySet<string>,
    detailProfile: DetailProfile,
    nowMs: number,
    nowIso: string,
    totals: SyncTotals,
  ): void {
    const running = this.#persistence.sessions
      .listByProject(projectId)
      .filter((session) => session.status === 'running');
    const candidates = running.filter(
      (session) =>
        session.harness === this.id && !pendingSessions.has(session.id),
    );
    if (candidates.length === 0) {
      return;
    }

    const sourceById = new Map(sources.map((item) => [item.sessionId, item]));
    const reasons = new Map<string, string>();
    for (const session of candidates) {
      const source = sourceById.get(session.id);
      const idleMs =
        nowMs - Math.max(Date.parse(session.lastEventAt), source?.mtimeMs ?? 0);
      if (idleMs >= ABANDONED_SESSION_IDLE_MS) {
        reasons.set(
          session.id,
          source ? 'transcript-inactive' : 'session-inactive',
        );
        continue;
      }
      if (!source || idleMs < FINISHED_TURN_IDLE_MS) {
        continue;
      }
      const cursor = this.#persistence.cursors.findByKey(
        this.#sourceKey(projectId, session.id),
      );
      if (
        cursor?.byteOffset === source.fileSize &&
        this.#harness.isTurnFinished(
          this.#loadState(projectId, source, cursor, detailProfile, nowIso),
        )
      ) {
        reasons.set(session.id, 'transcript-finished-idle');
      }
    }
    if (reasons.size === 0) {
      return;
    }

    const graph = buildDelegationGraph(
      loadSessionDelegations(this.#persistence.events, projectId),
    );
    // Um pai só é encerrado quando nenhum descendente continua ativo.
    const stillRunning = new Set(
      running.map(({ id }) => id).filter((id) => !reasons.has(id)),
    );
    const events: IngestEventInput[] = [];
    for (const session of candidates) {
      const reason = reasons.get(session.id);
      if (
        !reason ||
        hasActiveRunningDescendant(session.id, graph, stillRunning)
      ) {
        continue;
      }
      const sourcePath = sourceById.get(session.id)?.transcriptPath;
      events.push({
        nativeId: `${this.id}:${session.id}:inferred-completed:${session.eventCount}`,
        source: {
          harness: this.id,
          adapterVersion: this.#harness.adapterVersion,
          originalEventType: 'transcript:inferred:completed',
          ...(sourcePath ? { sourcePath } : {}),
        },
        projectId,
        sessionId: session.id,
        occurredAt: session.lastEventAt,
        receivedAt: nowIso,
        actor: { id: session.id, kind: 'agent' },
        type: CANONICAL_EVENT_TYPES.SESSION_COMPLETED,
        data: { terminationReason: reason, inferred: true },
        fidelity: 'inferred',
      });
    }
    this.#ingest(projectId, `${this.id}:reconcile`, events, nowIso, totals);
  }

  #ingest(
    projectId: string,
    sourcePath: string,
    events: readonly IngestEventInput[],
    nowIso: string,
    totals: SyncTotals,
    cursor?: IngestionCursor,
  ): void {
    if (events.length === 0 && !cursor) {
      return;
    }
    const result = this.#ingestEvents.execute(
      events,
      cursor ? { cursor } : undefined,
    );
    totals.eventsAccepted += result.acceptedCount;
    totals.duplicatesSkipped += result.duplicateCount;
    if (result.rejected.length > 0) {
      totals.diagnosticsEmitted += result.rejected.length;
      this.#ingestEvents.execute([
        this.#diagnostic(
          projectId,
          sourcePath,
          cursor?.lineNumber ?? 0,
          nowIso,
          { code: 'EVENTS_REJECTED', count: result.rejected.length },
        ),
      ]);
    }
  }

  #diagnostic(
    projectId: string,
    sourcePath: string,
    lineNumber: number,
    nowIso: string,
    data: Record<string, unknown>,
  ): IngestEventInput {
    return {
      source: {
        harness: 'agent-control',
        adapterVersion: this.#harness.adapterVersion,
        sourcePath,
      },
      projectId,
      occurredAt: nowIso,
      receivedAt: nowIso,
      sequence: lineNumber,
      type: CANONICAL_EVENT_TYPES.ADAPTER_DIAGNOSTIC,
      data: { ...data, sourcePath, lineNumber },
      fidelity: 'derived',
    };
  }
}
