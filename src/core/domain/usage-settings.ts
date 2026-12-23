import type { TokenUsage } from '../events/canonical-event';

export const USAGE_CURRENCIES = ['USD', 'BRL', 'EUR'] as const;

export type UsageCurrency = (typeof USAGE_CURRENCIES)[number];

/** Preço por milhão de tokens, sempre informado pela pessoa. O app não traz preços. */
export interface ModelPrice {
  readonly model: string;
  readonly inputPerMillion: number;
  readonly outputPerMillion: number;
  readonly cacheReadPerMillion?: number;
  readonly cacheCreationPerMillion?: number;
}

export interface LoopThresholds {
  /** Edições do mesmo arquivo, com falha entre elas e sem editar outro. */
  readonly repeatedEdits: number;
  /** Vezes em que a mesma ferramenta falhou com o mesmo erro. */
  readonly repeatedFailures: number;
  /** Voltas completas entre os mesmos dois arquivos ou agentes. */
  readonly cycles: number;
  /** Intervalo máximo entre duas repetições do mesmo loop. */
  readonly windowMinutes: number;
}

export interface UsageSettings {
  readonly currency: UsageCurrency;
  readonly prices: readonly ModelPrice[];
  readonly loops: LoopThresholds;
}

export const DEFAULT_USAGE_SETTINGS: UsageSettings = {
  currency: 'USD',
  prices: [],
  loops: {
    repeatedEdits: 3,
    repeatedFailures: 3,
    cycles: 3,
    windowMinutes: 15,
  },
};

export const LOOP_THRESHOLD_LIMITS: Readonly<
  Record<keyof LoopThresholds, { readonly min: number; readonly max: number }>
> = {
  repeatedEdits: { min: 2, max: 50 },
  repeatedFailures: { min: 2, max: 50 },
  cycles: { min: 2, max: 50 },
  windowMinutes: { min: 1, max: 240 },
};

export const MAX_MODEL_PRICES = 200;
export const MAX_MODEL_NAME_LENGTH = 200;
export const MAX_PRICE_PER_MILLION = 1_000_000;
const TOKENS_PER_PRICE_UNIT = 1_000_000;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isPrice(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isFinite(value) &&
    value >= 0 &&
    value <= MAX_PRICE_PER_MILLION
  );
}

function parseModelPrice(raw: unknown): ModelPrice | null {
  if (!isRecord(raw) || typeof raw.model !== 'string') {
    return null;
  }
  const model = raw.model.trim();
  const {
    inputPerMillion,
    outputPerMillion,
    cacheReadPerMillion,
    cacheCreationPerMillion,
  } = raw;
  if (
    model.length === 0 ||
    model.length > MAX_MODEL_NAME_LENGTH ||
    !isPrice(inputPerMillion) ||
    !isPrice(outputPerMillion) ||
    (cacheReadPerMillion !== undefined && !isPrice(cacheReadPerMillion)) ||
    (cacheCreationPerMillion !== undefined && !isPrice(cacheCreationPerMillion))
  ) {
    return null;
  }
  return {
    model,
    inputPerMillion,
    outputPerMillion,
    ...(cacheReadPerMillion !== undefined ? { cacheReadPerMillion } : {}),
    ...(cacheCreationPerMillion !== undefined
      ? { cacheCreationPerMillion }
      : {}),
  };
}

function parseLoopThresholds(raw: unknown): LoopThresholds | null {
  if (!isRecord(raw)) {
    return null;
  }
  const read = (field: keyof LoopThresholds): number => {
    const value = raw[field];
    const { min, max } = LOOP_THRESHOLD_LIMITS[field];
    return Number.isInteger(value) &&
      Number(value) >= min &&
      Number(value) <= max
      ? Number(value)
      : Number.NaN;
  };
  const thresholds: LoopThresholds = {
    repeatedEdits: read('repeatedEdits'),
    repeatedFailures: read('repeatedFailures'),
    cycles: read('cycles'),
    windowMinutes: read('windowMinutes'),
  };
  return Object.values(thresholds).some(Number.isNaN) ? null : thresholds;
}

/** `null` quando algo está fora do formato: nada é corrigido em silêncio. */
export function parseUsageSettings(raw: unknown): UsageSettings | null {
  if (
    !isRecord(raw) ||
    !Array.isArray(raw.prices) ||
    raw.prices.length > MAX_MODEL_PRICES
  ) {
    return null;
  }
  const currency = USAGE_CURRENCIES.find((id) => id === raw.currency);
  const loops = parseLoopThresholds(raw.loops);
  if (!currency || !loops) {
    return null;
  }
  const prices: ModelPrice[] = [];
  const models = new Set<string>();
  for (const entry of raw.prices) {
    const price = parseModelPrice(entry);
    if (!price || models.has(price.model)) {
      return null;
    }
    models.add(price.model);
    prices.push(price);
  }
  return { currency, prices, loops };
}

export interface CostEstimate {
  readonly amount: number;
  readonly currency: UsageCurrency;
  /** Falta o preço de um modelo ou de um tipo de token: o valor real é maior. */
  readonly isPartial: boolean;
}

/** `undefined` quando o modelo não tem preço cadastrado. */
export function estimateCost(
  usage: TokenUsage,
  model: string | undefined,
  settings: UsageSettings,
): CostEstimate | undefined {
  const price = settings.prices.find((entry) => entry.model === model);
  if (!price) {
    return undefined;
  }
  const lines = [
    [usage.inputTokens, price.inputPerMillion],
    [usage.outputTokens, price.outputPerMillion],
    [usage.cacheReadTokens, price.cacheReadPerMillion],
    [usage.cacheCreationTokens, price.cacheCreationPerMillion],
  ] as const;
  let amount = 0;
  let isPartial = false;
  for (const [tokens, perMillion] of lines) {
    if (perMillion !== undefined) {
      amount += (tokens / TOKENS_PER_PRICE_UNIT) * perMillion;
    } else if (tokens > 0) {
      isPartial = true;
    }
  }
  return { amount, currency: settings.currency, isPartial };
}
