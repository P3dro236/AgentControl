import type {
  EventFidelity,
  HarnessSourceId,
  UsageReport,
} from '../events/canonical-event';
import type { LoopSegment } from './loop-detection';
import {
  type CostEstimate,
  estimateCost,
  type UsageSettings,
} from './usage-settings';

/** Consumo de uma resposta do modelo, já gravado. */
export interface UsageRecord extends UsageReport {
  readonly rowSeq: number;
  readonly harness: HarnessSourceId;
  readonly sessionId: string;
  readonly occurredAt: string;
  readonly sequence?: number;
  readonly fidelity: EventFidelity;
}

export interface UsageTotals {
  readonly inputTokens: number;
  readonly outputTokens: number;
  readonly cacheReadTokens: number;
  readonly cacheCreationTokens: number;
  readonly totalTokens: number;
  readonly responseCount: number;
  readonly fidelity: EventFidelity;
  /** Estimativa; ausente sem preço cadastrado. */
  readonly cost?: CostEstimate;
}

export interface UsageSlice extends UsageTotals {
  /** Fração do total da sessão, de 0 a 1. */
  readonly share: number;
}

export interface AgentUsage extends UsageSlice {
  readonly agentId: string;
  readonly isRoot: boolean;
  readonly label?: string;
}

export interface ModelUsage extends UsageSlice {
  readonly model?: string;
}

/** Aqui `share` é a fração da conversa inteira, com todos os turnos. */
export interface TurnUsage extends UsageSlice {
  readonly turnSessionId: string;
  readonly turnNumber: number;
  readonly title?: string;
}

export interface UsageStep extends UsageSlice {
  readonly id: string;
  readonly agentId: string;
  readonly agentLabel?: string;
  readonly occurredAt: string;
  readonly model?: string;
  /** Ferramentas chamadas na resposta, cada uma com o alvo quando ele foi gravado. */
  readonly toolCalls: readonly string[];
  /** Primeira ação registrada da resposta, para localizar o passo na linha do tempo. */
  readonly eventId?: string;
}

export interface SessionUsage {
  readonly total: UsageTotals;
  readonly agents: readonly AgentUsage[];
  readonly models: readonly ModelUsage[];
  /** Vazio quando a sessão tem um turno só. */
  readonly turns: readonly TurnUsage[];
  readonly topSteps: readonly UsageStep[];
  /** Agentes da sessão sem nenhuma medição: o total não os inclui. */
  readonly agentsWithoutData: number;
}

export interface SessionInsights {
  /** Ausente quando a ferramenta não informou o consumo desta sessão. */
  readonly usage?: SessionUsage;
  readonly loops: readonly LoopSegment[];
  /** Consumo dentro dos trechos em loop, sem contar duas vezes trechos sobrepostos. */
  readonly loopUsage?: UsageTotals;
}

export interface UsageAgentRef {
  readonly id: string;
  readonly label?: string;
}

export interface UsageTurnRef {
  readonly turnSessionId: string;
  readonly turnNumber: number;
  readonly title?: string;
  readonly records: readonly UsageRecord[];
}

const MAX_TOP_STEPS = 20;

export function countTokens(usage: UsageReport): number {
  return (
    usage.inputTokens +
    usage.outputTokens +
    usage.cacheReadTokens +
    usage.cacheCreationTokens
  );
}

/** `undefined` sem registros: ausência de dado nunca vira zero. */
export function sumUsage(
  records: readonly UsageRecord[],
  settings: UsageSettings,
): UsageTotals | undefined {
  if (records.length === 0) {
    return undefined;
  }
  const sum = {
    inputTokens: 0,
    outputTokens: 0,
    cacheReadTokens: 0,
    cacheCreationTokens: 0,
  };
  let amount = 0;
  let pricedCount = 0;
  let isPartial = false;
  for (const record of records) {
    sum.inputTokens += record.inputTokens;
    sum.outputTokens += record.outputTokens;
    sum.cacheReadTokens += record.cacheReadTokens;
    sum.cacheCreationTokens += record.cacheCreationTokens;
    const cost = estimateCost(record, record.model, settings);
    if (cost) {
      amount += cost.amount;
      pricedCount += 1;
      isPartial ||= cost.isPartial;
    }
  }
  return {
    ...sum,
    totalTokens: countTokens(sum),
    responseCount: records.length,
    fidelity: records.every(({ fidelity }) => fidelity === 'native')
      ? 'native'
      : 'derived',
    ...(pricedCount > 0
      ? {
          cost: {
            amount,
            currency: settings.currency,
            isPartial: isPartial || pricedCount < records.length,
          },
        }
      : {}),
  };
}

function groupBy<Key>(
  records: readonly UsageRecord[],
  keyOf: (record: UsageRecord) => Key,
): Map<Key, UsageRecord[]> {
  const groups = new Map<Key, UsageRecord[]>();
  for (const record of records) {
    const key = keyOf(record);
    const group = groups.get(key) ?? [];
    group.push(record);
    groups.set(key, group);
  }
  return groups;
}

function byTokensDesc(a: UsageTotals, b: UsageTotals): number {
  return b.totalTokens - a.totalTokens;
}

export function buildSessionUsage(input: {
  readonly rootAgentId: string;
  /** Agente principal e todos os subagentes dele. */
  readonly agents: readonly UsageAgentRef[];
  readonly records: readonly UsageRecord[];
  readonly turns?: readonly UsageTurnRef[];
  readonly settings: UsageSettings;
}): SessionUsage | undefined {
  const { rootAgentId, records, settings } = input;
  const total = sumUsage(records, settings);
  if (!total) {
    return undefined;
  }
  const slice = (
    group: readonly UsageRecord[],
    wholeTokens = total.totalTokens,
  ): UsageSlice | undefined => {
    const totals = sumUsage(group, settings);
    return (
      totals && {
        ...totals,
        share: wholeTokens > 0 ? totals.totalTokens / wholeTokens : 0,
      }
    );
  };

  const labels = new Map(input.agents.map(({ id, label }) => [id, label]));
  const labelOf = (id: string) => {
    const label = labels.get(id);
    return label ? { label } : {};
  };
  const recordsByAgent = groupBy(records, ({ sessionId }) => sessionId);
  const agents = [...recordsByAgent].flatMap(([agentId, group]) => {
    const usage = slice(group);
    return usage
      ? [
          {
            ...usage,
            agentId,
            isRoot: agentId === rootAgentId,
            ...labelOf(agentId),
          },
        ]
      : [];
  });
  const models = [...groupBy(records, ({ model }) => model)].flatMap(
    ([model, group]) => {
      const usage = slice(group);
      return usage ? [{ ...usage, ...(model ? { model } : {}) }] : [];
    },
  );
  const turnRefs = input.turns ?? [];
  const conversationTokens = turnRefs
    .flatMap((turn) => turn.records)
    .reduce((sum, record) => sum + countTokens(record), 0);
  const turns = turnRefs.flatMap(({ records: group, ...turn }) => {
    const usage = slice(group, conversationTokens);
    return usage ? [{ ...usage, ...turn }] : [];
  });
  const topSteps = [...records]
    .sort((a, b) => countTokens(b) - countTokens(a) || a.rowSeq - b.rowSeq)
    .slice(0, MAX_TOP_STEPS)
    .flatMap((record) => {
      const usage = slice([record]);
      const agentLabel = labels.get(record.sessionId);
      return usage
        ? [
            {
              ...usage,
              id: `usage:${record.rowSeq}`,
              agentId: record.sessionId,
              ...(agentLabel ? { agentLabel } : {}),
              occurredAt: record.occurredAt,
              ...(record.model ? { model: record.model } : {}),
              toolCalls: [],
            },
          ]
        : [];
    });

  return {
    total,
    agents: agents.sort(byTokensDesc),
    models: models.sort(byTokensDesc),
    turns,
    topSteps,
    agentsWithoutData: input.agents.filter(({ id }) => !recordsByAgent.has(id))
      .length,
  };
}
