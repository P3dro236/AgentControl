import { useState } from 'react';
import { formatTokenCount } from '../../core/domain/usage-format';
import type { UsageOverview } from '../../core/domain/usage-overview';
import { useI18n } from '../../shared/i18n';
import { buildUsageBars } from './usage-days';

const MAX_AXIS_LABELS = 7;

function formatKey(key: string, locale: string): string {
  const [year, month, day] = key.split('-').map(Number);
  const date = new Date(year ?? 0, (month ?? 1) - 1, day ?? 1);
  return new Intl.DateTimeFormat(
    locale,
    day === undefined
      ? { month: 'short', year: 'numeric' }
      : { day: '2-digit', month: '2-digit' },
  ).format(date);
}

export function UsageDayChart({
  overview,
}: {
  readonly overview: UsageOverview;
}) {
  const { locale, t } = useI18n();
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const { fromDay, toDay } = overview.filter;
  const { bars, isMonthly } = buildUsageBars(overview.days, fromDay, toDay);
  const max = bars.reduce((top, bar) => Math.max(top, bar.newTokens), 0);
  const peak = bars.find(({ newTokens }) => newTokens === max && max > 0);
  const active = bars.find(({ key }) => key === activeKey) ?? peak;
  const labelStep = Math.ceil(bars.length / MAX_AXIS_LABELS);
  const describe = ({ key, newTokens, cacheReadTokens }: (typeof bars)[0]) =>
    newTokens + cacheReadTokens === 0
      ? t('usageOverview.barEmpty', { date: formatKey(key, locale) })
      : t('usageOverview.barLabel', {
          date: formatKey(key, locale),
          tokens: formatTokenCount(newTokens, locale),
          cache: formatTokenCount(cacheReadTokens, locale),
        });

  return (
    <section className="history-card">
      <h3 className="panel-heading">
        {t(isMonthly ? 'usageOverview.byMonth' : 'usageOverview.byDay')}
      </h3>
      <p className="usage-note tabular">{active ? describe(active) : ''}</p>
      <ol className="usage-chart" onPointerLeave={() => setActiveKey(null)}>
        {bars.map((bar, index) => (
          <li key={bar.key} className="usage-chart-column">
            <button
              type="button"
              className={
                bar.key === active?.key
                  ? 'usage-chart-hit usage-chart-hit--active'
                  : 'usage-chart-hit'
              }
              aria-label={describe(bar)}
              onPointerEnter={() => setActiveKey(bar.key)}
              onFocus={() => setActiveKey(bar.key)}
              onBlur={() => setActiveKey(null)}
            >
              {bar.newTokens > 0 && (
                <span
                  className="usage-chart-bar"
                  style={{ height: `${(bar.newTokens / max) * 100}%` }}
                />
              )}
            </button>
            <span className="usage-chart-label tabular" aria-hidden="true">
              {index % labelStep === 0 ? formatKey(bar.key, locale) : ''}
            </span>
          </li>
        ))}
      </ol>
      <details className="usage-chart-table">
        <summary>{t('usageOverview.table')}</summary>
        <table className="history-table">
          <thead>
            <tr>
              <th scope="col">{t('usageOverview.date')}</th>
              <th scope="col" className="num">
                {t('usageOverview.newTokens')}
              </th>
              <th scope="col" className="num">
                {t('usageOverview.cacheRead')}
              </th>
            </tr>
          </thead>
          <tbody>
            {bars
              .filter((bar) => bar.newTokens > 0 || bar.cacheReadTokens > 0)
              .map((bar) => (
                <tr key={bar.key}>
                  <th scope="row">{formatKey(bar.key, locale)}</th>
                  <td className="num tabular">
                    {formatTokenCount(bar.newTokens, locale)}
                  </td>
                  <td className="num tabular">
                    {formatTokenCount(bar.cacheReadTokens, locale)}
                  </td>
                </tr>
              ))}
          </tbody>
        </table>
      </details>
    </section>
  );
}
