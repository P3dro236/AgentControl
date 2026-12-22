import { type ReactNode, useEffect } from 'react';
import type { LoopSegment } from '../../core/domain/loop-detection';
import { parseTurnSessionId } from '../../core/domain/session-turns';
import type { UsageSlice, UsageTotals } from '../../core/domain/session-usage';
import {
  formatEstimatedCost,
  formatTokenCount,
} from '../../core/domain/usage-format';
import { CloseIcon } from '../../shared/components/Icons';
import {
  formatInteger,
  formatPercentLocale,
  type TranslationKey,
  useI18n,
} from '../../shared/i18n';
import type { SessionGraphModel } from '../../shared/ipc/contracts';
import type { GraphSelection } from '../graph/SessionGraphCanvas';
import { SessionTimeline } from './SessionTimeline';

const SHORT_ID_CHARS = 8;

const LOOP_KIND_KEYS: Readonly<Record<LoopSegment['kind'], TranslationKey>> = {
  'repeated-edit': 'usage.loop.repeatedEdit',
  'repeated-failure': 'usage.loop.repeatedFailure',
  cycle: 'usage.loop.cycle',
};

const TOKEN_PARTS: readonly (readonly [
  keyof Pick<
    UsageTotals,
    'inputTokens' | 'outputTokens' | 'cacheReadTokens' | 'cacheCreationTokens'
  >,
  TranslationKey,
])[] = [
  ['inputTokens', 'usage.input'],
  ['outputTokens', 'usage.output'],
  ['cacheReadTokens', 'usage.cacheRead'],
  ['cacheCreationTokens', 'usage.cacheCreation'],
];

function formatClock(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso : date.toISOString().slice(11, 19);
}

interface UsageRowProps {
  readonly label: string;
  readonly detail?: string;
  readonly usage: UsageSlice;
  /** Maior fração da lista: a barra dela ocupa a largura toda. */
  readonly maxShare: number;
  readonly onOpen?: () => void;
}

function UsageRow({ label, detail, usage, maxShare, onOpen }: UsageRowProps) {
  const { locale } = useI18n();
  const cost = usage.cost ? formatEstimatedCost(usage.cost, locale) : null;
  const content = (
    <>
      <span className="usage-row-top">
        <span className="usage-row-label" title={label}>
          {label}
        </span>
        <span className="usage-row-value tabular">
          {formatTokenCount(usage.totalTokens, locale)} ·{' '}
          {formatPercentLocale(locale, usage.share)}
        </span>
      </span>
      <span className="usage-bar" aria-hidden="true">
        <span
          className="usage-bar-fill"
          style={{
            width: `${maxShare > 0 ? (usage.share / maxShare) * 100 : 0}%`,
          }}
        />
      </span>
      {(detail || cost) && (
        <span className="usage-row-top usage-row-detail">
          <span className="usage-row-label">{detail}</span>
          {cost && <span className="tabular">{cost}</span>}
        </span>
      )}
    </>
  );
  return (
    <li>
      {onOpen ? (
        <button
          type="button"
          className="usage-row usage-row--btn"
          onClick={onOpen}
        >
          {content}
        </button>
      ) : (
        <div className="usage-row">{content}</div>
      )}
    </li>
  );
}

function UsageSection({
  title,
  children,
}: {
  readonly title: string;
  readonly children: ReactNode;
}) {
  return (
    <section className="usage-section">
      <h3 className="panel-heading">{title}</h3>
      {children}
    </section>
  );
}

export interface UsagePanelProps {
  readonly graph: SessionGraphModel;
  readonly focusedEventId: string | null;
  readonly escapeDisabled?: boolean;
  readonly onFocusEvent: (eventId: string) => void;
  readonly onSelect: (selection: GraphSelection) => void;
  /** Abre outra sessão, como a de um subagente, já no evento pedido. */
  readonly onOpenSession?: (sessionId: string, eventId?: string) => void;
  readonly onOpenSettings?: () => void;
  readonly onClose: () => void;
}

export function UsagePanel({
  graph,
  focusedEventId,
  escapeDisabled = false,
  onFocusEvent,
  onSelect,
  onOpenSession,
  onOpenSettings,
  onClose,
}: UsagePanelProps) {
  const { locale, t } = useI18n();
  const usage = graph.insights?.usage;
  const loops = graph.insights?.loops ?? [];
  const sessionId = graph.session?.id ?? '';
  const rootAgentId = parseTurnSessionId(sessionId)?.baseSessionId ?? sessionId;

  useEffect(() => {
    if (escapeDisabled) {
      return undefined;
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [escapeDisabled, onClose]);

  const agentName = (agentId: string, label?: string) =>
    label ??
    (agentId === rootAgentId
      ? t('usage.mainAgent')
      : t('usage.unnamedAgent', { id: agentId.slice(0, SHORT_ID_CHARS) }));
  const openEvent = (agentId: string, eventId: string | undefined) => {
    if (agentId !== rootAgentId) {
      onOpenSession?.(agentId, eventId);
    } else if (eventId) {
      onFocusEvent(eventId);
    }
  };
  const maxShareOf = (rows: readonly UsageSlice[]) =>
    rows.reduce((max, row) => Math.max(max, row.share), 0);

  return (
    <aside
      className="inspector-panel usage-panel"
      aria-label={t('usage.panelAria')}
    >
      <div className="inspector-header">
        <div className="inspector-header-text">
          <h2 className="inspector-title">{t('usage.heading')}</h2>
        </div>
        <button
          type="button"
          className="rail-link-btn inspector-close-btn"
          aria-label={t('usage.close')}
          onClick={onClose}
        >
          <CloseIcon size={13} />
        </button>
      </div>

      <div className="inspector-body usage-body">
        {usage ? (
          <section className="usage-section" aria-label={t('usage.totalAria')}>
            <p className="usage-total tabular">
              {t('usage.tokens', {
                count: formatInteger(locale, usage.total.totalTokens),
              })}
            </p>
            <dl className="usage-parts">
              {TOKEN_PARTS.map(([field, labelKey]) => (
                <div key={field}>
                  <dt>{t(labelKey)}</dt>
                  <dd className="tabular">
                    {formatTokenCount(usage.total[field], locale)}
                  </dd>
                </div>
              ))}
            </dl>
            {usage.total.cost && (
              <p className="usage-cost">
                <span className="tabular">
                  {formatEstimatedCost(usage.total.cost, locale)}
                </span>{' '}
                {t(
                  usage.total.cost.isPartial
                    ? 'usage.costPartial'
                    : 'usage.costEstimated',
                )}
              </p>
            )}
            {(!usage.total.cost || usage.total.cost.isPartial) &&
              onOpenSettings && (
                <button
                  type="button"
                  className="rail-link-btn usage-link"
                  onClick={onOpenSettings}
                >
                  {t('usage.addPrices')}
                </button>
              )}
            {usage.agentsWithoutData > 0 && (
              <p className="usage-note">
                {t('usage.agentsWithoutData', {
                  count: usage.agentsWithoutData,
                })}
              </p>
            )}
          </section>
        ) : (
          <section className="usage-section">
            <p className="usage-total">{t('usage.noData')}</p>
            <p className="usage-note">{t('usage.noDataDetail')}</p>
          </section>
        )}

        <UsageSection title={t('usage.loopsHeading')}>
          {loops.length === 0 ? (
            <p className="usage-note">{t('usage.loopsEmpty')}</p>
          ) : (
            <ul className="usage-list">
              {loops.map((loop) => (
                <li key={loop.id}>
                  <button
                    type="button"
                    className="usage-loop"
                    onClick={() => openEvent(loop.agentId, loop.eventIds[0])}
                  >
                    <span className="usage-row-top">
                      <span className="usage-loop-kind">
                        <span aria-hidden="true">↻ </span>
                        {t(LOOP_KIND_KEYS[loop.kind], {
                          count: loop.repetitions,
                        })}
                      </span>
                      {loop.usage && (
                        <span className="usage-row-value tabular">
                          {formatTokenCount(loop.usage.totalTokens, locale)}
                        </span>
                      )}
                    </span>
                    <span className="usage-loop-subject tabular">
                      {loop.subjects.join(' ⇄ ')}
                    </span>
                    {loop.errorExcerpt && (
                      <span className="usage-row-detail">
                        {loop.errorExcerpt}
                      </span>
                    )}
                    <span className="usage-row-detail tabular">
                      {agentName(loop.agentId, loop.agentLabel)} ·{' '}
                      {formatClock(loop.startedAt)}–{formatClock(loop.endedAt)}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </UsageSection>

        {usage && (
          <>
            <UsageSection title={t('usage.agentsHeading')}>
              <ol className="usage-list">
                {usage.agents.map((agent) => (
                  <UsageRow
                    key={agent.agentId}
                    label={agentName(agent.agentId, agent.label)}
                    detail={t('usage.responses', {
                      count: agent.responseCount,
                    })}
                    usage={agent}
                    maxShare={maxShareOf(usage.agents)}
                    onOpen={
                      graph.actors.some(({ id }) => id === agent.agentId)
                        ? () => onSelect({ kind: 'actor', id: agent.agentId })
                        : onOpenSession
                          ? () => onOpenSession(agent.agentId)
                          : undefined
                    }
                  />
                ))}
              </ol>
            </UsageSection>

            <UsageSection title={t('usage.stepsHeading')}>
              <ol className="usage-list">
                {usage.topSteps.map((step) => (
                  <UsageRow
                    key={step.id}
                    label={
                      step.toolNames.length > 0
                        ? step.toolNames.join(', ')
                        : t('usage.stepAnswer')
                    }
                    detail={`${formatClock(step.occurredAt)} · ${agentName(step.agentId, step.agentLabel)}`}
                    usage={step}
                    maxShare={maxShareOf(usage.topSteps)}
                    onOpen={
                      step.eventId
                        ? () => openEvent(step.agentId, step.eventId)
                        : undefined
                    }
                  />
                ))}
              </ol>
            </UsageSection>

            {usage.models.length > 1 && (
              <UsageSection title={t('usage.modelsHeading')}>
                <ol className="usage-list">
                  {usage.models.map((model) => (
                    <UsageRow
                      key={model.model ?? ''}
                      label={model.model ?? t('usage.unknownModel')}
                      usage={model}
                      maxShare={maxShareOf(usage.models)}
                    />
                  ))}
                </ol>
              </UsageSection>
            )}

            {usage.turns.length > 1 && (
              <UsageSection title={t('usage.turnsHeading')}>
                <ol className="usage-list">
                  {usage.turns.map((turn) => (
                    <UsageRow
                      key={turn.turnSessionId}
                      label={`${turn.turnNumber}. ${turn.title ?? t('usage.untitledTurn')}`}
                      usage={turn}
                      maxShare={maxShareOf(usage.turns)}
                      onOpen={
                        onOpenSession && turn.turnSessionId !== sessionId
                          ? () => onOpenSession(turn.turnSessionId)
                          : undefined
                      }
                    />
                  ))}
                </ol>
              </UsageSection>
            )}
          </>
        )}

        <UsageSection title={t('usage.timelineHeading')}>
          <SessionTimeline
            graph={graph}
            loops={loops.filter(({ agentId }) => agentId === rootAgentId)}
            focusedEventId={focusedEventId}
            onSelect={onSelect}
          />
        </UsageSection>
      </div>
    </aside>
  );
}
