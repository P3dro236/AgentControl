import { useCallback, useEffect, useRef, useState } from 'react';
import { AiAssistedEditBar } from '../../shared/components/AiAssistedEditBar';
import { BookOpenIcon, SparklesIcon } from '../../shared/components/Icons';
import type {
  ConsistencyCategory,
  ConsistencyReport,
  MemoryLocation,
  MemoryScope,
  MemoryStatusReport,
  ProjectRecord,
} from '../../shared/ipc/contracts';
import { MarkdownEditorPane, type OpenMemoryTab } from './MarkdownEditorPane';

const MAX_HISTORY_ENTRIES = 100;
const MAX_CACHED_CONTEXTS = 10;

type MainView = 'editor' | 'onboarding' | 'consistency';

interface CachedContextTabs {
  readonly tabs: readonly OpenMemoryTab[];
  readonly activePath: string | null;
}

const CATEGORY_LABELS: Readonly<Record<ConsistencyCategory, string>> = {
  broken_path: 'Caminho quebrado',
  divergent_command: 'Comando divergente',
  dependency_mismatch: 'Dependência divergente',
  code_incompatibility: 'Incompatibilidade',
};

const SLOT_STATUS_LABELS = {
  present: 'presente',
  empty: 'vazio',
  missing: 'ausente',
  too_large: '>512 KB',
} as const;

interface MemoryWorkspacePanelProps {
  readonly project: ProjectRecord | null;
  readonly onProjectUpdated?: (project: ProjectRecord) => void;
}

async function copyToClipboard(text: string): Promise<boolean> {
  if (!navigator.clipboard?.writeText) {
    return false;
  }
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

function resolveRelativeLinkPath(
  fromPath: string,
  href: string,
): string | null {
  const cleanHref = href.split('#')[0]?.trim() ?? '';
  if (!cleanHref.toLowerCase().endsWith('.md')) {
    return null;
  }
  const baseParts = fromPath.includes('/')
    ? fromPath.split('/').slice(0, -1)
    : [];
  const nextParts = [...baseParts];
  for (const seg of cleanHref.replace(/\\/g, '/').split('/')) {
    if (!seg || seg === '.') {
      continue;
    }
    if (seg === '..') {
      if (nextParts.length === 0) {
        return null;
      }
      nextParts.pop();
    } else {
      nextParts.push(seg);
    }
  }
  return nextParts.length > 0 ? nextParts.join('/') : null;
}

export function MemoryWorkspacePanel({
  project,
  onProjectUpdated,
}: MemoryWorkspacePanelProps) {
  const [scope, setScope] = useState<MemoryScope>(
    project ? 'project' : 'global',
  );
  const [status, setStatus] = useState<MemoryStatusReport | null>(null);
  const [consistency, setConsistency] = useState<ConsistencyReport | null>(
    null,
  );
  const [view, setView] = useState<MainView>('editor');
  const [tabs, setTabs] = useState<readonly OpenMemoryTab[]>([]);
  const [activePath, setActivePath] = useState<string | null>(null);
  const [pendingOps, setPendingOps] = useState(0);
  const [saving, setSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [creatingFile, setCreatingFile] = useState(false);
  const [newFilePath, setNewFilePath] = useState('');
  const [aiEditOpen, setAiEditOpen] = useState(false);

  const busy = pendingOps > 0;
  const contextVersionRef = useRef(0);
  const tabsByContextRef = useRef(new Map<string, CachedContextTabs>());
  const activeContextKeyRef = useRef<string | null>(null);
  const statusReqRef = useRef(0);
  const fileReqRef = useRef(0);
  const consistencyReqRef = useRef(0);
  const effectiveScope: MemoryScope = project ? scope : 'global';
  const contextKey =
    effectiveScope === 'global'
      ? 'global'
      : `project:${project?.id ?? ''}:${project?.memoryLocation ?? ''}`;

  const syncContextTabsCache = useCallback(
    (
      key: string,
      nextTabs: readonly OpenMemoryTab[],
      nextActivePath: string | null,
    ) => {
      const cache = tabsByContextRef.current;
      cache.delete(key);
      if (nextTabs.length > 0) {
        cache.set(key, { tabs: nextTabs, activePath: nextActivePath });
        while (cache.size > MAX_CACHED_CONTEXTS) {
          const oldest = cache.keys().next().value;
          if (oldest === undefined) {
            break;
          }
          cache.delete(oldest);
        }
      }
    },
    [],
  );

  useEffect(() => {
    if (activeContextKeyRef.current === contextKey) {
      syncContextTabsCache(contextKey, tabs, activePath);
    }
  }, [contextKey, tabs, activePath, syncContextTabsCache]);

  const loadStatus = useCallback(
    async (
      targetScope: MemoryScope,
      targetProject: ProjectRecord | null,
      options: {
        readonly autoSwitchView?: boolean;
        readonly hasRestoredTabs?: boolean;
      } = {},
    ) => {
      const bridge = window.agentControl;
      if (!bridge) {
        return;
      }
      if (targetScope === 'project' && !targetProject) {
        return;
      }
      const version = contextVersionRef.current;
      const reqId = statusReqRef.current + 1;
      statusReqRef.current = reqId;
      setPendingOps((n) => n + 1);
      setErrorMessage(null);
      try {
        const res = await bridge.getContextStatus(
          targetScope === 'global'
            ? { scope: 'global' }
            : { scope: 'project', projectId: targetProject?.id },
        );
        if (
          contextVersionRef.current !== version ||
          statusReqRef.current !== reqId
        ) {
          return;
        }
        if (!res.ok) {
          setStatus(null);
          setErrorMessage(res.error.message);
          return;
        }
        setStatus(res.data);
        if (options.autoSwitchView) {
          setView(
            options.hasRestoredTabs || res.data.onboardingCompleted
              ? 'editor'
              : 'onboarding',
          );
        }
      } catch {
        if (
          contextVersionRef.current === version &&
          statusReqRef.current === reqId
        ) {
          setErrorMessage('Erro inesperado ao consultar memória operacional.');
        }
      } finally {
        if (contextVersionRef.current === version) {
          setPendingOps((n) => Math.max(0, n - 1));
        }
      }
    },
    [],
  );

  // Restaura abas em cache e invalida requisições em voo ao trocar projeto/localização/escopo.
  // biome-ignore lint/correctness/useExhaustiveDependencies: contextKey encapsula a identidade do escopo/projeto/localização.
  useEffect(() => {
    contextVersionRef.current += 1;
    statusReqRef.current += 1;
    fileReqRef.current += 1;
    consistencyReqRef.current += 1;
    activeContextKeyRef.current = contextKey;

    const restored = tabsByContextRef.current.get(contextKey) ?? {
      tabs: [],
      activePath: null,
    };
    setTabs(restored.tabs);
    setActivePath(restored.activePath);
    if (restored.tabs.length > 0) {
      setView('editor');
    }
    setConsistency(null);
    setPendingOps(0);
    setSaving(false);
    setErrorMessage(null);
    setFeedback(null);
    setCreatingFile(false);
    setNewFilePath('');
    setAiEditOpen(false);
    void loadStatus(effectiveScope, project, {
      autoSwitchView: true,
      hasRestoredTabs: restored.tabs.length > 0,
    });

    return () => {
      contextVersionRef.current += 1;
    };
  }, [contextKey, loadStatus]);

  const handleOpenFile = useCallback(
    async (relativePath: string) => {
      const bridge = window.agentControl;
      if (!bridge) {
        return;
      }
      const existing = tabs.find((t) => t.relativePath === relativePath);
      if (existing) {
        setActivePath(relativePath);
        setView('editor');
        return;
      }
      const version = contextVersionRef.current;
      const reqId = fileReqRef.current + 1;
      fileReqRef.current = reqId;
      setErrorMessage(null);
      try {
        const res = await bridge.readContextFile(
          effectiveScope === 'global'
            ? { scope: 'global', relativePath }
            : { scope: 'project', projectId: project?.id, relativePath },
        );
        if (
          contextVersionRef.current !== version ||
          fileReqRef.current !== reqId
        ) {
          return;
        }
        if (!res.ok) {
          setErrorMessage(res.error.message);
          return;
        }
        const doc = res.data;
        setTabs((prev) => {
          if (prev.some((t) => t.relativePath === doc.relativePath)) {
            return prev;
          }
          return [
            ...prev,
            {
              relativePath: doc.relativePath,
              absolutePath: doc.absolutePath,
              savedContent: doc.content,
              content: doc.content,
              mode: 'visual',
              past: [],
              future: [],
              updatedAt: doc.updatedAt,
            },
          ];
        });
        setActivePath(doc.relativePath);
        setView('editor');
      } catch {
        if (
          contextVersionRef.current === version &&
          fileReqRef.current === reqId
        ) {
          setErrorMessage('Erro inesperado ao ler arquivo Markdown.');
        }
      }
    },
    [effectiveScope, project, tabs],
  );

  const handleChangeLocation = async (memoryLocation: MemoryLocation) => {
    const bridge = window.agentControl;
    if (!bridge || !project || project.memoryLocation === memoryLocation) {
      return;
    }
    const version = contextVersionRef.current;
    setPendingOps((n) => n + 1);
    setErrorMessage(null);
    try {
      const res = await bridge.setContextLocation({
        projectId: project.id,
        memoryLocation,
      });
      if (contextVersionRef.current !== version) {
        return;
      }
      if (!res.ok) {
        setErrorMessage(res.error.message);
        return;
      }
      if (onProjectUpdated) {
        onProjectUpdated(res.data);
      } else {
        await loadStatus('project', res.data, { autoSwitchView: true });
      }
    } catch {
      if (contextVersionRef.current === version) {
        setErrorMessage('Erro inesperado ao alterar localização da memória.');
      }
    } finally {
      if (contextVersionRef.current === version) {
        setPendingOps((n) => Math.max(0, n - 1));
      }
    }
  };

  const handleInitStructure = async () => {
    const bridge = window.agentControl;
    if (!bridge) {
      return;
    }
    const version = contextVersionRef.current;
    const reqId = statusReqRef.current + 1;
    statusReqRef.current = reqId;
    setPendingOps((n) => n + 1);
    setErrorMessage(null);
    setFeedback(null);
    try {
      const res = await bridge.initContextStructure(
        effectiveScope === 'global'
          ? { scope: 'global' }
          : { scope: 'project', projectId: project?.id },
      );
      if (
        contextVersionRef.current !== version ||
        statusReqRef.current !== reqId
      ) {
        return;
      }
      if (!res.ok) {
        setErrorMessage(res.error.message);
        return;
      }
      setStatus(res.data);
      setFeedback('Estrutura de pastas criada (nenhum Markdown inventado).');
    } catch {
      if (
        contextVersionRef.current === version &&
        statusReqRef.current === reqId
      ) {
        setErrorMessage('Erro inesperado ao criar estrutura de pastas.');
      }
    } finally {
      if (contextVersionRef.current === version) {
        setPendingOps((n) => Math.max(0, n - 1));
      }
    }
  };

  const handleCreateFile = async () => {
    const bridge = window.agentControl;
    if (!bridge) {
      return;
    }
    const trimmed = newFilePath.trim();
    if (!trimmed) {
      return;
    }
    const normalized = trimmed.toLowerCase().endsWith('.md')
      ? trimmed
      : `${trimmed}.md`;
    const version = contextVersionRef.current;
    setSaving(true);
    setErrorMessage(null);
    try {
      const res = await bridge.writeContextFile(
        effectiveScope === 'global'
          ? {
              scope: 'global',
              relativePath: normalized,
              content: '',
              createOnly: true,
            }
          : {
              scope: 'project',
              projectId: project?.id,
              relativePath: normalized,
              content: '',
              createOnly: true,
            },
      );
      if (contextVersionRef.current !== version) {
        return;
      }
      if (!res.ok) {
        setErrorMessage(res.error.message);
        return;
      }
      const doc = res.data;
      setCreatingFile(false);
      setNewFilePath('');
      setTabs((prev) => [
        ...prev.filter((t) => t.relativePath !== doc.relativePath),
        {
          relativePath: doc.relativePath,
          absolutePath: doc.absolutePath,
          savedContent: doc.content,
          content: doc.content,
          mode: 'raw',
          past: [],
          future: [],
          updatedAt: doc.updatedAt,
        },
      ]);
      setActivePath(doc.relativePath);
      setView('editor');
      void loadStatus(effectiveScope, project);
    } catch {
      if (contextVersionRef.current === version) {
        setErrorMessage('Erro inesperado ao criar novo arquivo.');
      }
    } finally {
      if (contextVersionRef.current === version) {
        setSaving(false);
      }
    }
  };

  const handleChangeContent = (relativePath: string, nextContent: string) => {
    setFeedback(null);
    setTabs((prev) =>
      prev.map((tab) => {
        if (tab.relativePath !== relativePath || tab.content === nextContent) {
          return tab;
        }
        const nextPast = [...tab.past, tab.content].slice(-MAX_HISTORY_ENTRIES);
        return { ...tab, content: nextContent, past: nextPast, future: [] };
      }),
    );
  };

  const handleUndo = (relativePath: string) => {
    setTabs((prev) =>
      prev.map((tab) => {
        if (tab.relativePath !== relativePath || tab.past.length === 0) {
          return tab;
        }
        const previous = tab.past[tab.past.length - 1];
        if (previous === undefined) {
          return tab;
        }
        return {
          ...tab,
          content: previous,
          past: tab.past.slice(0, -1),
          future: [tab.content, ...tab.future].slice(0, MAX_HISTORY_ENTRIES),
        };
      }),
    );
  };

  const handleRedo = (relativePath: string) => {
    setTabs((prev) =>
      prev.map((tab) => {
        if (tab.relativePath !== relativePath || tab.future.length === 0) {
          return tab;
        }
        const next = tab.future[0];
        if (next === undefined) {
          return tab;
        }
        return {
          ...tab,
          content: next,
          past: [...tab.past, tab.content].slice(-MAX_HISTORY_ENTRIES),
          future: tab.future.slice(1),
        };
      }),
    );
  };

  const handleToggleMode = (relativePath: string) => {
    setTabs((prev) =>
      prev.map((tab) =>
        tab.relativePath === relativePath
          ? { ...tab, mode: tab.mode === 'visual' ? 'raw' : 'visual' }
          : tab,
      ),
    );
  };

  const handleSave = async (relativePath: string) => {
    const bridge = window.agentControl;
    const tab = tabs.find((t) => t.relativePath === relativePath);
    if (!bridge || !tab) {
      return;
    }
    const version = contextVersionRef.current;
    setSaving(true);
    setErrorMessage(null);
    setFeedback(null);
    try {
      const res = await bridge.writeContextFile(
        effectiveScope === 'global'
          ? { scope: 'global', relativePath, content: tab.content }
          : {
              scope: 'project',
              projectId: project?.id,
              relativePath,
              content: tab.content,
            },
      );
      if (contextVersionRef.current !== version) {
        return;
      }
      if (!res.ok) {
        setErrorMessage(res.error.message);
        return;
      }
      const doc = res.data;
      setTabs((prev) =>
        prev.map((item) =>
          item.relativePath === relativePath
            ? {
                ...item,
                savedContent: doc.content,
                updatedAt: doc.updatedAt,
              }
            : item,
        ),
      );
      setFeedback('Salvo.');
      void loadStatus(effectiveScope, project);
    } catch {
      if (contextVersionRef.current === version) {
        setErrorMessage('Erro inesperado ao salvar arquivo Markdown.');
      }
    } finally {
      if (contextVersionRef.current === version) {
        setSaving(false);
      }
    }
  };

  const handleReload = async (relativePath: string) => {
    const bridge = window.agentControl;
    if (!bridge) {
      return;
    }
    const version = contextVersionRef.current;
    setSaving(true);
    setErrorMessage(null);
    try {
      const res = await bridge.readContextFile(
        effectiveScope === 'global'
          ? { scope: 'global', relativePath }
          : { scope: 'project', projectId: project?.id, relativePath },
      );
      if (contextVersionRef.current !== version) {
        return;
      }
      if (!res.ok) {
        setErrorMessage(res.error.message);
        return;
      }
      const doc = res.data;
      setTabs((prev) =>
        prev.map((item) =>
          item.relativePath === relativePath
            ? {
                ...item,
                savedContent: doc.content,
                content: doc.content,
                past: [],
                future: [],
                updatedAt: doc.updatedAt,
              }
            : item,
        ),
      );
      setFeedback('Recarregado do disco.');
    } catch {
      if (contextVersionRef.current === version) {
        setErrorMessage('Erro inesperado ao recarregar arquivo.');
      }
    } finally {
      if (contextVersionRef.current === version) {
        setSaving(false);
      }
    }
  };

  const handleCloseTab = (relativePath: string) => {
    const remaining = tabs.filter((t) => t.relativePath !== relativePath);
    setTabs(remaining);
    setActivePath((current) =>
      current === relativePath
        ? (remaining[remaining.length - 1]?.relativePath ?? null)
        : current,
    );
    if (activePath === relativePath) {
      setAiEditOpen(false);
    }
  };

  const handleCopyRaw = async (relativePath: string) => {
    const tab = tabs.find((t) => t.relativePath === relativePath);
    if (!tab) {
      return;
    }
    const version = contextVersionRef.current;
    const ok = await copyToClipboard(tab.content);
    if (contextVersionRef.current !== version) {
      return;
    }
    setFeedback(
      ok
        ? 'Markdown bruto copiado.'
        : 'Área de transferência indisponível neste ambiente.',
    );
  };

  const handleValidateConsistency = async () => {
    const bridge = window.agentControl;
    if (!bridge || !project) {
      return;
    }
    const version = contextVersionRef.current;
    const reqId = consistencyReqRef.current + 1;
    consistencyReqRef.current = reqId;
    setPendingOps((n) => n + 1);
    setErrorMessage(null);
    try {
      const res = await bridge.validateContextConsistency({
        projectId: project.id,
      });
      if (
        contextVersionRef.current !== version ||
        consistencyReqRef.current !== reqId
      ) {
        return;
      }
      if (!res.ok) {
        setErrorMessage(res.error.message);
        return;
      }
      setConsistency(res.data);
      setView('consistency');
    } catch {
      if (
        contextVersionRef.current === version &&
        consistencyReqRef.current === reqId
      ) {
        setErrorMessage('Erro inesperado ao validar consistência da memória.');
      }
    } finally {
      if (contextVersionRef.current === version) {
        setPendingOps((n) => Math.max(0, n - 1));
      }
    }
  };

  const customFiles =
    status?.files.filter((f) => f.slotKind === 'custom') ?? [];
  const requiredSlots =
    status?.slots.filter((s) => s.kind === 'required') ?? [];
  const optionalSlots =
    status?.slots.filter((s) => s.kind === 'optional') ?? [];
  const recommendedSlots =
    status?.slots.filter((s) => s.kind === 'recommended') ?? [];

  return (
    <div className="memory-workspace">
      <aside className="memory-sidebar" aria-label="Navegação da memória">
        <div className="files-block">
          <div className="rail-section-header">
            <BookOpenIcon size={14} />
            <h2 className="panel-heading">Memória Operacional</h2>
          </div>

          <fieldset className="memory-segmented" aria-label="Escopo da memória">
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

          {effectiveScope === 'project' && project && (
            <label className="memory-location-label">
              <span className="memory-field-caption">Localização</span>
              <select
                className="memory-location-select"
                aria-label="Localização da memória do projeto"
                value={project.memoryLocation}
                disabled={busy}
                onChange={(e) =>
                  void handleChangeLocation(e.target.value as MemoryLocation)
                }
              >
                <option value="project">No projeto (.agent-control/)</option>
                <option value="central">Pasta central</option>
              </select>
            </label>
          )}

          {status && (
            <p
              className="memory-root-path tabular"
              title={status.memoryRootPath}
            >
              {status.memoryRootPath}
            </p>
          )}

          {status && effectiveScope === 'project' && (
            <div className="memory-progress-row">
              <span className="tabular">
                {status.requiredPresent}/{status.requiredTotal} arquivos mínimos
              </span>
              <span
                className={
                  status.onboardingCompleted
                    ? 'module-badge module-badge--active tabular'
                    : 'module-badge tabular'
                }
              >
                {status.onboardingCompleted ? 'Concluído' : 'Pendente'}
              </span>
            </div>
          )}

          <div className="memory-sidebar-actions">
            <button
              type="button"
              className={
                view === 'onboarding'
                  ? 'rail-action-btn rail-action-btn--primary'
                  : 'rail-action-btn'
              }
              onClick={() => setView('onboarding')}
            >
              Onboarding
            </button>
            {effectiveScope === 'project' && project && (
              <button
                type="button"
                className={
                  view === 'consistency'
                    ? 'rail-action-btn rail-action-btn--primary'
                    : 'rail-action-btn'
                }
                disabled={busy}
                onClick={() => void handleValidateConsistency()}
              >
                Validar consistência
              </button>
            )}
            <button
              type="button"
              className="rail-action-btn"
              disabled={busy || saving}
              onClick={() => setCreatingFile((prev) => !prev)}
            >
              Novo arquivo
            </button>
            <button
              type="button"
              className="rail-action-btn"
              disabled={busy}
              onClick={() => void loadStatus(effectiveScope, project)}
            >
              Atualizar
            </button>
          </div>

          {creatingFile && (
            <form
              className="memory-new-file-form"
              onSubmit={(e) => {
                e.preventDefault();
                void handleCreateFile();
              }}
            >
              <input
                type="text"
                className="memory-new-file-input tabular"
                aria-label="Caminho do novo arquivo Markdown"
                placeholder="ex.: notes/ideias.md"
                value={newFilePath}
                onChange={(e) => setNewFilePath(e.target.value)}
              />
              <button
                type="submit"
                className="rail-action-btn rail-action-btn--primary"
                disabled={saving || newFilePath.trim().length === 0}
              >
                Criar
              </button>
            </form>
          )}

          {errorMessage && (
            <p className="rail-error" role="alert">
              {errorMessage}
            </p>
          )}
          {status?.truncated && (
            <p className="memory-field-caption" role="status">
              Listagem truncada (limite de arquivos ou profundidade atingido).
            </p>
          )}
        </div>

        <div className="files-block files-block--tree">
          {effectiveScope === 'project' ? (
            <>
              <h3 className="memory-group-title">Mínimos (7)</h3>
              <ul className="tree-list">
                {requiredSlots.map((slot) => (
                  <li key={slot.relativePath}>
                    <button
                      type="button"
                      className={
                        view === 'editor' && activePath === slot.relativePath
                          ? 'tree-file-btn tree-file-btn--active'
                          : 'tree-file-btn'
                      }
                      disabled={
                        slot.status === 'missing' || slot.status === 'too_large'
                      }
                      title={slot.purpose}
                      onClick={() => void handleOpenFile(slot.relativePath)}
                    >
                      <span className="tree-file-name tabular">
                        {slot.relativePath}
                      </span>
                      <span
                        className={`memory-slot-status memory-slot-status--${slot.status} tabular`}
                      >
                        {SLOT_STATUS_LABELS[slot.status]}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>

              <h3 className="memory-group-title">Complementares (4)</h3>
              <ul className="tree-list">
                {optionalSlots.map((slot) => (
                  <li key={slot.relativePath}>
                    <button
                      type="button"
                      className={
                        view === 'editor' && activePath === slot.relativePath
                          ? 'tree-file-btn tree-file-btn--active'
                          : 'tree-file-btn'
                      }
                      disabled={
                        slot.status === 'missing' || slot.status === 'too_large'
                      }
                      title={slot.purpose}
                      onClick={() => void handleOpenFile(slot.relativePath)}
                    >
                      <span className="tree-file-name tabular">
                        {slot.relativePath}
                      </span>
                      <span
                        className={`memory-slot-status memory-slot-status--${slot.status} tabular`}
                      >
                        {SLOT_STATUS_LABELS[slot.status]}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <>
              <h3 className="memory-group-title">Recomendados (3)</h3>
              <ul className="tree-list">
                {recommendedSlots.map((slot) => (
                  <li key={slot.relativePath}>
                    <button
                      type="button"
                      className={
                        view === 'editor' && activePath === slot.relativePath
                          ? 'tree-file-btn tree-file-btn--active'
                          : 'tree-file-btn'
                      }
                      disabled={
                        slot.status === 'missing' || slot.status === 'too_large'
                      }
                      title={slot.purpose}
                      onClick={() => void handleOpenFile(slot.relativePath)}
                    >
                      <span className="tree-file-name tabular">
                        {slot.relativePath}
                      </span>
                      <span
                        className={`memory-slot-status memory-slot-status--${slot.status} tabular`}
                      >
                        {SLOT_STATUS_LABELS[slot.status]}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}

          {customFiles.length > 0 && (
            <>
              <h3 className="memory-group-title">
                Outros arquivos ({customFiles.length})
              </h3>
              <ul className="tree-list">
                {customFiles.map((file) => (
                  <li key={file.relativePath}>
                    <button
                      type="button"
                      className={
                        view === 'editor' && activePath === file.relativePath
                          ? 'tree-file-btn tree-file-btn--active'
                          : 'tree-file-btn'
                      }
                      onClick={() => void handleOpenFile(file.relativePath)}
                    >
                      <span className="tree-file-name tabular">
                        {file.relativePath}
                      </span>
                      <span className="tree-file-meta tabular">
                        {file.sizeBytes} B
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      </aside>

      <div className="memory-main">
        {view === 'onboarding' && status && (
          <section
            className="memory-detail-pane"
            aria-label="Onboarding de memória operacional"
          >
            <div className="diff-header">
              <h2 className="panel-heading diff-header-title">
                Onboarding de Memória ·{' '}
                {effectiveScope === 'global'
                  ? 'Contexto Global'
                  : (project?.name ?? 'Projeto')}
              </h2>
              <button
                type="button"
                className="rail-action-btn rail-action-btn--primary"
                disabled={busy}
                onClick={() => void handleInitStructure()}
              >
                Criar estrutura de pastas
              </button>
            </div>

            <p className="diagnostics-message">
              Cria apenas a estrutura de diretórios, sem gerar conteúdo
              automático. Copie o prompt abaixo para seu agente, revise as
              alterações e clique em <strong>Atualizar</strong>.
            </p>

            <div className="diff-state-card">
              <span className="diff-state-title">Diretório absoluto</span>
              <code className="command-text tabular">
                {status.memoryRootPath}
              </code>
              <span className="memory-field-caption">
                Estrutura de pastas:{' '}
                {status.directoriesExist ? 'criada' : 'ainda não criada'}
              </span>
            </div>

            <p
              className={
                feedback ? 'memory-feedback' : 'memory-feedback sr-only'
              }
              role="status"
            >
              {feedback ?? ''}
            </p>

            <div className="memory-prompt-block">
              <div className="diagnostics-header">
                <h3 className="panel-heading">Prompt de onboarding</h3>
                <button
                  type="button"
                  className="rail-action-btn"
                  onClick={() => {
                    const version = contextVersionRef.current;
                    void copyToClipboard(status.onboardingPrompt).then((ok) => {
                      if (contextVersionRef.current === version) {
                        setFeedback(
                          ok
                            ? 'Prompt de onboarding copiado.'
                            : 'Área de transferência indisponível.',
                        );
                      }
                    });
                  }}
                >
                  Copiar prompt
                </button>
              </div>
              <pre className="memory-prompt-pre tabular">
                {status.onboardingPrompt}
              </pre>
            </div>
          </section>
        )}

        {view === 'consistency' && (
          <section
            className="memory-detail-pane"
            aria-label="Diagnóstico de consistência da memória"
          >
            <div className="diff-header">
              <h2 className="panel-heading diff-header-title">
                Validação de consistência
              </h2>
              <button
                type="button"
                className="rail-action-btn"
                disabled={busy || !project}
                onClick={() => void handleValidateConsistency()}
              >
                Revalidar
              </button>
            </div>

            {consistency ? (
              <>
                <p className="diagnostics-message tabular">
                  {consistency.filesChecked} arquivos analisados ·{' '}
                  {consistency.findings.length}{' '}
                  {consistency.findings.length === 1
                    ? 'divergência'
                    : 'divergências'}
                </p>

                <p
                  className={
                    feedback ? 'memory-feedback' : 'memory-feedback sr-only'
                  }
                  role="status"
                >
                  {feedback ?? ''}
                </p>

                {consistency.findings.length === 0 ? (
                  <div className="diff-state-card">
                    <span className="diff-state-title">
                      Nenhuma divergência detectada
                    </span>
                    <span className="memory-field-caption">
                      Arquivos mínimos, caminhos, comandos `npm run` e versões
                      citadas estão consistentes com o estado atual do projeto.
                    </span>
                  </div>
                ) : (
                  <ul className="memory-findings-list">
                    {consistency.findings.map((finding) => (
                      <li key={finding.id} className="inspector-card">
                        <div className="inspector-card-top">
                          <span className="source-badge source-badge--harness tabular">
                            {CATEGORY_LABELS[finding.category]}
                          </span>
                          <span className="tree-file-meta tabular">
                            {finding.documentPath}
                          </span>
                        </div>
                        <p className="inspector-summary">{finding.message}</p>
                        {finding.reference && (
                          <code className="command-text tabular">
                            {finding.reference}
                          </code>
                        )}
                        <div>
                          <button
                            type="button"
                            className="rail-action-btn"
                            disabled={
                              !status?.files.some(
                                (f) =>
                                  f.relativePath === finding.documentPath &&
                                  f.sizeBytes <= 512 * 1024,
                              )
                            }
                            onClick={() =>
                              void handleOpenFile(finding.documentPath)
                            }
                          >
                            Abrir no editor
                          </button>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}

                {consistency.findings.length > 0 && (
                  <div className="memory-prompt-block">
                    <div className="diagnostics-header">
                      <h3 className="panel-heading">Prompt de reconciliação</h3>
                      <button
                        type="button"
                        className="rail-action-btn"
                        onClick={() => {
                          const version = contextVersionRef.current;
                          void copyToClipboard(
                            consistency.reconciliationPrompt,
                          ).then((ok) => {
                            if (contextVersionRef.current === version) {
                              setFeedback(
                                ok
                                  ? 'Prompt de reconciliação copiado.'
                                  : 'Área de transferência indisponível.',
                              );
                            }
                          });
                        }}
                      >
                        Copiar prompt
                      </button>
                    </div>
                    <pre className="memory-prompt-pre tabular">
                      {consistency.reconciliationPrompt}
                    </pre>
                  </div>
                )}
              </>
            ) : (
              <p className="diagnostics-message">
                Execute Validar consistência para verificar referências e
                comandos do projeto.
              </p>
            )}
          </section>
        )}

        {view === 'editor' &&
          (() => {
            const activeMemoryTab =
              tabs.find((t) => t.relativePath === activePath) ?? null;
            return (
              <>
                {activeMemoryTab && (
                  <div className="skills-action-strip">
                    <span className="memory-field-caption tabular">
                      Memória · {activeMemoryTab.relativePath}
                    </span>
                    <div className="memory-editor-actions">
                      <button
                        type="button"
                        className="rail-action-btn"
                        disabled={saving}
                        onClick={() => setAiEditOpen((prev) => !prev)}
                      >
                        <SparklesIcon size={12} /> Editar com IA
                      </button>
                    </div>
                  </div>
                )}
                {activeMemoryTab && aiEditOpen && (
                  <AiAssistedEditBar
                    key={`${contextKey}:${activeMemoryTab.relativePath}`}
                    targetKind="memory"
                    documentPath={activeMemoryTab.relativePath}
                    currentMarkdown={activeMemoryTab.content}
                    projectName={project?.name ?? null}
                    onApply={(updated) => {
                      handleChangeContent(
                        activeMemoryTab.relativePath,
                        updated,
                      );
                      setFeedback(
                        'Alteração da IA aplicada ao editor (use Salvar para gravar ou Desfazer para reverter).',
                      );
                    }}
                    onClose={() => setAiEditOpen(false)}
                  />
                )}
                <MarkdownEditorPane
                  tabs={tabs}
                  activePath={activePath}
                  saving={saving}
                  feedback={feedback}
                  onSelectTab={(path) => {
                    setActivePath(path);
                    setAiEditOpen(false);
                  }}
                  onCloseTab={handleCloseTab}
                  onChangeContent={handleChangeContent}
                  onUndo={handleUndo}
                  onRedo={handleRedo}
                  onToggleMode={handleToggleMode}
                  onSave={(path) => void handleSave(path)}
                  onReload={(path) => void handleReload(path)}
                  onCopyRaw={(path) => void handleCopyRaw(path)}
                  onOpenRelativeLink={(fromPath, href) => {
                    const target = resolveRelativeLinkPath(fromPath, href);
                    if (target) {
                      void handleOpenFile(target);
                    }
                  }}
                />
              </>
            );
          })()}
      </div>
    </div>
  );
}
