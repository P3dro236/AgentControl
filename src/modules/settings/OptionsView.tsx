import { useCallback, useEffect, useRef, useState } from 'react';
import { GRAPH_LAYOUT_SPECS } from '../../core/domain/session-graph';
import { APP_THEME_SPECS } from '../../core/domain/theme';
import {
  ActivityIcon,
  ChevronDownIcon,
  CloseIcon,
  KeyIcon,
  LayersIcon,
  MoonIcon,
  SettingsIcon,
  SparklesIcon,
  SunIcon,
} from '../../shared/components/Icons';
import type {
  AppThemeId,
  GraphLayoutId,
  MemoryLocation,
  ProjectRecord,
} from '../../shared/ipc/contracts';
import { AntigravityPanel } from '../monitoring/AntigravityPanel';
import type { StatusLoadState } from '../monitoring/MonitoringStage';
import { AiSettingsSection } from './AiSettingsSection';
import { CredentialsSection } from './CredentialsSection';

export type OptionsCategory =
  'capture' | 'general' | 'ai' | 'credentials' | 'diagnostics';

interface CategorySpec {
  readonly id: OptionsCategory;
  readonly label: string;
}

const OPTIONS_CATEGORIES: readonly CategorySpec[] = [
  { id: 'capture', label: 'Captura e Detalhamento' },
  { id: 'general', label: 'Aparência e Geral' },
  { id: 'ai', label: 'Provedor de IA' },
  { id: 'credentials', label: 'Credenciais (SO)' },
  { id: 'diagnostics', label: 'Diagnósticos e Atalhos' },
] as const;

interface DrawerItem {
  readonly id: 'files' | 'context' | 'skills' | 'create-skill' | 'history';
  readonly label: string;
}

const QUICK_MODULE_ITEMS: readonly DrawerItem[] = [
  { id: 'files', label: 'Arquivos e diffs' },
  { id: 'context', label: 'Memória operacional' },
  { id: 'skills', label: 'Skills' },
  { id: 'create-skill', label: 'Criar skill (IA)' },
  { id: 'history', label: 'Histórico e métricas' },
] as const;

const MEMORY_LOCATION_OPTIONS: readonly {
  readonly value: MemoryLocation;
  readonly label: string;
  readonly detail: string;
}[] = [
  {
    value: 'project',
    label: 'No projeto (.agent-control/)',
    detail: 'Junto ao repositório.',
  },
  {
    value: 'central',
    label: 'Pasta central do aplicativo',
    detail: 'Fora do repositório Git.',
  },
] as const;

const KEYBOARD_SHORTCUTS = [
  { keys: 'Ctrl+B', label: 'Alternar barra de projetos' },
  { keys: 'Ctrl+.', label: 'Alternar opções' },
  { keys: 'Ctrl+1..6', label: 'Trocar aba do palco' },
  { keys: 'Esc', label: 'Fechar opções ou inspetor' },
] as const;

function CategoryIcon({ id }: { readonly id: OptionsCategory }) {
  switch (id) {
    case 'capture':
      return <ActivityIcon size={14} />;
    case 'general':
      return <LayersIcon size={14} />;
    case 'ai':
      return <SparklesIcon size={14} />;
    case 'credentials':
      return <KeyIcon size={14} />;
    case 'diagnostics':
      return <SettingsIcon size={14} />;
  }
}

interface OptionsViewProps {
  readonly open: boolean;
  readonly initialCategory: OptionsCategory;
  readonly openSignal: number;
  readonly selectedProject: ProjectRecord | null;
  readonly graphLayout: GraphLayoutId;
  readonly theme: AppThemeId;
  readonly statusState: StatusLoadState;
  readonly integrationVersion: number;
  readonly onClose: () => void;
  readonly onChangeGraphLayout: (layout: GraphLayoutId) => void;
  readonly onChangeTheme: (theme: AppThemeId) => void;
  readonly onProjectUpdated: (project: ProjectRecord) => void;
  readonly onIntegrationChanged: () => void;
  readonly onRefreshEvents: () => void;
  readonly onOpenModule: (
    moduleId: 'files' | 'context' | 'skills' | 'create-skill' | 'history',
  ) => void;
}

export function OptionsView({
  open,
  initialCategory,
  openSignal,
  selectedProject,
  graphLayout,
  theme,
  statusState,
  integrationVersion,
  onClose,
  onChangeGraphLayout,
  onChangeTheme,
  onProjectUpdated,
  onIntegrationChanged,
  onRefreshEvents,
  onOpenModule,
}: OptionsViewProps) {
  const [activeCategory, setActiveCategory] =
    useState<OptionsCategory>(initialCategory);
  const [credentialsVersion, setCredentialsVersion] = useState(0);
  const [diagnosticsOpen, setDiagnosticsOpen] = useState(false);
  const [memorySaving, setMemorySaving] = useState(false);
  const [memoryFeedback, setMemoryFeedback] = useState<string | null>(null);
  const [memoryError, setMemoryError] = useState<string | null>(null);

  const sectionRefs = useRef<
    Partial<Record<OptionsCategory, HTMLElement | null>>
  >({});
  const navBtnRefs = useRef<
    Partial<Record<OptionsCategory, HTMLButtonElement | null>>
  >({});
  const contentRef = useRef<HTMLDivElement | null>(null);
  const programmaticScrollUntilRef = useRef(0);
  const scrollRafRef = useRef<number | null>(null);
  const resizeObserverRef = useRef<ResizeObserver | null>(null);
  const resizeDisconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null,
  );
  const lastClickedCategoryRef = useRef<OptionsCategory | null>(null);
  const openRef = useRef(open);
  openRef.current = open;
  const memoryReqIdRef = useRef(0);
  const prevOpenSignalRef = useRef(openSignal);
  const prevOpenRef = useRef(open);
  const prevProjectIdRef = useRef(selectedProject?.id);
  const prevMemoryLocationRef = useRef(selectedProject?.memoryLocation);

  const cancelPendingScrollRaf = useCallback(() => {
    if (
      scrollRafRef.current !== null &&
      typeof cancelAnimationFrame === 'function'
    ) {
      cancelAnimationFrame(scrollRafRef.current);
      scrollRafRef.current = null;
    }
    if (resizeObserverRef.current) {
      resizeObserverRef.current.disconnect();
      resizeObserverRef.current = null;
    }
    if (resizeDisconnectTimerRef.current !== null) {
      clearTimeout(resizeDisconnectTimerRef.current);
      resizeDisconnectTimerRef.current = null;
    }
  }, []);

  const scrollToCategory = useCallback((id: OptionsCategory) => {
    const container = contentRef.current;
    const target = sectionRefs.current[id];
    if (!container || !target) {
      return;
    }
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    programmaticScrollUntilRef.current = prefersReduced
      ? Date.now() + 80
      : Date.now() + 450;

    const containerRect = container.getBoundingClientRect();
    const targetRect = target.getBoundingClientRect();
    const scaleY =
      container.clientHeight > 0 && containerRect.height > 0
        ? containerRect.height / container.clientHeight
        : 1;
    const maxScrollTop = Math.max(
      0,
      container.scrollHeight - container.clientHeight,
    );
    const rawTop =
      container.scrollTop + (targetRect.top - containerRect.top) / scaleY - 16;
    const nextTop = Math.min(maxScrollTop, Math.max(0, rawTop));

    if (typeof container.scrollTo === 'function') {
      container.scrollTo({
        top: nextTop,
        behavior: prefersReduced ? 'auto' : 'smooth',
      });
    } else {
      container.scrollTop = nextTop;
    }
  }, []);

  const scheduleScrollToCategory = useCallback(
    (id: OptionsCategory, deferFollowUpFrame: boolean) => {
      cancelPendingScrollRaf();
      scrollToCategory(id);
      if (deferFollowUpFrame && typeof requestAnimationFrame === 'function') {
        scrollRafRef.current = requestAnimationFrame(() => {
          scrollRafRef.current = null;
          if (!openRef.current) {
            return;
          }
          scrollToCategory(id);
        });
      }
      // Observa redimensionamento assíncrono do conteúdo (ex.: Diagnósticos montando) e re-alinha o scroll.
      const container = contentRef.current;
      if (container && typeof ResizeObserver === 'function') {
        const inner = container.firstElementChild ?? container;
        const observer = new ResizeObserver(() => {
          if (!openRef.current) {
            observer.disconnect();
            return;
          }
          scrollToCategory(id);
        });
        observer.observe(inner);
        resizeObserverRef.current = observer;
        resizeDisconnectTimerRef.current = setTimeout(() => {
          observer.disconnect();
          if (resizeObserverRef.current === observer) {
            resizeObserverRef.current = null;
          }
          resizeDisconnectTimerRef.current = null;
        }, 600);
      }
    },
    [cancelPendingScrollRaf, scrollToCategory],
  );

  const handleContentScroll = () => {
    if (Date.now() < programmaticScrollUntilRef.current) {
      return;
    }
    const container = contentRef.current;
    if (!container) {
      return;
    }
    let nextCategory: OptionsCategory = 'capture';
    const lastCategoryId =
      OPTIONS_CATEGORIES[OPTIONS_CATEGORIES.length - 1]?.id ?? 'diagnostics';
    const atBottom =
      container.scrollHeight > container.clientHeight &&
      container.scrollTop + container.clientHeight >=
        container.scrollHeight - 24;

    const lastSectionEl = sectionRefs.current[lastCategoryId];
    const containerRectForBottom = container.getBoundingClientRect();
    const scaleYForBottom =
      container.clientHeight > 0 && containerRectForBottom.height > 0
        ? containerRectForBottom.height / container.clientHeight
        : 1;
    const lastSectionNearTop = lastSectionEl
      ? (lastSectionEl.getBoundingClientRect().top -
          containerRectForBottom.top) /
          scaleYForBottom <
        container.clientHeight
      : true;

    if (
      atBottom &&
      lastSectionNearTop &&
      lastClickedCategoryRef.current !== 'credentials'
    ) {
      nextCategory = lastCategoryId;
    } else {
      const containerRect = container.getBoundingClientRect();
      const scaleY =
        container.clientHeight > 0 && containerRect.height > 0
          ? containerRect.height / container.clientHeight
          : 1;
      for (const spec of OPTIONS_CATEGORIES) {
        const el = sectionRefs.current[spec.id];
        if (!el) {
          continue;
        }
        const offsetTop =
          (el.getBoundingClientRect().top - containerRect.top) / scaleY;
        if (offsetTop <= 96) {
          nextCategory = spec.id;
        }
      }
    }

    if (nextCategory !== activeCategory) {
      setActiveCategory(nextCategory);
    }
  };

  useEffect(() => {
    const el = contentRef.current;
    if (!el || !open) {
      return undefined;
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (
        event.key === 'ArrowUp' ||
        event.key === 'ArrowDown' ||
        event.key === 'PageUp' ||
        event.key === 'PageDown' ||
        event.key === 'Home' ||
        event.key === 'End' ||
        event.key === ' '
      ) {
        lastClickedCategoryRef.current = null;
        cancelPendingScrollRaf();
      }
    };
    el.addEventListener('keydown', handleKeyDown);
    return () => el.removeEventListener('keydown', handleKeyDown);
  }, [open, cancelPendingScrollRaf]);

  useEffect(() => {
    return () => {
      cancelPendingScrollRaf();
      memoryReqIdRef.current += 1;
    };
  }, [cancelPendingScrollRaf]);

  useEffect(() => {
    if (
      prevProjectIdRef.current === selectedProject?.id &&
      prevMemoryLocationRef.current === selectedProject?.memoryLocation
    ) {
      return;
    }
    const projectChanged = prevProjectIdRef.current !== selectedProject?.id;
    prevProjectIdRef.current = selectedProject?.id;
    prevMemoryLocationRef.current = selectedProject?.memoryLocation;
    if (projectChanged) {
      memoryReqIdRef.current += 1;
      setMemorySaving(false);
    }
    setMemoryFeedback(null);
    setMemoryError(null);
  }, [selectedProject?.id, selectedProject?.memoryLocation]);

  useEffect(() => {
    const signalChanged = prevOpenSignalRef.current !== openSignal;
    const justOpened = !prevOpenRef.current && open;
    prevOpenRef.current = open;

    if (!open) {
      cancelPendingScrollRaf();
    }

    if (signalChanged) {
      prevOpenSignalRef.current = openSignal;
      lastClickedCategoryRef.current = initialCategory;
      setActiveCategory(initialCategory);
      if (initialCategory === 'diagnostics') {
        setDiagnosticsOpen(true);
      }
      if (open) {
        navBtnRefs.current[initialCategory]?.focus();
        scheduleScrollToCategory(initialCategory, true);
      }
      return;
    }

    if (justOpened) {
      navBtnRefs.current[activeCategory]?.focus();
    }
  }, [
    open,
    openSignal,
    initialCategory,
    activeCategory,
    cancelPendingScrollRaf,
    scheduleScrollToCategory,
  ]);

  const handleSelectCategory = (id: OptionsCategory) => {
    lastClickedCategoryRef.current = id;
    const needsDetailsExpand = id === 'diagnostics' && !diagnosticsOpen;
    setActiveCategory(id);
    if (id === 'diagnostics') {
      setDiagnosticsOpen(true);
    }
    scheduleScrollToCategory(id, needsDetailsExpand);
  };

  const handleChangeMemoryLocation = async (nextLocation: MemoryLocation) => {
    if (!selectedProject || selectedProject.memoryLocation === nextLocation) {
      return;
    }
    const bridge = window.agentControl;
    if (!bridge) {
      return;
    }
    const reqId = memoryReqIdRef.current + 1;
    memoryReqIdRef.current = reqId;
    setMemorySaving(true);
    setMemoryError(null);
    setMemoryFeedback(null);
    try {
      const res = await bridge.setContextLocation({
        projectId: selectedProject.id,
        memoryLocation: nextLocation,
      });
      if (memoryReqIdRef.current !== reqId) {
        return;
      }
      if (!res.ok) {
        setMemoryError(res.error.message);
        return;
      }
      prevMemoryLocationRef.current = res.data.memoryLocation;
      onProjectUpdated(res.data);
      setMemoryFeedback(
        nextLocation === 'central'
          ? 'Localização da memória alterada para a pasta central.'
          : 'Localização da memória alterada para .agent-control/ no projeto.',
      );
    } catch {
      if (memoryReqIdRef.current === reqId) {
        setMemoryError('Não foi possível atualizar a localização da memória.');
      }
    } finally {
      if (memoryReqIdRef.current === reqId) {
        setMemorySaving(false);
      }
    }
  };

  return (
    <div
      id="workspace-options-view"
      className={
        open ? 'options-overlay options-overlay--open' : 'options-overlay'
      }
      aria-hidden={!open}
      inert={!open}
    >
      <div className="options-backdrop" aria-hidden="true" onClick={onClose} />
      <section
        role="dialog"
        aria-modal="true"
        aria-label="Opções do aplicativo"
        className="options-panel"
      >
        <nav className="options-nav" aria-label="Categorias de opções">
          <div className="options-nav-header">
            <div className="options-nav-title-row">
              <SettingsIcon size={15} />
              <h1 className="options-nav-title">Opções</h1>
            </div>
          </div>

          <ul className="options-nav-list">
            {OPTIONS_CATEGORIES.map((category) => {
              const active = activeCategory === category.id;
              return (
                <li key={category.id}>
                  <button
                    ref={(el) => {
                      navBtnRefs.current[category.id] = el;
                    }}
                    type="button"
                    className={
                      active
                        ? 'options-nav-btn options-nav-btn--active'
                        : 'options-nav-btn'
                    }
                    aria-current={active ? 'true' : undefined}
                    onClick={() => handleSelectCategory(category.id)}
                  >
                    <CategoryIcon id={category.id} />
                    <span>{category.label}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        </nav>

        <div className="options-main">
          <header className="options-main-header">
            <div className="options-main-context">
              <span className="panel-heading">Preferências</span>
              <span className="options-project-badge">
                {selectedProject ? selectedProject.name : 'Global'}
              </span>
            </div>
            <button
              type="button"
              className="rail-action-btn options-header-close-btn"
              aria-label="Fechar opções"
              onClick={onClose}
            >
              <CloseIcon size={13} />
              <span>Fechar</span>
            </button>
          </header>

          <div
            ref={contentRef}
            className="options-content"
            onScroll={handleContentScroll}
            onWheel={() => {
              lastClickedCategoryRef.current = null;
              cancelPendingScrollRaf();
            }}
            onPointerDown={() => {
              lastClickedCategoryRef.current = null;
              cancelPendingScrollRaf();
            }}
            onTouchStart={() => {
              lastClickedCategoryRef.current = null;
              cancelPendingScrollRaf();
            }}
          >
            <div className="options-content-inner">
              <section
                id="options-section-capture"
                ref={(el) => {
                  sectionRefs.current.capture = el;
                }}
                className="options-section-card"
                aria-label="Captura e Detalhamento"
              >
                {selectedProject ? (
                  open ? (
                    <AntigravityPanel
                      project={selectedProject}
                      mode="settings"
                      refreshVersion={integrationVersion}
                      onSynced={onRefreshEvents}
                      onConfigChanged={onIntegrationChanged}
                    />
                  ) : null
                ) : (
                  <div className="options-empty-block">
                    <h2 className="panel-heading">Captura e Detalhamento</h2>
                    <p className="drawer-item-detail">
                      Selecione ou registre um projeto na barra lateral para
                      configurar o perfil de detalhamento do Antigravity.
                    </p>
                  </div>
                )}
              </section>

              <section
                id="options-section-general"
                ref={(el) => {
                  sectionRefs.current.general = el;
                }}
                className="options-section-card"
                aria-label="Aparência e Geral"
              >
                <div className="drawer-section">
                  <div className="rail-section-header">
                    {theme === 'light' ? (
                      <SunIcon size={14} />
                    ) : (
                      <MoonIcon size={14} />
                    )}
                    <h2 className="panel-heading">Tema da interface</h2>
                  </div>
                  <fieldset
                    className="drawer-layout-fieldset options-theme-grid"
                    aria-label="Escolher tema da interface"
                  >
                    {APP_THEME_SPECS.map((spec) => {
                      const checked = theme === spec.id;
                      return (
                        <label
                          key={spec.id}
                          className={
                            checked
                              ? 'drawer-layout-card drawer-layout-card--selected'
                              : 'drawer-layout-card'
                          }
                        >
                          <input
                            type="radio"
                            name="settings-app-theme"
                            value={spec.id}
                            checked={checked}
                            onChange={() => onChangeTheme(spec.id)}
                          />
                          <span className="theme-card-head">
                            <span className="theme-card-icon">
                              {spec.id === 'light' ? (
                                <SunIcon size={13} />
                              ) : (
                                <MoonIcon size={13} />
                              )}
                            </span>
                            <span className="drawer-item-label">
                              {spec.label}
                            </span>
                          </span>
                          <span className="drawer-item-detail">
                            {spec.description}
                          </span>
                          <span
                            className="theme-swatch-strip"
                            aria-hidden="true"
                          >
                            <span
                              className={`theme-swatch-chip theme-swatch-chip--${spec.id}-app`}
                            />
                            <span
                              className={`theme-swatch-chip theme-swatch-chip--${spec.id}-surface`}
                            />
                            <span
                              className={`theme-swatch-chip theme-swatch-chip--${spec.id}-elevated`}
                            />
                            <span
                              className={`theme-swatch-chip theme-swatch-chip--${spec.id}-accent`}
                            />
                          </span>
                        </label>
                      );
                    })}
                  </fieldset>
                </div>

                <div className="drawer-section options-subsection">
                  <div className="rail-section-header">
                    <LayersIcon size={14} />
                    <h2 className="panel-heading">Layout do fluxograma</h2>
                  </div>
                  <fieldset
                    className="drawer-layout-fieldset options-layout-grid"
                    aria-label="Escolher layout do fluxograma nas opções"
                  >
                    {GRAPH_LAYOUT_SPECS.map((spec) => {
                      const checked = graphLayout === spec.id;
                      return (
                        <label
                          key={spec.id}
                          className={
                            checked
                              ? 'drawer-layout-card drawer-layout-card--selected'
                              : 'drawer-layout-card'
                          }
                        >
                          <input
                            type="radio"
                            name="settings-graph-layout"
                            value={spec.id}
                            checked={checked}
                            onChange={() => onChangeGraphLayout(spec.id)}
                          />
                          <span className="drawer-item-label">
                            {spec.label}
                          </span>
                          <span className="drawer-item-detail">
                            {spec.bestFor}
                          </span>
                        </label>
                      );
                    })}
                  </fieldset>
                </div>

                <div className="drawer-section options-subsection">
                  <h2 className="panel-heading">Localização da memória</h2>
                  {selectedProject ? (
                    <>
                      <fieldset
                        className="drawer-layout-fieldset options-memory-grid"
                        aria-label="Localização da memória operacional do projeto"
                      >
                        {MEMORY_LOCATION_OPTIONS.map((option) => {
                          const checked =
                            selectedProject.memoryLocation === option.value;
                          return (
                            <label
                              key={option.value}
                              className={
                                checked
                                  ? 'drawer-layout-card drawer-layout-card--selected'
                                  : 'drawer-layout-card'
                              }
                            >
                              <input
                                type="radio"
                                name={`settings-memory-location-${selectedProject.id}`}
                                value={option.value}
                                checked={checked}
                                disabled={memorySaving}
                                onChange={() =>
                                  void handleChangeMemoryLocation(option.value)
                                }
                              />
                              <span className="drawer-item-label">
                                {option.label}
                              </span>
                              <span className="drawer-item-detail">
                                {option.detail}
                              </span>
                            </label>
                          );
                        })}
                      </fieldset>
                      {memoryFeedback && (
                        <p className="diagnostics-message" role="status">
                          {memoryFeedback}
                        </p>
                      )}
                      {memoryError && (
                        <p
                          className="diagnostics-message diagnostics-message--error"
                          role="alert"
                        >
                          {memoryError}
                        </p>
                      )}
                    </>
                  ) : (
                    <p className="drawer-item-detail">Selecione um projeto.</p>
                  )}
                </div>

                <div className="drawer-section options-subsection">
                  <h2 className="panel-heading">Atalhos rápidos</h2>
                  <div className="options-shortcuts-strip">
                    {QUICK_MODULE_ITEMS.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        className="rail-action-btn"
                        onClick={() => onOpenModule(item.id)}
                      >
                        {item.label}
                      </button>
                    ))}
                  </div>
                </div>
              </section>

              <section
                id="options-section-ai"
                ref={(el) => {
                  sectionRefs.current.ai = el;
                }}
                className="options-section-card"
                aria-label="Provedor de IA"
              >
                <AiSettingsSection
                  open={open}
                  credentialsVersion={credentialsVersion}
                />
              </section>

              <section
                id="options-section-credentials"
                ref={(el) => {
                  sectionRefs.current.credentials = el;
                }}
                className="options-section-card"
                aria-label="Credenciais (SO)"
              >
                <CredentialsSection
                  open={open}
                  onChanged={() => setCredentialsVersion((v) => v + 1)}
                />
              </section>

              <section
                id="options-section-diagnostics"
                ref={(el) => {
                  sectionRefs.current.diagnostics = el;
                }}
                className="options-section-card"
                aria-label="Diagnósticos e Atalhos"
              >
                <details
                  className="drawer-diagnostics"
                  open={diagnosticsOpen}
                  onToggle={(event) =>
                    setDiagnosticsOpen(event.currentTarget.open)
                  }
                >
                  <summary className="drawer-diagnostics-summary">
                    <span className="panel-heading">Diagnósticos</span>
                    <ChevronDownIcon size={14} />
                  </summary>

                  <div className="drawer-diagnostics-body">
                    {statusState.kind === 'loading' && (
                      <p className="drawer-item-detail">
                        Consultando runtime local...
                      </p>
                    )}
                    {statusState.kind === 'error' && (
                      <p className="drawer-item-detail drawer-diagnostics-error">
                        {statusState.message}
                      </p>
                    )}
                    {statusState.kind === 'ready' && (
                      <dl className="drawer-diagnostics-list tabular">
                        <div className="drawer-diagnostics-row">
                          <dt>Persistência</dt>
                          <dd>
                            {statusState.status.persistence.engine} (
                            {statusState.status.persistence.journalMode})
                          </dd>
                        </div>
                        <div className="drawer-diagnostics-row">
                          <dt>Schema</dt>
                          <dd>
                            v{statusState.status.persistence.schemaVersion} ·{' '}
                            {statusState.status.persistence.appliedMigrations}{' '}
                            {statusState.status.persistence
                              .appliedMigrations === 1
                              ? 'migração'
                              : 'migrações'}
                          </dd>
                        </div>
                        <div className="drawer-diagnostics-row">
                          <dt>IPC</dt>
                          <dd>
                            {statusState.status.ipc.contextIsolated &&
                            statusState.status.ipc.sandboxed
                              ? 'Isolado + Sandbox'
                              : 'Não isolado'}
                          </dd>
                        </div>
                        <div className="drawer-diagnostics-row">
                          <dt>Runtime</dt>
                          <dd>
                            Electron {statusState.status.runtime.electron} ·
                            Node {statusState.status.runtime.node}
                          </dd>
                        </div>
                        <div className="drawer-diagnostics-row">
                          <dt>Saúde</dt>
                          <dd>
                            {statusState.status.persistence.healthy
                              ? 'Saudável'
                              : 'Degradado'}
                          </dd>
                        </div>
                      </dl>
                    )}

                    <div className="drawer-shortcuts">
                      <span className="drawer-shortcuts-title">Atalhos</span>
                      <ul className="drawer-shortcuts-list">
                        {KEYBOARD_SHORTCUTS.map((shortcut) => (
                          <li
                            key={shortcut.keys}
                            className="drawer-shortcut-item"
                          >
                            <kbd className="drawer-kbd tabular">
                              {shortcut.keys}
                            </kbd>
                            <span>{shortcut.label}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  </div>
                </details>
              </section>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
