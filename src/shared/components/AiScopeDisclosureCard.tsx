import { getProviderPrivacyNote, useI18n } from '../i18n';
import type { AiProviderSpec, AiScopeItem } from '../ipc/contracts';

interface AiScopeDisclosureCardProps {
  readonly title: string;
  readonly provider: AiProviderSpec;
  readonly model: string;
  readonly credentialKey: string | null;
  readonly endpointPath?: string;
  readonly scopeItems: readonly AiScopeItem[];
  readonly totalBytes: number;
  readonly systemInstruction?: string;
  readonly userInput?: string;
  readonly sending: boolean;
  readonly confirmDisabled?: boolean;
  readonly confirmLabel?: string;
  readonly onConfirm: () => void;
  readonly onCancel: () => void;
}

export function AiScopeDisclosureCard({
  title,
  provider,
  model,
  credentialKey,
  endpointPath,
  scopeItems,
  totalBytes,
  systemInstruction,
  userInput,
  sending,
  confirmDisabled = false,
  confirmLabel,
  onConfirm,
  onCancel,
}: AiScopeDisclosureCardProps) {
  const { locale, t, formatBytes } = useI18n();
  const path = endpointPath ?? provider.endpointPath;
  const missingCredential = !credentialKey;
  const resolvedConfirmLabel = confirmLabel ?? t('aiScope.confirmAndSend');

  return (
    <section
      className="ai-scope-card"
      aria-label={t('aiScope.ariaLabel', { title })}
    >
      <div className="ai-scope-header">
        <strong className="ai-scope-title">{title}</strong>
        <span className="module-badge tabular">{formatBytes(totalBytes)}</span>
      </div>

      <dl className="ai-scope-meta">
        <div>
          <dt>{t('aiScope.provider')}</dt>
          <dd>{provider.label}</dd>
        </div>
        <div>
          <dt>Endpoint</dt>
          <dd className="tabular">
            https://{provider.host}
            {path}
          </dd>
        </div>
        <div>
          <dt>{t('aiScope.model')}</dt>
          <dd className="tabular">{model}</dd>
        </div>
        <div>
          <dt>{t('aiScope.credential')}</dt>
          <dd className="tabular">
            {credentialKey ? (
              t('aiScope.credentialMasked', { key: credentialKey })
            ) : (
              <span className="ai-scope-warn">
                {t('aiScope.credentialNone')}
              </span>
            )}
          </dd>
        </div>
      </dl>

      <p className="memory-field-caption">
        {getProviderPrivacyNote(locale, provider.id, provider.privacyNote)}
      </p>

      {(scopeItems.length > 0 ||
        systemInstruction !== undefined ||
        userInput !== undefined) && (
        <details className="preview-details">
          <summary>{t('aiScope.viewPayload')}</summary>
          {scopeItems.length > 0 && (
            <ul className="ai-scope-list">
              {scopeItems.map((item) => (
                <li
                  key={`${item.source}:${item.label}`}
                  className="ai-scope-item"
                >
                  <span>{item.label}</span>
                  <span className="tree-file-meta tabular">
                    {formatBytes(item.bytes)}
                  </span>
                </li>
              ))}
            </ul>
          )}
          {systemInstruction !== undefined && (
            <div className="ai-payload-block">
              <span className="memory-field-caption">systemInstruction</span>
              <pre className="memory-prompt-pre tabular">
                {systemInstruction}
              </pre>
            </div>
          )}
          {userInput !== undefined && (
            <div className="ai-payload-block">
              <span className="memory-field-caption">userInput</span>
              <pre className="memory-prompt-pre tabular">{userInput}</pre>
            </div>
          )}
        </details>
      )}

      <div className="ai-scope-actions">
        <button
          type="button"
          className="rail-action-btn rail-action-btn--primary"
          disabled={sending || confirmDisabled || missingCredential}
          onClick={onConfirm}
        >
          {sending ? t('aiScope.sending') : resolvedConfirmLabel}
        </button>
        <button type="button" className="rail-action-btn" onClick={onCancel}>
          {sending ? t('aiScope.cancelRequest') : t('common.cancel')}
        </button>
      </div>
    </section>
  );
}
