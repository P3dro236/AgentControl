import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BUILTIN_AI_PROVIDERS,
  createAiRequestId,
  getAiProviderSpec,
  normalizeOrRejectModelId,
} from '../../core/domain/ai';
import { AiScopeDisclosureCard } from '../../shared/components/AiScopeDisclosureCard';
import { SparklesIcon } from '../../shared/components/Icons';
import { useI18n } from '../../shared/i18n';
import type {
  AiConfigSnapshot,
  AiProviderId,
  CredentialReference,
} from '../../shared/ipc/contracts';

const EMPTY_MODELS: readonly string[] = [];

interface AiSettingsSectionProps {
  readonly open: boolean;
  readonly credentialsVersion: number;
}

export function AiSettingsSection({
  open,
  credentialsVersion,
}: AiSettingsSectionProps) {
  const { locale, t } = useI18n();
  const tRef = useRef(t);
  tRef.current = t;
  const [snapshot, setSnapshot] = useState<AiConfigSnapshot | null>(null);
  const [credentials, setCredentials] = useState<
    readonly CredentialReference[]
  >([]);
  const [credentialsLoaded, setCredentialsLoaded] = useState(false);
  const [providerId, setProviderId] = useState<AiProviderId>('google-gemini');
  const [modelInput, setModelInput] = useState('gemini-4-hydrogen');
  const [credentialKey, setCredentialKey] = useState('');
  const [saving, setSaving] = useState(false);
  const [confirmingListModels, setConfirmingListModels] = useState(false);
  const [listingModels, setListingModels] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const reqSeqRef = useRef(0);
  const listReqIdRef = useRef<string | null>(null);
  const mountedRef = useRef(true);

  const cancelListModels = useCallback(() => {
    const reqId = listReqIdRef.current;
    listReqIdRef.current = null;
    if (reqId && window.agentControl) {
      void window.agentControl.cancelAiRequest({ requestId: reqId });
    }
    if (mountedRef.current) {
      setListingModels(false);
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      const reqId = listReqIdRef.current;
      listReqIdRef.current = null;
      if (reqId && window.agentControl) {
        void window.agentControl.cancelAiRequest({ requestId: reqId });
      }
    };
  }, []);

  const loadSettings = useCallback(async () => {
    const bridge = window.agentControl;
    if (!bridge) {
      return;
    }
    const seq = reqSeqRef.current + 1;
    reqSeqRef.current = seq;
    try {
      const [aiRes, credRes] = await Promise.all([
        bridge.getAiConfig(),
        bridge.listCredentials(),
      ]);
      if (reqSeqRef.current !== seq) {
        return;
      }
      if (aiRes.ok) {
        setSnapshot(aiRes.data);
        setProviderId(aiRes.data.config.providerId);
        setModelInput(aiRes.data.config.model);
        setCredentialKey(aiRes.data.config.credentialKey ?? '');
      }
      if (credRes.ok) {
        setCredentials(credRes.data);
        setCredentialsLoaded(true);
      }
    } catch {
      if (reqSeqRef.current === seq) {
        setErrorMessage(tRef.current('aiSettings.errorLoad'));
      }
    }
  }, []);

  useEffect(() => {
    if (open) {
      setErrorMessage(null);
      setFeedback(null);
      void loadSettings();
    } else {
      reqSeqRef.current += 1;
      cancelListModels();
      setConfirmingListModels(false);
      setErrorMessage(null);
      setFeedback(null);
    }
  }, [open, loadSettings, cancelListModels]);

  useEffect(() => {
    if (!open || credentialsVersion === 0) {
      return undefined;
    }
    const bridge = window.agentControl;
    if (!bridge) {
      return undefined;
    }
    let active = true;
    void bridge
      .listCredentials()
      .then((res) => {
        if (active && mountedRef.current && res.ok) {
          setCredentials(res.data);
          setCredentialsLoaded(true);
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [open, credentialsVersion]);

  const isCredentialOrphan =
    credentialsLoaded &&
    credentialKey.trim().length > 0 &&
    !credentials.some((ref) => ref.key === credentialKey);

  useEffect(() => {
    if (isCredentialOrphan) {
      setConfirmingListModels(false);
    }
  }, [isCredentialOrphan]);

  const providers = snapshot?.providers ?? BUILTIN_AI_PROVIDERS;
  const activeSpec = getAiProviderSpec(providerId);
  const discovered =
    snapshot?.discoveredModels[providerId]?.models ?? EMPTY_MODELS;

  const availableModels = useMemo(() => {
    const set = new Set<string>();
    for (const model of [...activeSpec.curatedModels, ...discovered]) {
      const check = normalizeOrRejectModelId(
        providerId,
        model,
        undefined,
        locale,
      );
      if (check.ok) {
        set.add(check.model);
      }
    }
    return Array.from(set);
  }, [activeSpec, discovered, providerId, locale]);

  const modelValidation = useMemo(
    () => normalizeOrRejectModelId(providerId, modelInput, undefined, locale),
    [providerId, modelInput, locale],
  );

  const handleProviderChange = (nextId: AiProviderId) => {
    cancelListModels();
    setProviderId(nextId);
    const nextSpec = getAiProviderSpec(nextId);
    setModelInput(nextSpec.defaultModel);
    setErrorMessage(null);
    setFeedback(null);
    setConfirmingListModels(false);
  };

  const handleSave = async () => {
    const bridge = window.agentControl;
    if (!bridge || !modelValidation.ok) {
      return;
    }
    setSaving(true);
    setErrorMessage(null);
    setFeedback(null);
    try {
      const res = await bridge.setAiConfig({
        providerId,
        model: modelValidation.model,
        credentialKey: credentialKey.trim() || null,
      });
      if (!res.ok) {
        setErrorMessage(res.error.message);
        return;
      }
      setSnapshot((prev) => (prev ? { ...prev, config: res.data } : prev));
      setModelInput(res.data.model);
      setFeedback(t('aiSettings.saved'));
    } catch {
      setErrorMessage(t('aiSettings.errorSave'));
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmListModels = async () => {
    const bridge = window.agentControl;
    if (!bridge || !credentialKey.trim()) {
      return;
    }
    cancelListModels();
    const requestId = createAiRequestId('models');
    listReqIdRef.current = requestId;
    setListingModels(true);
    setErrorMessage(null);
    setFeedback(null);
    try {
      const res = await bridge.listAiModels({
        requestId,
        providerId,
        credentialKey: credentialKey.trim(),
        confirmed: true,
      });
      if (!mountedRef.current || listReqIdRef.current !== requestId) {
        return;
      }
      if (!res.ok) {
        setErrorMessage(res.error.message);
        return;
      }
      setSnapshot((prev) =>
        prev
          ? {
              ...prev,
              discoveredModels: {
                ...prev.discoveredModels,
                [providerId]: res.data,
              },
            }
          : prev,
      );
      setConfirmingListModels(false);
      setFeedback(
        t('aiSettings.modelsReturned', {
          count: res.data.models.length,
          provider: activeSpec.label,
        }),
      );
    } catch {
      if (mountedRef.current && listReqIdRef.current === requestId) {
        setErrorMessage(t('aiSettings.errorListModels'));
      }
    } finally {
      if (listReqIdRef.current === requestId) {
        listReqIdRef.current = null;
        if (mountedRef.current) {
          setListingModels(false);
        }
      }
    }
  };

  const handleCancelListModels = () => {
    cancelListModels();
    setConfirmingListModels(false);
  };

  return (
    <section className="drawer-section" aria-label={t('aiSettings.ariaLabel')}>
      <div className="rail-section-header">
        <SparklesIcon size={14} />
        <h2 className="panel-heading">{t('aiSettings.heading')}</h2>
      </div>
      <p className="drawer-item-detail">{t('aiSettings.description')}</p>

      <form
        className="skills-create-form"
        onSubmit={(e) => {
          e.preventDefault();
          void handleSave();
        }}
      >
        <label className="ai-field">
          <span className="memory-field-caption">
            {t('aiSettings.providerLabel')}
          </span>
          <select
            className="memory-location-select"
            aria-label={t('aiSettings.providerAria')}
            value={providerId}
            onChange={(e) =>
              handleProviderChange(e.target.value as AiProviderId)
            }
          >
            {providers.map((spec) => (
              <option key={spec.id} value={spec.id}>
                {spec.label}
              </option>
            ))}
          </select>
        </label>

        <div className="ai-field">
          <span className="memory-field-caption">
            {t('aiSettings.modelLabel')}
          </span>
          <select
            className="memory-location-select tabular"
            aria-label={t('aiSettings.modelSelectAria')}
            value={availableModels.includes(modelInput) ? modelInput : ''}
            onChange={(e) => {
              if (e.target.value) {
                setModelInput(e.target.value);
              }
            }}
          >
            <option value="">{t('aiSettings.modelCustomOption')}</option>
            {availableModels.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
          <input
            type="text"
            className="memory-new-file-input tabular"
            aria-label={t('aiSettings.modelInputAria')}
            value={modelInput}
            onChange={(e) => setModelInput(e.target.value)}
            placeholder={activeSpec.defaultModel}
          />
        </div>

        {!modelValidation.ok && (
          <p className="rail-error" role="alert">
            {modelValidation.message}
          </p>
        )}

        <label className="ai-field">
          <span className="memory-field-caption">
            {t('aiSettings.credentialLabel')}
          </span>
          <select
            className="memory-location-select tabular"
            aria-label={t('aiSettings.credentialAria')}
            value={credentialKey}
            onChange={(e) => setCredentialKey(e.target.value)}
          >
            <option value="">{t('common.none')}</option>
            {isCredentialOrphan && (
              <option value={credentialKey}>
                {t('aiSettings.credentialRemovedOption', {
                  key: credentialKey,
                })}
              </option>
            )}
            {credentials.map((ref) => (
              <option key={ref.key} value={ref.key}>
                {ref.label} ({ref.key})
              </option>
            ))}
          </select>
        </label>

        {isCredentialOrphan && (
          <p className="rail-error" role="alert">
            {t('aiSettings.credentialRemovedAlert')}
          </p>
        )}

        <div className="ai-scope-actions">
          <button
            type="submit"
            className="rail-action-btn rail-action-btn--primary"
            disabled={saving || !modelValidation.ok || isCredentialOrphan}
          >
            {saving ? t('common.saving') : t('aiSettings.saveBtn')}
          </button>
          <button
            type="button"
            className="rail-action-btn"
            disabled={
              !credentialKey.trim() || listingModels || isCredentialOrphan
            }
            onClick={() => setConfirmingListModels(true)}
          >
            {t('aiSettings.listModelsBtn')}
          </button>
        </div>
      </form>

      {confirmingListModels && (
        <AiScopeDisclosureCard
          title={t('aiSettings.scopeTitle')}
          provider={activeSpec}
          model={modelInput}
          credentialKey={credentialKey.trim() || null}
          endpointPath={activeSpec.modelsPath}
          scopeItems={[
            {
              label: t('aiSettings.scopeItemGet'),
              source: 'list-models',
              bytes: 0,
            },
          ]}
          totalBytes={0}
          sending={listingModels}
          onConfirm={() => void handleConfirmListModels()}
          onCancel={handleCancelListModels}
        />
      )}

      {errorMessage && (
        <p className="rail-error" role="alert">
          {errorMessage}
        </p>
      )}
      <p
        className={
          feedback
            ? 'memory-feedback memory-feedback--success'
            : 'memory-feedback sr-only'
        }
        role="status"
        aria-live="polite"
      >
        {feedback ?? ''}
      </p>
    </section>
  );
}
