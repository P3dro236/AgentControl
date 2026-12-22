import { CANONICAL_EVENT_TYPES } from '../events/canonical-event';
import type { PersistedEvent } from './event-query';
import {
  normalizeProjectRelativePath,
  type ProjectRootPaths,
} from './session-graph';
import { compareChronologicalRefs, toChronologicalRef } from './session-turns';
import type { UsageTotals } from './session-usage';
import type { LoopThresholds } from './usage-settings';

export const LOOP_KINDS = [
  'repeated-edit',
  'repeated-failure',
  'cycle',
] as const;

export type LoopKind = (typeof LOOP_KINDS)[number];

/** Trecho suspeito. É um palpite a partir de eventos reais, por isso não vira evento. */
export interface LoopSegment {
  readonly id: string;
  readonly kind: LoopKind;
  readonly agentId: string;
  readonly agentLabel?: string;
  readonly startedAt: string;
  readonly endedAt: string;
  readonly repetitions: number;
  /** Arquivos, comando ou agentes que se repetem. */
  readonly subjects: readonly string[];
  readonly toolName?: string;
  readonly errorExcerpt?: string;
  readonly eventIds: readonly string[];
  /** Consumo do agente entre o início e o fim do trecho. */
  readonly usage?: UsageTotals;
}

const MINUTE_MS = 60_000;
/** Delegações quase simultâneas são um lote em paralelo, não um vaivém. */
const PARALLEL_DELEGATION_MS = 1_000;
const MAX_SIGNATURE_LINES = 6;
const MAX_SIGNATURE_CHARS = 600;
const MAX_EXCERPT_CHARS = 200;
const COMMAND_INPUT_KEYS = ['command', 'cmd', 'CommandLine'] as const;
const TARGET_INPUT_KEYS = [
  'file_path',
  'notebook_path',
  'path',
  'Path',
  'url',
] as const;

const ANSI_REGEX = new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, 'g');
const SALIENT_LINE_REGEX =
  /error|fail|exception|cannot|not found|denied|undefined|unexpected|expected|invalid|erro|falh/i;
/** O que muda entre duas execuções com o mesmo erro. Outros números ficam: menos falhas é avanço. */
const VOLATILE_PATTERNS: readonly (readonly [RegExp, string])[] = [
  [/\d{4}-\d{2}-\d{2}[t ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?z?/g, '<time>'],
  [/\b\d{1,2}:\d{2}:\d{2}(?:\.\d+)?\b/g, '<time>'],
  [/\b\d+(?:\.\d+)?\s?(?:ms|s|sec|seconds|min)\b/g, '<duration>'],
  [/\b0x[0-9a-f]+\b/g, '<id>'],
  [/\b[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\b/g, '<id>'],
  [/(?:[a-z]:)?(?:[\w.@~-]*[\\/])+[\w.@-]+/g, '<path>'],
  [/:\d+(?::\d+)?\b/g, ':<line>'],
  [/\bline \d+\b/g, 'line <line>'],
  [/\s+/g, ' '],
];

interface AgentAction {
  readonly eventId: string;
  readonly at: string;
  readonly atMs: number;
}

interface EditAction extends AgentAction {
  readonly kind: 'edit';
  readonly key: string;
  readonly paths: readonly string[];
}

interface ToolResultAction extends AgentAction {
  readonly kind: 'failure' | 'success';
  readonly toolName: string;
  /** Mesma chamada: ferramenta e comando, arquivo ou endereço. */
  readonly callKey: string;
  readonly target?: string;
  readonly errorText?: string;
}

interface DelegationAction extends AgentAction {
  readonly kind: 'delegation';
  readonly key: string;
}

type Action = EditAction | ToolResultAction | DelegationAction;

function readText(value: unknown): string | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function readFirst(
  input: unknown,
  keys: readonly string[],
): string | undefined {
  if (typeof input !== 'object' || input === null) {
    return undefined;
  }
  const record = input as Record<string, unknown>;
  for (const key of keys) {
    const value = record[key];
    const text = Array.isArray(value)
      ? readText(value.join(' '))
      : readText(value);
    if (text) {
      return text;
    }
  }
  return undefined;
}

/** `cd app && npm test 2>&1 | tail -20` e `npm test` são a mesma tentativa. */
export function normalizeCommand(command: string): string {
  return command
    .replace(/^\s*cd\s+[^&;]+(?:&&|;)\s*/, '')
    .replace(/\s\|\s*(?:tail|head|grep|cat|less|tee)\b.*$/s, '')
    .replace(/\s\d?>(?:&\d|\s?\S+)/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function pickErrorLines(text: string): readonly string[] {
  const lines = text
    .replace(ANSI_REGEX, '')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
  const salient = lines.filter((line) => SALIENT_LINE_REGEX.test(line));
  return salient.length > 0
    ? salient.slice(0, MAX_SIGNATURE_LINES)
    : lines.slice(-MAX_SIGNATURE_LINES);
}

/** Texto do erro sem caminhos, linhas, horários e durações, para comparar duas falhas. */
export function buildErrorSignature(text: string): string {
  let signature = pickErrorLines(text).join('\n').toLowerCase();
  for (const [pattern, replacement] of VOLATILE_PATTERNS) {
    signature = signature.replace(pattern, replacement);
  }
  return signature.trim().slice(0, MAX_SIGNATURE_CHARS);
}

function readActions(
  events: readonly PersistedEvent[],
  projectRootPath: ProjectRootPaths | undefined,
): readonly Action[] {
  const inputs = new Map<string, unknown>();
  const actions: Action[] = [];
  const ordered = [...events].sort((a, b) =>
    compareChronologicalRefs(toChronologicalRef(a), toChronologicalRef(b)),
  );
  let lastEditCall: string | undefined;

  for (const { event } of ordered) {
    const { data } = event;
    const base = {
      eventId: event.id,
      at: event.occurredAt,
      atMs: Date.parse(event.occurredAt),
    };
    const invocationId = event.correlationId ?? readText(data.invocationId);

    if (event.type === CANONICAL_EVENT_TYPES.TOOL_STARTED) {
      if (invocationId) {
        inputs.set(invocationId, data.input);
      }
      continue;
    }

    if (
      event.type === CANONICAL_EVENT_TYPES.TOOL_FAILED ||
      event.type === CANONICAL_EVENT_TYPES.TOOL_COMPLETED
    ) {
      const failed = event.type === CANONICAL_EVENT_TYPES.TOOL_FAILED;
      if (!failed && data.status === 'unknown') {
        continue;
      }
      const toolName = readText(data.toolName) ?? 'unknown_tool';
      const input =
        data.input ?? (invocationId ? inputs.get(invocationId) : undefined);
      const command = readFirst(input, COMMAND_INPUT_KEYS);
      const target = command
        ? normalizeCommand(command)
        : readFirst(input, TARGET_INPUT_KEYS);
      const errorText =
        readText(data.error) ??
        (typeof data.output === 'object' && data.output !== null
          ? JSON.stringify(data.output)
          : readText(data.output));
      actions.push({
        ...base,
        kind: failed ? 'failure' : 'success',
        toolName,
        callKey: `${toolName}\n${target ?? ''}`,
        ...(target ? { target } : {}),
        ...(failed && errorText ? { errorText } : {}),
      });
      continue;
    }

    if (event.type.startsWith('file.') && data.source === 'harness') {
      const path = readText(data.path);
      if (!path) {
        continue;
      }
      const { relativePath } = normalizeProjectRelativePath(
        path,
        projectRootPath,
      );
      const previous = actions.at(-1);
      if (
        previous?.kind === 'edit' &&
        event.correlationId !== undefined &&
        lastEditCall === event.correlationId
      ) {
        // Um patch pode mudar vários arquivos: conta como uma edição do conjunto.
        const paths = [...new Set([...previous.paths, relativePath])].sort();
        actions[actions.length - 1] = {
          ...previous,
          paths,
          key: paths.join('\n'),
        };
        continue;
      }
      lastEditCall = event.correlationId;
      actions.push({
        ...base,
        kind: 'edit',
        key: relativePath,
        paths: [relativePath],
      });
      continue;
    }

    if (event.type === CANONICAL_EVENT_TYPES.AGENT_DELEGATED) {
      const role = readText(data.role) ?? readText(data.typeName);
      if (role) {
        actions.push({ ...base, kind: 'delegation', key: role });
      }
    }
  }
  return actions;
}

type LoopDraft = Omit<LoopSegment, 'id' | 'agentId'>;

function draftSegment(
  kind: LoopKind,
  repetitions: number,
  steps: readonly AgentAction[],
  details: Pick<LoopDraft, 'subjects' | 'toolName' | 'errorExcerpt'>,
): LoopDraft {
  return {
    kind,
    startedAt: steps[0]?.at ?? '',
    endedAt: steps.at(-1)?.at ?? '',
    repetitions,
    eventIds: steps.map(({ eventId }) => eventId),
    ...details,
  };
}

/** Editar o mesmo arquivo em sequência é normal; o sinal é voltar a ele depois de cada falha. */
function findRepeatedEdits(
  actions: readonly Action[],
  minimum: number,
  windowMs: number,
): readonly LoopDraft[] {
  const drafts: LoopDraft[] = [];
  const openFailures = new Set<string>();
  let rounds: EditAction[] = [];
  let lastEditMs = 0;

  const flush = () => {
    const first = rounds[0];
    if (first && rounds.length >= minimum) {
      drafts.push(
        draftSegment('repeated-edit', rounds.length, rounds, {
          subjects: first.paths,
        }),
      );
    }
    rounds = [];
  };

  for (const action of actions) {
    if (action.kind === 'failure') {
      openFailures.add(action.callKey);
    } else if (action.kind === 'success') {
      openFailures.delete(action.callKey);
    } else if (action.kind === 'edit') {
      if (
        rounds[0]?.key !== action.key ||
        action.atMs - lastEditMs > windowMs
      ) {
        flush();
        rounds.push(action);
      } else if (openFailures.size > 0) {
        rounds.push(action);
      }
      lastEditMs = action.atMs;
      openFailures.clear();
    }
  }
  flush();
  return drafts;
}

function findRepeatedFailures(
  actions: readonly Action[],
  minimum: number,
  windowMs: number,
): readonly LoopDraft[] {
  const drafts: LoopDraft[] = [];
  const runs = new Map<
    string,
    { signature: string; steps: ToolResultAction[] }
  >();

  const flush = (callKey: string) => {
    const steps = runs.get(callKey)?.steps ?? [];
    const last = steps.at(-1);
    if (last?.errorText && steps.length >= minimum) {
      drafts.push(
        draftSegment('repeated-failure', steps.length, steps, {
          subjects: [last.target ?? last.toolName],
          toolName: last.toolName,
          errorExcerpt: (pickErrorLines(last.errorText)[0] ?? '').slice(
            0,
            MAX_EXCERPT_CHARS,
          ),
        }),
      );
    }
    runs.delete(callKey);
  };

  for (const action of actions) {
    if (action.kind === 'success') {
      flush(action.callKey);
      continue;
    }
    // Sem o texto do erro (perfil Essencial) não dá para saber se a falha é a mesma.
    if (action.kind !== 'failure' || !action.errorText) {
      continue;
    }
    const signature = buildErrorSignature(action.errorText);
    const run = runs.get(action.callKey);
    const previousMs = run?.steps.at(-1)?.atMs ?? 0;
    if (run?.signature === signature && action.atMs - previousMs <= windowMs) {
      run.steps.push(action);
      continue;
    }
    flush(action.callKey);
    runs.set(action.callKey, { signature, steps: [action] });
  }
  for (const callKey of [...runs.keys()]) {
    flush(callKey);
  }
  return drafts;
}

/** Procura A→B→A→B… em uma sequência sem repetições vizinhas. */
function findCycles(
  steps: readonly (EditAction | DelegationAction)[],
  minimum: number,
  windowMs: number,
  accept: (run: readonly AgentAction[], cycles: number) => boolean,
): readonly LoopDraft[] {
  const drafts: LoopDraft[] = [];
  let run: (EditAction | DelegationAction)[] = [];

  const flush = () => {
    const cycles = Math.floor(run.length / 2);
    const [first, second] = run;
    if (first && second && cycles >= minimum && accept(run, cycles)) {
      drafts.push(
        draftSegment('cycle', cycles, run, {
          subjects: [first, second].flatMap((step) =>
            step.kind === 'edit' ? step.paths : [step.key],
          ),
        }),
      );
    }
  };

  for (const step of steps) {
    const previous = run.at(-1);
    if (!previous) {
      run = [step];
      continue;
    }
    if (step.atMs - previous.atMs > windowMs) {
      flush();
      run = [step];
      continue;
    }
    const twoBack = run.at(-2);
    if (!twoBack || twoBack.key === step.key) {
      run.push(step);
      continue;
    }
    flush();
    run = [previous, step];
  }
  flush();
  return drafts;
}

function findFileCycles(
  actions: readonly Action[],
  minimum: number,
  windowMs: number,
): readonly LoopDraft[] {
  const edits: EditAction[] = [];
  for (const action of actions) {
    if (action.kind === 'edit' && edits.at(-1)?.key !== action.key) {
      edits.push(action);
    }
  }
  const failureTimes = actions
    .filter(({ kind }) => kind === 'failure')
    .map(({ atMs }) => atMs);
  // Alternar entre código e teste é rotina; sem falhas no meio não é um loop.
  return findCycles(edits, minimum, windowMs, (run, cycles) => {
    const startMs = run[0]?.atMs ?? 0;
    const endMs = run.at(-1)?.atMs ?? 0;
    const failures = failureTimes.filter((ms) => ms >= startMs && ms <= endMs);
    return failures.length >= cycles - 1;
  });
}

function findDelegationCycles(
  actions: readonly Action[],
  minimum: number,
  windowMs: number,
): readonly LoopDraft[] {
  const isParallel = (a: AgentAction, b: AgentAction | undefined) =>
    b !== undefined && Math.abs(a.atMs - b.atMs) < PARALLEL_DELEGATION_MS;
  const delegations = actions
    .filter((action) => action.kind === 'delegation')
    .filter(
      (action, index, all) =>
        !isParallel(action, all[index - 1]) &&
        !isParallel(action, all[index + 1]),
    )
    .filter((action, index, all) => all[index - 1]?.key !== action.key);
  return findCycles(delegations, minimum, windowMs, () => true);
}

/** Procura trechos em que um agente andou em círculos. Recebe os eventos de uma sessão só. */
export function detectLoops(input: {
  readonly agentId: string;
  readonly events: readonly PersistedEvent[];
  readonly thresholds: LoopThresholds;
  readonly projectRootPath?: ProjectRootPaths;
}): readonly LoopSegment[] {
  const { agentId, thresholds } = input;
  const windowMs = thresholds.windowMinutes * MINUTE_MS;
  const actions = readActions(input.events, input.projectRootPath);
  return [
    ...findRepeatedEdits(actions, thresholds.repeatedEdits, windowMs),
    ...findRepeatedFailures(actions, thresholds.repeatedFailures, windowMs),
    ...findFileCycles(actions, thresholds.cycles, windowMs),
    ...findDelegationCycles(actions, thresholds.cycles, windowMs),
  ]
    .map((draft) => ({
      ...draft,
      id: `loop:${draft.kind}:${draft.eventIds[0]}`,
      agentId,
    }))
    .sort((a, b) => a.startedAt.localeCompare(b.startedAt));
}
