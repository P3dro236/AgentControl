import type { UsageDay } from '../../core/domain/usage-overview';

/** Acima disso, as barras diárias ficam finas demais e passam a ser mensais. */
const MAX_DAILY_BARS = 62;
const DAY_MS = 86_400_000;
const DAY_CHARS = 10;
const MONTH_CHARS = 7;

export interface UsageBar {
  /** `AAAA-MM-DD`, ou `AAAA-MM` nas barras mensais. */
  readonly key: string;
  readonly newTokens: number;
  readonly cacheReadTokens: number;
}

/** Dia no fuso do computador, o mesmo usado na consulta ao banco. */
export function toLocalDay(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function addDays(day: string, amount: number): string {
  return new Date(Date.parse(`${day}T00:00:00.000Z`) + amount * DAY_MS)
    .toISOString()
    .slice(0, DAY_CHARS);
}

function listKeys(from: string, to: string, isMonthly: boolean): string[] {
  const keys = new Set<string>();
  for (let day = from; day <= to; day = addDays(day, 1)) {
    keys.add(isMonthly ? day.slice(0, MONTH_CHARS) : day);
  }
  return [...keys];
}

/** Uma barra por dia ou mês do período, inclusive os que não têm consumo registrado. */
export function buildUsageBars(
  days: readonly UsageDay[],
  fromDay?: string,
  toDay?: string,
): { readonly isMonthly: boolean; readonly bars: readonly UsageBar[] } {
  const first = fromDay ?? days[0]?.day;
  const last = toDay ?? days.at(-1)?.day;
  if (!first || !last) {
    return { isMonthly: false, bars: [] };
  }
  const isMonthly = addDays(first, MAX_DAILY_BARS) <= last;
  const totals = new Map<string, Omit<UsageBar, 'key'>>();
  for (const usage of days) {
    const key = isMonthly ? usage.day.slice(0, MONTH_CHARS) : usage.day;
    const current = totals.get(key);
    totals.set(key, {
      newTokens: (current?.newTokens ?? 0) + usage.newTokens,
      cacheReadTokens: (current?.cacheReadTokens ?? 0) + usage.cacheReadTokens,
    });
  }
  return {
    isMonthly,
    bars: listKeys(first, last, isMonthly).map((key) => ({
      key,
      ...(totals.get(key) ?? { newTokens: 0, cacheReadTokens: 0 }),
    })),
  };
}
