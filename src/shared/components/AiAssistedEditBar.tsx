import { useEffect, useMemo, useRef, useState } from 'react';
import {
  buildMarkdownEditPrompt,
  createAiRequestId,
  getAiProviderSpec,
} from '../../core/domain/ai';
import { computeUnifiedTextDiff } from '../../core/domain/project-files';
import { useI18n } from '../i18n';
import type { AiConfigSnapshot, AiMarkdownEditTarget } from '../ipc/contracts';
import { AiScopeDisclosureCard } from './AiScopeDisclosureCard';
import { SparklesIcon } from './Icons';
import { MarkdownRenderer } from './MarkdownRenderer';

interface AiAssistedEditBarProps {
  readonly targetKind: AiMarkdownEditTarget;
  readonly documentPath: string;
  readonly currentMarkdown: string;
  readonly projectName?: string | null;
  readonly onApply: (updatedMarkdown: string) => void;
  readonly onClose: () => void;
}

type EditPhase = 'input' | 'review-scope' | 'review-diff';

export function AiAssistedEditBar({
  targetKind,
  documentPath,
  currentMarkdown,
  projectName,
  onApply,
  onClose,
}: AiAssistedEditBarProps) {
  const { locale, t } = useI18n();
  const [configSnapshot, setConfigSnapshot] = useState<AiConfigSnapshot | null>(
    null,
  );
  const [instruction, setInstruction] = useState('');
  const [phase, setPhase] = useState<EditPhase>('input');
  const [sending, setSending] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [proposal, setProposal] = useState<{
    readonly updatedMarkdown: string;
    readonly summary: string;
  } | null>(null);
  const [previewMode, setPreviewMode] = useState<'diff' | 'visual' | 'raw'>(
    'diff',
  );
  const activeRequestIdRef = useRef<string | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    const bridge = window.agentControl;
    if (bridge) {
      void bridge
        .getAiConfig()
        .then((res) => {
          if (mountedRef.current && res.ok) {
            setConfigSnapshot(res.data);
          }
        })
        .catch(() => undefined);
    }
    return () => {
      mountedRef.current = false;
      const reqId = activeRequestIdRef.current;
      if (reqId && window.agentControl) {
        void window.agentControl.cancelAiRequest({ requestId: reqId });
      }
    };
  }, []);

  const promptPackage = useMemo(() => {
    if (instruction.trim().length === 0) {
      return null;
    }
    return buildMarkdownEditPrompt({
      targetKind,
      documentPath,
      currentMarkdown,
      instruction,
      projectName,
      locale,
    });
  }, [
    targetKind,
    documentPath,
    currentMarkdown,
    instruction,
    projectName,
    locale,
  ]);

  const diffResult = useMemo(() => {
    if (!proposal) {
      return null;
    }
    return computeUnifiedTextDiff(currentMarkdown, proposal.updatedMarkdown);
  }, [currentMarkdown, proposal]);

  const provider = configSnapshot
    ? getAiProviderSpec(configSnapshot.config.providerId)
    : getAiProviderSpec('google-gemini');
  const model = configSnapshot?.config.model ?? provider.defaultModel;
  const credentialKey = configSnapshot?.config.credentialKey ?? null;

  const handleOpenScope = async () => {
    if (instruction.trim().length === 0) {
      return;
    }
    setErrorMessage(null);
    const bridge = window.agentControl;
    if (bridge) {
      try {
        const res = await bridge.getAiConfig();
        if (mountedRef.current && res.ok) {
          setConfigSnapshot(res.data);
        }
      } catch {
        // Mantém configuração carregada anteriormente.
      }
    }
    if (mountedRef.current) {
      setPhase('review-scope');
    }
  };

  const handleConfirmSend = async () => {
    const bridge = window.agentControl;
    if (!bridge || !promptPackage) {
      return;
    }
    const requestId = createAiRequestId('edit');
    activeRequestIdRef.current = requestId;
    setSending(true);
    setErrorMessage(null);

    try {
      const res = await bridge.editMarkdownWithAi({
        requestId,
        targetKind,
        documentPath,
        currentMarkdown,
        instruction: instruction.trim(),
        projectName,
        expectedConfig: {
          providerId: provider.id,
          model,
          credentialKey,
        },
        confirmed: true,
      });
      if (!mountedRef.current || activeRequestIdRef.current !== requestId) {
        return;
      }
      if (!res.ok) {
        setErrorMessage(res.error.message);
        if (res.error.code === 'AI_CONFIG_CHANGED') {
          void bridge.getAiConfig().then((cfg) => {
            if (mountedRef.current && cfg.ok) {
              setConfigSnapshot(cfg.data);
            }
          });
        } else if (res.error.code === 'AI_CANCELED') {
          setPhase('input');
        }
        return;
      }
      setProposal({
        updatedMarkdown: res.data.updatedMarkdown,
        summary: res.data.summary,
      });
      setPreviewMode('diff');
      setPhase('review-diff');
    } catch {
      if (mountedRef.current && activeRequestIdRef.current === requestId) {
        setErrorMessage(t('aiEdit.error'));
      }
    } finally {
      if (activeRequestIdRef.current === requestId) {
        activeRequestIdRef.current = null;
        if (mountedRef.current) {
          setSending(false);
        }
      }
    }
  };

  const handleCancelScope = () => {
    const reqId = activeRequestIdRef.current;
    activeRequestIdRef.current = null;
    setSending(false);
    if (reqId && window.agentControl) {
      void window.agentControl.cancelAiRequest({ requestId: reqId });
    }
    setPhase('input');
  };

  return (
    <section className="ai-edit-panel" aria-label={t('aiEdit.ariaLabel')}>
      <div className="ai-edit-header">
        <div className="rail-section-header">
          <SparklesIcon size={14} />
          <strong className="panel-heading">{t('aiEdit.heading')}</strong>
        </div>
        <button
          type="button"
          className="rail-action-btn"
          onClick={onClose}
          disabled={sending}
        >
          {t('common.close')}
        </button>
      </div>

      {phase === 'input' && (
        <form
          className="ai-edit-form"
          onSubmit={(e) => {
            e.preventDefault();
            void handleOpenScope();
          }}
        >
          <p className="memory-field-caption">{t('aiEdit.label')}</p>
          <textarea
            className="memory-new-file-input ai-textarea"
            aria-label={t('aiEdit.inputAria')}
            placeholder={t('aiEdit.placeholder')}
            rows={2}
            value={instruction}
            onChange={(e) => setInstruction(e.target.value)}
          />
          <div className="ai-scope-actions">
            <button
              type="submit"
              className="rail-action-btn rail-action-btn--primary"
              disabled={instruction.trim().length === 0}
            >
              {t('aiEdit.reviewBtn')}
            </button>
          </div>
        </form>
      )}

      {phase === 'review-scope' && promptPackage && (
        <AiScopeDisclosureCard
          title={t('aiEdit.scopeTitle')}
          provider={provider}
          model={model}
          credentialKey={credentialKey}
          scopeItems={promptPackage.scopeItems}
          totalBytes={promptPackage.totalBytes}
          systemInstruction={promptPackage.systemInstruction}
          userInput={promptPackage.userInput}
          sending={sending}
          onConfirm={() => void handleConfirmSend()}
          onCancel={handleCancelScope}
        />
      )}

      {phase === 'review-diff' && proposal && (
        <div className="ai-diff-review">
          <div className="ai-scope-header">
            <span className="memory-feedback">{proposal.summary}</span>
            <fieldset
              className="memory-segmented memory-segmented--3"
              aria-label={t('aiEdit.modeAria')}
            >
              <button
                type="button"
                aria-pressed={previewMode === 'diff'}
                className={
                  previewMode === 'diff'
                    ? 'memory-seg-btn memory-seg-btn--active'
                    : 'memory-seg-btn'
                }
                onClick={() => setPreviewMode('diff')}
              >
                Diff
              </button>
              <button
                type="button"
                aria-pressed={previewMode === 'visual'}
                className={
                  previewMode === 'visual'
                    ? 'memory-seg-btn memory-seg-btn--active'
                    : 'memory-seg-btn'
                }
                onClick={() => setPreviewMode('visual')}
              >
                {t('common.visual')}
              </button>
              <button
                type="button"
                aria-pressed={previewMode === 'raw'}
                className={
                  previewMode === 'raw'
                    ? 'memory-seg-btn memory-seg-btn--active'
                    : 'memory-seg-btn'
                }
                onClick={() => setPreviewMode('raw')}
              >
                {t('common.raw')}
              </button>
            </fieldset>
          </div>

          {previewMode === 'diff' && diffResult && (
            <div className="ai-diff-body">
              {diffResult.status === 'unchanged' ? (
                <p className="memory-field-caption">{t('aiEdit.noDiff')}</p>
              ) : diffResult.status === 'too-large' ? (
                <p className="memory-field-caption">
                  {t('aiEdit.diffTooLarge')}
                </p>
              ) : (
                <div className="diff-hunks">
                  {diffResult.hunks.map((hunk) => (
                    <div key={hunk.header} className="diff-hunk">
                      <div className="diff-hunk-header tabular">
                        {hunk.header}
                      </div>
                      <div className="diff-lines">
                        {hunk.lines.map((line) => (
                          <div
                            key={`${hunk.header}:${line.kind}:${line.oldLineNumber ?? '-'}:${line.newLineNumber ?? '-'}`}
                            className={
                              line.kind === 'add'
                                ? 'diff-line diff-line--add tabular'
                                : line.kind === 'remove'
                                  ? 'diff-line diff-line--remove tabular'
                                  : 'diff-line tabular'
                            }
                          >
                            <span className="diff-sign">
                              {line.kind === 'add'
                                ? '+'
                                : line.kind === 'remove'
                                  ? '−'
                                  : ' '}
                            </span>
                            <span className="diff-code">{line.content}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {previewMode === 'visual' && (
            <div className="ai-preview-box">
              <MarkdownRenderer markdown={proposal.updatedMarkdown} />
            </div>
          )}

          {previewMode === 'raw' && (
            <pre className="memory-prompt-pre tabular ai-preview-box">
              {proposal.updatedMarkdown}
            </pre>
          )}

          <div className="ai-scope-actions">
            <button
              type="button"
              className="rail-action-btn rail-action-btn--primary"
              onClick={() => {
                onApply(proposal.updatedMarkdown);
                onClose();
              }}
            >
              {t('aiEdit.applyBtn')}
            </button>
            <button
              type="button"
              className="rail-action-btn"
              onClick={() => {
                setProposal(null);
                setPhase('input');
              }}
            >
              {t('common.discard')}
            </button>
          </div>
        </div>
      )}

      {errorMessage && (
        <p className="rail-error" role="alert">
          {errorMessage}
        </p>
      )}
    </section>
  );
}
