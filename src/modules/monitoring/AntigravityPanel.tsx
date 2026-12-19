import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  AdapterCapabilities,
  AdapterSyncSummary,
  AntigravityIntegrationStatus,
  ConfigurationPreview,
  DetailProfile,
  ProjectRecord,
} from '../../shared/ipc/contracts';

export type AntigravityPanelMode = 'full' | 'status' | 'settings';

interface AntigravityPanelProps {
  readonly project: ProjectRecord;
  readonly mode?: AntigravityPanelMode;
  readonly refreshVersion?: number;
  readonly onSynced: () => void;
  readonly onOpenSettings?: () => void;
  readonly onConfigChanged?: () => void;
}

const CAPABILITY_LABELS: readonly {
  readonly key: keyof AdapterCapabilities;
  readonly label: string;
}[] = [
  { key: 'sessions', label: 'Sessões' },
  { key: 'agents', label: 'Agentes' },
  { key: 'delegation', label: 'Delegação' },
  { key: 'messages', label: 'Mensagens' },
  { key: 'tools', label: 'Ferramentas' },
  { key: 'phases', label: 'Fases' },
  { key: 'commands', label: 'Comandos' },
  { key: 'files', label: 'Arquivos' },
  { key: 'runningSessions', label: 'Em andamento' },
  { key: 'cursorResume', label: 'Retomada' },
] as const;

export function AntigravityPanel({
  project,
  mode = 'full',
  refreshVersion = 0,
  onSynced,
  onOpenSettings,
  onConfigChanged,
}: AntigravityPanelProps) {
  const [status, setStatus] = useState<AntigravityIntegrationStatus | null>(
    null,
  );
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
        const result = await bridge.getAntigravityStatus({ projectId });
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
          'Erro inesperado ao consultar estado da integração Antigravity.',
        );
      } finally {
        if (requestIdRef.current === requestId) {
          setLoading(false);
        }
      }
    },
    [],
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
      const result = await bridge.previewAntigravityConfiguration({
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
    }, 'Erro inesperado ao gerar pré-visualização.');
  };

  const handleConfigure = async () => {
    if (!authorized) {
      return;
    }
    await runAction(async (bridge, isCurrent) => {
      const result = await bridge.configureAntigravity({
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
    }, 'Erro inesperado ao aplicar configuração.');
  };

  const handleSync = async () => {
    setConfirmUninstall(false);
    await runAction(async (bridge, isCurrent) => {
      const result = await bridge.syncAntigravity({ projectId: project.id });
      if (!isCurrent()) {
        return;
      }
      if (!result.ok) {
        setErrorMessage(result.error.message);
      } else {
        setSyncSummary(result.data);
        onSynced();
      }
    }, 'Erro inesperado ao sincronizar captura.');
  };

  const handleUninstall = async () => {
    await runAction(async (bridge, isCurrent) => {
      const result = await bridge.uninstallAntigravity({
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
    }, 'Erro inesperado ao remover integração.');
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
        setErrorMessage('Não foi possível copiar o prompt automaticamente.');
      }
    }
  };

  const profiles = Array.isArray(status?.profiles) ? status.profiles : [];
  const activeSpec = profiles.find((p) => p.id === selectedProfile);
  const integration = status?.integration ?? null;
  const activeProfileLabel = profiles.find(
    (p) => p.id === integration?.detailProfile,
  )?.label;
  const showCapabilities = mode !== 'settings';
  const showProfileConfig = mode !== 'status';
  const availableCapabilitiesCount = status
    ? CAPABILITY_LABELS.filter(
        ({ key }) => status.detection.capabilities[key] === 'available',
      ).length
    : 0;
  const headingId = `antigravity-integration-heading-${mode}`;

  return (
    <section className="integration-panel" aria-labelledby={headingId}>
      <div className="diagnostics-header">
        <h2 id={headingId} className="panel-heading">
          {mode === 'settings'
            ? 'Captura e Detalhamento · Antigravity'
            : 'Integração · Antigravity'}
        </h2>
        <span
          className={
            integration?.enabled
              ? 'phase-tag tabular'
              : 'integration-status-tag tabular'
          }
        >
          {integration?.enabled
            ? `Ativa · ${activeProfileLabel ?? integration.detailProfile}`
            : 'Não configurada'}
        </span>
      </div>

      {loading && (
        <p className="diagnostics-message" role="status">
          Verificando…
        </p>
      )}

      {!loading && status && (
        <div className="integration-body">
          <p className="integration-detection">
            {status.detection.detected
              ? `Instalação local detectada (${status.detection.detectedPaths.length} ${status.detection.detectedPaths.length === 1 ? 'diretório' : 'diretórios'}).`
              : 'Antigravity não detectado. Hooks locais disponíveis.'}
          </p>

          {showCapabilities && (
            <details className="preview-details">
              <summary className="tabular">
                Capacidades ({availableCapabilitiesCount}/
                {CAPABILITY_LABELS.length})
              </summary>
              <ul
                className="capabilities-list"
                aria-label="Capacidades declaradas"
              >
                {CAPABILITY_LABELS.map(({ key, label }) => {
                  const available =
                    status.detection.capabilities[key] === 'available';
                  return (
                    <li key={key} className="capability-item">
                      <span>{label}</span>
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
                  Perfil de detalhamento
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
                          name={`antigravity-profile-${mode}-${project.id}`}
                          value={spec.id}
                          checked={checked}
                          disabled={busy}
                          onChange={() => handleSelectProfile(spec.id)}
                        />
                        <span className="profile-card-title">{spec.label}</span>
                        <span className="profile-card-summary">
                          {spec.summary}
                        </span>
                      </label>
                    );
                  })}
                </div>
              </fieldset>

              {activeSpec?.mayIncreaseTokens && activeSpec.tokenWarning && (
                <div className="token-warning" role="note">
                  {activeSpec.tokenWarning}
                </div>
              )}

              {selectedProfile === 'diagnostic' && (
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
                  <span>
                    Incluir regra opcional (
                    <code className="tabular">
                      .agents/rules/agent-control-observability.md
                    </code>
                    )
                  </span>
                </label>
              )}
            </>
          )}

          {integration?.enabled && (
            <p className="integration-live-note">
              Sincronização automática ao vivo ativa enquanto o projeto estiver
              selecionado.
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
                Revisar alterações
              </button>
            )}
            {integration?.enabled && (
              <button
                type="button"
                className="rail-action-btn"
                disabled={busy}
                onClick={() => void handleSync()}
              >
                Sincronizar agora
              </button>
            )}
            {mode === 'status' && onOpenSettings && (
              <button
                type="button"
                className="rail-action-btn rail-action-btn--primary"
                onClick={onOpenSettings}
              >
                Configurar perfil nas Opções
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
                    Confirmar remoção
                  </button>
                  <button
                    type="button"
                    className="rail-action-btn"
                    disabled={busy}
                    onClick={() => setConfirmUninstall(false)}
                  >
                    Cancelar remoção
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  className="rail-action-btn"
                  disabled={busy}
                  onClick={() => setConfirmUninstall(true)}
                >
                  Remover integração
                </button>
              ))}
          </div>

          {showProfileConfig && preview && (
            <section
              className="preview-box"
              aria-label="Pré-visualização de alterações"
            >
              <h3 className="panel-heading">
                Arquivos alterados ({preview.files.length})
              </h3>
              <ul className="preview-files">
                {preview.files.map((file) => (
                  <li key={file.path} className="preview-file-item">
                    <div className="preview-file-head">
                      <span className="preview-file-path tabular">
                        {file.path}
                      </span>
                      <span className="module-badge tabular">
                        {file.action === 'create'
                          ? 'criar'
                          : file.action === 'delete'
                            ? 'remover'
                            : 'atualizar'}
                      </span>
                    </div>
                    <p className="preview-file-desc">{file.description}</p>
                    {file.backupPath && (
                      <p className="preview-file-desc tabular">
                        Backup automático: {file.backupPath}
                      </p>
                    )}
                    {file.action !== 'delete' && (
                      <details className="preview-details">
                        <summary>Ver conteúdo gerado</summary>
                        <pre className="ag-code tabular">
                          {file.previewContent}
                        </pre>
                      </details>
                    )}
                  </li>
                ))}
              </ul>

              <div className="preview-prompt">
                <div className="preview-file-head">
                  <span className="panel-heading">Prompt de referência</span>
                  <button
                    type="button"
                    className="rail-action-btn"
                    onClick={() =>
                      void handleCopyPrompt(preview.structuredPrompt)
                    }
                  >
                    {copiedPrompt ? 'Copiado' : 'Copiar prompt'}
                  </button>
                </div>
                <pre className="ag-code tabular">
                  {preview.structuredPrompt}
                </pre>
              </div>

              <label className="checkbox-row checkbox-row--auth">
                <input
                  type="checkbox"
                  checked={authorized}
                  disabled={busy}
                  onChange={(event) => setAuthorized(event.target.checked)}
                />
                <span>
                  Autorizo aplicar estas alterações nos arquivos listados
                </span>
              </label>

              <div className="integration-actions">
                <button
                  type="button"
                  className="rail-action-btn rail-action-btn--primary"
                  disabled={!authorized || busy}
                  onClick={() => void handleConfigure()}
                >
                  Autorizar e configurar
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
                  Cancelar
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
              ? `Sincronização concluída: ${syncSummary.eventsAccepted} eventos aceitos, ${syncSummary.duplicatesSkipped} duplicados, ${syncSummary.sessionsDiscovered} sessões descobertas.`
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
