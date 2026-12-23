import { useCallback, useEffect, useRef, useState } from 'react';
import { APP_LOCALE_SPECS, type AppLocaleId } from '../../core/domain/locale';
import { GRAPH_LAYOUT_SPECS } from '../../core/domain/session-graph';
import { APP_THEME_SPECS } from '../../core/domain/theme';
import {
  ActivityIcon,
  ChartIcon,
  ChevronDownIcon,
  CloseIcon,
  GlobeIcon,
  KeyIcon,
  LayersIcon,
  MoonIcon,
  SettingsIcon,
  SparklesIcon,
  SunIcon,
} from '../../shared/components/Icons';
import {
  getGraphLayoutBestFor,
  getGraphLayoutLabel,
  getThemeDescription,
  getThemeLabel,
  type TranslationKey,
  useI18n,
} from '../../shared/i18n';
import type {
  AppThemeId,
  GraphLayoutId,
  IntegrationHarnessId,
  MemoryLocation,
  ProjectRecord,
} from '../../shared/ipc/contracts';
import { IntegrationPanel } from '../monitoring/IntegrationPanel';
import type { StatusLoadState } from '../monitoring/MonitoringStage';
import { AiSettingsSection } from './AiSettingsSection';
import { CredentialsSection } from './CredentialsSection';
import { UsageSettingsSection } from './UsageSettingsSection';

export type OptionsCategory =
  'capture' | 'general' | 'usage' | 'ai' | 'credentials' | 'diagnostics';

const OPTIONS_CATEGORIES: readonly {
  readonly id: OptionsCategory;
  readonly labelKey: TranslationKey;
}[] = [
  { id: 'capture', labelKey: 'options.cat.capture' },
  { id: 'general', labelKey: 'options.cat.general' },
  { id: 'usage', labelKey: 'options.cat.usage' },
  { id: 'ai', labelKey: 'options.cat.ai' },
  { id: 'credentials', labelKey: 'options.cat.credentials' },
  { id: 'diagnostics', labelKey: 'options.cat.diagnostics' },
] as const;

interface DrawerItem {
  readonly id: 'files' | 'context' | 'skills' | 'create-skill' | 'history';
  readonly labelKey: TranslationKey;
}

const QUICK_MODULE_ITEMS: readonly DrawerItem[] = [
  { id: 'files', labelKey: 'options.quick.files' },
  { id: 'context', labelKey: 'options.quick.context' },
  { id: 'skills', labelKey: 'options.quick.skills' },
  { id: 'create-skill', labelKey: 'options.quick.createSkill' },
  { id: 'history', labelKey: 'options.quick.history' },
] as const;

const MEMORY_LOCATION_OPTIONS: readonly {
  readonly value: MemoryLocation;
  readonly labelKey: TranslationKey;
  readonly detailKey: TranslationKey;
}[] = [
  {
    value: 'project',
    labelKey: 'options.memoryProjectLabel',
    detailKey: 'options.memoryProjectDetail',
  },
  {
    value: 'central',
    labelKey: 'options.memoryCentralLabel',
    detailKey: 'options.memoryCentralDetail',
  },
] as const;

const KEYBOARD_SHORTCUTS: readonly {
  readonly keys: string;
  readonly labelKey: TranslationKey;
}[] = [
  { keys: 'Ctrl+B', labelKey: 'options.shortcut.toggleRail' },
  { keys: 'Ctrl+.', labelKey: 'options.shortcut.toggleOptions' },
  { keys: 'Ctrl+1..7', labelKey: 'options.shortcut.switchTab' },
  { keys: 'Esc', labelKey: 'options.shortcut.closeModal' },
] as const;

function CategoryIcon({ id }: { readonly id: OptionsCategory }) {
  switch (id) {
    case 'capture':
      return <ActivityIcon size={14} />;
    case 'general':
      return <LayersIcon size={14} />;
    case 'usage':
      return <ChartIcon size={14} />;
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
  readonly locale: AppLocaleId;
  readonly localeVersion?: number;
  readonly statusState: StatusLoadState;
  readonly integrationVersion: number;
  readonly captureHarness?: IntegrationHarnessId;
  readonly onCaptureHarnessChange?: (harness: IntegrationHarnessId) => void;
  readonly onProjectRelocated?: (
    project: ProjectRecord,
    mergedProjectId?: string,
  ) => void;
  readonly onClose: () => void;
  readonly onChangeGraphLayout: (layout: GraphLayoutId) => void;
  readonly onChangeTheme: (theme: AppThemeId) => void;
  readonly onChangeLocale: (locale: AppLocaleId) => void;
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
  locale,
  localeVersion = 0,
  statusState,
  integrationVersion,
  captureHarness,
  onCaptureHarnessChange,
  onProjectRelocated,
  onClose,
  onChangeGraphLayout,
  onChangeTheme,
  onChangeLocale,
  onProjectUpdated,
  onIntegrationChanged,
  onRefreshEvents,
  onOpenModule,
}: OptionsViewProps) {
  const { t } = useI18n();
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
          ? t('options.memorySavedCentral')
          : t('options.memorySavedProject'),
      );
    } catch {
      if (memoryReqIdRef.current === reqId) {
        setMemoryError(t('options.memoryError'));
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
        aria-label={t('options.dialogAria')}
        className="options-panel"
      >
        <nav className="options-nav" aria-label={t('options.navAria')}>
          <div className="options-nav-header">
            <div className="options-nav-title-row">
              <SettingsIcon size={15} />
              <h1 className="options-nav-title">{t('options.heading')}</h1>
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
                    <span>{t(category.labelKey)}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        </nav>

        <div className="options-main">
          <header className="options-main-header">
            <div className="options-main-context">
              <span className="panel-heading">
                {t('options.groupPreferences')}
              </span>
              <span className="options-project-badge">
                {selectedProject
                  ? selectedProject.name
                  : t('options.groupGlobal')}
              </span>
            </div>
            <button
              type="button"
              className="rail-action-btn options-header-close-btn"
              aria-label={t('options.closeAria')}
              onClick={onClose}
            >
              <CloseIcon size={13} />
              <span>{t('common.close')}</span>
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
                aria-label={t('options.cat.capture')}
              >
                {selectedProject ? (
                  open ? (
                    <IntegrationPanel
                      project={selectedProject}
                      harness={captureHarness}
                      onHarnessChange={onCaptureHarnessChange}
                      onProjectRelocated={onProjectRelocated}
                      mode="settings"
                      refreshVersion={integrationVersion + localeVersion}
                      onSynced={onRefreshEvents}
                      onConfigChanged={onIntegrationChanged}
                    />
                  ) : null
                ) : (
                  <div className="options-empty-block">
                    <h2 className="panel-heading">
                      {t('options.cat.capture')}
                    </h2>
                    <p className="drawer-item-detail">
                      {t('options.noProjectCapture')}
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
                aria-label={t('options.cat.general')}
              >
                <div className="drawer-section">
                  <div className="rail-section-header">
                    {theme === 'light' ? (
                      <SunIcon size={14} />
                    ) : (
                      <MoonIcon size={14} />
                    )}
                    <h2 className="panel-heading">
                      {t('options.themeHeading')}
                    </h2>
                  </div>
                  <fieldset
                    className="drawer-layout-fieldset options-theme-grid"
                    aria-label={t('options.themeAria')}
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
                              {getThemeLabel(locale, spec.id)}
                            </span>
                          </span>
                          <span className="drawer-item-detail">
                            {getThemeDescription(locale, spec.id)}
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
                    <GlobeIcon size={14} />
                    <h2 className="panel-heading">
                      {t('options.languageHeading')}
                    </h2>
                  </div>
                  <fieldset
                    className="drawer-layout-fieldset options-theme-grid"
                    aria-label={t('options.languageAria')}
                  >
                    {APP_LOCALE_SPECS.map((spec) => {
                      const checked = locale === spec.id;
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
                            name="settings-app-locale"
                            value={spec.id}
                            checked={checked}
                            onChange={() => onChangeLocale(spec.id)}
                          />
                          <span className="theme-card-head">
                            <span className="theme-card-icon">
                              <GlobeIcon size={13} />
                            </span>
                            <span className="drawer-item-label">
                              {spec.nativeLabel}
                            </span>
                          </span>
                          <span className="drawer-item-detail tabular">
                            {spec.shortLabel}
                          </span>
                        </label>
                      );
                    })}
                  </fieldset>
                </div>

                <div className="drawer-section options-subsection">
                  <div className="rail-section-header">
                    <LayersIcon size={14} />
                    <h2 className="panel-heading">
                      {t('options.layoutHeading')}
                    </h2>
                  </div>
                  <fieldset
                    className="drawer-layout-fieldset options-layout-grid"
                    aria-label={t('options.layoutAria')}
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
                            {getGraphLayoutLabel(locale, spec.id, spec.label)}
                          </span>
                          <span className="drawer-item-detail">
                            {getGraphLayoutBestFor(
                              locale,
                              spec.id,
                              spec.bestFor,
                            )}
                          </span>
                        </label>
                      );
                    })}
                  </fieldset>
                </div>

                <div className="drawer-section options-subsection">
                  <h2 className="panel-heading">
                    {t('options.memoryHeading')}
                  </h2>
                  {selectedProject ? (
                    <>
                      <fieldset
                        className="drawer-layout-fieldset options-memory-grid"
                        aria-label={t('options.memoryAria')}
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
                                {t(option.labelKey)}
                              </span>
                              <span className="drawer-item-detail">
                                {t(option.detailKey)}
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
                    <p className="drawer-item-detail">
                      {t('common.selectProject')}
                    </p>
                  )}
                </div>

                <div className="drawer-section options-subsection">
                  <h2 className="panel-heading">
                    {t('options.quickLinksHeading')}
                  </h2>
                  <div className="options-shortcuts-strip">
                    {QUICK_MODULE_ITEMS.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        className="rail-action-btn"
                        onClick={() => onOpenModule(item.id)}
                      >
                        {t(item.labelKey)}
                      </button>
                    ))}
                  </div>
                </div>
              </section>

              <section
                id="options-section-usage"
                ref={(el) => {
                  sectionRefs.current.usage = el;
                }}
                className="options-section-card"
                aria-label={t('options.cat.usage')}
              >
                <UsageSettingsSection open={open} onSaved={onRefreshEvents} />
              </section>

              <section
                id="options-section-ai"
                ref={(el) => {
                  sectionRefs.current.ai = el;
                }}
                className="options-section-card"
                aria-label={t('options.cat.ai')}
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
                aria-label={t('options.cat.credentials')}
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
                aria-label={t('options.cat.diagnostics')}
              >
                <details
                  className="drawer-diagnostics"
                  open={diagnosticsOpen}
                  onToggle={(event) =>
                    setDiagnosticsOpen(event.currentTarget.open)
                  }
                >
                  <summary className="drawer-diagnostics-summary">
                    <span className="panel-heading">
                      {t('options.diagnosticsHeading')}
                    </span>
                    <ChevronDownIcon size={14} />
                  </summary>

                  <div className="drawer-diagnostics-body">
                    {statusState.kind === 'loading' && (
                      <p className="drawer-item-detail">
                        {t('options.checkingRuntime')}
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
                          <dt>{t('options.persistenceLabel')}</dt>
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
                              ? t('options.migrationSingular')
                              : t('options.migrationPlural')}
                          </dd>
                        </div>
                        <div className="drawer-diagnostics-row">
                          <dt>IPC</dt>
                          <dd>
                            {statusState.status.ipc.contextIsolated &&
                            statusState.status.ipc.sandboxed
                              ? t('options.ipcIsolated')
                              : t('options.ipcNotIsolated')}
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
                          <dt>{t('options.healthLabel')}</dt>
                          <dd>
                            {statusState.status.persistence.healthy
                              ? t('options.healthOk')
                              : t('options.healthDegraded')}
                          </dd>
                        </div>
                      </dl>
                    )}

                    <div className="drawer-shortcuts">
                      <span className="drawer-shortcuts-title">
                        {t('options.shortcutsHeading')}
                      </span>
                      <ul className="drawer-shortcuts-list">
                        {KEYBOARD_SHORTCUTS.map((shortcut) => (
                          <li
                            key={shortcut.keys}
                            className="drawer-shortcut-item"
                          >
                            <kbd className="drawer-kbd tabular">
                              {shortcut.keys}
                            </kbd>
                            <span>{t(shortcut.labelKey)}</span>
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
