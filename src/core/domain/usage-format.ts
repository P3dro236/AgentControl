import type { AppLocaleId } from './locale';
import type { SessionInsights } from './session-usage';
import type { CostEstimate, UsageCurrency } from './usage-settings';

const SMALL_AMOUNT = 0.1;
const MIN_SHOWN_SHARE = 0.001;

export function formatTokenCount(value: number, locale: AppLocaleId): string {
  return new Intl.NumberFormat(locale, {
    notation: 'compact',
    maximumFractionDigits: 1,
  }).format(value);
}

/** Uma parcela que existe nunca aparece como zero. */
export function formatShare(share: number, locale: AppLocaleId): string {
  const format = (value: number) =>
    new Intl.NumberFormat(locale, {
      style: 'percent',
      maximumFractionDigits: 1,
    }).format(value);
  return share > 0 && share < MIN_SHOWN_SHARE
    ? `<${format(MIN_SHOWN_SHARE)}`
    : format(share);
}

function formatAmount(
  amount: number,
  currency: UsageCurrency,
  locale: AppLocaleId,
): string {
  const digits = amount !== 0 && Math.abs(amount) < SMALL_AMOUNT ? 4 : 2;
  return new Intl.NumberFormat(locale, {
    style: 'currency',
    currency,
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(amount);
}

/** `≈` marca a estimativa; `≥`, a que está incompleta por falta de preços. */
export function formatEstimatedCost(
  cost: CostEstimate,
  locale: AppLocaleId,
): string {
  const sign = cost.isPartial ? '≥' : '≈';
  return `${sign} ${formatAmount(cost.amount, cost.currency, locale)}`;
}

export type UsageComparisonMetric =
  'tokens' | 'cacheRead' | 'cost' | 'loops' | 'loopTokens';

export interface UsageComparisonRow {
  readonly metric: UsageComparisonMetric;
  /** `undefined` quando a ferramenta não informou o dado. */
  readonly base?: string;
  readonly candidate?: string;
  readonly delta?: string;
  readonly isWorse: boolean;
}

function withSign(value: number, format: (value: number) => string): string {
  if (value === 0) {
    return format(0);
  }
  return `${value > 0 ? '+' : '−'}${format(Math.abs(value))}`;
}

export function buildUsageComparisonRows(
  base: SessionInsights,
  candidate: SessionInsights,
  locale: AppLocaleId,
): readonly UsageComparisonRow[] {
  const tokens = (value: number) => formatTokenCount(value, locale);
  const row = (
    metric: UsageComparisonMetric,
    a: number | undefined,
    b: number | undefined,
    format: (value: number) => string,
    formatDelta = format,
  ): UsageComparisonRow => ({
    metric,
    ...(a !== undefined ? { base: format(a) } : {}),
    ...(b !== undefined ? { candidate: format(b) } : {}),
    ...(a !== undefined && b !== undefined
      ? { delta: withSign(b - a, formatDelta) }
      : {}),
    isWorse: a !== undefined && b !== undefined && b > a,
  });

  const rows = [
    row(
      'tokens',
      base.usage?.total.newTokens,
      candidate.usage?.total.newTokens,
      tokens,
    ),
    row(
      'cacheRead',
      base.usage?.total.cacheReadTokens,
      candidate.usage?.total.cacheReadTokens,
      tokens,
    ),
    row('loops', base.loops.length, candidate.loops.length, String),
  ];
  const baseCost = base.usage?.total.cost;
  const candidateCost = candidate.usage?.total.cost;
  if (baseCost || candidateCost) {
    const currency = (baseCost ?? candidateCost)?.currency ?? 'USD';
    // Dois totais incompletos não são comparáveis: a diferença poderia ter o sinal trocado.
    const isComparable =
      baseCost?.isPartial === false && candidateCost?.isPartial === false;
    rows.splice(2, 0, {
      metric: 'cost',
      ...(baseCost ? { base: formatEstimatedCost(baseCost, locale) } : {}),
      ...(candidateCost
        ? { candidate: formatEstimatedCost(candidateCost, locale) }
        : {}),
      ...(isComparable
        ? {
            delta: withSign(candidateCost.amount - baseCost.amount, (value) =>
              formatAmount(value, currency, locale),
            ),
          }
        : {}),
      isWorse: isComparable && candidateCost.amount > baseCost.amount,
    });
  }
  if (base.loops.length > 0 || candidate.loops.length > 0) {
    const loopTokens = ({ usage, loopUsage }: SessionInsights) =>
      usage ? (loopUsage?.newTokens ?? 0) : undefined;
    rows.push(
      row('loopTokens', loopTokens(base), loopTokens(candidate), tokens),
    );
  }
  return rows;
}
