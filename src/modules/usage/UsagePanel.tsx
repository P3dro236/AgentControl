import { type ReactNode, useEffect } from 'react';
import type { LoopSegment } from '../../core/domain/loop-detection';
import { parseTurnSessionId } from '../../core/domain/session-turns';
import type { UsageTotals } from '../../core/domain/session-usage';
import {
  formatEstimatedCost,
  formatTokenCount,
} from '../../core/domain/usage-format';
import { CloseIcon } from '../../shared/components/Icons';
import { formatInteger, type TranslationKey, useI18n } from '../../shared/i18n';
import type { SessionGraphModel } from '../../shared/ipc/contracts';
import type { GraphSelection } from '../graph/SessionGraphCanvas';
import { SessionTimeline } from './SessionTimeline';
import { maxShareOf, UsageRow } from './UsageRow';

const SHORT_ID_CHARS = 8;

const LOOP_KIND_KEYS: Readonly<Record<LoopSegment['kind'], TranslationKey>> = {
  'repeated-edit': 'usage.loop.repeatedEdit',
  'repeated-failure': 'usage.loop.repeatedFailure',
  cycle: 'usage.loop.cycle',
};

/** O cache relido aparece à parte: ele não é gasto novo. */
const TOKEN_PARTS: readonly (readonly [
  keyof Pick<
    UsageTotals,
    'inputTokens' | 'outputTokens' | 'cacheCreationTokens'
  >,
  TranslationKey,
])[] = [
  ['inputTokens', 'usage.input'],
  ['outputTokens', 'usage.output'],
  ['cacheCreationTokens', 'usage.cacheCreation'],
];

function formatClock(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso : date.toISOString().slice(11, 19);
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
  /** Abre a aba com o consumo de todas as sessões. */
  readonly onOpenOverview?: () => void;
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
  onOpenOverview,
  onClose,
}: UsagePanelProps) {
  const { locale, t } = useI18n();
  const usage = graph.insights?.usage;
  const loops = graph.insights?.loops ?? [];
  const sessionId = graph.session?.id ?? '';
  const turn = parseTurnSessionId(sessionId);
  const rootAgentId = turn?.baseSessionId ?? sessionId;
  const isWholeConversation = !turn && (usage?.turns.length ?? 0) > 1;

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

  return (
    <aside
      className="inspector-panel usage-panel"
      aria-label={t('usage.panelAria')}
    >
      <div className="inspector-header">
        <div className="inspector-header-text">
          <h2 className="inspector-title">{t('usage.heading')}</h2>
          <p className="usage-note">
            {t(isWholeConversation ? 'usage.scopeAll' : 'usage.scopeSession')}
          </p>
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
                count: formatInteger(locale, usage.total.newTokens),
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
            {usage.total.cacheReadTokens > 0 && (
              <p className="usage-note usage-cache">
                <span className="tabular">
                  {t('usage.cacheReadValue', {
                    count: formatTokenCount(
                      usage.total.cacheReadTokens,
                      locale,
                    ),
                  })}
                </span>{' '}
                {t('usage.cacheReadHint', {
                  count: usage.total.responseCount,
                })}
              </p>
            )}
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

        {onOpenOverview && (
          <button
            type="button"
            className="rail-link-btn usage-link"
            onClick={onOpenOverview}
          >
            {t('usage.openOverview')}
          </button>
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
                          {formatTokenCount(loop.usage.newTokens, locale)}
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
                      step.toolCalls.length > 0
                        ? step.toolCalls.join(', ')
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

            {isWholeConversation && (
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
