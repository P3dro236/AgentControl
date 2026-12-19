import {
  type KeyboardEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';
import { CloseIcon } from '../../shared/components/Icons';
import type { SessionGraphModel } from '../../shared/ipc/contracts';
import type { GraphSelection } from './SessionGraphCanvas';

interface GraphInspectorPanelProps {
  readonly graph: SessionGraphModel;
  readonly selection: GraphSelection;
  readonly escapeDisabled?: boolean;
  readonly onClose: () => void;
  readonly onOpenFileDiff: (relativePath: string) => void;
}

type InspectorTab = 'messages' | 'tools' | 'files' | 'history';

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

function fidelityLabel(fidelity: string): string {
  switch (fidelity) {
    case 'native':
      return 'nativo';
    case 'derived':
      return 'derivado';
    case 'inferred':
      return 'inferido';
    default:
      return fidelity;
  }
}

function invocationStatusLabel(status: string): string {
  switch (status) {
    case 'running':
      return 'em execução';
    case 'completed':
      return 'concluída';
    case 'failed':
      return 'falhou';
    case 'unknown':
      return 'desconhecido';
    default:
      return status;
  }
}

export function GraphInspectorPanel({
  graph,
  selection,
  escapeDisabled = false,
  onClose,
  onOpenFileDiff,
}: GraphInspectorPanelProps) {
  const [tab, setTab] = useState<InspectorTab>(() =>
    selection.kind === 'tool' ? 'tools' : 'messages',
  );
  const [expandedCommands, setExpandedCommands] = useState<ReadonlySet<string>>(
    () => new Set(),
  );

  const tabRefs = useRef<
    Partial<Record<InspectorTab, HTMLButtonElement | null>>
  >({});
  const previousFocusRef = useRef<Element | null>(null);

  useEffect(() => {
    previousFocusRef.current = document.activeElement;
  }, []);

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

  const toggleCommand = (id: string) => {
    setExpandedCommands((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const actorLabel = (id: string) =>
    graph.actors.find((a) => a.id === id)?.label ?? id;

  if (selection.kind === 'edge') {
    const edgeMessages = graph.messages.filter((msg) =>
      selection.messageId
        ? msg.id === selection.messageId
        : msg.fromNodeId === selection.fromNodeId &&
          msg.toNodeId === selection.toNodeId,
    );
    return (
      <aside
        className="inspector-panel"
        aria-label="Inspetor de conexão direcional"
      >
        <div className="inspector-header">
          <div className="inspector-header-text">
            <h2 className="panel-heading">Conexão direcional</h2>
            <p className="inspector-title">
              {actorLabel(selection.fromNodeId)} →{' '}
              {actorLabel(selection.toNodeId)}
            </p>
          </div>
          <button
            type="button"
            className="rail-action-btn inspector-close-btn"
            aria-label="Fechar inspetor"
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
                    {msg.kind === 'delegation' ? 'delegação' : msg.direction}
                  </span>
                  <span className="rail-item-sub tabular">
                    {formatTime(msg.occurredAt)}
                  </span>
                </div>
                {msg.content || msg.summary ? (
                  <pre className="ag-code tabular">
                    {msg.content ?? msg.summary}
                  </pre>
                ) : (
                  <p className="diagnostics-message">
                    Conteúdo indisponível ({msg.visibility}).
                  </p>
                )}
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

  const actorMessages = graph.messages.filter(
    (m) => m.fromNodeId === actor.id || m.toNodeId === actor.id,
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
  const actorTimeline = graph.timeline.filter((t) => t.actorId === actor.id);

  const tabs: readonly (readonly [InspectorTab, string])[] = [
    ['messages', `Mensagens (${actorMessages.length})`],
    [
      'tools',
      `Ferramentas (${focusedTool ? focusedTool.invocationCount : actor.toolInvocationCount})`,
    ],
    ['files', `Arquivos (${actorFiles.length})`],
    ['history', `Histórico (${actorTimeline.length})`],
  ];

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

  return (
    <aside
      className="inspector-panel"
      aria-label={`Inspetor de ${actor.label}`}
    >
      <div className="inspector-header">
        <div className="inspector-header-text">
          <h2 className="panel-heading">
            {actor.kind === 'subagent'
              ? 'Subagente'
              : actor.kind === 'user'
                ? 'Usuário'
                : 'Agente'}
            {actor.phase ? ` · ${actor.phase}` : ''}
          </h2>
          <p className="inspector-title">{actor.label}</p>
          {actor.sublabel && (
            <p className="rail-item-sub tabular">{actor.sublabel}</p>
          )}
        </div>
        <button
          type="button"
          className="rail-action-btn inspector-close-btn"
          aria-label="Fechar inspetor"
          onClick={handleClose}
        >
          <CloseIcon size={13} />
        </button>
      </div>

      <div
        className="inspector-tabs"
        role="tablist"
        aria-label="Seções do inspetor"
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
            tabIndex={tab === id ? 0 : -1}
            aria-selected={tab === id}
            aria-controls={`inspector-tabpanel-${id}`}
            className={
              tab === id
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

      <div
        className="inspector-body"
        role="tabpanel"
        id={`inspector-tabpanel-${tab}`}
        aria-labelledby={`inspector-tab-${tab}`}
      >
        {tab === 'messages' &&
          (actorMessages.length === 0 ? (
            <p className="diagnostics-message">
              Nenhuma mensagem registrada para este ator.
            </p>
          ) : (
            <ul className="inspector-list">
              {actorMessages.map((msg) => {
                const outbound = msg.fromNodeId === actor.id;
                return (
                  <li key={msg.id} className="inspector-card">
                    <div className="inspector-card-top">
                      <span className="module-badge">
                        {outbound
                          ? `Enviada → ${actorLabel(msg.toNodeId)}`
                          : `Recebida ← ${actorLabel(msg.fromNodeId)}`}
                      </span>
                      <span className="rail-item-sub tabular">
                        {formatTime(msg.occurredAt)}
                      </span>
                    </div>
                    {msg.content || msg.summary ? (
                      <pre className="ag-code tabular">
                        {msg.content ?? msg.summary}
                      </pre>
                    ) : (
                      <p className="diagnostics-message">
                        Conteúdo indisponível (somente metadados).
                      </p>
                    )}
                  </li>
                );
              })}
            </ul>
          ))}

        {tab === 'tools' &&
          (actorTools.length === 0 ? (
            <p className="diagnostics-message">
              Nenhuma ferramenta invocada por este ator.
            </p>
          ) : (
            <ul className="inspector-list">
              {actorTools.flatMap((group) =>
                group.invocations.map((inv) => {
                  const expanded = expandedCommands.has(inv.id);
                  return (
                    <li key={inv.id} className="inspector-card">
                      <div className="inspector-card-top">
                        <span className="rail-item-title tabular">
                          {inv.toolName}
                        </span>
                        <span
                          className={
                            inv.status === 'failed'
                              ? 'inspector-status-badge inspector-status-badge--error tabular'
                              : 'module-badge tabular'
                          }
                        >
                          {invocationStatusLabel(inv.status)}
                          {inv.exitCode !== undefined
                            ? ` · exit ${inv.exitCode}`
                            : ''}
                        </span>
                      </div>
                      <p className="rail-item-sub tabular">
                        {formatTime(inv.startedAt)} →{' '}
                        {formatTime(inv.completedAt)}
                      </p>
                      {inv.commandLine && (
                        <div className="command-block">
                          <code className="command-text tabular">
                            {expanded
                              ? inv.commandLine
                              : summarizeCommand(inv.commandLine)}
                          </code>
                          <button
                            type="button"
                            className="rail-link-btn inspector-cmd-toggle"
                            onClick={() => toggleCommand(inv.id)}
                          >
                            {expanded ? 'Resumir comando' : 'Expandir comando'}
                          </button>
                        </div>
                      )}
                      {inv.inputSummary && !inv.commandLine && (
                        <details className="preview-details">
                          <summary>Ver entrada</summary>
                          <pre className="ag-code tabular">
                            {inv.inputSummary}
                          </pre>
                        </details>
                      )}
                      {inv.outputSummary && (
                        <details className="preview-details">
                          <summary>Ver saída</summary>
                          <pre className="ag-code tabular">
                            {inv.outputSummary}
                          </pre>
                        </details>
                      )}
                    </li>
                  );
                }),
              )}
            </ul>
          ))}

        {tab === 'files' && (
          <div className="inspector-files">
            {actorFiles.length === 0 ? (
              <p className="diagnostics-message">
                Nenhum arquivo atribuído a este ator.
              </p>
            ) : (
              <ul className="inspector-list">
                {actorFiles.map((file) => (
                  <li key={file.id} className="inspector-card">
                    <div className="inspector-card-top">
                      <span className="rail-item-title tabular">
                        {file.relativePath}
                      </span>
                      <span className="source-badge source-badge--harness tabular">
                        harness
                      </span>
                    </div>
                    <div className="inspector-card-top">
                      <span className="rail-item-sub tabular">
                        {file.change} · {formatTime(file.occurredAt)}
                      </span>
                      {!file.isExternalPath ? (
                        <button
                          type="button"
                          className="rail-link-btn inspector-cmd-toggle"
                          onClick={() => onOpenFileDiff(file.relativePath)}
                        >
                          Ver diff
                        </button>
                      ) : (
                        <span className="rail-item-sub">fora do projeto</span>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}

            {unattributedFsFiles.length > 0 && (
              <p className="diagnostics-message" role="note">
                {unattributedFsFiles.length} evento(s) do filesystem disponíveis
                na aba Arquivos e Diffs.
              </p>
            )}
          </div>
        )}

        {tab === 'history' &&
          (actorTimeline.length === 0 ? (
            <p className="diagnostics-message">
              Sem eventos no histórico deste ator.
            </p>
          ) : (
            <ul className="inspector-list">
              {actorTimeline.map((item) => (
                <li key={item.eventId} className="inspector-card">
                  <div className="inspector-card-top">
                    <span className="rail-item-sub tabular">
                      {formatTime(item.occurredAt)}
                    </span>
                    <span
                      className={
                        item.fidelity === 'inferred'
                          ? 'fidelity-badge fidelity-badge--inferred tabular'
                          : 'fidelity-badge tabular'
                      }
                    >
                      {fidelityLabel(item.fidelity)}
                    </span>
                  </div>
                  <p className="inspector-summary">{item.summary}</p>
                </li>
              ))}
            </ul>
          ))}
      </div>
    </aside>
  );
}
