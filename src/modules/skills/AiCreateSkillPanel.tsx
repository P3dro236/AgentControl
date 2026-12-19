import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  buildSkillGenerationPrompt,
  buildSkillQuestionnairePrompt,
  createAiRequestId,
  getAiProviderSpec,
  MAX_AI_DOCUMENT_BYTES,
  utf8ByteLength,
} from '../../core/domain/ai';
import {
  STANDARD_SKILL_CATEGORIES,
  slugifySkillSegment,
} from '../../core/domain/skills';
import { AiScopeDisclosureCard } from '../../shared/components/AiScopeDisclosureCard';
import { SparklesIcon } from '../../shared/components/Icons';
import { MarkdownRenderer } from '../../shared/components/MarkdownRenderer';
import type {
  AiAdaptiveQuestion,
  AiConfigSnapshot,
  AiGeneratedSkillDraft,
  AiQuestionAnswer,
  ProjectRecord,
  SkillDocument,
  SkillScope,
} from '../../shared/ipc/contracts';

const CUSTOM_CATEGORY_VALUE = '__custom__';

interface AiCreateSkillPanelProps {
  readonly defaultScope: SkillScope;
  readonly project: ProjectRecord | null;
  readonly onCreated: (document: SkillDocument, scope: SkillScope) => void;
  readonly onClose: () => void;
}

type WizardStep =
  'describe' | 'scope-questions' | 'questions' | 'scope-generate' | 'review';

export function AiCreateSkillPanel({
  defaultScope,
  project,
  onCreated,
  onClose,
}: AiCreateSkillPanelProps) {
  const [step, setStep] = useState<WizardStep>('describe');
  const [scope, setScope] = useState<SkillScope>(
    project ? defaultScope : 'global',
  );
  const [description, setDescription] = useState('');
  const [configSnapshot, setConfigSnapshot] = useState<AiConfigSnapshot | null>(
    null,
  );
  const [questions, setQuestions] = useState<readonly AiAdaptiveQuestion[]>([]);
  const [answersById, setAnswersById] = useState<Record<string, string>>({});
  const [draft, setDraft] = useState<AiGeneratedSkillDraft | null>(null);

  const [categorySelect, setCategorySelect] = useState('workflow');
  const [customCategory, setCustomCategory] = useState('');
  const [slugInput, setSlugInput] = useState('');
  const [markdownInput, setMarkdownInput] = useState('');
  const [previewMode, setPreviewMode] = useState<'visual' | 'raw'>('visual');

  const [sending, setSending] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const activeRequestIdRef = useRef<string | null>(null);
  const projectIdRef = useRef<string | null>(project?.id ?? null);
  const createdTargetRef = useRef<{
    readonly key: string;
    readonly relativePath: string;
  } | null>(null);
  const mountedRef = useRef(true);

  // Cancela requisições em voo e limpa destino criado quando o projeto muda (mesmo em escopo Global).
  useEffect(() => {
    const nextProjectId = project?.id ?? null;
    if (projectIdRef.current !== nextProjectId) {
      projectIdRef.current = nextProjectId;
      const reqId = activeRequestIdRef.current;
      activeRequestIdRef.current = null;
      if (reqId && window.agentControl) {
        void window.agentControl.cancelAiRequest({ requestId: reqId });
      }
      createdTargetRef.current = null;
      setSending(false);
      setSaving(false);
      setErrorMessage(null);
      if (!nextProjectId) {
        setScope('global');
      }
    }
  }, [project?.id]);

  const refreshConfig = useCallback(async () => {
    const bridge = window.agentControl;
    if (!bridge) {
      return;
    }
    try {
      const res = await bridge.getAiConfig();
      if (mountedRef.current && res.ok) {
        setConfigSnapshot(res.data);
      }
    } catch {
      // Mantém estado anterior.
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    void refreshConfig();
    return () => {
      mountedRef.current = false;
      const reqId = activeRequestIdRef.current;
      if (reqId && window.agentControl) {
        void window.agentControl.cancelAiRequest({ requestId: reqId });
      }
    };
  }, [refreshConfig]);

  const effectiveScope: SkillScope = project ? scope : 'global';
  const provider = configSnapshot
    ? getAiProviderSpec(configSnapshot.config.providerId)
    : getAiProviderSpec('google-gemini');
  const model = configSnapshot?.config.model ?? provider.defaultModel;
  const credentialKey = configSnapshot?.config.credentialKey ?? null;

  const questionsPrompt = useMemo(() => {
    if (description.trim().length === 0) {
      return null;
    }
    return buildSkillQuestionnairePrompt({
      description,
      scope: effectiveScope,
      projectName: project?.name ?? null,
    });
  }, [description, effectiveScope, project?.name]);

  const orderedAnswers: readonly AiQuestionAnswer[] = useMemo(
    () =>
      questions.map((q) => ({
        questionId: q.id,
        prompt: q.prompt,
        answer: (answersById[q.id] ?? '').trim(),
      })),
    [questions, answersById],
  );

  const generationPrompt = useMemo(() => {
    if (description.trim().length === 0) {
      return null;
    }
    return buildSkillGenerationPrompt({
      description,
      scope: effectiveScope,
      answers: orderedAnswers,
      projectName: project?.name ?? null,
    });
  }, [description, effectiveScope, orderedAnswers, project?.name]);

  const questionFieldRefs = useRef<
    Map<string, HTMLInputElement | HTMLSelectElement>
  >(new Map());

  const cancelInFlight = () => {
    const reqId = activeRequestIdRef.current;
    activeRequestIdRef.current = null;
    if (mountedRef.current) {
      setSending(false);
    }
    if (reqId && window.agentControl) {
      void window.agentControl.cancelAiRequest({ requestId: reqId });
    }
  };

  const handleGenerateQuestions = async () => {
    const bridge = window.agentControl;
    if (!bridge || !questionsPrompt) {
      return;
    }
    const requestId = createAiRequestId('skill-q');
    activeRequestIdRef.current = requestId;
    setSending(true);
    setErrorMessage(null);
    try {
      const res = await bridge.generateSkillQuestions({
        requestId,
        description: description.trim(),
        scope: effectiveScope,
        projectName: project?.name ?? null,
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
          void refreshConfig();
        } else if (res.error.code === 'AI_CANCELED') {
          setStep('describe');
        }
        return;
      }
      setQuestions(res.data.questions);
      const initial: Record<string, string> = {};
      for (const q of res.data.questions) {
        initial[q.id] = q.kind === 'choice' ? (q.options?.[0] ?? '') : '';
      }
      setAnswersById(initial);
      setStep('questions');
    } catch {
      if (mountedRef.current && activeRequestIdRef.current === requestId) {
        setErrorMessage('Erro inesperado ao gerar questionário adaptativo.');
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

  const handleGenerateMarkdown = async () => {
    const bridge = window.agentControl;
    if (!bridge || !generationPrompt) {
      return;
    }
    const requestId = createAiRequestId('skill-g');
    activeRequestIdRef.current = requestId;
    setSending(true);
    setErrorMessage(null);
    try {
      const res = await bridge.generateSkillMarkdown({
        requestId,
        description: description.trim(),
        scope: effectiveScope,
        answers: orderedAnswers,
        projectName: project?.name ?? null,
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
          void refreshConfig();
        } else if (res.error.code === 'AI_CANCELED') {
          setStep('questions');
        }
        return;
      }
      const nextDraft = res.data;
      setDraft(nextDraft);
      setSlugInput(nextDraft.slug);
      setMarkdownInput(nextDraft.markdown);
      if (nextDraft.isCustomCategory) {
        setCategorySelect(CUSTOM_CATEGORY_VALUE);
        setCustomCategory(nextDraft.categoryLabel);
      } else {
        setCategorySelect(nextDraft.categoryFolder);
        setCustomCategory('');
      }
      setPreviewMode('visual');
      setStep('review');
    } catch {
      if (mountedRef.current && activeRequestIdRef.current === requestId) {
        setErrorMessage('Erro inesperado ao gerar Markdown da skill.');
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

  const handleSaveSkill = async () => {
    const bridge = window.agentControl;
    if (!bridge || !draft) {
      return;
    }
    const cleanSlug = slugifySkillSegment(slugInput);
    const chosenCategory =
      categorySelect === CUSTOM_CATEGORY_VALUE
        ? customCategory.trim()
        : categorySelect;
    if (!cleanSlug) {
      setErrorMessage('Informe um slug válido para a skill.');
      return;
    }
    if (!chosenCategory) {
      setErrorMessage('Informe uma categoria válida.');
      return;
    }
    if (markdownInput.trim().length === 0) {
      setErrorMessage('O conteúdo Markdown da skill não pode ficar vazio.');
      return;
    }
    if (utf8ByteLength(markdownInput) > MAX_AI_DOCUMENT_BYTES) {
      setErrorMessage(
        'O conteúdo Markdown da skill excede o limite de 512 KB.',
      );
      return;
    }

    setSaving(true);
    setErrorMessage(null);
    const submitProjectId = project?.id ?? null;
    const targetKey = `${effectiveScope}:${submitProjectId ?? ''}:${chosenCategory}:${cleanSlug}`;
    try {
      let relativePath =
        createdTargetRef.current?.key === targetKey
          ? createdTargetRef.current.relativePath
          : null;

      if (!relativePath) {
        const createRes = await bridge.createSkill(
          effectiveScope === 'global'
            ? {
                scope: 'global',
                name: cleanSlug,
                category: chosenCategory,
                description: draft.summary,
              }
            : {
                scope: 'project',
                projectId: submitProjectId ?? undefined,
                name: cleanSlug,
                category: chosenCategory,
                description: draft.summary,
              },
        );
        if (!mountedRef.current || projectIdRef.current !== submitProjectId) {
          return;
        }
        if (!createRes.ok) {
          setErrorMessage(createRes.error.message);
          return;
        }
        relativePath = createRes.data.relativePath;
        createdTargetRef.current = { key: targetKey, relativePath };
      }

      const writeRes = await bridge.writeSkill(
        effectiveScope === 'global'
          ? {
              scope: 'global',
              relativePath,
              content: markdownInput,
            }
          : {
              scope: 'project',
              projectId: submitProjectId ?? undefined,
              relativePath,
              content: markdownInput,
            },
      );
      if (!mountedRef.current || projectIdRef.current !== submitProjectId) {
        return;
      }
      if (!writeRes.ok) {
        setErrorMessage(writeRes.error.message);
        return;
      }

      onCreated(writeRes.data, effectiveScope);
    } catch {
      if (mountedRef.current && projectIdRef.current === submitProjectId) {
        setErrorMessage('Erro inesperado ao gravar a skill gerada.');
      }
    } finally {
      if (mountedRef.current && projectIdRef.current === submitProjectId) {
        setSaving(false);
      }
    }
  };

  return (
    <section
      className="ai-wizard-panel"
      aria-label="Assistente de criação de skill com IA"
    >
      <div className="ai-edit-header">
        <div className="rail-section-header">
          <SparklesIcon size={14} />
          <h3 className="panel-heading">Criar skill com IA</h3>
        </div>
        <button
          type="button"
          className="rail-action-btn"
          disabled={sending || saving}
          onClick={onClose}
        >
          Fechar
        </button>
      </div>

      <ol className="ai-wizard-steps tabular" aria-label="Etapas da criação">
        <li
          aria-current={
            step === 'describe' || step === 'scope-questions'
              ? 'step'
              : undefined
          }
          className={
            step === 'describe' || step === 'scope-questions'
              ? 'ai-step ai-step--active'
              : 'ai-step'
          }
        >
          1. Descrição e escopo
        </li>
        <li
          aria-current={
            step === 'questions' || step === 'scope-generate'
              ? 'step'
              : undefined
          }
          className={
            step === 'questions' || step === 'scope-generate'
              ? 'ai-step ai-step--active'
              : 'ai-step'
          }
        >
          2. Questionário adaptativo
        </li>
        <li
          aria-current={step === 'review' ? 'step' : undefined}
          className={step === 'review' ? 'ai-step ai-step--active' : 'ai-step'}
        >
          3. Revisão e gravação
        </li>
      </ol>

      {step === 'describe' && (
        <form
          className="ai-edit-form"
          onSubmit={(e) => {
            e.preventDefault();
            void refreshConfig().then(() => {
              if (mountedRef.current) {
                setStep('scope-questions');
              }
            });
          }}
        >
          <fieldset
            className="memory-segmented"
            aria-label="Escopo da skill a criar"
          >
            <button
              type="button"
              aria-pressed={effectiveScope === 'project'}
              className={
                effectiveScope === 'project'
                  ? 'memory-seg-btn memory-seg-btn--active'
                  : 'memory-seg-btn'
              }
              disabled={!project}
              onClick={() => setScope('project')}
            >
              Projeto
            </button>
            <button
              type="button"
              aria-pressed={effectiveScope === 'global'}
              className={
                effectiveScope === 'global'
                  ? 'memory-seg-btn memory-seg-btn--active'
                  : 'memory-seg-btn'
              }
              onClick={() => setScope('global')}
            >
              Global
            </button>
          </fieldset>

          <textarea
            className="memory-new-file-input ai-textarea"
            aria-label="Descrição livre da skill"
            placeholder="Ex.: checklist para revisar migrações SQLite."
            rows={4}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />

          <div className="ai-scope-actions">
            <button
              type="submit"
              className="rail-action-btn rail-action-btn--primary"
              disabled={description.trim().length === 0}
            >
              Gerar questionário (3–10 perguntas)
            </button>
          </div>
        </form>
      )}

      {step === 'scope-questions' && questionsPrompt && (
        <AiScopeDisclosureCard
          title="Etapa 1: Gerar questionário adaptativo"
          provider={provider}
          model={model}
          credentialKey={credentialKey}
          scopeItems={questionsPrompt.scopeItems}
          totalBytes={questionsPrompt.totalBytes}
          systemInstruction={questionsPrompt.systemInstruction}
          userInput={questionsPrompt.userInput}
          sending={sending}
          onConfirm={() => void handleGenerateQuestions()}
          onCancel={() => {
            cancelInFlight();
            setStep('describe');
          }}
        />
      )}

      {step === 'questions' && (
        <form
          className="ai-edit-form"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            const firstMissing = questions.find(
              (q) =>
                q.required && (answersById[q.id] ?? '').trim().length === 0,
            );
            if (firstMissing) {
              setErrorMessage(
                `Preencha a pergunta obrigatória: "${firstMissing.prompt}"`,
              );
              questionFieldRefs.current.get(firstMissing.id)?.focus();
              return;
            }
            setErrorMessage(null);
            void refreshConfig().then(() => {
              if (mountedRef.current) {
                setStep('scope-generate');
              }
            });
          }}
        >
          <div className="ai-questions-list">
            {questions.map((q, index) => {
              const fieldId = `ai-q-${q.id}`;
              return (
                <div key={q.id} className="ai-field">
                  <label htmlFor={fieldId} className="ai-question-label">
                    {index + 1}. {q.prompt}
                    {q.required ? ' *' : ''}
                  </label>
                  {q.kind === 'choice' && q.options ? (
                    <select
                      ref={(el) => {
                        if (el) {
                          questionFieldRefs.current.set(q.id, el);
                        } else {
                          questionFieldRefs.current.delete(q.id);
                        }
                      }}
                      id={fieldId}
                      className="memory-location-select"
                      required={q.required}
                      aria-required={q.required}
                      value={answersById[q.id] ?? ''}
                      onChange={(e) => {
                        setErrorMessage(null);
                        setAnswersById((prev) => ({
                          ...prev,
                          [q.id]: e.target.value,
                        }));
                      }}
                    >
                      {q.options.map((opt) => (
                        <option key={opt} value={opt}>
                          {opt}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      ref={(el) => {
                        if (el) {
                          questionFieldRefs.current.set(q.id, el);
                        } else {
                          questionFieldRefs.current.delete(q.id);
                        }
                      }}
                      id={fieldId}
                      type="text"
                      className="memory-new-file-input"
                      required={q.required}
                      aria-required={q.required}
                      placeholder={q.placeholder ?? 'Sua resposta'}
                      value={answersById[q.id] ?? ''}
                      onChange={(e) => {
                        setErrorMessage(null);
                        setAnswersById((prev) => ({
                          ...prev,
                          [q.id]: e.target.value,
                        }));
                      }}
                    />
                  )}
                </div>
              );
            })}
          </div>
          <div className="ai-scope-actions">
            <button
              type="submit"
              className="rail-action-btn rail-action-btn--primary"
            >
              Revisar escopo e gerar Markdown
            </button>
            <button
              type="button"
              className="rail-action-btn"
              onClick={() => setStep('describe')}
            >
              Voltar
            </button>
          </div>
        </form>
      )}

      {step === 'scope-generate' && generationPrompt && (
        <AiScopeDisclosureCard
          title="Etapa 2: Gerar Markdown e classificação"
          provider={provider}
          model={model}
          credentialKey={credentialKey}
          scopeItems={generationPrompt.scopeItems}
          totalBytes={generationPrompt.totalBytes}
          systemInstruction={generationPrompt.systemInstruction}
          userInput={generationPrompt.userInput}
          sending={sending}
          onConfirm={() => void handleGenerateMarkdown()}
          onCancel={() => {
            cancelInFlight();
            setStep('questions');
          }}
        />
      )}

      {step === 'review' && draft && (
        <div className="ai-edit-form">
          <div className="ai-review-grid">
            <label className="ai-field">
              <span className="memory-field-caption">Slug da skill</span>
              <input
                type="text"
                className="memory-new-file-input tabular"
                aria-label="Slug da skill gerada"
                value={slugInput}
                onChange={(e) => setSlugInput(e.target.value)}
              />
            </label>

            <label className="ai-field">
              <span className="memory-field-caption">
                Categoria {draft.isCustomCategory ? '(sugestão própria)' : ''}
              </span>
              <select
                className="memory-location-select"
                aria-label="Categoria da skill gerada"
                value={categorySelect}
                onChange={(e) => setCategorySelect(e.target.value)}
              >
                {STANDARD_SKILL_CATEGORIES.map((cat) => (
                  <option key={cat.folderSlug} value={cat.folderSlug}>
                    {cat.label}
                  </option>
                ))}
                <option value={CUSTOM_CATEGORY_VALUE}>Outra…</option>
              </select>
            </label>

            {categorySelect === CUSTOM_CATEGORY_VALUE && (
              <label className="ai-field">
                <span className="memory-field-caption">
                  Nome da categoria própria
                </span>
                <input
                  type="text"
                  className="memory-new-file-input"
                  aria-label="Nome da categoria própria"
                  value={customCategory}
                  onChange={(e) => setCustomCategory(e.target.value)}
                />
              </label>
            )}
          </div>

          <div className="ai-scope-header">
            <span className="memory-field-caption">{draft.summary}</span>
            <fieldset
              className="memory-segmented"
              aria-label="Modo de pré-visualização da skill gerada"
            >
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
                Visual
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
                Raw
              </button>
            </fieldset>
          </div>

          {previewMode === 'visual' ? (
            <div className="ai-preview-box">
              <MarkdownRenderer markdown={markdownInput} />
            </div>
          ) : (
            <textarea
              className="memory-raw-textarea ai-preview-textarea tabular"
              aria-label="Markdown bruto da skill gerada"
              value={markdownInput}
              onChange={(e) => setMarkdownInput(e.target.value)}
              rows={12}
            />
          )}

          <div className="ai-scope-actions">
            <button
              type="button"
              className="rail-action-btn rail-action-btn--primary"
              disabled={saving}
              onClick={() => void handleSaveSkill()}
            >
              {saving ? 'Gravando…' : 'Confirmar e gravar skill'}
            </button>
            <button
              type="button"
              className="rail-action-btn"
              disabled={saving}
              onClick={() => setStep('questions')}
            >
              Voltar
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
