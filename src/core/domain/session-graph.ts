import {
  CANONICAL_EVENT_TYPES,
  type EventFidelity,
  type FileChangeKind,
  type FileChangeSource,
  type MessageContentFormat,
  type MessageDirection,
  type MessageVisibility,
  type ToolStatus,
} from '../events/canonical-event';
import type { PersistedEvent } from './event-query';
import { type AppLocaleId, DEFAULT_APP_LOCALE } from './locale';
import { cleanOptionalMessageText } from './message-text';
import type { SessionRecord, SessionStatus } from './session';
import { compareChronologicalRefs, toChronologicalRef } from './session-turns';
import type { SessionInsights } from './session-usage';
import { readToolTarget } from './tool-target';

export const GRAPH_LAYOUT_IDS = ['hierarchy', 'radial'] as const;

export type GraphLayoutId = (typeof GRAPH_LAYOUT_IDS)[number];

export const DEFAULT_GRAPH_LAYOUT: GraphLayoutId = 'hierarchy';

export interface GraphLayoutSpec {
  readonly id: GraphLayoutId;
  readonly label: string;
  readonly shortLabel: string;
  readonly summary: string;
  readonly bestFor: string;
}

export const GRAPH_LAYOUT_SPECS: readonly GraphLayoutSpec[] = [
  {
    id: 'hierarchy',
    label: 'Hierárquico',
    shortLabel: 'Hierárquico',
    summary: 'Camadas por delegação com quebra automática.',
    bestFor: 'Delegação pai → subagente.',
  },
  {
    id: 'radial',
    label: 'Radial',
    shortLabel: 'Radial',
    summary: 'Agente central com subagentes em órbita.',
    bestFor: 'Visão radial de agentes.',
  },
] as const;

export type GraphActorKind = 'user' | 'agent' | 'subagent';
export type GraphNodeStatus =
  'running' | 'completed' | 'failed' | 'idle' | 'unknown';
export type SessionGraphState = 'empty' | 'active' | 'completed' | 'failed';

export interface GraphActorNode {
  readonly id: string;
  readonly kind: GraphActorKind;
  readonly label: string;
  readonly sublabel?: string;
  readonly parentAgentId?: string;
  readonly status: GraphNodeStatus;
  readonly phase?: string;
  readonly fidelity: EventFidelity;
  readonly isActive: boolean;
  readonly observedLate: boolean;
  readonly firstSeenAt: string;
  readonly lastSeenAt: string;
  readonly messageSentCount: number;
  readonly messageReceivedCount: number;
  readonly toolInvocationCount: number;
  readonly failedToolCount: number;
  readonly touchedFileCount: number;
}

export interface GraphToolInvocationItem {
  readonly id: string;
  readonly eventId: string;
  readonly agentId: string;
  readonly toolName: string;
  readonly status: ToolStatus;
  readonly startedAt?: string;
  readonly completedAt?: string;
  readonly exitCode?: number;
  readonly commandLine?: string;
  readonly inputSummary?: string;
  readonly outputSummary?: string;
  readonly fidelity: EventFidelity;
}

export interface GraphToolNode {
  readonly id: string;
  readonly agentId: string;
  readonly toolName: string;
  readonly invocationCount: number;
  readonly runningCount: number;
  readonly succeededCount: number;
  readonly failedCount: number;
  readonly latestStatus: ToolStatus;
  readonly lastInvokedAt: string;
  readonly fidelity: EventFidelity;
  readonly invocations: readonly GraphToolInvocationItem[];
}

export interface GraphMessageItem {
  readonly id: string;
  readonly eventId: string;
  readonly fromNodeId: string;
  readonly toNodeId: string;
  readonly direction: MessageDirection;
  readonly kind: 'delegation' | 'message';
  readonly occurredAt: string;
  readonly sequence?: number;
  readonly visibility: MessageVisibility;
  readonly summary?: string;
  readonly content?: string;
  readonly contentFormat?: MessageContentFormat;
  readonly role?: string;
  readonly fidelity: EventFidelity;
}

export interface GraphDirectionalEdge {
  readonly id: string;
  readonly fromNodeId: string;
  readonly toNodeId: string;
  readonly hasOppositePair: boolean;
  readonly isReturnFlow: boolean;
  readonly hasDelegation: boolean;
  readonly messageCount: number;
  readonly latestAt: string;
  readonly isActive: boolean;
  readonly fidelity: EventFidelity;
  readonly previewText?: string;
  readonly messageIds: readonly string[];
}

export interface GraphFileChangeItem {
  readonly id: string;
  readonly eventId: string;
  readonly path: string;
  readonly relativePath: string;
  readonly isExternalPath: boolean;
  readonly change: FileChangeKind;
  readonly previousPath?: string;
  readonly source: FileChangeSource;
  readonly sessionId?: string;
  readonly agentId?: string;
  readonly occurredAt: string;
  readonly beforeHash?: string;
  readonly afterHash?: string;
  readonly fidelity: EventFidelity;
}

export interface GraphTimelineItem {
  readonly eventId: string;
  readonly occurredAt: string;
  readonly sequence?: number;
  readonly type: string;
  readonly actorId?: string;
  readonly summary: string;
  /** Ferramenta e alvo, arquivo ou subagente a que o evento se refere. */
  readonly subject?: string;
  readonly fidelity: EventFidelity;
}

export interface SessionGraphModel {
  readonly projectId: string;
  readonly session: SessionRecord | null;
  readonly state: SessionGraphState;
  readonly incompleteDataReasons: readonly string[];
  readonly isTruncated: boolean;
  readonly actors: readonly GraphActorNode[];
  readonly tools: readonly GraphToolNode[];
  readonly edges: readonly GraphDirectionalEdge[];
  readonly messages: readonly GraphMessageItem[];
  readonly fileChanges: readonly GraphFileChangeItem[];
  readonly timeline: readonly GraphTimelineItem[];
  /** Consumo e loops da sessão, com os subagentes dela. */
  readonly insights?: SessionInsights;
}

export interface KnownSubagentMetadata {
  readonly label?: string;
  readonly sublabel?: string;
}

export interface ProjectSessionGraphInput {
  readonly projectId: string;
  readonly projectRootPath?: ProjectRootPaths;
  readonly session: SessionRecord | null;
  readonly rootActorId?: string;
  readonly knownSubagentLabels?: ReadonlyMap<string, KnownSubagentMetadata>;
  readonly childSessionStatuses?: ReadonlyMap<string, SessionStatus>;
  readonly sessionEvents: readonly PersistedEvent[];
  readonly projectFileEvents?: readonly PersistedEvent[];
  readonly isTruncated?: boolean;
  readonly locale?: AppLocaleId;
}

const WINDOWS_DRIVE_REGEX = /^[a-zA-Z]:\//;
const WINDOWS_UNC_PREFIX_REGEX = /^\/\/([^/]+)\/([^/]+)(?:\/(.*))?$/;
const USER_NODE_ID = 'user';
const MAX_PREVIEW_CHARS = 120;
const MAX_SUMMARY_CHARS = 4_000;

function trimNonEmpty(value: unknown): string | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function truncate(value: string, maxChars: number): string {
  return value.length <= maxChars ? value : `${value.slice(0, maxChars)}…`;
}

function formatPayloadPreview(value: unknown): string | undefined {
  if (value === undefined || value === null) {
    return undefined;
  }
  if (typeof value === 'string') {
    return value.length > 0 ? truncate(value, MAX_SUMMARY_CHARS) : undefined;
  }
  try {
    return truncate(JSON.stringify(value, null, 2), MAX_SUMMARY_CHARS);
  } catch {
    return undefined;
  }
}

function stripWindowsExtendedPrefix(input: string): string {
  const unified = input.replace(/\\/g, '/').trim();
  if (/^\/\/\?\/UNC\//i.test(unified)) {
    return `//${unified.slice(8)}`;
  }
  if (/^\/\/\?\//.test(unified)) {
    return unified.slice(4);
  }
  return unified;
}

interface ParsedAbsolutePath {
  readonly kind: 'drive' | 'unc' | 'posix';
  readonly root: string;
  readonly segments: readonly string[];
  readonly escapedRoot: boolean;
}

function resolveSegments(parts: readonly string[]): {
  readonly segments: string[];
  readonly escapedRoot: boolean;
} {
  const stack: string[] = [];
  let escapedRoot = false;
  for (const part of parts) {
    if (part.length === 0 || part === '.') {
      continue;
    }
    if (part === '..') {
      if (stack.length > 0) {
        stack.pop();
      } else {
        escapedRoot = true;
      }
      continue;
    }
    stack.push(part);
  }
  return { segments: stack, escapedRoot };
}

function parseAbsolutePath(input: string): ParsedAbsolutePath | null {
  if (WINDOWS_DRIVE_REGEX.test(input)) {
    const drive = input.slice(0, 2);
    const rest = input.slice(3).split('/');
    const resolved = resolveSegments(rest);
    return {
      kind: 'drive',
      root: drive,
      segments: resolved.segments,
      escapedRoot: resolved.escapedRoot,
    };
  }
  if (input.startsWith('//')) {
    const match = WINDOWS_UNC_PREFIX_REGEX.exec(input);
    if (!match) {
      return null;
    }
    const server = match[1] ?? '';
    const share = match[2] ?? '';
    const rest = (match[3] ?? '').split('/');
    const resolved = resolveSegments(rest);
    return {
      kind: 'unc',
      root: `//${server}/${share}`,
      segments: resolved.segments,
      escapedRoot: resolved.escapedRoot,
    };
  }
  if (input.startsWith('/')) {
    const resolved = resolveSegments(input.slice(1).split('/'));
    return {
      kind: 'posix',
      root: '',
      segments: resolved.segments,
      escapedRoot: resolved.escapedRoot,
    };
  }
  return null;
}

function formatParsedPath(parsed: ParsedAbsolutePath): string {
  const joined = parsed.segments.join('/');
  if (parsed.kind === 'posix') {
    return `/${joined}`;
  }
  return joined.length > 0 ? `${parsed.root}/${joined}` : `${parsed.root}/`;
}

/** Pasta atual do projeto ou, para projetos movidos, a lista dela com as anteriores. */
export type ProjectRootPaths = string | readonly string[];

export function normalizeProjectRelativePath(
  rawPath: string,
  projectRootPath?: ProjectRootPaths,
): { readonly relativePath: string; readonly isExternalPath: boolean } {
  if (projectRootPath === undefined || typeof projectRootPath === 'string') {
    return normalizePathAgainstRoot(rawPath, projectRootPath);
  }
  for (const root of projectRootPath) {
    const result = normalizePathAgainstRoot(rawPath, root);
    if (!result.isExternalPath) {
      return result;
    }
  }
  return normalizePathAgainstRoot(rawPath, projectRootPath[0]);
}

function normalizePathAgainstRoot(
  rawPath: string,
  projectRootPath?: string,
): { readonly relativePath: string; readonly isExternalPath: boolean } {
  const unifiedRaw = stripWindowsExtendedPrefix(rawPath);
  const parsedRaw = parseAbsolutePath(unifiedRaw);

  if (!parsedRaw) {
    const stack: string[] = [];
    let leadingParent = 0;
    for (const part of unifiedRaw.split('/')) {
      if (part.length === 0 || part === '.') {
        continue;
      }
      if (part === '..') {
        if (stack.length > 0) {
          stack.pop();
        } else {
          leadingParent += 1;
        }
        continue;
      }
      stack.push(part);
    }
    const prefix = Array.from({ length: leadingParent }, () => '..');
    const normalized = [...prefix, ...stack].join('/');
    return {
      relativePath: normalized.length > 0 ? normalized : '.',
      isExternalPath: leadingParent > 0,
    };
  }

  const formattedRaw = formatParsedPath(parsedRaw);
  if (!projectRootPath) {
    return { relativePath: formattedRaw, isExternalPath: true };
  }

  const unifiedRoot = stripWindowsExtendedPrefix(projectRootPath);
  const parsedRoot = parseAbsolutePath(unifiedRoot);
  if (
    !parsedRoot ||
    parsedRaw.kind !== parsedRoot.kind ||
    parsedRaw.escapedRoot ||
    parsedRoot.escapedRoot
  ) {
    return { relativePath: formattedRaw, isExternalPath: true };
  }

  const caseInsensitive =
    parsedRoot.kind === 'drive' || parsedRoot.kind === 'unc';
  const norm = (value: string) =>
    caseInsensitive ? value.toLowerCase() : value;

  if (norm(parsedRaw.root) !== norm(parsedRoot.root)) {
    return { relativePath: formattedRaw, isExternalPath: true };
  }
  if (parsedRaw.segments.length < parsedRoot.segments.length) {
    return { relativePath: formattedRaw, isExternalPath: true };
  }
  for (let i = 0; i < parsedRoot.segments.length; i += 1) {
    if (
      norm(parsedRaw.segments[i] ?? '') !== norm(parsedRoot.segments[i] ?? '')
    ) {
      return { relativePath: formattedRaw, isExternalPath: true };
    }
  }

  const relSegments = parsedRaw.segments.slice(parsedRoot.segments.length);
  return {
    relativePath: relSegments.length > 0 ? relSegments.join('/') : '.',
    isExternalPath: false,
  };
}

function comparePersistedEvents(a: PersistedEvent, b: PersistedEvent): number {
  return compareChronologicalRefs(toChronologicalRef(a), toChronologicalRef(b));
}

function mapFileChangeEvent(
  record: PersistedEvent,
  projectRootPath?: ProjectRootPaths,
): GraphFileChangeItem | null {
  const { event } = record;
  const rawPath = trimNonEmpty(event.data.path);
  if (!rawPath) {
    return null;
  }
  const rawChange = event.data.change;
  const change: FileChangeKind =
    rawChange === 'created' ||
    rawChange === 'modified' ||
    rawChange === 'deleted' ||
    rawChange === 'renamed'
      ? rawChange
      : event.type === CANONICAL_EVENT_TYPES.FILE_CREATED
        ? 'created'
        : event.type === CANONICAL_EVENT_TYPES.FILE_DELETED
          ? 'deleted'
          : event.type === CANONICAL_EVENT_TYPES.FILE_RENAMED
            ? 'renamed'
            : 'modified';
  const rawSource = event.data.source;
  const source: FileChangeSource =
    rawSource === 'filesystem' || event.source.harness === 'filesystem'
      ? 'filesystem'
      : 'harness';
  const { relativePath, isExternalPath } = normalizeProjectRelativePath(
    rawPath,
    projectRootPath,
  );
  const previousPath = trimNonEmpty(event.data.previousPath);
  return {
    id: `file:${event.id}`,
    eventId: event.id,
    path: rawPath,
    relativePath,
    isExternalPath,
    change,
    ...(previousPath
      ? {
          previousPath: normalizeProjectRelativePath(
            previousPath,
            projectRootPath,
          ).relativePath,
        }
      : {}),
    source,
    ...(event.sessionId ? { sessionId: event.sessionId } : {}),
    ...(source === 'harness' && event.actor?.id
      ? { agentId: event.actor.id }
      : {}),
    occurredAt: event.occurredAt,
    ...(trimNonEmpty(event.data.beforeHash)
      ? { beforeHash: trimNonEmpty(event.data.beforeHash) }
      : {}),
    ...(trimNonEmpty(event.data.afterHash)
      ? { afterHash: trimNonEmpty(event.data.afterHash) }
      : {}),
    fidelity: event.fidelity,
  };
}

/** Ex.: `Edit · src/app.ts` ou `Bash · npm test`. */
export function describeToolCall(
  toolName: string,
  input: unknown,
  projectRootPath?: ProjectRootPaths,
): string {
  const target = readToolTarget(input);
  if (!target) {
    return toolName;
  }
  const text = target.isPath
    ? normalizeProjectRelativePath(target.text, projectRootPath).relativePath
    : target.text;
  return `${toolName} · ${truncate(text, MAX_PREVIEW_CHARS)}`;
}

function readTimelineSubject(
  { event: { type, data } }: PersistedEvent,
  projectRootPath: ProjectRootPaths | undefined,
): string | undefined {
  if (type.startsWith('tool.')) {
    const toolName = trimNonEmpty(data.toolName);
    return toolName
      ? describeToolCall(toolName, data.input, projectRootPath)
      : undefined;
  }
  if (type.startsWith('file.')) {
    const path = trimNonEmpty(data.path);
    return path
      ? normalizeProjectRelativePath(path, projectRootPath).relativePath
      : undefined;
  }
  return type === CANONICAL_EVENT_TYPES.AGENT_DELEGATED
    ? (trimNonEmpty(data.role) ?? trimNonEmpty(data.toAgentId))
    : undefined;
}

function summarizeTimelineEvent(record: PersistedEvent): string {
  const { type, data } = record.event;
  if (type === CANONICAL_EVENT_TYPES.PHASE_CHANGED) {
    return `Fase alterada para ${trimNonEmpty(data.phase) ?? 'desconhecida'}`;
  }
  if (type === CANONICAL_EVENT_TYPES.AGENT_DELEGATED) {
    return `Delegou para ${trimNonEmpty(data.role) ?? trimNonEmpty(data.toAgentId) ?? 'subagente'}`;
  }
  if (
    type === CANONICAL_EVENT_TYPES.TOOL_STARTED ||
    type === CANONICAL_EVENT_TYPES.TOOL_COMPLETED ||
    type === CANONICAL_EVENT_TYPES.TOOL_FAILED
  ) {
    const tool = trimNonEmpty(data.toolName) ?? 'ferramenta';
    const exit =
      typeof data.exitCode === 'number' ? ` (exit ${data.exitCode})` : '';
    return `${tool} · ${type.replace('tool.', '')}${exit}`;
  }
  if (
    type === CANONICAL_EVENT_TYPES.AGENT_MESSAGE_SENT ||
    type === CANONICAL_EVENT_TYPES.AGENT_MESSAGE_RECEIVED
  ) {
    const preview =
      cleanOptionalMessageText(data.summary) ??
      cleanOptionalMessageText(data.content);
    if (preview) {
      return truncate(preview, MAX_PREVIEW_CHARS);
    }
    return data.visibility === 'metadata-only'
      ? 'Mensagem (somente metadados)'
      : 'Mensagem';
  }
  if (type.startsWith('file.')) {
    return `${type.replace('file.', '')}: ${trimNonEmpty(data.path) ?? '—'}`;
  }
  return type;
}

interface MutableActor {
  id: string;
  kind: GraphActorKind;
  label: string;
  sublabel?: string;
  parentAgentId?: string;
  status: GraphNodeStatus;
  phase?: string;
  fidelity: EventFidelity;
  observedLate: boolean;
  firstSeenAt: string;
  lastSeenAt: string;
  messageSentCount: number;
  messageReceivedCount: number;
  toolInvocationCount: number;
  failedToolCount: number;
  touchedFiles: Set<string>;
}

/** Subagente já pedido, mas ainda sem registro próprio no harness. */
interface PendingDelegation {
  readonly eventId: string;
  readonly ownerId: string;
  readonly role: string;
  readonly typeName?: string;
  readonly requestedAt: string;
  readonly sequence?: number;
}

interface MutableInvocation {
  id: string;
  eventId: string;
  agentId: string;
  toolName: string;
  status: ToolStatus;
  startedAt?: string;
  completedAt?: string;
  exitCode?: number;
  commandLine?: string;
  inputSummary?: string;
  outputSummary?: string;
  fidelity: EventFidelity;
}

export function collectProjectFileChanges(
  records: readonly PersistedEvent[],
  projectRootPath?: ProjectRootPaths,
): GraphFileChangeItem[] {
  const seen = new Set<string>();
  const items: GraphFileChangeItem[] = [];
  for (const record of [...records].sort(comparePersistedEvents).reverse()) {
    if (!record.event.type.startsWith('file.') || seen.has(record.event.id)) {
      continue;
    }
    seen.add(record.event.id);
    const mapped = mapFileChangeEvent(record, projectRootPath);
    if (mapped) {
      items.push(mapped);
    }
  }
  return items;
}

function shortId(id: string): string {
  return id.length <= 10 ? id : `${id.slice(0, 8)}…`;
}

/** Encontra o pedido atendido por uma delegação; registros antigos só trazem o papel. */
function findPendingDelegation(
  pending: ReadonlyMap<string, PendingDelegation>,
  delegation: {
    readonly invocationId?: string;
    readonly ownerId: string;
    readonly role?: string;
  },
): string | undefined {
  if (delegation.invocationId) {
    return pending.has(delegation.invocationId)
      ? delegation.invocationId
      : undefined;
  }
  for (const [invocationId, item] of pending) {
    if (item.ownerId === delegation.ownerId && item.role === delegation.role) {
      return invocationId;
    }
  }
  return undefined;
}

export function projectSessionGraph(
  input: ProjectSessionGraphInput,
): SessionGraphModel {
  const { projectId, projectRootPath, session } = input;
  const isEn = (input.locale ?? DEFAULT_APP_LOCALE) === 'en-US';
  const isTruncated = Boolean(input.isTruncated);
  const projectFileChanges = collectProjectFileChanges(
    input.projectFileEvents ?? [],
    projectRootPath,
  );

  if (!session) {
    return {
      projectId,
      session: null,
      state: 'empty',
      incompleteDataReasons: [],
      isTruncated: false,
      actors: [],
      tools: [],
      edges: [],
      messages: [],
      fileChanges: projectFileChanges,
      timeline: [],
    };
  }

  const rootActorId = input.rootActorId ?? session.id;
  const knownSubagentLabels = input.knownSubagentLabels;
  const childSessionStatuses = input.childSessionStatuses;
  const sortedEvents = [...input.sessionEvents].sort(comparePersistedEvents);
  const sessionRunning = session.status === 'running';
  const state: SessionGraphState = sessionRunning
    ? 'active'
    : session.status === 'failed'
      ? 'failed'
      : 'completed';

  const actors = new Map<string, MutableActor>();
  const invocations = new Map<string, MutableInvocation>();
  const messages: GraphMessageItem[] = [];
  const timeline: GraphTimelineItem[] = [];
  const fileChangesByEventId = new Map<string, GraphFileChangeItem>();
  for (const item of projectFileChanges) {
    fileChangesByEventId.set(item.eventId, item);
  }

  const pendingDelegations = new Map<string, PendingDelegation>();
  let wasInterrupted = false;
  let hasInferred = false;
  let hasHiddenMessages = false;
  let hasMissingToolStart = false;
  let lastActiveActorId: string | undefined;

  const ensureActor = (
    id: string,
    kind: GraphActorKind,
    at: string,
    defaults: {
      label?: string;
      sublabel?: string;
      parentAgentId?: string;
      fidelity?: EventFidelity;
      observedLate?: boolean;
    } = {},
  ): MutableActor => {
    const existing = actors.get(id);
    if (existing) {
      if (at < existing.firstSeenAt) {
        existing.firstSeenAt = at;
      }
      if (at > existing.lastSeenAt) {
        existing.lastSeenAt = at;
      }
      if (defaults.label && existing.label.endsWith('…')) {
        existing.label = defaults.label;
      }
      if (defaults.sublabel && !existing.sublabel) {
        existing.sublabel = defaults.sublabel;
      }
      if (defaults.parentAgentId && !existing.parentAgentId) {
        existing.parentAgentId = defaults.parentAgentId;
      }
      if (defaults.fidelity === 'native' && existing.fidelity !== 'native') {
        existing.fidelity = 'native';
      }
      return existing;
    }

    const knownSub =
      kind === 'subagent' ? knownSubagentLabels?.get(id) : undefined;
    const fallbackLabel =
      kind === 'user'
        ? 'Usuário'
        : kind === 'agent'
          ? 'Agente principal'
          : (knownSub?.label ?? shortId(id));

    const resolvedSublabel =
      defaults.sublabel ??
      (kind === 'subagent' ? knownSub?.sublabel : undefined);

    const created: MutableActor = {
      id,
      kind,
      label: defaults.label ?? fallbackLabel,
      ...(resolvedSublabel ? { sublabel: resolvedSublabel } : {}),
      ...(defaults.parentAgentId
        ? { parentAgentId: defaults.parentAgentId }
        : {}),
      status:
        kind === 'user'
          ? 'completed'
          : sessionRunning
            ? 'running'
            : session.status === 'failed'
              ? 'failed'
              : 'completed',
      fidelity: defaults.fidelity ?? 'native',
      observedLate: Boolean(defaults.observedLate),
      firstSeenAt: at,
      lastSeenAt: at,
      messageSentCount: 0,
      messageReceivedCount: 0,
      toolInvocationCount: 0,
      failedToolCount: 0,
      touchedFiles: new Set<string>(),
    };
    actors.set(id, created);
    return created;
  };

  // Garante nó central do agente raiz da sessão.
  ensureActor(rootActorId, 'agent', session.firstEventAt, {
    label: 'Agente principal',
    sublabel: shortId(rootActorId),
    observedLate: session.observedLate,
  });

  for (const record of sortedEvents) {
    const { event } = record;
    if (event.fidelity === 'inferred') {
      hasInferred = true;
    }

    const actorId = event.actor?.id;
    const actorKind = event.actor?.kind;
    if (actorId && (actorKind === 'agent' || actorKind === 'subagent')) {
      ensureActor(actorId, actorKind, event.occurredAt, {
        ...(actorKind === 'subagent' && event.actor?.label
          ? { label: event.actor.label }
          : {}),
        ...(actorKind === 'agent' && event.actor?.label
          ? { sublabel: event.actor.label }
          : {}),
        fidelity: event.fidelity,
      });
      lastActiveActorId = actorId;
    }

    const subject = readTimelineSubject(record, projectRootPath);
    timeline.push({
      eventId: event.id,
      occurredAt: event.occurredAt,
      ...(event.sequence !== undefined ? { sequence: event.sequence } : {}),
      type: event.type,
      ...(actorId
        ? { actorId }
        : actorKind === 'user'
          ? { actorId: USER_NODE_ID }
          : {}),
      summary: summarizeTimelineEvent(record),
      ...(subject ? { subject } : {}),
      fidelity: event.fidelity,
    });

    if (
      event.type === CANONICAL_EVENT_TYPES.SESSION_COMPLETED ||
      event.type === CANONICAL_EVENT_TYPES.SESSION_FAILED
    ) {
      wasInterrupted = event.data.terminationReason === 'interrupted';
      const rootNode = actors.get(rootActorId);
      if (rootNode && rootNode.phase === 'waiting') {
        rootNode.phase = undefined;
      }
      continue;
    }

    if (event.type === CANONICAL_EVENT_TYPES.PHASE_CHANGED) {
      const targetId =
        actorKind === 'system' || actorKind === 'unknown' || !actorId
          ? rootActorId
          : actorId;
      const targetKind: GraphActorKind =
        targetId === rootActorId
          ? 'agent'
          : actorKind === 'subagent'
            ? 'subagent'
            : 'agent';
      const target = ensureActor(targetId, targetKind, event.occurredAt);
      const phase = trimNonEmpty(event.data.phase);
      if (phase) {
        target.phase = phase;
      }
      continue;
    }

    if (event.type === CANONICAL_EVENT_TYPES.AGENT_STARTED && actorId) {
      const kind: GraphActorKind =
        actorKind === 'subagent' ? 'subagent' : 'agent';
      const rawParentAgentId = trimNonEmpty(event.data.parentAgentId);
      const parentAgentId =
        actorId !== rootActorId &&
        rawParentAgentId &&
        rawParentAgentId !== actorId
          ? rawParentAgentId
          : undefined;
      const role = trimNonEmpty(event.data.role);
      const node = ensureActor(actorId, kind, event.occurredAt, {
        ...(role ? { label: role } : {}),
        ...(parentAgentId ? { parentAgentId } : {}),
        fidelity: event.fidelity,
      });
      if (role) {
        node.label = role;
      }
      if (parentAgentId) {
        node.parentAgentId = parentAgentId;
      }
      node.status = sessionRunning ? 'running' : node.status;
      continue;
    }

    if (
      (event.type === CANONICAL_EVENT_TYPES.AGENT_COMPLETED ||
        event.type === CANONICAL_EVENT_TYPES.AGENT_FAILED) &&
      actorId
    ) {
      const node = actors.get(actorId);
      if (node) {
        node.status =
          event.type === CANONICAL_EVENT_TYPES.AGENT_FAILED
            ? 'failed'
            : 'completed';
      }
      continue;
    }

    if (event.type === CANONICAL_EVENT_TYPES.AGENT_DELEGATED) {
      const fromId = trimNonEmpty(event.data.fromAgentId) ?? rootActorId;
      const toId = trimNonEmpty(event.data.toAgentId);
      if (!toId || toId === fromId) {
        continue;
      }
      const role = trimNonEmpty(event.data.role);
      const typeName = trimNonEmpty(event.data.typeName);
      const pendingId = findPendingDelegation(pendingDelegations, {
        invocationId: trimNonEmpty(event.data.invocationId),
        ownerId: fromId,
        role,
      });
      if (pendingId) {
        pendingDelegations.delete(pendingId);
      }
      const fromNode = ensureActor(
        fromId,
        fromId === rootActorId ? 'agent' : 'subagent',
        event.occurredAt,
      );
      const toNode = ensureActor(
        toId,
        toId === rootActorId ? 'agent' : 'subagent',
        event.occurredAt,
        {
          ...(role ? { label: role } : {}),
          ...(typeName ? { sublabel: typeName } : { sublabel: shortId(toId) }),
          ...(toId !== rootActorId ? { parentAgentId: fromId } : {}),
          fidelity: event.fidelity,
        },
      );
      if (role) {
        toNode.label = role;
      }
      if (typeName) {
        toNode.sublabel = typeName;
      }
      if (toId !== rootActorId) {
        toNode.parentAgentId = fromId;
      }
      fromNode.messageSentCount += 1;
      toNode.messageReceivedCount += 1;
      if (fromNode.phase === 'waiting') {
        fromNode.phase = undefined;
      }
      messages.push({
        id: `msg:${event.id}`,
        eventId: event.id,
        fromNodeId: fromId,
        toNodeId: toId,
        direction: 'outbound',
        kind: 'delegation',
        occurredAt: event.occurredAt,
        ...(event.sequence !== undefined ? { sequence: event.sequence } : {}),
        visibility: 'summary',
        summary: role ? `Delegação: ${role}` : 'Delegação de subagente',
        ...(role ? { role } : {}),
        fidelity: event.fidelity,
      });
      continue;
    }

    if (
      event.type === CANONICAL_EVENT_TYPES.AGENT_MESSAGE_SENT ||
      event.type === CANONICAL_EVENT_TYPES.AGENT_MESSAGE_RECEIVED
    ) {
      const rawFrom = trimNonEmpty(event.data.fromAgentId);
      const rawTo = trimNonEmpty(event.data.toAgentId);
      const direction: MessageDirection =
        event.type === CANONICAL_EVENT_TYPES.AGENT_MESSAGE_RECEIVED
          ? 'inbound'
          : 'outbound';

      const fromId =
        rawFrom ??
        (actorKind === 'user'
          ? USER_NODE_ID
          : actorKind === 'subagent' && actorId
            ? actorId
            : direction === 'outbound'
              ? (actorId ?? rootActorId)
              : USER_NODE_ID);
      const toId =
        rawTo ??
        (direction === 'inbound'
          ? rootActorId
          : fromId === rootActorId
            ? USER_NODE_ID
            : rootActorId);

      const fromKind: GraphActorKind =
        fromId === USER_NODE_ID
          ? 'user'
          : fromId === rootActorId
            ? 'agent'
            : 'subagent';
      const toKind: GraphActorKind =
        toId === USER_NODE_ID
          ? 'user'
          : toId === rootActorId
            ? 'agent'
            : 'subagent';

      const fromWasKnown = actors.has(fromId);
      const toWasKnown = actors.has(toId);
      const fromKnownSub =
        fromKind === 'subagent' ? knownSubagentLabels?.get(fromId) : undefined;
      const toKnownSub =
        toKind === 'subagent' ? knownSubagentLabels?.get(toId) : undefined;
      const fromNode = ensureActor(fromId, fromKind, event.occurredAt, {
        ...(!fromWasKnown && fromKind === 'subagent'
          ? {
              parentAgentId: rootActorId,
              fidelity: 'inferred',
              observedLate: true,
              ...(fromKnownSub?.label ? { label: fromKnownSub.label } : {}),
              sublabel: fromKnownSub?.sublabel ?? shortId(fromId),
            }
          : {}),
      });
      const toNode = ensureActor(toId, toKind, event.occurredAt, {
        ...(!toWasKnown && toKind === 'subagent'
          ? {
              parentAgentId: rootActorId,
              fidelity: 'inferred',
              observedLate: true,
              ...(toKnownSub?.label ? { label: toKnownSub.label } : {}),
              sublabel: toKnownSub?.sublabel ?? shortId(toId),
            }
          : {}),
      });

      const rawVis = event.data.visibility;
      const visibility: MessageVisibility =
        rawVis === 'full' ||
        rawVis === 'summary' ||
        rawVis === 'metadata-only' ||
        rawVis === 'redacted'
          ? rawVis
          : 'metadata-only';
      if (visibility === 'metadata-only' || visibility === 'redacted') {
        hasHiddenMessages = true;
      }

      fromNode.messageSentCount += 1;
      toNode.messageReceivedCount += 1;
      if (
        event.type === CANONICAL_EVENT_TYPES.AGENT_MESSAGE_SENT &&
        fromNode.phase === 'waiting'
      ) {
        fromNode.phase = undefined;
      }
      const cleanedSummary = cleanOptionalMessageText(event.data.summary);
      const cleanedContent = cleanOptionalMessageText(event.data.content);
      messages.push({
        id: `msg:${event.id}`,
        eventId: event.id,
        fromNodeId: fromId,
        toNodeId: toId,
        direction,
        kind: 'message',
        occurredAt: event.occurredAt,
        ...(event.sequence !== undefined ? { sequence: event.sequence } : {}),
        visibility,
        ...(cleanedSummary ? { summary: cleanedSummary } : {}),
        ...(cleanedContent ? { content: cleanedContent } : {}),
        ...(typeof event.data.contentFormat === 'string'
          ? { contentFormat: event.data.contentFormat as MessageContentFormat }
          : {}),
        fidelity: event.fidelity,
      });
      continue;
    }

    if (
      event.type === CANONICAL_EVENT_TYPES.TOOL_STARTED ||
      event.type === CANONICAL_EVENT_TYPES.TOOL_COMPLETED ||
      event.type === CANONICAL_EVENT_TYPES.TOOL_FAILED
    ) {
      const ownerId =
        actorId && (actorKind === 'agent' || actorKind === 'subagent')
          ? actorId
          : rootActorId;
      const ownerNode = ensureActor(
        ownerId,
        ownerId === rootActorId ? 'agent' : 'subagent',
        event.occurredAt,
      );
      if (ownerNode.phase === 'waiting') {
        ownerNode.phase = undefined;
      }
      const toolName = trimNonEmpty(event.data.toolName) ?? 'unknown_tool';
      const invocationId =
        trimNonEmpty(event.correlationId) ??
        trimNonEmpty(event.data.invocationId) ??
        event.id;
      const commandLine = isPlainRecord(event.data.input)
        ? trimNonEmpty(event.data.input.CommandLine)
        : undefined;
      const existing = invocations.get(invocationId);

      if (event.type !== CANONICAL_EVENT_TYPES.TOOL_STARTED) {
        pendingDelegations.delete(invocationId);
      } else if (!existing && isPlainRecord(event.data.delegation)) {
        const typeName = trimNonEmpty(event.data.delegation.typeName);
        pendingDelegations.set(invocationId, {
          eventId: event.id,
          ownerId,
          role: trimNonEmpty(event.data.delegation.role) ?? 'subagent',
          ...(typeName ? { typeName } : {}),
          requestedAt: event.occurredAt,
          ...(event.sequence !== undefined ? { sequence: event.sequence } : {}),
        });
      }

      if (event.type === CANONICAL_EVENT_TYPES.TOOL_STARTED) {
        if (existing) {
          existing.startedAt =
            trimNonEmpty(event.data.startedAt) ?? event.occurredAt;
          if (
            existing.toolName === 'unknown_tool' &&
            toolName !== 'unknown_tool'
          ) {
            existing.toolName = toolName;
          }
          if (commandLine && !existing.commandLine) {
            existing.commandLine = commandLine;
          }
          const inputSum = formatPayloadPreview(event.data.input);
          if (inputSum && !existing.inputSummary) {
            existing.inputSummary = inputSum;
          }
        } else {
          const inputSum = formatPayloadPreview(event.data.input);
          invocations.set(invocationId, {
            id: invocationId,
            eventId: event.id,
            agentId: ownerId,
            toolName,
            status: 'running',
            startedAt: trimNonEmpty(event.data.startedAt) ?? event.occurredAt,
            ...(commandLine ? { commandLine } : {}),
            ...(inputSum ? { inputSummary: inputSum } : {}),
            fidelity: event.fidelity,
          });
        }
      } else {
        const finalStatus: ToolStatus =
          event.type === CANONICAL_EVENT_TYPES.TOOL_FAILED
            ? 'failed'
            : 'succeeded';
        const exitCode =
          typeof event.data.exitCode === 'number'
            ? event.data.exitCode
            : undefined;
        const outputSum = formatPayloadPreview(event.data.output);
        if (existing) {
          existing.status = finalStatus;
          if (
            existing.toolName === 'unknown_tool' &&
            toolName !== 'unknown_tool'
          ) {
            existing.toolName = toolName;
          }
          if (commandLine && !existing.commandLine) {
            existing.commandLine = commandLine;
          }
          const inputSum = formatPayloadPreview(event.data.input);
          if (inputSum && !existing.inputSummary) {
            existing.inputSummary = inputSum;
          }
          existing.completedAt =
            trimNonEmpty(event.data.completedAt) ?? event.occurredAt;
          if (exitCode !== undefined) {
            existing.exitCode = exitCode;
          }
          if (outputSum) {
            existing.outputSummary = outputSum;
          }
        } else {
          if (toolName === 'unknown_tool') {
            hasMissingToolStart = true;
          }
          const inputSum = formatPayloadPreview(event.data.input);
          invocations.set(invocationId, {
            id: invocationId,
            eventId: event.id,
            agentId: ownerId,
            toolName,
            status: finalStatus,
            ...(trimNonEmpty(event.data.startedAt)
              ? { startedAt: trimNonEmpty(event.data.startedAt) }
              : {}),
            completedAt:
              trimNonEmpty(event.data.completedAt) ?? event.occurredAt,
            ...(exitCode !== undefined ? { exitCode } : {}),
            ...(commandLine ? { commandLine } : {}),
            ...(inputSum ? { inputSummary: inputSum } : {}),
            ...(outputSum ? { outputSummary: outputSum } : {}),
            fidelity: event.fidelity,
          });
        }
      }
      continue;
    }

    if (event.type.startsWith('file.')) {
      const mapped = mapFileChangeEvent(record, projectRootPath);
      if (mapped) {
        fileChangesByEventId.set(mapped.eventId, mapped);
        if (mapped.source === 'harness' && mapped.agentId) {
          const owner = actors.get(mapped.agentId);
          owner?.touchedFiles.add(mapped.relativePath);
        }
      }
    }
  }

  if (sessionRunning) {
    for (const [invocationId, pending] of pendingDelegations) {
      const node = ensureActor(
        `pending:${invocationId}`,
        'subagent',
        pending.requestedAt,
        {
          label: pending.role,
          ...(pending.typeName ? { sublabel: pending.typeName } : {}),
          parentAgentId: pending.ownerId,
          fidelity: 'derived',
        },
      );
      node.phase = 'waiting';
      node.messageReceivedCount += 1;
      messages.push({
        id: `msg:pending:${pending.eventId}`,
        eventId: pending.eventId,
        fromNodeId: pending.ownerId,
        toNodeId: node.id,
        direction: 'outbound',
        kind: 'delegation',
        occurredAt: pending.requestedAt,
        ...(pending.sequence !== undefined
          ? { sequence: pending.sequence }
          : {}),
        visibility: 'summary',
        summary: `Delegação: ${pending.role}`,
        role: pending.role,
        fidelity: 'derived',
      });
    }
  }

  // Resolve status efetivo antes de agregar ferramentas e arestas para manter
  // consistência total quando há subagente filho rodando mesmo com sessão base concluída.
  const hasRunningChildSubagent = [...actors.values()].some(
    (actor) =>
      actor.kind === 'subagent' &&
      childSessionStatuses?.get(actor.id) === 'running',
  );
  const effectiveSessionRunning = sessionRunning || hasRunningChildSubagent;
  const effectiveState: SessionGraphState = effectiveSessionRunning
    ? 'active'
    : state;
  const effectiveSession: SessionRecord =
    hasRunningChildSubagent && session.status !== 'running'
      ? (() => {
          const { endedAt: _endedAt, ...rest } = session;
          return { ...rest, status: 'running' };
        })()
      : session;

  // Agrupa ferramentas por (agentId, toolName).
  const toolGroups = new Map<string, MutableInvocation[]>();
  for (const inv of invocations.values()) {
    const key = `tool:${inv.agentId}:${inv.toolName}`;
    const list = toolGroups.get(key) ?? [];
    list.push(inv);
    toolGroups.set(key, list);
  }

  const tools: GraphToolNode[] = [];
  const agentsWithRunningTool = new Set<string>();
  for (const [groupId, list] of toolGroups.entries()) {
    const first = list[0];
    if (!first) {
      continue;
    }
    let runningCount = 0;
    let succeededCount = 0;
    let failedCount = 0;
    let lastInvokedAt =
      first.startedAt ?? first.completedAt ?? effectiveSession.lastEventAt;
    let lastInvokedMs = Date.parse(lastInvokedAt);
    let latestStatus: ToolStatus = first.status;
    let fidelity: EventFidelity = 'native';

    for (const inv of list) {
      const at =
        inv.completedAt ?? inv.startedAt ?? effectiveSession.lastEventAt;
      const atMs = Date.parse(at);
      const isNewer =
        !Number.isNaN(atMs) && !Number.isNaN(lastInvokedMs)
          ? atMs >= lastInvokedMs
          : at >= lastInvokedAt;
      if (isNewer) {
        lastInvokedAt = at;
        lastInvokedMs = atMs;
        latestStatus = inv.status;
      }
      if (inv.status === 'running') {
        runningCount += 1;
      } else if (inv.status === 'succeeded') {
        succeededCount += 1;
      } else if (inv.status === 'failed') {
        failedCount += 1;
      }
      if (inv.fidelity === 'inferred') {
        fidelity = 'inferred';
      } else if (inv.fidelity === 'derived' && fidelity === 'native') {
        fidelity = 'derived';
      }
    }

    if (runningCount > 0 && effectiveSessionRunning) {
      agentsWithRunningTool.add(first.agentId);
    }

    const owner = actors.get(first.agentId);
    if (owner) {
      owner.toolInvocationCount += list.length;
      owner.failedToolCount += failedCount;
    }

    const resolvedLatestStatus: ToolStatus =
      runningCount > 0 && effectiveSessionRunning
        ? 'running'
        : !effectiveSessionRunning && latestStatus === 'running'
          ? 'unknown'
          : latestStatus;

    tools.push({
      id: groupId,
      agentId: first.agentId,
      toolName: first.toolName,
      invocationCount: list.length,
      runningCount,
      succeededCount,
      failedCount,
      latestStatus: resolvedLatestStatus,
      lastInvokedAt,
      fidelity,
      invocations: list,
    });
  }
  tools.sort((a, b) => a.toolName.localeCompare(b.toolName));

  // Agrega arestas direcionais por (fromNodeId, toNodeId).
  const edgeMap = new Map<
    string,
    {
      fromNodeId: string;
      toNodeId: string;
      hasDelegation: boolean;
      messageCount: number;
      latestAt: string;
      fidelity: EventFidelity;
      previewText?: string;
      messageIds: string[];
    }
  >();
  for (const msg of messages) {
    if (msg.fromNodeId === msg.toNodeId) {
      continue;
    }
    const key = `edge:${msg.fromNodeId}->${msg.toNodeId}`;
    const existing = edgeMap.get(key);
    const preview =
      trimNonEmpty(msg.summary) ??
      (msg.content ? truncate(msg.content, MAX_PREVIEW_CHARS) : undefined);
    if (existing) {
      existing.hasDelegation =
        existing.hasDelegation || msg.kind === 'delegation';
      existing.messageCount += 1;
      if (msg.occurredAt >= existing.latestAt) {
        existing.latestAt = msg.occurredAt;
      }
      if (preview) {
        existing.previewText = preview;
      }
      existing.messageIds.push(msg.id);
      if (msg.fidelity === 'inferred') {
        existing.fidelity = 'inferred';
      }
    } else {
      edgeMap.set(key, {
        fromNodeId: msg.fromNodeId,
        toNodeId: msg.toNodeId,
        hasDelegation: msg.kind === 'delegation',
        messageCount: 1,
        latestAt: msg.occurredAt,
        fidelity: msg.fidelity,
        ...(preview ? { previewText: preview } : {}),
        messageIds: [msg.id],
      });
    }
  }

  const latestMessage = messages.at(-1);
  const edges: GraphDirectionalEdge[] = [];
  for (const [id, entry] of edgeMap.entries()) {
    const oppositeKey = `edge:${entry.toNodeId}->${entry.fromNodeId}`;
    const fromActor = actors.get(entry.fromNodeId);
    const isReturnFlow =
      fromActor?.kind === 'subagent' &&
      fromActor.parentAgentId === entry.toNodeId;
    edges.push({
      id,
      fromNodeId: entry.fromNodeId,
      toNodeId: entry.toNodeId,
      hasOppositePair: edgeMap.has(oppositeKey),
      isReturnFlow,
      hasDelegation: entry.hasDelegation,
      messageCount: entry.messageCount,
      latestAt: entry.latestAt,
      isActive:
        effectiveSessionRunning &&
        latestMessage !== undefined &&
        latestMessage.fromNodeId === entry.fromNodeId &&
        latestMessage.toNodeId === entry.toNodeId,
      fidelity: entry.fidelity,
      ...(entry.previewText ? { previewText: entry.previewText } : {}),
      messageIds: entry.messageIds,
    });
  }

  const actorList: GraphActorNode[] = [...actors.values()]
    .map((actor) => {
      const childStatus =
        actor.kind === 'subagent'
          ? childSessionStatuses?.get(actor.id)
          : undefined;
      const resolvedStatus: GraphNodeStatus =
        childStatus ??
        (actor.kind === 'agent' && hasRunningChildSubagent
          ? 'running'
          : actor.status);
      const resolvedPhase =
        resolvedStatus !== 'running' && actor.phase === 'waiting'
          ? undefined
          : actor.kind === 'agent' &&
              hasRunningChildSubagent &&
              !agentsWithRunningTool.has(actor.id) &&
              !actor.phase
            ? 'waiting'
            : actor.phase;
      const resolvedIsActive =
        actor.kind === 'user'
          ? false
          : childStatus !== undefined
            ? childStatus === 'running'
            : effectiveSessionRunning &&
              (agentsWithRunningTool.has(actor.id) ||
                actor.id === lastActiveActorId);
      return {
        id: actor.id,
        kind: actor.kind,
        label: actor.label,
        ...(actor.sublabel ? { sublabel: actor.sublabel } : {}),
        ...(actor.parentAgentId ? { parentAgentId: actor.parentAgentId } : {}),
        status: resolvedStatus,
        ...(resolvedPhase ? { phase: resolvedPhase } : {}),
        fidelity: actor.fidelity,
        isActive: resolvedIsActive,
        observedLate: actor.observedLate,
        firstSeenAt: actor.firstSeenAt,
        lastSeenAt: actor.lastSeenAt,
        messageSentCount: actor.messageSentCount,
        messageReceivedCount: actor.messageReceivedCount,
        toolInvocationCount: actor.toolInvocationCount,
        failedToolCount: actor.failedToolCount,
        touchedFileCount: actor.touchedFiles.size,
      };
    })
    .sort((a, b) => {
      const rank = (kind: GraphActorKind) =>
        kind === 'user' ? 0 : kind === 'agent' ? 1 : 2;
      if (rank(a.kind) !== rank(b.kind)) {
        return rank(a.kind) - rank(b.kind);
      }
      return a.firstSeenAt.localeCompare(b.firstSeenAt);
    });

  const incompleteDataReasons: string[] = [];
  if (effectiveSession.observedLate) {
    incompleteDataReasons.push(
      isEn
        ? 'Session observed late: initial events are missing.'
        : 'Sessão observada tardiamente: faltam eventos iniciais.',
    );
  }
  if (wasInterrupted && !effectiveSessionRunning) {
    incompleteDataReasons.push(
      isEn ? 'Interrupted by the user.' : 'Interrompida pelo usuário.',
    );
  }
  if (isTruncated) {
    incompleteDataReasons.push(
      isEn ? 'Limited to 5,000 events.' : 'Limitado a 5.000 eventos.',
    );
  }
  if (hasMissingToolStart) {
    incompleteDataReasons.push(
      isEn ? 'Tool calls missing start event.' : 'Chamadas sem evento inicial.',
    );
  }
  if (hasInferred || actorList.some((a) => a.fidelity === 'inferred')) {
    incompleteDataReasons.push(
      isEn ? 'Contains inferred data.' : 'Contém dados inferidos.',
    );
  }
  if (hasHiddenMessages) {
    incompleteDataReasons.push(
      isEn
        ? 'Messages restricted to metadata.'
        : 'Mensagens restritas a metadados.',
    );
  }

  const allFileChanges = [...fileChangesByEventId.values()].sort((a, b) =>
    b.occurredAt.localeCompare(a.occurredAt),
  );

  return {
    projectId,
    session: effectiveSession,
    state: effectiveState,
    incompleteDataReasons,
    isTruncated,
    actors: actorList,
    tools,
    edges,
    messages,
    fileChanges: allFileChanges,
    timeline,
  };
}
