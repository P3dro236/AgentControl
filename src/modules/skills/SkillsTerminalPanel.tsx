import { useEffect, useRef, useState } from 'react';
import { buildNpxSkillsAddCommand } from '../../core/domain/skills';
import { TerminalIcon } from '../../shared/components/Icons';
import { useI18n } from '../../shared/i18n';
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

const STATUS_LABEL_KEYS: Readonly<
  Record<
    SkillsTerminalSessionSnapshot['status'],
    | 'terminal.status.idle'
    | 'terminal.status.running'
    | 'terminal.status.completed'
    | 'terminal.status.failed'
    | 'terminal.status.cancelled'
  >
> = {
  idle: 'terminal.status.idle',
  running: 'terminal.status.running',
  completed: 'terminal.status.completed',
  failed: 'terminal.status.failed',
  canceled: 'terminal.status.cancelled',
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
  const { t } = useI18n();
  const [snapshot, setSnapshot] =
    useState<SkillsTerminalSessionSnapshot>(IDLE_SNAPSHOT);
  const [sourceInput, setSourceInput] = useState('');
  const [commandInput, setCommandInput] = useState('');
  const [stdinInput, setStdinInput] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const outputRef = useRef<HTMLPreElement | null>(null);
  const mountedRef = useRef(true);
  const lastFinishedSessionRef = useRef<string | null>(null);
  const onCommandFinishedRef = useRef(onCommandFinished);
  onCommandFinishedRef.current = onCommandFinished;

  useEffect(() => {
    mountedRef.current = true;
    const bridge = window.agentControl;
    if (!bridge) {
      return () => {
        mountedRef.current = false;
      };
    }
    let active = true;
    bridge
      .getSkillsTerminalState()
      .then((res) => {
        if (active && mountedRef.current && res.ok) {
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
      if (!active || !mountedRef.current) {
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
      mountedRef.current = false;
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
        if (mountedRef.current) {
          setErrorMessage(res.error.message);
        }
        return;
      }
      if (mountedRef.current) {
        setSnapshot((prev) => mergeMonotonicSnapshot(prev, res.data));
      }
    } catch {
      if (mountedRef.current) {
        setErrorMessage(t('terminal.errorStart'));
      }
    } finally {
      if (mountedRef.current) {
        setSubmitting(false);
      }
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
        if (mountedRef.current) {
          setErrorMessage(res.error.message);
        }
        return;
      }
      if (mountedRef.current) {
        setStdinInput('');
      }
    } catch {
      if (mountedRef.current) {
        setErrorMessage(t('terminal.errorStdin'));
      }
    }
  };

  const handleCancel = async () => {
    const bridge = window.agentControl;
    if (!bridge || !snapshot.sessionId || !isRunning) {
      return;
    }
    setErrorMessage(null);
    try {
      const res = await bridge.cancelSkillsTerminal({
        sessionId: snapshot.sessionId,
      });
      if (!res.ok) {
        if (mountedRef.current) {
          setErrorMessage(res.error.message);
        }
        return;
      }
      if (mountedRef.current) {
        setSnapshot((prev) => mergeMonotonicSnapshot(prev, res.data));
      }
    } catch {
      if (mountedRef.current) {
        setErrorMessage(t('terminal.errorCancel'));
      }
    }
  };

  return (
    <section className="skills-terminal" aria-label={t('terminal.ariaLabel')}>
      <div className="skills-terminal-header">
        <div className="memory-editor-meta">
          <TerminalIcon size={14} />
          <h3 className="panel-heading diff-header-title">
            {t('terminal.heading')}
          </h3>
          <span
            className={
              isRunning
                ? 'module-badge module-badge--active tabular'
                : 'module-badge tabular'
            }
          >
            {t(STATUS_LABEL_KEYS[snapshot.status])}
          </span>
          <span className="memory-field-caption tabular">
            {t('terminal.noSandbox', {
              target:
                scope === 'global'
                  ? t('common.global')
                  : (project?.name ?? t('common.project')),
            })}
          </span>
        </div>
        <button type="button" className="rail-action-btn" onClick={onClose}>
          {t('terminal.hide')}
        </button>
      </div>

      <div className="skills-terminal-controls">
        <div className="skills-terminal-row">
          <input
            type="text"
            className="memory-new-file-input tabular"
            aria-label={t('terminal.npxAria')}
            placeholder={t('terminal.npxPlaceholder')}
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
        </div>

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
            aria-label={t('terminal.cmdAria')}
            placeholder={t('terminal.cmdPlaceholder')}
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
              {t('common.cancel')}
            </button>
          ) : (
            <button
              type="submit"
              className="rail-action-btn rail-action-btn--primary"
              disabled={effectiveCommand.length === 0 || submitting}
            >
              {t('terminal.runLocally')}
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
              aria-label={t('terminal.stdinAria')}
              placeholder={t('terminal.stdinPlaceholder')}
              value={stdinInput}
              onChange={(e) => setStdinInput(e.target.value)}
            />
            <button type="submit" className="rail-action-btn">
              {t('terminal.sendInput')}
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
          {snapshot.truncated ? t('terminal.cwdTruncated') : ''}
        </div>
      )}

      <pre
        ref={outputRef}
        role="log"
        className="skills-terminal-output tabular"
        aria-label={t('terminal.logAria')}
      >
        {snapshot.chunks.length === 0
          ? t('terminal.logReady')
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
