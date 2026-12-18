import { useState } from 'react';
import type { SessionGraphModel } from '../../shared/ipc/contracts';
import type { GraphSelection } from './SessionGraphCanvas';

interface GraphInspectorPanelProps {
  readonly graph: SessionGraphModel;
  readonly selection: GraphSelection;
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

export function GraphInspectorPanel({
  graph,
  selection,
  onClose,
  onOpenFileDiff,
}: GraphInspectorPanelProps) {
  const [tab, setTab] = useState<InspectorTab>(() =>
    selection.kind === 'tool' ? 'tools' : 'messages',
  );
  const [expandedCommands, setExpandedCommands] = useState<ReadonlySet<string>>(
    () => new Set(),
  );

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
          <div>
            <h2 className="panel-heading">Conexão direcional</h2>
            <p className="inspector-title">
              {actorLabel(selection.fromNodeId)} →{' '}
              {actorLabel(selection.toNodeId)}
            </p>
          </div>
          <button type="button" className="rail-action-btn" onClick={onClose}>
            Fechar
          </button>
        </div>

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

  return (
    <aside
      className="inspector-panel"
      aria-label={`Inspetor de ${actor.label}`}
    >
      <div className="inspector-header">
        <div>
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
        <button type="button" className="rail-action-btn" onClick={onClose}>
          Fechar
        </button>
      </div>

      <div
        className="inspector-tabs"
        role="tablist"
        aria-label="Seções do inspetor"
      >
        {(
          [
            ['messages', `Mensagens (${actorMessages.length})`],
            [
              'tools',
              `Ferramentas (${focusedTool ? focusedTool.invocationCount : actor.toolInvocationCount})`,
            ],
            ['files', `Arquivos (${actorFiles.length})`],
            ['history', `Histórico (${actorTimeline.length})`],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            className={
              tab === id
                ? 'inspector-tab inspector-tab--active tabular'
                : 'inspector-tab tabular'
            }
            onClick={() => setTab(id)}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="inspector-body">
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
                              ? 'late-badge tabular'
                              : 'module-badge tabular'
                          }
                        >
                          {inv.status}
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
                            className="rail-link-btn"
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
                Nenhum arquivo atribuído explicitamente a este ator pelo
                harness.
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
                          className="rail-link-btn"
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
                Há {unattributedFsFiles.length} evento(s) independentes do
                filesystem no projeto (não atribuídos automaticamente a este
                agente). Consulte a aba Arquivos e Diffs.
              </p>
            )}
          </div>
        )}

        {tab === 'history' &&
          (actorTimeline.length === 0 ? (
            <p className="diagnostics-message">
              Sem eventos registrados no histórico deste ator.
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
                      {item.fidelity}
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
