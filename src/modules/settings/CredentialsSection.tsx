import { useCallback, useEffect, useRef, useState } from 'react';
import { KeyIcon } from '../../shared/components/Icons';
import { useI18n } from '../../shared/i18n';
import type {
  CredentialReference,
  CredentialStoreStatus,
} from '../../shared/ipc/contracts';

interface CredentialsSectionProps {
  readonly open: boolean;
  readonly onChanged?: () => void;
}

export function CredentialsSection({
  open,
  onChanged,
}: CredentialsSectionProps) {
  const { locale, t } = useI18n();
  const [status, setStatus] = useState<CredentialStoreStatus | null>(null);
  const [refs, setRefs] = useState<readonly CredentialReference[]>([]);
  const [keyInput, setKeyInput] = useState('');
  const [labelInput, setLabelInput] = useState('');
  const [secretInput, setSecretInput] = useState('');
  const [saving, setSaving] = useState(false);
  const [confirmDeleteKey, setConfirmDeleteKey] = useState<string | null>(null);
  const [deletingKey, setDeletingKey] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const reqIdRef = useRef(0);

  const loadCredentials = useCallback(async () => {
    const bridge = window.agentControl;
    if (!bridge) {
      return;
    }
    const reqId = reqIdRef.current + 1;
    reqIdRef.current = reqId;
    try {
      const [statusRes, listRes] = await Promise.all([
        bridge.getCredentialsStatus(),
        bridge.listCredentials(),
      ]);
      if (reqIdRef.current !== reqId) {
        return;
      }
      if (statusRes.ok) {
        setStatus(statusRes.data);
      } else {
        setErrorMessage(statusRes.error.message);
      }
      if (listRes.ok) {
        setRefs(listRes.data);
      } else {
        setErrorMessage(listRes.error.message);
      }
    } catch {
      if (reqIdRef.current === reqId) {
        setErrorMessage(t('credentials.errorLoad'));
      }
    }
  }, [t]);

  useEffect(() => {
    if (open && locale) {
      setErrorMessage(null);
      setFeedback(null);
      setConfirmDeleteKey(null);
      void loadCredentials();
    } else if (!open) {
      reqIdRef.current += 1;
      setSecretInput('');
      setConfirmDeleteKey(null);
      setErrorMessage(null);
      setFeedback(null);
    }
  }, [open, locale, loadCredentials]);

  const handleSave = async () => {
    const bridge = window.agentControl;
    if (!bridge) {
      return;
    }
    if (!keyInput.trim() || !labelInput.trim() || !secretInput.trim()) {
      return;
    }
    setSaving(true);
    setErrorMessage(null);
    setFeedback(null);
    try {
      const res = await bridge.setCredential({
        key: keyInput.trim(),
        label: labelInput.trim(),
        secret: secretInput.trim(),
      });
      if (!res.ok) {
        setErrorMessage(res.error.message);
        return;
      }
      setKeyInput('');
      setLabelInput('');
      setSecretInput('');
      setFeedback(t('credentials.saved', { key: res.data.key }));
      void loadCredentials();
      onChanged?.();
    } catch {
      setErrorMessage(t('credentials.errorSave'));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (key: string) => {
    const bridge = window.agentControl;
    if (!bridge) {
      return;
    }
    setDeletingKey(key);
    setErrorMessage(null);
    setFeedback(null);
    try {
      const res = await bridge.deleteCredential({ key });
      if (!res.ok) {
        setErrorMessage(res.error.message);
        return;
      }
      setConfirmDeleteKey(null);
      setFeedback(t('credentials.removed', { key }));
      void loadCredentials();
      onChanged?.();
    } catch {
      setErrorMessage(t('credentials.errorRemove'));
    } finally {
      setDeletingKey(null);
    }
  };

  return (
    <section className="drawer-section" aria-label={t('credentials.ariaLabel')}>
      <div className="rail-section-header">
        <KeyIcon size={14} />
        <h2 className="panel-heading">{t('credentials.heading')}</h2>
        {status && (
          <span
            className={
              status.available
                ? 'module-badge module-badge--active tabular'
                : 'module-badge tabular'
            }
          >
            {status.available ? status.backend : t('credentials.unavailable')}
          </span>
        )}
      </div>
      <p className="drawer-item-detail">{t('credentials.description')}</p>

      {status && !status.available && status.reason && (
        <p className="rail-error" role="status">
          {status.reason}
        </p>
      )}

      {status?.available && (
        <form
          className="skills-create-form"
          onSubmit={(e) => {
            e.preventDefault();
            void handleSave();
          }}
        >
          <input
            type="text"
            className="memory-new-file-input tabular"
            aria-label={t('credentials.keyAria')}
            placeholder={t('credentials.keyPlaceholder')}
            value={keyInput}
            onChange={(e) => setKeyInput(e.target.value)}
          />
          <input
            type="text"
            className="memory-new-file-input"
            aria-label={t('credentials.labelAria')}
            placeholder={t('credentials.labelPlaceholder')}
            value={labelInput}
            onChange={(e) => setLabelInput(e.target.value)}
          />
          <input
            type="password"
            className="memory-new-file-input tabular"
            aria-label={t('credentials.secretAria')}
            placeholder={t('credentials.secretPlaceholder')}
            value={secretInput}
            onChange={(e) => setSecretInput(e.target.value)}
          />
          <button
            type="submit"
            className="rail-action-btn rail-action-btn--primary"
            disabled={
              saving ||
              !keyInput.trim() ||
              !labelInput.trim() ||
              !secretInput.trim()
            }
          >
            {saving ? t('common.saving') : t('credentials.saveBtn')}
          </button>
        </form>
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

      {refs.length > 0 && (
        <ul className="drawer-list credentials-list">
          {refs.map((ref) => (
            <li key={ref.key} className="drawer-item credentials-row">
              <div className="drawer-item-top">
                <span className="drawer-item-label">{ref.label}</span>
                {confirmDeleteKey === ref.key ? (
                  <div className="history-row-actions">
                    <button
                      type="button"
                      className="rail-action-btn rail-action-btn--primary"
                      disabled={deletingKey === ref.key}
                      onClick={() => void handleDelete(ref.key)}
                    >
                      {deletingKey === ref.key
                        ? t('credentials.removing')
                        : t('common.confirm')}
                    </button>
                    <button
                      type="button"
                      className="rail-action-btn"
                      disabled={deletingKey === ref.key}
                      onClick={() => setConfirmDeleteKey(null)}
                    >
                      {t('common.cancel')}
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    className="rail-action-btn"
                    disabled={deletingKey !== null}
                    onClick={() => setConfirmDeleteKey(ref.key)}
                  >
                    {t('credentials.removeBtn')}
                  </button>
                )}
              </div>
              <span className="tree-file-meta tabular">{ref.key}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
