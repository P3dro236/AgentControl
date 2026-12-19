import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  type SkillTransferMode,
  STANDARD_SKILL_CATEGORIES,
} from '../../core/domain/skills';
import { AiAssistedEditBar } from '../../shared/components/AiAssistedEditBar';
import { SparklesIcon, TerminalIcon } from '../../shared/components/Icons';
import {
  MarkdownEditorPane,
  type OpenMarkdownTab,
} from '../../shared/components/MarkdownEditorPane';
import type {
  ProjectRecord,
  SkillDocument,
  SkillScope,
  SkillSummary,
  SkillsLibraryReport,
} from '../../shared/ipc/contracts';
import { AiCreateSkillPanel } from './AiCreateSkillPanel';
import { SkillsTerminalPanel } from './SkillsTerminalPanel';

const MAX_HISTORY_ENTRIES = 100;
const MAX_CACHED_CONTEXTS = 10;
const CUSTOM_CATEGORY_VALUE = '__custom__';

interface CachedTabs {
  readonly tabs: readonly OpenMarkdownTab[];
  readonly activePath: string | null;
}

interface SkillsWorkspacePanelProps {
  readonly project: ProjectRecord | null;
  readonly openCreateSkillSignal?: number;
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

export function SkillsWorkspacePanel({
  project,
  openCreateSkillSignal = 0,
}: SkillsWorkspacePanelProps) {
  const [scope, setScope] = useState<SkillScope>(
    project ? 'project' : 'global',
  );
  const [report, setReport] = useState<SkillsLibraryReport | null>(null);
  const [tabs, setTabs] = useState<readonly OpenMarkdownTab[]>([]);
  const [activePath, setActivePath] = useState<string | null>(null);
  const [pendingOps, setPendingOps] = useState(0);
  const [saving, setSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [terminalOpen, setTerminalOpen] = useState(false);
  const [aiCreateOpen, setAiCreateOpen] = useState(false);
  const [aiEditOpen, setAiEditOpen] = useState(false);
  const lastCreateSignalRef = useRef(0);

  useEffect(() => {
    if (
      openCreateSkillSignal > 0 &&
      openCreateSkillSignal !== lastCreateSignalRef.current
    ) {
      lastCreateSignalRef.current = openCreateSkillSignal;
      setAiCreateOpen(true);
      setAiEditOpen(false);
    }
  }, [openCreateSkillSignal]);

  // Formulário inline: Nova skill
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState('');
  const [newCategory, setNewCategory] = useState('frontend');
  const [customCategory, setCustomCategory] = useState('');
  const [newDescription, setNewDescription] = useState('');

  // Painéis inline sobre a skill ativa
  const [activeAction, setActiveAction] = useState<
    'duplicate' | 'transfer' | 'delete' | null
  >(null);
  const [dupSlug, setDupSlug] = useState('');
  const [transferMode, setTransferMode] = useState<SkillTransferMode>('copy');
  const [transferSlug, setTransferSlug] = useState('');

  const busy = pendingOps > 0;
  const contextVersionRef = useRef(0);
  const listReqRef = useRef(0);
  const fileReqRef = useRef(0);
  const tabsByContextRef = useRef(new Map<string, CachedTabs>());
  const activeContextKeyRef = useRef<string | null>(null);

  const effectiveScope: SkillScope = project ? scope : 'global';
  const contextKey =
    effectiveScope === 'global' ? 'global' : `project:${project?.id ?? ''}`;

  const syncCache = useCallback(
    (
      key: string,
      nextTabs: readonly OpenMarkdownTab[],
      nextActive: string | null,
    ) => {
      const cache = tabsByContextRef.current;
      cache.delete(key);
      if (nextTabs.length > 0) {
        cache.set(key, { tabs: nextTabs, activePath: nextActive });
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

  const effectiveActivePath = tabs.some((t) => t.relativePath === activePath)
    ? activePath
    : (tabs[tabs.length - 1]?.relativePath ?? null);

  useEffect(() => {
    if (activeContextKeyRef.current === contextKey) {
      syncCache(contextKey, tabs, effectiveActivePath);
    }
  }, [contextKey, tabs, effectiveActivePath, syncCache]);

  const loadLibrary = useCallback(
    async (targetScope: SkillScope, targetProject: ProjectRecord | null) => {
      const bridge = window.agentControl;
      if (!bridge) {
        return;
      }
      if (targetScope === 'project' && !targetProject) {
        return;
      }
      const version = contextVersionRef.current;
      const reqId = listReqRef.current + 1;
      listReqRef.current = reqId;
      setPendingOps((n) => n + 1);
      setErrorMessage(null);
      try {
        const res = await bridge.listSkills(
          targetScope === 'global'
            ? { scope: 'global' }
            : { scope: 'project', projectId: targetProject?.id },
        );
        if (
          contextVersionRef.current !== version ||
          listReqRef.current !== reqId
        ) {
          return;
        }
        if (!res.ok) {
          setReport(null);
          setErrorMessage(res.error.message);
          return;
        }
        setReport(res.data);
      } catch {
        if (
          contextVersionRef.current === version &&
          listReqRef.current === reqId
        ) {
          setErrorMessage('Erro inesperado ao carregar biblioteca de skills.');
        }
      } finally {
        if (contextVersionRef.current === version) {
          setPendingOps((n) => Math.max(0, n - 1));
        }
      }
    },
    [],
  );

  // biome-ignore lint/correctness/useExhaustiveDependencies: contextKey encapsula escopo e projeto.
  useEffect(() => {
    const previousContextKey = activeContextKeyRef.current;
    contextVersionRef.current += 1;
    listReqRef.current += 1;
    fileReqRef.current += 1;
    activeContextKeyRef.current = contextKey;

    const restored = tabsByContextRef.current.get(contextKey) ?? {
      tabs: [],
      activePath: null,
    };
    setTabs(restored.tabs);
    setActivePath(restored.activePath);
    setReport(null);
    setPendingOps(0);
    setSaving(false);
    setErrorMessage(null);
    setFeedback(null);
    setCreating(false);
    setActiveAction(null);
    if (previousContextKey !== null && previousContextKey !== contextKey) {
      setAiCreateOpen(false);
    }
    setAiEditOpen(false);

    void loadLibrary(effectiveScope, project);

    return () => {
      contextVersionRef.current += 1;
    };
  }, [contextKey, loadLibrary]);

  const groupedSkills = useMemo(() => {
    const map = new Map<string, SkillSummary[]>();
    for (const skill of report?.skills ?? []) {
      const bucket = map.get(skill.categoryLabel);
      if (bucket) {
        bucket.push(skill);
      } else {
        map.set(skill.categoryLabel, [skill]);
      }
    }
    return [...map.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [report]);

  const conflictSlugs = useMemo(
    () => new Set((report?.conflicts ?? []).map((c) => c.slug.toLowerCase())),
    [report],
  );

  const activeSkill = useMemo(
    () =>
      report?.skills.find((s) => s.relativePath === effectiveActivePath) ??
      null,
    [report, effectiveActivePath],
  );

  const handleOpenSkill = async (relativePath: string) => {
    const bridge = window.agentControl;
    if (!bridge) {
      return;
    }
    if (tabs.some((t) => t.relativePath === relativePath)) {
      fileReqRef.current += 1;
      setActivePath(relativePath);
      setActiveAction(null);
      return;
    }
    const version = contextVersionRef.current;
    const reqId = fileReqRef.current + 1;
    fileReqRef.current = reqId;
    setErrorMessage(null);
    try {
      const res = await bridge.readSkill(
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
      setTabs((prev) =>
        prev.some((t) => t.relativePath === doc.relativePath)
          ? prev
          : [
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
            ],
      );
      setActivePath(doc.relativePath);
      setActiveAction(null);
    } catch {
      if (
        contextVersionRef.current === version &&
        fileReqRef.current === reqId
      ) {
        setErrorMessage('Erro inesperado ao ler SKILL.md.');
      }
    }
  };

  const handleCreateSkill = async () => {
    const bridge = window.agentControl;
    if (!bridge) {
      return;
    }
    const categoryValue =
      newCategory === CUSTOM_CATEGORY_VALUE
        ? customCategory.trim()
        : newCategory;
    if (!newName.trim() || !categoryValue) {
      return;
    }
    const version = contextVersionRef.current;
    setSaving(true);
    setErrorMessage(null);
    setFeedback(null);
    try {
      const res = await bridge.createSkill(
        effectiveScope === 'global'
          ? {
              scope: 'global',
              name: newName.trim(),
              category: categoryValue,
              ...(newDescription.trim()
                ? { description: newDescription.trim() }
                : {}),
            }
          : {
              scope: 'project',
              projectId: project?.id,
              name: newName.trim(),
              category: categoryValue,
              ...(newDescription.trim()
                ? { description: newDescription.trim() }
                : {}),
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
      setCreating(false);
      setNewName('');
      setCustomCategory('');
      setNewDescription('');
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
      setFeedback('Skill criada.');
      void loadLibrary(effectiveScope, project);
    } catch {
      if (contextVersionRef.current === version) {
        setErrorMessage('Erro inesperado ao criar skill.');
      }
    } finally {
      if (contextVersionRef.current === version) {
        setSaving(false);
      }
    }
  };

  const handleImportSkill = async () => {
    const bridge = window.agentControl;
    if (!bridge) {
      return;
    }
    const version = contextVersionRef.current;
    setPendingOps((n) => n + 1);
    setErrorMessage(null);
    setFeedback(null);
    try {
      const res = await bridge.importSkill(
        effectiveScope === 'global'
          ? { scope: 'global' }
          : { scope: 'project', projectId: project?.id },
      );
      if (contextVersionRef.current !== version) {
        return;
      }
      if (!res.ok) {
        setErrorMessage(res.error.message);
        return;
      }
      if (!res.data.canceled) {
        const doc = res.data.document;
        setTabs((prev) => [
          ...prev.filter((t) => t.relativePath !== doc.relativePath),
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
        ]);
        setActivePath(doc.relativePath);
        setFeedback(`Skill importada em ${doc.relativePath}.`);
        void loadLibrary(effectiveScope, project);
      }
    } catch {
      if (contextVersionRef.current === version) {
        setErrorMessage('Erro inesperado ao importar skill.');
      }
    } finally {
      if (contextVersionRef.current === version) {
        setPendingOps((n) => Math.max(0, n - 1));
      }
    }
  };

  const handleExportSkill = async (relativePath: string) => {
    const bridge = window.agentControl;
    if (!bridge) {
      return;
    }
    const version = contextVersionRef.current;
    setErrorMessage(null);
    setFeedback(null);
    try {
      const res = await bridge.exportSkill(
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
      if (!res.data.canceled) {
        setFeedback('Skill exportada.');
      }
    } catch {
      if (contextVersionRef.current === version) {
        setErrorMessage('Erro inesperado ao exportar skill.');
      }
    }
  };

  const handleDuplicateSkill = async () => {
    const bridge = window.agentControl;
    if (!bridge || !activeSkill || !dupSlug.trim()) {
      return;
    }
    const version = contextVersionRef.current;
    setSaving(true);
    setErrorMessage(null);
    setFeedback(null);
    try {
      const res = await bridge.duplicateSkill(
        effectiveScope === 'global'
          ? {
              scope: 'global',
              relativePath: activeSkill.relativePath,
              targetSlug: dupSlug.trim(),
            }
          : {
              scope: 'project',
              projectId: project?.id,
              relativePath: activeSkill.relativePath,
              targetSlug: dupSlug.trim(),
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
      setActiveAction(null);
      setDupSlug('');
      setTabs((prev) => [
        ...prev.filter((t) => t.relativePath !== doc.relativePath),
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
      ]);
      setActivePath(doc.relativePath);
      setFeedback(`Duplicada em ${doc.relativePath}.`);
      void loadLibrary(effectiveScope, project);
    } catch {
      if (contextVersionRef.current === version) {
        setErrorMessage('Erro inesperado ao duplicar skill.');
      }
    } finally {
      if (contextVersionRef.current === version) {
        setSaving(false);
      }
    }
  };

  const handleTransferSkill = async () => {
    const bridge = window.agentControl;
    if (!bridge || !activeSkill || !project) {
      return;
    }
    const activeTabIsDirty =
      activeTab !== null && activeTab.content !== activeTab.savedContent;
    if (transferMode === 'move' && activeTabIsDirty) {
      setErrorMessage(
        'Salve ou descarte as alterações não salvas antes de mover a skill.',
      );
      return;
    }
    const targetScope: SkillScope =
      effectiveScope === 'project' ? 'global' : 'project';
    const version = contextVersionRef.current;
    setSaving(true);
    setErrorMessage(null);
    setFeedback(null);
    try {
      const res = await bridge.transferSkill({
        sourceScope: effectiveScope,
        targetScope,
        projectId: project.id,
        relativePath: activeSkill.relativePath,
        mode: transferMode,
        ...(transferSlug.trim() ? { targetSlug: transferSlug.trim() } : {}),
      });
      if (contextVersionRef.current !== version) {
        return;
      }
      if (!res.ok) {
        setErrorMessage(res.error.message);
        return;
      }
      setActiveAction(null);
      setTransferSlug('');
      if (transferMode === 'move') {
        handleCloseTab(activeSkill.relativePath);
      }
      const targetLabel = targetScope === 'global' ? 'Global' : 'Projeto';
      setFeedback(
        transferMode === 'move'
          ? `Skill movida para ${targetLabel}.`
          : activeTabIsDirty
            ? `Cópia criada em ${targetLabel} (versão salva em disco).`
            : `Skill copiada para ${targetLabel}.`,
      );
      void loadLibrary(effectiveScope, project);
    } catch {
      if (contextVersionRef.current === version) {
        setErrorMessage('Erro inesperado ao transferir skill.');
      }
    } finally {
      if (contextVersionRef.current === version) {
        setSaving(false);
      }
    }
  };

  const handleDeleteSkill = async () => {
    const bridge = window.agentControl;
    if (!bridge || !activeSkill) {
      return;
    }
    const version = contextVersionRef.current;
    setSaving(true);
    setErrorMessage(null);
    setFeedback(null);
    try {
      const res = await bridge.deleteSkill(
        effectiveScope === 'global'
          ? {
              scope: 'global',
              relativePath: activeSkill.relativePath,
              confirmed: true,
            }
          : {
              scope: 'project',
              projectId: project?.id,
              relativePath: activeSkill.relativePath,
              confirmed: true,
            },
      );
      if (contextVersionRef.current !== version) {
        return;
      }
      if (!res.ok) {
        setErrorMessage(res.error.message);
        return;
      }
      setActiveAction(null);
      handleCloseTab(activeSkill.relativePath);
      setFeedback('Skill excluída.');
      void loadLibrary(effectiveScope, project);
    } catch {
      if (contextVersionRef.current === version) {
        setErrorMessage('Erro inesperado ao excluir skill.');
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
        return {
          ...tab,
          content: nextContent,
          past: [...tab.past, tab.content].slice(-MAX_HISTORY_ENTRIES),
          future: [],
        };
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
      const res = await bridge.writeSkill(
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
            ? { ...item, savedContent: doc.content, updatedAt: doc.updatedAt }
            : item,
        ),
      );
      setFeedback('Salvo.');
      void loadLibrary(effectiveScope, project);
    } catch {
      if (contextVersionRef.current === version) {
        setErrorMessage('Erro inesperado ao salvar skill.');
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
      const res = await bridge.readSkill(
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
                past:
                  item.content !== item.savedContent
                    ? [...item.past, item.content].slice(-MAX_HISTORY_ENTRIES)
                    : [],
                future: [],
                updatedAt: doc.updatedAt,
              }
            : item,
        ),
      );
      setFeedback('Recarregado do disco.');
    } catch {
      if (contextVersionRef.current === version) {
        setErrorMessage('Erro inesperado ao recarregar skill.');
      }
    } finally {
      if (contextVersionRef.current === version) {
        setSaving(false);
      }
    }
  };

  const handleCloseTab = (relativePath: string) => {
    setTabs((prev) => prev.filter((t) => t.relativePath !== relativePath));
    setActivePath((current) => (current === relativePath ? null : current));
    if (effectiveActivePath === relativePath) {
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
      ok ? 'Markdown bruto copiado.' : 'Área de transferência indisponível.',
    );
  };

  const handleAiSkillCreated = (
    doc: SkillDocument,
    createdScope: SkillScope,
  ) => {
    const newTab: OpenMarkdownTab = {
      relativePath: doc.relativePath,
      absolutePath: doc.absolutePath,
      savedContent: doc.content,
      content: doc.content,
      mode: 'visual',
      past: [],
      future: [],
      updatedAt: doc.updatedAt,
    };
    const targetKey =
      createdScope === 'global'
        ? 'global'
        : `project:${doc.projectId ?? project?.id ?? ''}`;
    setAiCreateOpen(false);
    setAiEditOpen(false);
    if (targetKey !== activeContextKeyRef.current) {
      const existing = tabsByContextRef.current.get(targetKey)?.tabs ?? [];
      syncCache(
        targetKey,
        [
          ...existing.filter((t) => t.relativePath !== doc.relativePath),
          newTab,
        ],
        doc.relativePath,
      );
      if (createdScope === 'global' || doc.projectId === project?.id) {
        setScope(createdScope);
      }
      return;
    }
    setTabs((prev) => [
      ...prev.filter((t) => t.relativePath !== doc.relativePath),
      newTab,
    ]);
    setActivePath(doc.relativePath);
    setFeedback(`Skill criada com IA em ${doc.relativePath}.`);
    void loadLibrary(createdScope, project);
  };

  const activeTab =
    tabs.find((t) => t.relativePath === effectiveActivePath) ?? null;

  return (
    <div className="memory-workspace">
      <aside className="memory-sidebar" aria-label="Biblioteca de skills">
        <div className="files-block">
          <fieldset
            className="memory-segmented"
            aria-label="Escopo da biblioteca de skills"
            title={report?.rootPath}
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

          <div className="memory-sidebar-actions">
            <button
              type="button"
              className="rail-action-btn rail-action-btn--primary"
              disabled={busy || saving}
              onClick={() => setCreating((prev) => !prev)}
            >
              Nova skill
            </button>
            <button
              type="button"
              className="rail-action-btn"
              disabled={busy || saving}
              onClick={() => {
                setAiCreateOpen((prev) => !prev);
                setAiEditOpen(false);
              }}
            >
              <SparklesIcon size={12} /> Criar com IA
            </button>
            <button
              type="button"
              className="rail-action-btn"
              disabled={busy || saving}
              onClick={() => void handleImportSkill()}
            >
              Importar
            </button>
            <button
              type="button"
              className="rail-action-btn"
              onClick={() => setTerminalOpen((prev) => !prev)}
            >
              <TerminalIcon size={12} /> Terminal
            </button>
            <button
              type="button"
              className="rail-action-btn"
              disabled={busy}
              onClick={() => void loadLibrary(effectiveScope, project)}
            >
              Atualizar
            </button>
          </div>

          {creating && (
            <form
              className="skills-create-form"
              onSubmit={(e) => {
                e.preventDefault();
                void handleCreateSkill();
              }}
            >
              <input
                type="text"
                className="memory-new-file-input"
                aria-label="Nome da nova skill"
                placeholder="Nome (ex.: React A11y)"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
              />
              <select
                className="memory-location-select"
                aria-label="Categoria da nova skill"
                value={newCategory}
                onChange={(e) => setNewCategory(e.target.value)}
              >
                {STANDARD_SKILL_CATEGORIES.map((cat) => (
                  <option key={cat.id} value={cat.folderSlug}>
                    {cat.label}
                  </option>
                ))}
                <option value={CUSTOM_CATEGORY_VALUE}>Outra…</option>
              </select>
              {newCategory === CUSTOM_CATEGORY_VALUE && (
                <input
                  type="text"
                  className="memory-new-file-input"
                  aria-label="Nome da categoria personalizada"
                  placeholder="ex.: Data Science"
                  value={customCategory}
                  onChange={(e) => setCustomCategory(e.target.value)}
                />
              )}
              <input
                type="text"
                className="memory-new-file-input"
                aria-label="Descrição da nova skill"
                placeholder="Descrição (opcional)"
                value={newDescription}
                onChange={(e) => setNewDescription(e.target.value)}
              />
              <button
                type="submit"
                className="rail-action-btn rail-action-btn--primary"
                disabled={
                  saving ||
                  newName.trim().length === 0 ||
                  (newCategory === CUSTOM_CATEGORY_VALUE &&
                    customCategory.trim().length === 0)
                }
              >
                Criar skill
              </button>
            </form>
          )}

          {errorMessage && (
            <p className="rail-error" role="alert">
              {errorMessage}
            </p>
          )}

          {report?.truncated && (
            <p className="memory-field-caption" role="status">
              Listagem truncada.
            </p>
          )}

          {report && report.conflicts.length > 0 && (
            <div className="skills-conflicts-box" role="status">
              <strong className="skills-conflicts-title tabular">
                Conflitos detectados ({report.conflicts.length})
              </strong>
              <ul className="skills-conflicts-list">
                {report.conflicts.map((conflict) => (
                  <li key={conflict.id}>{conflict.message}</li>
                ))}
              </ul>
            </div>
          )}
        </div>

        <div className="files-block files-block--tree">
          {groupedSkills.length === 0 ? (
            <p className="memory-field-caption">Sem skills.</p>
          ) : (
            groupedSkills.map(([categoryLabel, skills]) => (
              <div key={categoryLabel}>
                <h3 className="memory-group-title">
                  {categoryLabel} ({skills.length})
                </h3>
                <ul className="tree-list">
                  {skills.map((skill) => {
                    const hasConflict = conflictSlugs.has(
                      skill.slug.toLowerCase(),
                    );
                    return (
                      <li key={skill.relativePath}>
                        <button
                          type="button"
                          className={
                            effectiveActivePath === skill.relativePath
                              ? 'tree-file-btn tree-file-btn--active'
                              : 'tree-file-btn'
                          }
                          title={skill.description || skill.relativePath}
                          onClick={() =>
                            void handleOpenSkill(skill.relativePath)
                          }
                        >
                          <span className="tree-file-name">
                            {skill.displayName}
                          </span>
                          {hasConflict && (
                            <span className="memory-slot-status memory-slot-status--empty tabular">
                              conflito
                            </span>
                          )}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))
          )}
        </div>
      </aside>

      <div className="memory-main">
        {aiCreateOpen && (
          <AiCreateSkillPanel
            key={project?.id ?? 'no-project'}
            defaultScope={effectiveScope}
            project={project}
            onCreated={handleAiSkillCreated}
            onClose={() => setAiCreateOpen(false)}
          />
        )}

        {activeSkill && activeTab && aiEditOpen && (
          <AiAssistedEditBar
            key={`${contextKey}:${activeTab.relativePath}`}
            targetKind="skill"
            documentPath={activeTab.relativePath}
            currentMarkdown={activeTab.content}
            projectName={project?.name ?? null}
            onApply={(updated) => {
              handleChangeContent(activeTab.relativePath, updated);
              setFeedback('Aplicado ao editor.');
            }}
            onClose={() => setAiEditOpen(false)}
          />
        )}

        <div className="skills-editor-slot">
          <MarkdownEditorPane
            tabs={tabs}
            activePath={effectiveActivePath}
            saving={saving}
            feedback={feedback}
            editorAriaLabel="Editor de skill Markdown"
            emptyMessage="Selecione uma skill."
            showPathInToolbar={false}
            extraActions={
              activeSkill ? (
                <>
                  <button
                    type="button"
                    className="rail-action-btn"
                    disabled={saving || !activeTab}
                    onClick={() => {
                      setAiEditOpen((prev) => !prev);
                      setAiCreateOpen(false);
                    }}
                  >
                    <SparklesIcon size={12} /> Editar com IA
                  </button>
                  <button
                    type="button"
                    className="rail-action-btn"
                    disabled={saving}
                    onClick={() => {
                      setDupSlug(`${activeSkill.slug}-copy`);
                      setActiveAction((curr) =>
                        curr === 'duplicate' ? null : 'duplicate',
                      );
                    }}
                  >
                    Duplicar
                  </button>
                  <button
                    type="button"
                    className="rail-action-btn"
                    disabled={saving}
                    onClick={() =>
                      void handleExportSkill(activeSkill.relativePath)
                    }
                  >
                    Exportar
                  </button>
                  {project && (
                    <button
                      type="button"
                      className="rail-action-btn"
                      disabled={saving}
                      onClick={() => {
                        setTransferMode('copy');
                        setTransferSlug(activeSkill.slug);
                        setActiveAction((curr) =>
                          curr === 'transfer' ? null : 'transfer',
                        );
                      }}
                    >
                      Copiar/Mover escopo
                    </button>
                  )}
                  <button
                    type="button"
                    className="rail-action-btn"
                    disabled={saving}
                    onClick={() =>
                      setActiveAction((curr) =>
                        curr === 'delete' ? null : 'delete',
                      )
                    }
                  >
                    Excluir
                  </button>
                </>
              ) : undefined
            }
            extraBanner={
              activeSkill && activeAction === 'duplicate' ? (
                <form
                  className="memory-confirm-bar"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void handleDuplicateSkill();
                  }}
                >
                  <span>Novo slug:</span>
                  <div className="memory-confirm-actions">
                    <input
                      type="text"
                      className="memory-new-file-input tabular"
                      aria-label="Slug da skill duplicada"
                      value={dupSlug}
                      onChange={(e) => setDupSlug(e.target.value)}
                    />
                    <button
                      type="submit"
                      className="rail-action-btn rail-action-btn--primary"
                      disabled={saving || dupSlug.trim().length === 0}
                    >
                      Confirmar cópia
                    </button>
                    <button
                      type="button"
                      className="rail-action-btn"
                      onClick={() => setActiveAction(null)}
                    >
                      Cancelar
                    </button>
                  </div>
                </form>
              ) : activeSkill && activeAction === 'transfer' && project ? (
                <form
                  className="memory-confirm-bar"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void handleTransferSkill();
                  }}
                >
                  <span>
                    Destino:{' '}
                    <strong>
                      {effectiveScope === 'project' ? 'Global' : project.name}
                    </strong>
                  </span>
                  <div className="memory-confirm-actions">
                    <select
                      className="memory-location-select"
                      aria-label="Operação de transferência"
                      value={transferMode}
                      onChange={(e) =>
                        setTransferMode(e.target.value as SkillTransferMode)
                      }
                    >
                      <option value="copy">Copiar</option>
                      <option value="move">Mover</option>
                    </select>
                    <input
                      type="text"
                      className="memory-new-file-input tabular"
                      aria-label="Slug no escopo de destino"
                      value={transferSlug}
                      onChange={(e) => setTransferSlug(e.target.value)}
                    />
                    <button
                      type="submit"
                      className="rail-action-btn rail-action-btn--primary"
                      disabled={saving}
                    >
                      {transferMode === 'copy'
                        ? 'Confirmar transferência'
                        : 'Confirmar movimentação'}
                    </button>
                    <button
                      type="button"
                      className="rail-action-btn"
                      onClick={() => setActiveAction(null)}
                    >
                      Cancelar
                    </button>
                  </div>
                </form>
              ) : activeSkill && activeAction === 'delete' ? (
                <div className="memory-confirm-bar" role="alert">
                  <span>
                    Excluir <code className="tabular">{activeSkill.slug}</code>?
                  </span>
                  <div className="memory-confirm-actions">
                    <button
                      type="button"
                      className="rail-action-btn rail-action-btn--primary"
                      disabled={saving}
                      onClick={() => void handleDeleteSkill()}
                    >
                      Confirmar exclusão
                    </button>
                    <button
                      type="button"
                      className="rail-action-btn"
                      onClick={() => setActiveAction(null)}
                    >
                      Cancelar
                    </button>
                  </div>
                </div>
              ) : undefined
            }
            onSelectTab={(path) => {
              fileReqRef.current += 1;
              setActivePath(path);
              setActiveAction(null);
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
          />
        </div>

        <div className="skills-terminal-slot" hidden={!terminalOpen}>
          <SkillsTerminalPanel
            scope={effectiveScope}
            project={project}
            onClose={() => setTerminalOpen(false)}
            onCommandFinished={() => void loadLibrary(effectiveScope, project)}
          />
        </div>
      </div>
    </div>
  );
}
