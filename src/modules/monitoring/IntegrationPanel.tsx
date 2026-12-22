import { useCallback, useEffect, useRef, useState } from 'react';
import {
  getDetailProfileLabel,
  getDetailProfileSummary,
  getDetailProfileTokenWarning,
  useI18n,
} from '../../shared/i18n';
import {
  type AdapterCapabilities,
  type AdapterSyncSummary,
  type ConfigurationPreview,
  type DetailProfile,
  type HarnessIntegrationStatus,
  INTEGRATION_HARNESS_IDS,
  INTEGRATION_HARNESS_LABELS,
  type IntegrationHarnessId,
  isLocalTranscriptHarness,
  type ProjectRecord,
} from '../../shared/ipc/contracts';
import { ProjectFolderSection } from '../projects/ProjectFolderSection';

export type IntegrationPanelMode = 'full' | 'status' | 'settings';

interface IntegrationPanelProps {
  readonly project: ProjectRecord;
  readonly harness?: IntegrationHarnessId;
  readonly onHarnessChange?: (harness: IntegrationHarnessId) => void;
  readonly mode?: IntegrationPanelMode;
  readonly refreshVersion?: number;
  readonly onSynced: () => void;
  readonly onOpenSettings?: () => void;
  readonly onConfigChanged?: () => void;
  readonly onProjectRelocated?: (
    project: ProjectRecord,
    mergedProjectId?: string,
  ) => void;
}

const CAPABILITY_LABEL_KEYS: readonly {
  readonly key: keyof AdapterCapabilities;
  readonly labelKey:
    | 'integration.cap.sessions'
    | 'integration.cap.agents'
    | 'integration.cap.delegation'
    | 'integration.cap.messages'
    | 'integration.cap.tools'
    | 'integration.cap.phases'
    | 'integration.cap.commands'
    | 'integration.cap.files'
    | 'integration.cap.inProgress'
    | 'integration.cap.resume';
}[] = [
  { key: 'sessions', labelKey: 'integration.cap.sessions' },
  { key: 'agents', labelKey: 'integration.cap.agents' },
  { key: 'delegation', labelKey: 'integration.cap.delegation' },
  { key: 'messages', labelKey: 'integration.cap.messages' },
  { key: 'tools', labelKey: 'integration.cap.tools' },
  { key: 'phases', labelKey: 'integration.cap.phases' },
  { key: 'commands', labelKey: 'integration.cap.commands' },
  { key: 'files', labelKey: 'integration.cap.files' },
  { key: 'runningSessions', labelKey: 'integration.cap.inProgress' },
  { key: 'cursorResume', labelKey: 'integration.cap.resume' },
] as const;

export function IntegrationPanel({
  harness = 'antigravity',
  onHarnessChange,
  ...panelProps
}: IntegrationPanelProps) {
  const { t } = useI18n();
  return (
    <>
      {onHarnessChange && (
        <fieldset
          className="memory-segmented memory-segmented--3 integration-harness-switch"
          aria-label={t('integration.harnessAria')}
        >
          {INTEGRATION_HARNESS_IDS.map((id) => (
            <button
              key={id}
              type="button"
              className={
                id === harness
                  ? 'memory-seg-btn memory-seg-btn--active'
                  : 'memory-seg-btn'
              }
              aria-pressed={id === harness}
              onClick={() => onHarnessChange(id)}
            >
              {INTEGRATION_HARNESS_LABELS[id]}
            </button>
          ))}
        </fieldset>
      )}
      <HarnessPanel key={harness} harness={harness} {...panelProps} />
    </>
  );
}

interface HarnessPanelProps
  extends Omit<IntegrationPanelProps, 'harness' | 'onHarnessChange'> {
  readonly harness: IntegrationHarnessId;
}

function HarnessPanel({
  project,
  harness,
  mode = 'full',
  refreshVersion = 0,
  onSynced,
  onOpenSettings,
  onConfigChanged,
  onProjectRelocated,
}: HarnessPanelProps) {
  const { locale, t } = useI18n();
  const harnessLabel = INTEGRATION_HARNESS_LABELS[harness];
  const readsLocalRecords = isLocalTranscriptHarness(harness);
  const tRef = useRef(t);
  tRef.current = t;
  const [status, setStatus] = useState<HarnessIntegrationStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [selectedProfile, setSelectedProfile] =
    useState<DetailProfile>('essential');
  const [enableDiagnosticRule, setEnableDiagnosticRule] = useState(false);
  const [preview, setPreview] = useState<ConfigurationPreview | null>(null);
  const [authorized, setAuthorized] = useState(false);
  const [copiedPrompt, setCopiedPrompt] = useState(false);
  const [confirmUninstall, setConfirmUninstall] = useState(false);
  const [syncSummary, setSyncSummary] = useState<AdapterSyncSummary | null>(
    null,
  );

  const requestIdRef = useRef(0);
  const projectEpochRef = useRef(0);
  const prevRefreshVersionRef = useRef(refreshVersion);
  const selfMutatedRef = useRef(false);

  const loadStatus = useCallback(
    async (projectId: string, options?: { readonly silent?: boolean }) => {
      const bridge = window.agentControl;
      if (!bridge) {
        setLoading(false);
        return;
      }

      const requestId = requestIdRef.current + 1;
      requestIdRef.current = requestId;
      if (!options?.silent) {
        setLoading(true);
      }
      setErrorMessage(null);

      try {
        const result = await bridge.getIntegrationStatus(harness, {
          projectId,
        });
        if (requestIdRef.current !== requestId) {
          return;
        }
        if (!result.ok) {
          setStatus(null);
          setErrorMessage(result.error.message);
        } else {
          setStatus(result.data);
          if (result.data.integration) {
            setSelectedProfile(result.data.integration.detailProfile);
            setEnableDiagnosticRule(
              result.data.integration.enableDiagnosticRule,
            );
          } else {
            setSelectedProfile('essential');
            setEnableDiagnosticRule(false);
          }
        }
      } catch {
        if (requestIdRef.current !== requestId) {
          return;
        }
        setStatus(null);
        setErrorMessage(
          tRef.current('integration.errorStatus', { harness: harnessLabel }),
        );
      } finally {
        if (requestIdRef.current === requestId) {
          setLoading(false);
        }
      }
    },
    [harness, harnessLabel],
  );

  useEffect(() => {
    projectEpochRef.current += 1;
    selfMutatedRef.current = false;
    setBusy(false);
    setErrorMessage(null);
    setPreview(null);
    setAuthorized(false);
    setCopiedPrompt(false);
    setConfirmUninstall(false);
    setSyncSummary(null);
    void loadStatus(project.id);
    return () => {
      projectEpochRef.current += 1;
      requestIdRef.current += 1;
    };
  }, [project.id, loadStatus]);

  useEffect(() => {
    if (prevRefreshVersionRef.current === refreshVersion) {
      return;
    }
    prevRefreshVersionRef.current = refreshVersion;
    if (selfMutatedRef.current) {
      selfMutatedRef.current = false;
      return;
    }
    void loadStatus(project.id, { silent: true });
  }, [refreshVersion, project.id, loadStatus]);

  const runAction = async (
    work: (
      bridge: NonNullable<Window['agentControl']>,
      isCurrent: () => boolean,
    ) => Promise<void>,
    fallbackError: string,
  ) => {
    const bridge = window.agentControl;
    if (!bridge) {
      return;
    }
    const epoch = projectEpochRef.current;
    const isCurrent = () => projectEpochRef.current === epoch;
    setBusy(true);
    setErrorMessage(null);
    try {
      await work(bridge, isCurrent);
    } catch {
      if (isCurrent()) {
        setErrorMessage(fallbackError);
      }
    } finally {
      if (isCurrent()) {
        setBusy(false);
      }
    }
  };

  const handleSelectProfile = (profile: DetailProfile) => {
    setSelectedProfile(profile);
    if (profile !== 'diagnostic') {
      setEnableDiagnosticRule(false);
    }
    setPreview(null);
    setAuthorized(false);
    setConfirmUninstall(false);
    setErrorMessage(null);
  };

  const handlePreview = async () => {
    setCopiedPrompt(false);
    setAuthorized(false);
    setConfirmUninstall(false);
    await runAction(async (bridge, isCurrent) => {
      const result = await bridge.previewIntegration(harness, {
        projectId: project.id,
        detailProfile: selectedProfile,
        enableDiagnosticRule:
          selectedProfile === 'diagnostic' ? enableDiagnosticRule : false,
      });
      if (!isCurrent()) {
        return;
      }
      if (!result.ok) {
        setErrorMessage(result.error.message);
      } else {
        setPreview(result.data);
      }
    }, t('integration.errorPreview'));
  };

  const handleConfigure = async () => {
    if (!authorized) {
      return;
    }
    await runAction(async (bridge, isCurrent) => {
      const result = await bridge.configureIntegration(harness, {
        projectId: project.id,
        detailProfile: selectedProfile,
        enableDiagnosticRule:
          selectedProfile === 'diagnostic' ? enableDiagnosticRule : false,
        authorized: true,
      });
      if (!isCurrent()) {
        return;
      }
      if (!result.ok) {
        setErrorMessage(result.error.message);
      } else {
        setPreview(null);
        setAuthorized(false);
        setStatus((current) =>
          current ? { ...current, integration: result.data } : current,
        );
        selfMutatedRef.current = true;
        onConfigChanged?.();
      }
    }, t('integration.errorConfigure'));
  };

  const handleSync = async () => {
    setConfirmUninstall(false);
    await runAction(async (bridge, isCurrent) => {
      const result = await bridge.syncIntegration(harness, {
        projectId: project.id,
      });
      if (!isCurrent()) {
        return;
      }
      if (!result.ok) {
        setErrorMessage(result.error.message);
      } else {
        setSyncSummary(result.data);
        onSynced();
      }
    }, t('integration.errorSync'));
  };

  const handleUninstall = async () => {
    await runAction(async (bridge, isCurrent) => {
      const result = await bridge.uninstallIntegration(harness, {
        projectId: project.id,
      });
      if (!isCurrent()) {
        return;
      }
      if (!result.ok) {
        setErrorMessage(result.error.message);
      } else {
        setPreview(null);
        setAuthorized(false);
        setConfirmUninstall(false);
        setSyncSummary(null);
        setStatus((current) =>
          current ? { ...current, integration: null } : current,
        );
        selfMutatedRef.current = true;
        onConfigChanged?.();
      }
    }, t('integration.errorUninstall'));
  };

  const handleCopyPrompt = async (promptText: string) => {
    const epoch = projectEpochRef.current;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(promptText);
        if (projectEpochRef.current === epoch) {
          setCopiedPrompt(true);
        }
      }
    } catch {
      if (projectEpochRef.current === epoch) {
        setErrorMessage(t('integration.errorCopyPrompt'));
      }
    }
  };

  const profiles = Array.isArray(status?.profiles) ? status.profiles : [];
  const activeSpec = profiles.find((p) => p.id === selectedProfile);
  const integration = status?.integration ?? null;
  const activeProfileSpec = integration
    ? profiles.find((p) => p.id === integration.detailProfile)
    : undefined;
  const activeProfileLabel = integration
    ? getDetailProfileLabel(
        locale,
        integration.detailProfile,
        activeProfileSpec?.label ?? integration.detailProfile,
      )
    : undefined;
  const showCapabilities = mode !== 'settings';
  const showProfileConfig = mode !== 'status';
  const availableCapabilitiesCount = status
    ? CAPABILITY_LABEL_KEYS.filter(
        ({ key }) => status.detection.capabilities[key] === 'available',
      ).length
    : 0;
  const headingId = `integration-heading-${mode}`;
  const activeTokenWarning = activeSpec
    ? getDetailProfileTokenWarning(locale, activeSpec.tokenWarning)
    : undefined;

  return (
    <section className="integration-panel" aria-labelledby={headingId}>
      <div className="diagnostics-header">
        <h2 id={headingId} className="panel-heading">
          {mode === 'settings'
            ? t('integration.headingOptions', { harness: harnessLabel })
            : t('integration.headingIntegration', { harness: harnessLabel })}
        </h2>
        <span
          className={
            integration?.enabled
              ? 'phase-tag tabular'
              : 'integration-status-tag tabular'
          }
        >
          {integration?.enabled
            ? t('integration.activeBadge', {
                profile: activeProfileLabel ?? integration.detailProfile,
              })
            : t('integration.notConfigured')}
        </span>
      </div>

      {loading && (
        <p className="diagnostics-message" role="status">
          {t('integration.checking')}
        </p>
      )}

      {!loading && status && (
        <div className="integration-body">
          {onProjectRelocated && (
            <ProjectFolderSection
              key={project.id}
              project={project}
              folderMissing={status.projectFolderExists === false}
              onRelocated={onProjectRelocated}
            />
          )}
          <p className="integration-detection">
            {status.detection.detected
              ? t('integration.detected', {
                  count: status.detection.detectedPaths.length,
                  dirWord:
                    status.detection.detectedPaths.length === 1
                      ? t('integration.dirSingular')
                      : t('integration.dirPlural'),
                })
              : readsLocalRecords
                ? t('integration.notDetectedLocal', { harness: harnessLabel })
                : t('integration.notDetected')}
          </p>

          {readsLocalRecords && (
            <p className="integration-detection">
              {t('integration.localNote', { harness: harnessLabel })}
            </p>
          )}

          {showCapabilities && (
            <details className="preview-details">
              <summary className="tabular">
                {t('integration.capabilitiesHeading', {
                  available: availableCapabilitiesCount,
                  total: CAPABILITY_LABEL_KEYS.length,
                })}
              </summary>
              <ul
                className="capabilities-list"
                aria-label={t('integration.capabilitiesAria')}
              >
                {CAPABILITY_LABEL_KEYS.map(({ key, labelKey }) => {
                  const available =
                    status.detection.capabilities[key] === 'available';
                  return (
                    <li key={key} className="capability-item">
                      <span>{t(labelKey)}</span>
                      <span
                        className={
                          available
                            ? 'capability-state capability-state--ok tabular'
                            : 'capability-state tabular'
                        }
                      >
                        {available ? 'ok' : '—'}
                      </span>
                    </li>
                  );
                })}
              </ul>
            </details>
          )}

          {showProfileConfig && (
            <>
              <fieldset className="profile-fieldset">
                <legend className="profile-legend">
                  {t('integration.profileLegend')}
                </legend>
                <div className="profile-grid">
                  {profiles.map((spec) => {
                    const checked = selectedProfile === spec.id;
                    return (
                      <label
                        key={spec.id}
                        className={
                          checked
                            ? 'profile-card profile-card--selected'
                            : 'profile-card'
                        }
                      >
                        <input
                          type="radio"
                          name={`integration-profile-${harness}-${mode}-${project.id}`}
                          value={spec.id}
                          checked={checked}
                          disabled={busy}
                          onChange={() => handleSelectProfile(spec.id)}
                        />
                        <span className="profile-card-title">
                          {getDetailProfileLabel(locale, spec.id, spec.label)}
                        </span>
                        <span className="profile-card-summary">
                          {getDetailProfileSummary(
                            locale,
                            spec.id,
                            spec.summary,
                            readsLocalRecords,
                          )}
                        </span>
                      </label>
                    );
                  })}
                </div>
              </fieldset>

              {activeSpec?.mayIncreaseTokens && activeTokenWarning && (
                <div className="token-warning" role="note">
                  {activeTokenWarning}
                </div>
              )}

              {!readsLocalRecords && selectedProfile === 'diagnostic' && (
                <label className="checkbox-row">
                  <input
                    type="checkbox"
                    checked={enableDiagnosticRule}
                    disabled={busy}
                    onChange={(event) => {
                      setEnableDiagnosticRule(event.target.checked);
                      setPreview(null);
                      setAuthorized(false);
                    }}
                  />
                  <span>{t('integration.includeRule')}</span>
                </label>
              )}
            </>
          )}

          {integration?.enabled && (
            <p className="integration-live-note">
              {t('integration.liveActive')}
            </p>
          )}

          <div className="integration-actions">
            {showProfileConfig && (
              <button
                type="button"
                className="rail-action-btn rail-action-btn--primary"
                disabled={busy}
                onClick={() => void handlePreview()}
              >
                {readsLocalRecords
                  ? t('integration.reviewAccess')
                  : t('integration.reviewChanges')}
              </button>
            )}
            {integration?.enabled && (
              <button
                type="button"
                className="rail-action-btn"
                disabled={busy}
                onClick={() => void handleSync()}
              >
                {t('integration.syncNow')}
              </button>
            )}
            {mode === 'status' && onOpenSettings && (
              <button
                type="button"
                className="rail-action-btn rail-action-btn--primary"
                onClick={onOpenSettings}
              >
                {t('integration.configureInOptions')}
              </button>
            )}
            {showProfileConfig &&
              integration?.enabled &&
              (confirmUninstall ? (
                <>
                  <button
                    type="button"
                    className="rail-action-btn rail-action-btn--primary"
                    disabled={busy}
                    onClick={() => void handleUninstall()}
                  >
                    {t('integration.confirmRemove')}
                  </button>
                  <button
                    type="button"
                    className="rail-action-btn"
                    disabled={busy}
                    onClick={() => setConfirmUninstall(false)}
                  >
                    {t('integration.cancelRemove')}
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  className="rail-action-btn"
                  disabled={busy}
                  onClick={() => setConfirmUninstall(true)}
                >
                  {t('integration.removeIntegration')}
                </button>
              ))}
          </div>

          {showProfileConfig && preview && (
            <section
              className="preview-box"
              aria-label={t('integration.previewAria')}
            >
              <h3 className="panel-heading">
                {preview.files.length === 0
                  ? t('integration.noFilesChanged')
                  : t('integration.filesChanged', {
                      count: preview.files.length,
                    })}
              </h3>
              {preview.environmentWarning && (
                <div className="token-warning" role="note">
                  {preview.environmentWarning}
                </div>
              )}
              {preview.files.length > 0 && (
                <ul className="preview-files">
                  {preview.files.map((file) => (
                    <li key={file.path} className="preview-file-item">
                      <div className="preview-file-head">
                        <span className="preview-file-path tabular">
                          {file.path}
                        </span>
                        <span className="module-badge tabular">
                          {file.action === 'create'
                            ? t('integration.action.create')
                            : file.action === 'delete'
                              ? t('integration.action.remove')
                              : t('integration.action.update')}
                        </span>
                      </div>
                      <p className="preview-file-desc">{file.description}</p>
                      {file.backupPath && (
                        <p className="preview-file-desc tabular">
                          {t('integration.autoBackup', {
                            path: file.backupPath,
                          })}
                        </p>
                      )}
                      {file.action !== 'delete' && (
                        <details className="preview-details">
                          <summary>{t('integration.viewGenerated')}</summary>
                          <pre className="ag-code tabular">
                            {file.previewContent}
                          </pre>
                        </details>
                      )}
                    </li>
                  ))}
                </ul>
              )}

              {preview.structuredPrompt !== '' && (
                <div className="preview-prompt">
                  <div className="preview-file-head">
                    <span className="panel-heading">
                      {t('integration.referencePrompt')}
                    </span>
                    <button
                      type="button"
                      className="rail-action-btn"
                      onClick={() =>
                        void handleCopyPrompt(preview.structuredPrompt)
                      }
                    >
                      {copiedPrompt
                        ? t('common.copied')
                        : t('integration.copyPrompt')}
                    </button>
                  </div>
                  <pre className="ag-code tabular">
                    {preview.structuredPrompt}
                  </pre>
                </div>
              )}

              <label className="checkbox-row checkbox-row--auth">
                <input
                  type="checkbox"
                  checked={authorized}
                  disabled={busy}
                  onChange={(event) => setAuthorized(event.target.checked)}
                />
                <span>
                  {readsLocalRecords
                    ? t('integration.authorizeReadCheckbox', {
                        harness: harnessLabel,
                      })
                    : t('integration.authorizeCheckbox')}
                </span>
              </label>

              <div className="integration-actions">
                <button
                  type="button"
                  className="rail-action-btn rail-action-btn--primary"
                  disabled={!authorized || busy}
                  onClick={() => void handleConfigure()}
                >
                  {t('integration.authorizeAndConfigure')}
                </button>
                <button
                  type="button"
                  className="rail-action-btn"
                  disabled={busy}
                  onClick={() => {
                    setPreview(null);
                    setAuthorized(false);
                  }}
                >
                  {t('common.cancel')}
                </button>
              </div>
            </section>
          )}

          <p
            className={
              syncSummary
                ? 'diagnostics-message tabular'
                : 'diagnostics-message tabular sr-only'
            }
            role="status"
          >
            {syncSummary
              ? t('integration.syncDone', {
                  accepted: syncSummary.eventsAccepted,
                  duplicates: syncSummary.duplicatesSkipped,
                  sessions: syncSummary.sessionsDiscovered,
                })
              : ''}
          </p>
        </div>
      )}

      {errorMessage && (
        <p
          className="diagnostics-message diagnostics-message--error"
          role="alert"
        >
          {errorMessage}
        </p>
      )}
    </section>
  );
}
