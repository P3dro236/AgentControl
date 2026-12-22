import {
  type KeyboardEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';
import { cleanOptionalMessageText } from '../../core/domain/message-text';
import { CloseIcon } from '../../shared/components/Icons';
import {
  getActorDisplayLabel,
  getActorKindLabel,
  getActorPhaseLabel,
  getInvocationStatusLabel,
  useI18n,
} from '../../shared/i18n';
import type { SessionGraphModel } from '../../shared/ipc/contracts';
import type { GraphSelection } from './SessionGraphCanvas';

interface GraphInspectorPanelProps {
  readonly graph: SessionGraphModel;
  readonly selection: GraphSelection;
  readonly escapeDisabled?: boolean;
  readonly onClose: () => void;
  readonly onOpenFileDiff: (relativePath: string) => void;
}

type InspectorTab = 'received' | 'sent' | 'tools' | 'files';

const COMMAND_PREVIEW_LEN = 72;

function formatTime(iso: string | undefined): string {
  if (!iso) {
    return '—';
  }
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso : date.toISOString().slice(11, 23);
}

function summarizeCommand(cmd: string): string {
  const singleLine = cmd.replace(/\s+/g, ' ').trim();
  return singleLine.length <= COMMAND_PREVIEW_LEN
    ? singleLine
    : `${singleLine.slice(0, COMMAND_PREVIEW_LEN)}…`;
}

function metaClass(failed: boolean): string {
  return failed
    ? 'inspector-row-meta inspector-row-meta--error tabular'
    : 'inspector-row-meta tabular';
}

function toggleInSet(
  set: ReadonlySet<string>,
  id: string,
): ReadonlySet<string> {
  const next = new Set(set);
  if (next.has(id)) {
    next.delete(id);
  } else {
    next.add(id);
  }
  return next;
}

export function GraphInspectorPanel({
  graph,
  selection,
  escapeDisabled = false,
  onClose,
  onOpenFileDiff,
}: GraphInspectorPanelProps) {
  const { locale, t } = useI18n();
  const [tab, setTab] = useState<InspectorTab>(() => {
    if (selection.kind === 'tool') {
      return 'tools';
    }
    if (selection.kind !== 'actor') {
      return 'received';
    }
    const actorToolNodes = graph.tools.filter(
      (t) => t.agentId === selection.id,
    );
    // Falhas primeiro: é o que o usuário normalmente precisa investigar.
    if (actorToolNodes.some((t) => t.failedCount > 0)) {
      return 'tools';
    }
    // No nó do usuário, o que ele escreveu vem antes das respostas.
    const isUser = graph.actors.some(
      (a) => a.id === selection.id && a.kind === 'user',
    );
    // Recebidas primeiro: é a tarefa que o agente recebeu.
    if (
      !isUser &&
      graph.messages.some(
        (m) => m.toNodeId === selection.id && m.fromNodeId !== selection.id,
      )
    ) {
      return 'received';
    }
    if (graph.messages.some((m) => m.fromNodeId === selection.id)) {
      return 'sent';
    }
    return 'tools';
  });
  const [expandedGroups, setExpandedGroups] = useState<ReadonlySet<string>>(
    () => {
      if (selection.kind === 'tool') {
        return new Set([selection.id]);
      }
      if (selection.kind !== 'actor') {
        return new Set();
      }
      const groups = graph.tools.filter((t) => t.agentId === selection.id);
      return groups.length === 1 && groups[0]
        ? new Set([groups[0].id])
        : new Set();
    },
  );
  const [expandedInvocations, setExpandedInvocations] = useState<
    ReadonlySet<string>
  >(() => new Set());

  const tabRefs = useRef<
    Partial<Record<InspectorTab, HTMLButtonElement | null>>
  >({});
  const previousFocusRef = useRef<Element | null>(null);
  const lastFocusedRef = useRef<HTMLElement | null>(null);
  const activeTabRef = useRef<InspectorTab | null>(null);
  const bodyRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    previousFocusRef.current = document.activeElement;
  }, []);

  // Grafo ao vivo pode remover a aba (ou a linha) focada; devolve o foco ao
  // inspetor só nesse caso, sem roubar foco quando o usuário clicou fora.
  useEffect(() => {
    const last = lastFocusedRef.current;
    if (!last || last.isConnected) {
      return;
    }
    const focused = document.activeElement;
    if (focused && focused !== document.body) {
      return;
    }
    const active = activeTabRef.current;
    const target = (active ? tabRefs.current[active] : null) ?? bodyRef.current;
    target?.focus();
  });

  const handleClose = useCallback(() => {
    const target = previousFocusRef.current;
    onClose();
    queueMicrotask(() => {
      if (
        target?.isConnected &&
        typeof (target as HTMLElement).focus === 'function'
      ) {
        (target as HTMLElement).focus();
      }
    });
  }, [onClose]);

  useEffect(() => {
    if (escapeDisabled) {
      return undefined;
    }
    const handleKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape') {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      handleClose();
    };
    // Capture phase fecha o inspetor sem interferir quando OptionsView está aberto.
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [escapeDisabled, handleClose]);

  const actorLabel = (id: string) =>
    getActorDisplayLabel(
      locale,
      graph.actors.find((a) => a.id === id)?.label ?? id,
    );

  if (selection.kind === 'edge') {
    const edgeMessages = graph.messages.filter(
      (msg) =>
        msg.fromNodeId === selection.fromNodeId &&
        msg.toNodeId === selection.toNodeId,
    );
    return (
      <aside className="inspector-panel" aria-label={t('inspector.edgeAria')}>
        <div className="inspector-header">
          <div className="inspector-header-text">
            <h2 className="panel-heading">{t('inspector.edgeHeading')}</h2>
            <p className="inspector-title">
              {actorLabel(selection.fromNodeId)} →{' '}
              {actorLabel(selection.toNodeId)}
            </p>
          </div>
          <button
            type="button"
            className="rail-action-btn inspector-close-btn"
            aria-label={t('inspector.closeAria')}
            onClick={handleClose}
          >
            <CloseIcon size={13} />
          </button>
        </div>

        <div className="inspector-body">
          <ul className="inspector-list">
            {edgeMessages.map((msg) => (
              <li key={msg.id} className="inspector-card">
                <div className="inspector-card-top">
                  <span className="module-badge tabular">
                    {msg.kind === 'delegation'
                      ? t('inspector.delegation')
                      : msg.direction}
                  </span>
                  <span className="rail-item-sub tabular">
                    {formatTime(msg.occurredAt)}
                  </span>
                </div>
                {(() => {
                  const text =
                    cleanOptionalMessageText(msg.content) ??
                    cleanOptionalMessageText(msg.summary);
                  return text ? (
                    <p className="inspector-message-text">{text}</p>
                  ) : (
                    <p className="diagnostics-message">
                      {t('inspector.unavailableVisibility', {
                        visibility: msg.visibility,
                      })}
                    </p>
                  );
                })()}
              </li>
            ))}
          </ul>
        </div>
      </aside>
    );
  }

  const focusedTool =
    selection.kind === 'tool'
      ? (graph.tools.find((t) => t.id === selection.id) ?? null)
      : null;
  const actorId =
    selection.kind === 'actor' ? selection.id : (focusedTool?.agentId ?? '');
  const actor = graph.actors.find((a) => a.id === actorId) ?? null;

  if (!actor) {
    return null;
  }

  const sentMessages = graph.messages.filter((m) => m.fromNodeId === actor.id);
  const receivedMessages = graph.messages.filter(
    (m) => m.toNodeId === actor.id && m.fromNodeId !== actor.id,
  );
  const actorTools = focusedTool
    ? [focusedTool]
    : graph.tools.filter((t) => t.agentId === actor.id);
  const actorFiles = graph.fileChanges.filter(
    (f) => f.source === 'harness' && f.agentId === actor.id,
  );
  const unattributedFsFiles = graph.fileChanges.filter(
    (f) => f.source === 'filesystem',
  );
  const toolInvocationTotal = focusedTool
    ? focusedTool.invocationCount
    : actor.toolInvocationCount;

  // Abas vazias não são exibidas: menos alvos de clique sem esconder dados.
  // "Recebidas/Enviadas" só é claro do ponto de vista de um agente; no nó do
  // usuário as abas dizem quem escreveu.
  const isUserNode = actor.kind === 'user';
  const receivedTab = [
    'received',
    t(isUserNode ? 'inspector.tab.fromAgent' : 'inspector.tab.received', {
      count: receivedMessages.length,
    }),
    receivedMessages.length,
  ] as const;
  const sentTab = [
    'sent',
    t(isUserNode ? 'inspector.tab.fromUser' : 'inspector.tab.sent', {
      count: sentMessages.length,
    }),
    sentMessages.length,
  ] as const;
  const tabs: readonly (readonly [InspectorTab, string])[] = (
    [
      ...(isUserNode
        ? ([sentTab, receivedTab] as const)
        : ([receivedTab, sentTab] as const)),
      [
        'tools',
        t('inspector.tab.tools', { count: toolInvocationTotal }),
        toolInvocationTotal,
      ],
      [
        'files',
        t('inspector.tab.files', { count: actorFiles.length }),
        actorFiles.length,
      ],
    ] as const
  )
    .filter(([id, , count]) => count > 0 || (id === 'tools' && focusedTool))
    .map(([id, label]) => [id, label] as const);
  const activeTab: InspectorTab | null = tabs.some(([id]) => id === tab)
    ? tab
    : (tabs[0]?.[0] ?? null);
  // Se a aba escolhida sumiu (grafo ao vivo), adota o fallback de vez para a
  // tela não pular de volta sozinha quando a contagem reaparecer.
  if (activeTab !== null && activeTab !== tab) {
    setTab(activeTab);
  }
  activeTabRef.current = activeTab;
  const showTablist = tabs.length > 1;

  const handleTabKeyDown = (
    event: KeyboardEvent<HTMLButtonElement>,
    currentIndex: number,
  ) => {
    let nextIndex: number | null = null;
    if (event.key === 'ArrowRight') {
      nextIndex = (currentIndex + 1) % tabs.length;
    } else if (event.key === 'ArrowLeft') {
      nextIndex = (currentIndex - 1 + tabs.length) % tabs.length;
    } else if (event.key === 'Home') {
      nextIndex = 0;
    } else if (event.key === 'End') {
      nextIndex = tabs.length - 1;
    }
    if (nextIndex === null) {
      return;
    }
    event.preventDefault();
    const nextTab = tabs[nextIndex]?.[0];
    if (nextTab) {
      setTab(nextTab);
      tabRefs.current[nextTab]?.focus();
    }
  };

  const panelProps = showTablist
    ? {
        role: 'tabpanel' as const,
        id: `inspector-tabpanel-${activeTab}`,
        'aria-labelledby': `inspector-tab-${activeTab}`,
      }
    : { role: 'region' as const, 'aria-label': t('inspector.bodyAria') };

  return (
    <aside
      className="inspector-panel"
      aria-label={t('inspector.actorAria', {
        label: getActorDisplayLabel(locale, actor.label),
      })}
      onFocus={(event) => {
        lastFocusedRef.current = event.target as HTMLElement;
      }}
    >
      <div className="inspector-header">
        <div className="inspector-header-text">
          <h2 className="panel-heading">
            {getActorKindLabel(locale, actor.kind)}
            {actor.phase ? ` · ${getActorPhaseLabel(locale, actor.phase)}` : ''}
          </h2>
          <p className="inspector-title">
            {getActorDisplayLabel(locale, actor.label)}
          </p>
          {actor.sublabel && (
            <p className="rail-item-sub tabular">{actor.sublabel}</p>
          )}
        </div>
        <button
          type="button"
          className="rail-action-btn inspector-close-btn"
          aria-label={t('inspector.closeAria')}
          onClick={handleClose}
        >
          <CloseIcon size={13} />
        </button>
      </div>

      {showTablist && (
        <div
          className="inspector-tabs"
          role="tablist"
          aria-label={t('inspector.tabsAria')}
        >
          {tabs.map(([id, label], index) => (
            <button
              key={id}
              ref={(el) => {
                tabRefs.current[id] = el;
              }}
              id={`inspector-tab-${id}`}
              type="button"
              role="tab"
              tabIndex={activeTab === id ? 0 : -1}
              aria-selected={activeTab === id}
              aria-controls={`inspector-tabpanel-${id}`}
              className={
                activeTab === id
                  ? 'inspector-tab inspector-tab--active tabular'
                  : 'inspector-tab tabular'
              }
              onClick={() => setTab(id)}
              onKeyDown={(event) => handleTabKeyDown(event, index)}
            >
              {label}
            </button>
          ))}
        </div>
      )}

      <div
        ref={bodyRef}
        className="inspector-body"
        tabIndex={-1}
        {...panelProps}
      >
        {activeTab === null && (
          <p className="diagnostics-message">{t('inspector.emptyActivity')}</p>
        )}

        {(activeTab === 'received' || activeTab === 'sent') && (
          <ul className="inspector-list">
            {(activeTab === 'sent' ? sentMessages : receivedMessages).map(
              (msg) => {
                const outbound = activeTab === 'sent';
                const text =
                  cleanOptionalMessageText(msg.content) ??
                  cleanOptionalMessageText(msg.summary);
                return (
                  <li key={msg.id} className="inspector-card">
                    <div className="inspector-card-top">
                      <span className="rail-item-sub">
                        <span className="sr-only">
                          {outbound
                            ? t('inspector.toPrefix')
                            : t('inspector.fromPrefix')}
                        </span>
                        <span aria-hidden="true">{outbound ? '→ ' : '← '}</span>
                        {actorLabel(outbound ? msg.toNodeId : msg.fromNodeId)}
                      </span>
                      <span className="rail-item-sub tabular">
                        {formatTime(msg.occurredAt)}
                      </span>
                    </div>
                    {text ? (
                      <p className="inspector-message-text">{text}</p>
                    ) : (
                      <p className="diagnostics-message">
                        {t('inspector.metadataOnly')}
                      </p>
                    )}
                  </li>
                );
              },
            )}
          </ul>
        )}

        {activeTab === 'tools' && (
          <ul className="inspector-list">
            {actorTools.map((group) => {
              const hasInvocations = group.invocations.length > 0;
              const groupExpanded = expandedGroups.has(group.id);
              const groupMeta = `×${group.invocationCount}${
                group.failedCount > 0
                  ? t('inspector.errorsSuffix', { count: group.failedCount })
                  : ''
              }`;
              return (
                <li key={group.id} className="inspector-group">
                  {hasInvocations ? (
                    <button
                      type="button"
                      className="inspector-row-btn"
                      aria-expanded={groupExpanded}
                      onClick={() =>
                        setExpandedGroups((prev) => toggleInSet(prev, group.id))
                      }
                    >
                      <span className="inspector-row-title tabular">
                        {group.toolName}
                      </span>
                      <span className={metaClass(group.failedCount > 0)}>
                        {groupMeta} · {formatTime(group.lastInvokedAt)}
                      </span>
                    </button>
                  ) : (
                    <div className="inspector-row-static">
                      <span className="inspector-row-title tabular">
                        {group.toolName}
                      </span>
                      <span className={metaClass(group.failedCount > 0)}>
                        {getInvocationStatusLabel(locale, group.latestStatus)} ·{' '}
                        {groupMeta} · {formatTime(group.lastInvokedAt)}
                      </span>
                    </div>
                  )}

                  {hasInvocations && groupExpanded && (
                    <ul
                      className="inspector-sublist"
                      aria-label={t('inspector.callsAria', {
                        toolName: group.toolName,
                      })}
                    >
                      {group.invocations.map((inv) => {
                        const expanded = expandedInvocations.has(inv.id);
                        const failed = inv.status === 'failed';
                        const preview = inv.commandLine
                          ? summarizeCommand(inv.commandLine)
                          : `${formatTime(inv.startedAt)} → ${formatTime(inv.completedAt)}`;
                        const statusText = `${getInvocationStatusLabel(locale, inv.status)}${
                          inv.exitCode !== undefined
                            ? ` · exit ${inv.exitCode}`
                            : ''
                        }`;
                        const hasDetails = Boolean(
                          inv.commandLine ||
                            inv.inputSummary ||
                            inv.outputSummary,
                        );
                        const rowContent = (
                          <>
                            <span className="inspector-row-title inspector-row-title--mono tabular">
                              {preview}
                            </span>
                            <span className={metaClass(failed)}>
                              {statusText}
                            </span>
                          </>
                        );
                        return (
                          <li key={inv.id} className="inspector-invocation">
                            {hasDetails ? (
                              <button
                                type="button"
                                className="inspector-row-btn inspector-row-btn--nested"
                                aria-expanded={expanded}
                                onClick={() =>
                                  setExpandedInvocations((prev) =>
                                    toggleInSet(prev, inv.id),
                                  )
                                }
                              >
                                {rowContent}
                              </button>
                            ) : (
                              <div className="inspector-row-static inspector-row-static--nested">
                                {rowContent}
                              </div>
                            )}
                            {expanded && hasDetails && (
                              <div className="inspector-invocation-details">
                                <p className="rail-item-sub tabular">
                                  {formatTime(inv.startedAt)} →{' '}
                                  {formatTime(inv.completedAt)}
                                </p>
                                {inv.commandLine && (
                                  <code className="command-text tabular">
                                    {inv.commandLine}
                                  </code>
                                )}
                                {inv.inputSummary && !inv.commandLine && (
                                  <>
                                    <span className="inspector-detail-label">
                                      {t('inspector.inputLabel')}
                                    </span>
                                    <pre className="ag-code tabular">
                                      {inv.inputSummary}
                                    </pre>
                                  </>
                                )}
                                {inv.outputSummary && (
                                  <>
                                    <span className="inspector-detail-label">
                                      {t('inspector.outputLabel')}
                                    </span>
                                    <pre className="ag-code tabular">
                                      {inv.outputSummary}
                                    </pre>
                                  </>
                                )}
                              </div>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </li>
              );
            })}
          </ul>
        )}

        {activeTab === 'files' && (
          <ul className="inspector-list">
            {actorFiles.map((file) => {
              const meta = `${file.change} · ${formatTime(file.occurredAt)}`;
              return (
                <li key={file.id} className="inspector-group">
                  {file.isExternalPath ? (
                    <div className="inspector-row-static">
                      <span className="inspector-row-title tabular">
                        {file.relativePath}
                      </span>
                      <span className="inspector-row-meta tabular">
                        {t('inspector.outsideProject', { meta })}
                      </span>
                    </div>
                  ) : (
                    <button
                      type="button"
                      className="inspector-row-btn"
                      title={t('inspector.openDiffTitle')}
                      aria-label={t('inspector.openDiffAria', {
                        path: file.relativePath,
                        meta,
                      })}
                      onClick={() => onOpenFileDiff(file.relativePath)}
                    >
                      <span className="inspector-row-title tabular">
                        {file.relativePath}
                      </span>
                      <span className="inspector-row-meta tabular">{meta}</span>
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        )}

        {unattributedFsFiles.length > 0 && (
          <p className="diagnostics-message inspector-note" role="note">
            {t('inspector.fsEventsNote', {
              count: unattributedFsFiles.length,
            })}
          </p>
        )}
      </div>
    </aside>
  );
}
