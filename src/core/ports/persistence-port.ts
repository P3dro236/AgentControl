import type {
  EventQueryFilter,
  PersistedEvent,
  SessionDelegationLink,
  SessionEventMeta,
  SessionVisibilityStats,
} from '../domain/event-query';
import type {
  IntegrationHarnessId,
  ProjectIntegrationRecord,
} from '../domain/integration';
import type { ProjectRecord } from '../domain/project';
import type { SessionRecord } from '../domain/session';
import type { UsageRecord } from '../domain/session-usage';
import type { DatabaseHealth } from '../domain/system-status';
import type {
  UsageBucket,
  UsageOverviewFilter,
} from '../domain/usage-overview';
import type { CanonicalEvent } from '../events/canonical-event';

export type {
  DatabaseHealth,
  EventQueryFilter,
  PersistedEvent,
  SessionDelegationLink,
  SessionEventMeta,
  SessionVisibilityStats,
};

export interface MigrationDefinition {
  readonly version: number;
  readonly name: string;
  readonly sql: string;
}

export interface AppliedMigration {
  readonly version: number;
  readonly name: string;
  readonly checksum: string;
  readonly appliedAt: string;
}

export interface IngestionCursor {
  readonly sourceKey: string;
  readonly projectId: string;
  readonly sourcePath: string;
  readonly byteOffset: number;
  readonly lineNumber: number;
  readonly fileSize: number;
  readonly headerFingerprint?: string;
  readonly updatedAt: string;
}

export interface HealthReadablePort {
  getHealth(): DatabaseHealth;
}

export interface ProjectRepositoryPort {
  listAll(): readonly ProjectRecord[];
  findById(id: string): ProjectRecord | null;
  findByRootPath(rootPath: string): ProjectRecord | null;
  save(project: ProjectRecord): void;
  /**
   * Passa sessões, eventos, cursores e integrações de `sourceId` para `target`, remove
   * `sourceId` e grava `target`. Chamar dentro de uma transação.
   */
  absorbInto(sourceId: string, target: ProjectRecord): void;
}

export interface SessionRepositoryPort {
  findById(id: string): SessionRecord | null;
  listByProject(projectId: string): readonly SessionRecord[];
  save(session: SessionRecord): void;
  deleteById(id: string): void;
}

export interface EventRepositoryPort {
  insertIfAbsent(event: CanonicalEvent, dedupKey: string): boolean;
  query(filter: EventQueryFilter): readonly PersistedEvent[];
  /** Horário do último evento da sessão gravado por uma versão específica do adaptador. */
  findLastOccurredAt?(
    projectId: string,
    sessionId: string,
    adapterVersion: string,
  ): string | null;
  listSessionEventMetas?(
    projectId: string,
    sessionId: string,
  ): readonly SessionEventMeta[];
  listDelegatedSubagentIds?(projectId: string): ReadonlySet<string>;
  listSessionDelegations?(projectId: string): readonly SessionDelegationLink[];
  listUserPromptEvents?(
    projectId: string,
    sessionId?: string,
  ): readonly PersistedEvent[];
  listSessionVisibilityStats?(
    projectId: string,
  ): ReadonlyMap<string, SessionVisibilityStats>;
}

export interface UsageRepositoryPort {
  /**
   * Grava o consumo de uma resposta. O harness pode repetir a mesma resposta com contagens
   * maiores enquanto ela é escrita: vale a maior. Devolve `false` quando nada mudou.
   */
  record(event: CanonicalEvent, dedupKey: string): boolean;
  listBySessions(
    projectId: string,
    sessionIds: readonly string[],
  ): readonly UsageRecord[];
  /** Consumo somado por sessão, dia e modelo. O dia segue o fuso do computador. */
  listBuckets(filter: UsageOverviewFilter): readonly UsageBucket[];
  /** Modelos com consumo registrado, para o cadastro de preços. */
  listModels(): readonly string[];
}

export interface CursorRepositoryPort {
  findByKey(sourceKey: string): IngestionCursor | null;
  save(cursor: IngestionCursor): void;
}

export interface IntegrationRepositoryPort {
  findByProjectAndHarness(
    projectId: string,
    harness: IntegrationHarnessId,
  ): ProjectIntegrationRecord | null;
  listByProject(projectId: string): readonly ProjectIntegrationRecord[];
  save(record: ProjectIntegrationRecord): void;
  deleteByProjectAndHarness(
    projectId: string,
    harness: IntegrationHarnessId,
  ): void;
}

export interface PreferencesRepositoryPort {
  get(key: string): string | null;
  set(key: string, value: string, updatedAt: string): void;
}

export interface PersistencePort extends HealthReadablePort {
  readonly projects: ProjectRepositoryPort;
  readonly sessions: SessionRepositoryPort;
  readonly events: EventRepositoryPort;
  readonly usage: UsageRepositoryPort;
  readonly cursors: CursorRepositoryPort;
  readonly integrations: IntegrationRepositoryPort;
  readonly preferences: PreferencesRepositoryPort;
  runInTransaction<T>(work: () => T): T;
  getAppliedMigrations(): readonly AppliedMigration[];
  close(): void;
}
