import { useEffect, useRef, useState } from 'react';
import { buildNpxSkillsAddCommand } from '../../core/domain/skills';
import { TerminalIcon } from '../../shared/components/Icons';
import type {
  ProjectRecord,
  SkillScope,
  SkillsTerminalSessionSnapshot,
} from '../../shared/ipc/contracts';

interface SkillsTerminalPanelProps {
  readonly scope: SkillScope;
  readonly project: ProjectRecord | null;
  readonly onClose: () => void;
  readonly onCommandFinished: () => void;
}

const IDLE_SNAPSHOT: SkillsTerminalSessionSnapshot = {
  sessionId: null,
  status: 'idle',
  command: '',
  cwd: '',
  chunks: [],
  truncated: false,
};

const STATUS_LABELS: Readonly<
  Record<SkillsTerminalSessionSnapshot['status'], string>
> = {
  idle: 'Pronto',
  running: 'Executando',
  completed: 'Concluído',
  failed: 'Falhou',
  canceled: 'Cancelado',
};

function isTerminalState(status: SkillsTerminalSessionSnapshot['status']) {
  return status === 'completed' || status === 'failed' || status === 'canceled';
}

function getLastSeq(snapshot: SkillsTerminalSessionSnapshot): number {
  return snapshot.chunks[snapshot.chunks.length - 1]?.seq ?? 0;
}

function mergeMonotonicSnapshot(
  prev: SkillsTerminalSessionSnapshot,
  next: SkillsTerminalSessionSnapshot,
): SkillsTerminalSessionSnapshot {
  if (next.sessionId === null) {
    return prev.sessionId === null ? next : prev;
  }
  if (prev.sessionId !== next.sessionId) {
    return next;
  }
  if (isTerminalState(prev.status) && !isTerminalState(next.status)) {
    return prev;
  }
  if (getLastSeq(next) < getLastSeq(prev) && !isTerminalState(next.status)) {
    return prev;
  }
  return next;
}

export function SkillsTerminalPanel({
  scope,
  project,
  onClose,
  onCommandFinished,
}: SkillsTerminalPanelProps) {
  const [snapshot, setSnapshot] =
    useState<SkillsTerminalSessionSnapshot>(IDLE_SNAPSHOT);
  const [sourceInput, setSourceInput] = useState('');
  const [commandInput, setCommandInput] = useState('');
  const [stdinInput, setStdinInput] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const outputRef = useRef<HTMLPreElement | null>(null);
  const lastFinishedSessionRef = useRef<string | null>(null);
  const onCommandFinishedRef = useRef(onCommandFinished);
  onCommandFinishedRef.current = onCommandFinished;

  useEffect(() => {
    const bridge = window.agentControl;
    if (!bridge) {
      return undefined;
    }
    let active = true;
    bridge
      .getSkillsTerminalState()
      .then((res) => {
        if (active && res.ok) {
          setSnapshot((prev) => {
            if (
              prev.sessionId !== null &&
              prev.sessionId !== res.data.sessionId
            ) {
              return prev;
            }
            return mergeMonotonicSnapshot(prev, res.data);
          });
          if (
            res.data.sessionId &&
            res.data.status !== 'running' &&
            res.data.status !== 'idle'
          ) {
            lastFinishedSessionRef.current = res.data.sessionId;
          }
        }
      })
      .catch(() => {
        // Mantém snapshot inicial em caso de falha transitória.
      });

    const unsubscribe = bridge.onSkillsTerminalEvent((event) => {
      if (!active) {
        return;
      }
      const next = event.snapshot;
      setSnapshot((prev) => mergeMonotonicSnapshot(prev, next));
      if (
        next.sessionId &&
        next.status !== 'running' &&
        next.status !== 'idle' &&
        lastFinishedSessionRef.current !== next.sessionId
      ) {
        lastFinishedSessionRef.current = next.sessionId;
        onCommandFinishedRef.current();
      }
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  const lastSeq = getLastSeq(snapshot);
  // biome-ignore lint/correctness/useExhaustiveDependencies: scrolla para o fim quando chegam novos chunks (mesmo após 400).
  useEffect(() => {
    if (outputRef.current) {
      outputRef.current.scrollTop = outputRef.current.scrollHeight;
    }
  }, [lastSeq]);

  const generatedNpxCommand = buildNpxSkillsAddCommand(sourceInput);
  const isRunning = snapshot.status === 'running';
  const effectiveCommand = commandInput.trim();

  const handleRunCommand = async (rawCommand: string) => {
    const bridge = window.agentControl;
    if (!bridge) {
      return;
    }
    const trimmed = rawCommand.trim();
    if (!trimmed) {
      return;
    }
    setSubmitting(true);
    setErrorMessage(null);
    try {
      const res = await bridge.runSkillsTerminal(
        scope === 'global'
          ? { scope: 'global', command: trimmed, confirmed: true }
          : {
              scope: 'project',
              projectId: project?.id,
              command: trimmed,
              confirmed: true,
            },
      );
      if (!res.ok) {
        setErrorMessage(res.error.message);
        return;
      }
      setSnapshot((prev) => mergeMonotonicSnapshot(prev, res.data));
    } catch {
      setErrorMessage('Erro inesperado ao iniciar comando no terminal.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSendStdin = async () => {
    const bridge = window.agentControl;
    if (!bridge || !snapshot.sessionId || !isRunning) {
      return;
    }
    setErrorMessage(null);
    try {
      const res = await bridge.writeSkillsTerminalStdin({
        sessionId: snapshot.sessionId,
        data: stdinInput,
      });
      if (!res.ok) {
        setErrorMessage(res.error.message);
        return;
      }
      setStdinInput('');
    } catch {
      setErrorMessage('Erro ao enviar entrada para o processo.');
    }
  };

  const handleCancel = async () => {
    const bridge = window.agentControl;
    if (!bridge || !snapshot.sessionId || !isRunning) {
      return;
    }
    try {
      const res = await bridge.cancelSkillsTerminal({
        sessionId: snapshot.sessionId,
      });
      if (res.ok) {
        setSnapshot((prev) => mergeMonotonicSnapshot(prev, res.data));
      }
    } catch {
      setErrorMessage('Erro ao cancelar comando.');
    }
  };

  return (
    <section
      className="skills-terminal"
      aria-label="Terminal real de gerenciamento de skills"
    >
      <div className="skills-terminal-header">
        <div className="memory-editor-meta">
          <TerminalIcon size={14} />
          <h3 className="panel-heading diff-header-title">
            Terminal de Skills
          </h3>
          <span
            className={
              isRunning
                ? 'module-badge module-badge--active tabular'
                : 'module-badge tabular'
            }
          >
            {STATUS_LABELS[snapshot.status]}
          </span>
          <span className="memory-field-caption tabular">
            Escopo:{' '}
            {scope === 'global' ? 'Global' : (project?.name ?? 'Projeto')}
          </span>
        </div>
        <button type="button" className="rail-action-btn" onClick={onClose}>
          Ocultar
        </button>
      </div>

      <p className="skills-terminal-notice">
        Execução local com privilégios do seu usuário, sem sandbox própria. A
        instalação de skills externas não é auditada automaticamente e é de sua
        responsabilidade.
      </p>

      <div className="skills-terminal-controls">
        <form
          className="skills-terminal-row"
          onSubmit={(e) => {
            e.preventDefault();
            if (generatedNpxCommand) {
              setCommandInput(generatedNpxCommand);
            }
          }}
        >
          <input
            type="text"
            className="memory-new-file-input tabular"
            aria-label="Repositório ou pacote para npx skills add"
            placeholder="npx skills add · ex.: vercel-labs/agent-skills"
            value={sourceInput}
            disabled={isRunning || submitting}
            onChange={(e) => {
              const next = e.target.value;
              setSourceInput(next);
              const cmd = buildNpxSkillsAddCommand(next);
              if (cmd) {
                setCommandInput(cmd);
              }
            }}
          />
          <button
            type="submit"
            className="rail-action-btn"
            disabled={!generatedNpxCommand || isRunning || submitting}
          >
            Preparar comando
          </button>
        </form>

        <form
          className="skills-terminal-row"
          onSubmit={(e) => {
            e.preventDefault();
            void handleRunCommand(effectiveCommand);
          }}
        >
          <input
            type="text"
            className="memory-new-file-input tabular"
            aria-label="Comando completo do terminal de skills"
            placeholder="Comando completo a executar localmente..."
            value={commandInput}
            disabled={isRunning || submitting}
            onChange={(e) => setCommandInput(e.target.value)}
          />
          {isRunning ? (
            <button
              type="button"
              className="rail-action-btn rail-action-btn--primary"
              onClick={() => void handleCancel()}
            >
              Cancelar
            </button>
          ) : (
            <button
              type="submit"
              className="rail-action-btn rail-action-btn--primary"
              disabled={effectiveCommand.length === 0 || submitting}
            >
              Executar localmente
            </button>
          )}
        </form>

        {isRunning && (
          <form
            className="skills-terminal-row"
            onSubmit={(e) => {
              e.preventDefault();
              void handleSendStdin();
            }}
          >
            <input
              type="text"
              className="memory-new-file-input tabular"
              aria-label="Enviar entrada para o processo ativo"
              placeholder="Responder prompt interativo (ex.: y)..."
              value={stdinInput}
              onChange={(e) => setStdinInput(e.target.value)}
            />
            <button type="submit" className="rail-action-btn">
              Enviar entrada
            </button>
          </form>
        )}

        {errorMessage && (
          <p className="rail-error" role="alert">
            {errorMessage}
          </p>
        )}
      </div>

      {snapshot.cwd && (
        <div className="skills-terminal-cwd tabular" title={snapshot.cwd}>
          cwd: {snapshot.cwd}
          {snapshot.truncated ? ' · saída truncada (buffer 256 KB)' : ''}
        </div>
      )}

      <pre
        ref={outputRef}
        role="log"
        className="skills-terminal-output tabular"
        aria-label="Saída do terminal de skills"
      >
        {snapshot.chunks.length === 0
          ? 'Nenhum comando executado nesta sessão.'
          : snapshot.chunks.map((chunk) => (
              <span
                key={chunk.seq}
                className={
                  chunk.stream === 'stderr'
                    ? 'skills-term-stderr'
                    : chunk.stream === 'system'
                      ? 'skills-term-system'
                      : undefined
                }
              >
                {chunk.text}
              </span>
            ))}
      </pre>
    </section>
  );
}
