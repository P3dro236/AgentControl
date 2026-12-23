import { type ReactNode, useEffect, useId, useRef, useState } from 'react';
import { INTEGRATION_HARNESS_LABELS } from '../../core/domain/integration';
import {
  formatEstimatedCost,
  formatTokenCount,
} from '../../core/domain/usage-format';
import type {
  UsageGroup,
  UsageOverview,
  UsageOverviewFilter,
} from '../../core/domain/usage-overview';
import { ChartIcon } from '../../shared/components/Icons';
import { formatInteger, type TranslationKey, useI18n } from '../../shared/i18n';
import type { ProjectRecord } from '../../shared/ipc/contracts';
import { UsageDayChart } from './UsageDayChart';
import { maxShareOf, UsageRow } from './UsageRow';
import { addDays, toLocalDay } from './usage-days';

const SHORT_ID_CHARS = 8;

const PERIODS = ['today', 'week', 'month', 'all', 'custom'] as const;

type Period = (typeof PERIODS)[number];

const PERIOD_KEYS: Readonly<Record<Period, TranslationKey>> = {
  today: 'usageOverview.period.today',
  week: 'usageOverview.period.week',
  month: 'usageOverview.period.month',
  all: 'usageOverview.period.all',
  custom: 'usageOverview.period.custom',
};

/** Dias incluídos além de hoje. */
const PERIOD_DAYS_BACK: Partial<Record<Period, number>> = {
  today: 0,
  week: 6,
  month: 29,
};

function harnessLabel(id: string): string {
  const labels: Readonly<Record<string, string>> = INTEGRATION_HARNESS_LABELS;
  return labels[id] ?? id;
}

interface CustomDates {
  readonly fromDay: string;
  readonly toDay: string;
}

function resolvePeriod(
  period: Period,
  custom: CustomDates,
): Pick<UsageOverviewFilter, 'fromDay' | 'toDay'> {
  if (period === 'custom') {
    return {
      ...(custom.fromDay ? { fromDay: custom.fromDay } : {}),
      ...(custom.toDay ? { toDay: custom.toDay } : {}),
    };
  }
  const daysBack = PERIOD_DAYS_BACK[period];
  if (daysBack === undefined) {
    return {};
  }
  const today = toLocalDay(new Date());
  return { fromDay: addDays(today, -daysBack), toDay: today };
}

interface KpiProps {
  readonly label: string;
  readonly value: string;
  readonly detail: string;
  readonly isPrimary?: boolean;
}

function Kpi({ label, value, detail, isPrimary = false }: KpiProps) {
  return (
    <div
      className={
        isPrimary
          ? 'history-kpi-cell history-kpi-cell--primary'
          : 'history-kpi-cell'
      }
    >
      <span className="memory-field-caption">{label}</span>
      <strong
        className={
          isPrimary
            ? 'history-kpi-value history-kpi-value--primary tabular'
            : 'history-kpi-value tabular'
        }
      >
        {value}
      </strong>
      <span className="tree-file-meta tabular">{detail}</span>
    </div>
  );
}

interface GroupSectionProps<Group extends UsageGroup> {
  readonly title: string;
  readonly groups: readonly Group[];
  readonly labelOf: (group: Group) => string;
  readonly detailOf?: (group: Group) => string;
  readonly onOpen?: (group: Group) => void;
}

function GroupSection<Group extends UsageGroup>({
  title,
  groups,
  labelOf,
  detailOf,
  onOpen,
}: GroupSectionProps<Group>): ReactNode {
  const maxShare = maxShareOf(groups);
  return (
    <section className="history-card">
      <h3 className="panel-heading">{title}</h3>
      <ol className="usage-list">
        {groups.map((group) => (
          <UsageRow
            key={group.id}
            label={labelOf(group)}
            detail={detailOf?.(group)}
            usage={group}
            maxShare={maxShare}
            onOpen={onOpen ? () => onOpen(group) : undefined}
          />
        ))}
      </ol>
    </section>
  );
}

export interface UsageOverviewPanelProps {
  readonly project: ProjectRecord | null;
  /** Muda quando chegam eventos novos, para atualizar os números. */
  readonly refreshToken?: unknown;
  readonly onOpenConversation?: (projectId: string, sessionId: string) => void;
  readonly onOpenSettings?: () => void;
}

/** Consumo de todas as sessões, por período. O de uma sessão só fica no fluxograma. */
export function UsageOverviewPanel({
  project,
  refreshToken,
  onOpenConversation,
  onOpenSettings,
}: UsageOverviewPanelProps) {
  const { locale, t } = useI18n();
  const headingId = useId();
  const [period, setPeriod] = useState<Period>('week');
  const [custom, setCustom] = useState<CustomDates>({ fromDay: '', toDay: '' });
  const [onlyProject, setOnlyProject] = useState(false);
  const [overview, setOverview] = useState<UsageOverview | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const requestRef = useRef(0);

  const projectId = onlyProject ? project?.id : undefined;
  const { fromDay, toDay } = resolvePeriod(period, custom);
  const hasInvalidDates = Boolean(fromDay && toDay && fromDay > toDay);

  // biome-ignore lint/correctness/useExhaustiveDependencies: `refreshToken` só pede uma nova leitura
  useEffect(() => {
    requestRef.current += 1;
    const requestId = requestRef.current;
    if (hasInvalidDates) {
      return;
    }
    const load = async () => {
      try {
        const res = await window.agentControl?.getUsageOverview({
          ...(projectId ? { projectId } : {}),
          ...(fromDay ? { fromDay } : {}),
          ...(toDay ? { toDay } : {}),
        });
        if (requestRef.current !== requestId || !res) {
          return;
        }
        setErrorMessage(res.ok ? null : res.error.message);
        if (res.ok) {
          setOverview(res.data);
        }
      } catch {
        if (requestRef.current === requestId) {
          setErrorMessage(t('usageOverview.error'));
        }
      }
    };
    void load();
    return () => {
      requestRef.current += 1;
    };
  }, [projectId, fromDay, toDay, hasInvalidDates, refreshToken, t]);

  const total = overview?.total;
  const count = (value: number) => formatTokenCount(value, locale);

  return (
    <section
      className="stage-surface stage-surface--scroll"
      aria-labelledby={headingId}
    >
      <header className="usage-overview-header">
        <div className="rail-section-header">
          <ChartIcon size={14} />
          <h2 id={headingId} className="panel-heading">
            {t('usageOverview.heading')}
          </h2>
        </div>
        <p className="usage-note">{t('usageOverview.description')}</p>
        <div className="usage-overview-filters">
          <fieldset className="usage-periods">
            <legend className="sr-only">{t('usageOverview.period')}</legend>
            {PERIODS.map((id) => (
              <button
                key={id}
                type="button"
                className={
                  id === period
                    ? 'memory-seg-btn memory-seg-btn--active'
                    : 'memory-seg-btn'
                }
                aria-pressed={id === period}
                onClick={() => setPeriod(id)}
              >
                {t(PERIOD_KEYS[id])}
              </button>
            ))}
          </fieldset>
          {project && (
            <select
              className="memory-location-select usage-overview-scope"
              aria-label={t('usageOverview.scope')}
              value={onlyProject ? 'project' : 'all'}
              onChange={(event) =>
                setOnlyProject(event.target.value === 'project')
              }
            >
              <option value="all">{t('usageOverview.scopeAll')}</option>
              <option value="project">{project.name}</option>
            </select>
          )}
        </div>
        {period === 'custom' && (
          <div className="usage-overview-filters">
            {(
              [
                ['fromDay', 'usageOverview.from'],
                ['toDay', 'usageOverview.to'],
              ] as const
            ).map(([field, labelKey]) => (
              <label key={field} className="ai-field">
                <span className="memory-field-caption">{t(labelKey)}</span>
                <input
                  type="date"
                  className="memory-new-file-input"
                  value={custom[field]}
                  onChange={(event) =>
                    setCustom({ ...custom, [field]: event.target.value })
                  }
                />
              </label>
            ))}
          </div>
        )}
      </header>

      {(hasInvalidDates || errorMessage) && (
        <p className="rail-error" role="alert">
          {hasInvalidDates ? t('usageOverview.invalidDates') : errorMessage}
        </p>
      )}

      {overview && !total && (
        <p className="usage-note" role="status">
          {t('usageOverview.empty')}
        </p>
      )}

      {overview && total && (
        <div className="history-section-stack">
          <section
            className="history-kpi-strip"
            aria-label={t('usageOverview.heading')}
          >
            <Kpi
              isPrimary
              label={t('usageOverview.newTokens')}
              value={count(total.newTokens)}
              detail={t('usageOverview.newTokensSub', {
                input: count(total.inputTokens),
                output: count(total.outputTokens),
                cache: count(total.cacheCreationTokens),
              })}
            />
            <Kpi
              label={t('usageOverview.cacheRead')}
              value={count(total.cacheReadTokens)}
              detail={t('usageOverview.cacheReadSub')}
            />
            <Kpi
              label={t('usageOverview.cost')}
              value={
                total.cost
                  ? formatEstimatedCost(total.cost, locale)
                  : t('usageOverview.costNone')
              }
              detail={t(
                total.cost && !total.cost.isPartial
                  ? 'usageOverview.costSub'
                  : 'usageOverview.costPartialSub',
              )}
            />
            <Kpi
              label={t('usageOverview.sessions')}
              value={formatInteger(locale, overview.sessionCount)}
              detail={t('usageOverview.sessionsSub', {
                count: formatInteger(locale, total.responseCount),
              })}
            />
          </section>
          {(!total.cost || total.cost.isPartial) && onOpenSettings && (
            <button
              type="button"
              className="rail-link-btn usage-link"
              onClick={onOpenSettings}
            >
              {t('usage.addPrices')}
            </button>
          )}

          <UsageDayChart overview={overview} />

          <div className="usage-overview-groups">
            <GroupSection
              title={t('usageOverview.byHarness')}
              groups={overview.harnesses}
              labelOf={({ id }) => harnessLabel(id)}
            />
            <GroupSection
              title={t('usageOverview.byModel')}
              groups={overview.models}
              labelOf={({ id }) => id || t('usage.unknownModel')}
            />
            {overview.projects.length > 1 && (
              <GroupSection
                title={t('usageOverview.byProject')}
                groups={overview.projects}
                labelOf={({ id, label }) => label ?? id}
              />
            )}
          </div>
          <GroupSection
            title={t('usageOverview.bySession')}
            groups={overview.topSessions}
            labelOf={({ id, label }) =>
              label ??
              t('usageOverview.untitled', { id: id.slice(0, SHORT_ID_CHARS) })
            }
            detailOf={({ harness, projectId: ownerId }) => {
              const owner = overview.projects.find(({ id }) => id === ownerId);
              return [harnessLabel(harness), owner?.label]
                .filter(Boolean)
                .join(' · ');
            }}
            onOpen={
              onOpenConversation
                ? ({ id, projectId: ownerId }) =>
                    onOpenConversation(ownerId, id)
                : undefined
            }
          />
        </div>
      )}
    </section>
  );
}
