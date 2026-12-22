import { type ReactNode, useEffect, useId, useRef, useState } from 'react';
import { useI18n } from '../i18n';
import {
  replaceMarkdownBlockText,
  toggleMarkdownTaskAtLine,
} from '../utils/markdown-parser';
import { MoreHorizontalIcon } from './Icons';
import { MarkdownRenderer } from './MarkdownRenderer';

export interface OpenMemoryTab {
  readonly relativePath: string;
  readonly absolutePath: string;
  readonly savedContent: string;
  readonly content: string;
  readonly mode: 'visual' | 'raw';
  readonly past: readonly string[];
  readonly future: readonly string[];
  readonly updatedAt: string;
}

export type OpenMarkdownTab = OpenMemoryTab;

interface MarkdownEditorPaneProps {
  readonly tabs: readonly OpenMemoryTab[];
  readonly activePath: string | null;
  readonly saving: boolean;
  readonly feedback: string | null;
  readonly emptyMessage?: string;
  readonly editorAriaLabel?: string;
  readonly showPathInToolbar?: boolean;
  readonly extraActions?: ReactNode;
  readonly extraBanner?: ReactNode;
  readonly onSelectTab: (relativePath: string) => void;
  readonly onCloseTab: (relativePath: string) => void;
  readonly onChangeContent: (relativePath: string, nextContent: string) => void;
  readonly onUndo: (relativePath: string) => void;
  readonly onRedo: (relativePath: string) => void;
  readonly onToggleMode: (relativePath: string) => void;
  readonly onSave: (relativePath: string) => void;
  readonly onReload: (relativePath: string) => void;
  readonly onCopyRaw: (relativePath: string) => void;
  readonly onOpenRelativeLink?: (fromPath: string, href: string) => void;
}

function getTabLabel(relativePath: string): string {
  const parts = relativePath.split('/');
  const last = parts[parts.length - 1] ?? relativePath;
  if (last.toLowerCase() === 'skill.md' && parts.length >= 2) {
    const parent = parts[parts.length - 2];
    if (parent) {
      return `${parent}/${last}`;
    }
  }
  return last;
}

export function MarkdownEditorPane({
  tabs,
  activePath,
  saving,
  feedback,
  emptyMessage,
  editorAriaLabel,
  showPathInToolbar = true,
  extraActions,
  extraBanner,
  onSelectTab,
  onCloseTab,
  onChangeContent,
  onUndo,
  onRedo,
  onToggleMode,
  onSave,
  onReload,
  onCopyRaw,
  onOpenRelativeLink,
}: MarkdownEditorPaneProps) {
  const { t } = useI18n();
  const resolvedEmptyMessage = emptyMessage ?? t('markdown.selectFile');
  const resolvedEditorAriaLabel =
    editorAriaLabel ?? t('markdown.defaultEditorAria');
  const tabIdPrefix = useId();
  const [menuOpen, setMenuOpen] = useState(false);
  const [confirmClosePath, setConfirmClosePath] = useState<string | null>(null);
  const [confirmReloadPath, setConfirmReloadPath] = useState<string | null>(
    null,
  );
  const menuRef = useRef<HTMLDivElement | null>(null);
  const menuTriggerRef = useRef<HTMLButtonElement | null>(null);
  const tabRefs = useRef<Map<string, HTMLButtonElement>>(new Map());

  const activeTab = tabs.find((t) => t.relativePath === activePath) ?? null;
  const isDirty =
    activeTab !== null && activeTab.content !== activeTab.savedContent;

  useEffect(() => {
    if (!menuOpen) {
      return undefined;
    }
    const handlePointerDown = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setMenuOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        setMenuOpen(false);
        menuTriggerRef.current?.focus();
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [menuOpen]);

  useEffect(() => {
    if (
      confirmClosePath &&
      !tabs.some((t) => t.relativePath === confirmClosePath)
    ) {
      setConfirmClosePath(null);
    }
    if (confirmReloadPath) {
      const target = tabs.find((t) => t.relativePath === confirmReloadPath);
      if (!target || target.content === target.savedContent) {
        setConfirmReloadPath(null);
      }
    }
  }, [tabs, confirmClosePath, confirmReloadPath]);

  const handleRequestClose = (tab: OpenMemoryTab) => {
    if (tab.content !== tab.savedContent) {
      setConfirmClosePath(tab.relativePath);
      return;
    }
    onCloseTab(tab.relativePath);
  };

  if (tabs.length === 0 || !activeTab) {
    return (
      <div className="memory-editor-empty">
        <p className="diagnostics-message">{resolvedEmptyMessage}</p>
      </div>
    );
  }

  return (
    <section
      className="memory-editor-pane"
      aria-label={resolvedEditorAriaLabel}
      onKeyDown={(event) => {
        if (
          (event.ctrlKey || event.metaKey) &&
          event.key.toLowerCase() === 's'
        ) {
          event.preventDefault();
          if (isDirty && !saving) {
            onSave(activeTab.relativePath);
          }
        }
      }}
    >
      {/* O tablist só pode conter abas; os botões de fechar ficam fora dele via aria-owns. */}
      <div
        role="tablist"
        aria-label={t('markdown.openTabsAria')}
        aria-owns={tabs.map((_, index) => `${tabIdPrefix}-${index}`).join(' ')}
      />
      <div className="memory-tabs">
        {tabs.map((tab, index) => {
          const selected = tab.relativePath === activeTab.relativePath;
          const tabDirty = tab.content !== tab.savedContent;
          return (
            <div
              key={tab.relativePath}
              className={
                selected ? 'memory-tab memory-tab--active' : 'memory-tab'
              }
            >
              <button
                ref={(el) => {
                  if (el) {
                    tabRefs.current.set(tab.relativePath, el);
                  } else {
                    tabRefs.current.delete(tab.relativePath);
                  }
                }}
                id={`${tabIdPrefix}-${index}`}
                type="button"
                role="tab"
                aria-selected={selected}
                tabIndex={selected ? 0 : -1}
                className="memory-tab-select"
                title={tab.relativePath}
                onClick={() => onSelectTab(tab.relativePath)}
                onKeyDown={(event) => {
                  if (tabs.length === 0) {
                    return;
                  }
                  let targetIndex: number | null = null;
                  if (event.key === 'ArrowRight') {
                    targetIndex = (index + 1) % tabs.length;
                  } else if (event.key === 'ArrowLeft') {
                    targetIndex = (index - 1 + tabs.length) % tabs.length;
                  } else if (event.key === 'Home') {
                    targetIndex = 0;
                  } else if (event.key === 'End') {
                    targetIndex = tabs.length - 1;
                  }
                  if (targetIndex === null) {
                    return;
                  }
                  event.preventDefault();
                  const nextTab = tabs[targetIndex];
                  if (!nextTab) {
                    return;
                  }
                  onSelectTab(nextTab.relativePath);
                  tabRefs.current.get(nextTab.relativePath)?.focus();
                }}
              >
                <span className="memory-tab-name">
                  {getTabLabel(tab.relativePath)}
                </span>
                <span
                  className={
                    tabDirty
                      ? 'memory-tab-dirty memory-tab-dirty--visible'
                      : 'memory-tab-dirty'
                  }
                  aria-hidden="true"
                  title={tabDirty ? t('markdown.unsavedTitle') : undefined}
                />
              </button>
              <button
                type="button"
                className="memory-tab-close"
                aria-label={t('markdown.closeTabAria', {
                  path: tab.relativePath,
                })}
                onClick={() => handleRequestClose(tab)}
              >
                ×
              </button>
            </div>
          );
        })}
      </div>

      {confirmClosePath && (
        <div className="memory-confirm-bar" role="alert">
          <span>
            {t('markdown.discardPromptPrefix')}
            <code className="tabular">{getTabLabel(confirmClosePath)}</code>?
          </span>
          <div className="memory-confirm-actions">
            <button
              type="button"
              className="rail-action-btn rail-action-btn--primary"
              onClick={() => {
                const target = confirmClosePath;
                setConfirmClosePath(null);
                onCloseTab(target);
              }}
            >
              {t('markdown.discardAndClose')}
            </button>
            <button
              type="button"
              className="rail-action-btn"
              onClick={() => setConfirmClosePath(null)}
            >
              {t('markdown.keepOpen')}
            </button>
          </div>
        </div>
      )}

      <div className="memory-editor-toolbar">
        <div className="memory-editor-meta">
          {showPathInToolbar && activeTab.relativePath.includes('/') && (
            <span
              className="memory-editor-path tabular"
              title={activeTab.absolutePath}
            >
              {activeTab.relativePath}
            </span>
          )}
          <span className="module-badge tabular">
            {activeTab.mode === 'visual' ? t('common.visual') : t('common.raw')}
          </span>
          <span
            className={
              feedback
                ? 'memory-feedback memory-feedback--success'
                : 'memory-feedback sr-only'
            }
            role="status"
          >
            {feedback ?? ''}
          </span>
        </div>

        <div className="memory-editor-actions">
          {extraActions}
          <button
            type="button"
            className="rail-action-btn"
            disabled={activeTab.past.length === 0 || saving}
            onClick={() => onUndo(activeTab.relativePath)}
          >
            {t('markdown.undo')}
          </button>
          <button
            type="button"
            className="rail-action-btn"
            disabled={activeTab.future.length === 0 || saving}
            onClick={() => onRedo(activeTab.relativePath)}
          >
            {t('markdown.redo')}
          </button>
          <button
            type="button"
            className="rail-action-btn"
            onClick={() => onCopyRaw(activeTab.relativePath)}
          >
            {t('common.copy')}
          </button>
          <button
            type="button"
            className="rail-action-btn rail-action-btn--primary"
            disabled={!isDirty || saving}
            onClick={() => onSave(activeTab.relativePath)}
          >
            {saving ? t('common.saving') : t('common.save')}
          </button>

          <div className="memory-menu-wrap" ref={menuRef}>
            <button
              ref={menuTriggerRef}
              type="button"
              className="memory-menu-trigger"
              aria-label={t('markdown.moreOptionsAria')}
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              onClick={() => setMenuOpen((prev) => !prev)}
            >
              <MoreHorizontalIcon size={15} />
            </button>
            {menuOpen && (
              <div className="memory-menu" role="menu">
                <button
                  type="button"
                  role="menuitem"
                  className="memory-menu-item"
                  onClick={() => {
                    setMenuOpen(false);
                    onToggleMode(activeTab.relativePath);
                  }}
                >
                  {activeTab.mode === 'visual'
                    ? t('markdown.switchToRaw')
                    : t('markdown.switchToVisual')}
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="memory-menu-item"
                  disabled={saving}
                  onClick={() => {
                    setMenuOpen(false);
                    if (isDirty) {
                      setConfirmReloadPath(activeTab.relativePath);
                    } else {
                      onReload(activeTab.relativePath);
                    }
                  }}
                >
                  {t('markdown.reloadFromDisk')}
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {isDirty && confirmReloadPath === activeTab.relativePath && (
        <div className="memory-dirty-banner" role="alert">
          <span>{t('markdown.reloadConfirmText')}</span>
          <div className="memory-dirty-actions">
            <button
              type="button"
              className="rail-action-btn rail-action-btn--primary"
              disabled={saving}
              onClick={() => {
                setConfirmReloadPath(null);
                onReload(activeTab.relativePath);
              }}
            >
              {t('markdown.confirmReload')}
            </button>
            <button
              type="button"
              className="rail-action-btn"
              onClick={() => setConfirmReloadPath(null)}
            >
              {t('common.cancel')}
            </button>
          </div>
        </div>
      )}

      {extraBanner}

      <div className="memory-editor-body">
        {activeTab.mode === 'raw' ? (
          <textarea
            className="memory-raw-textarea tabular"
            aria-label={t('markdown.rawEditorAria', {
              path: activeTab.relativePath,
            })}
            value={activeTab.content}
            spellCheck={false}
            onChange={(event) =>
              onChangeContent(activeTab.relativePath, event.target.value)
            }
          />
        ) : (
          <div className="memory-visual-surface">
            <MarkdownRenderer
              key={activeTab.relativePath}
              markdown={activeTab.content}
              onToggleTask={(lineIndex) => {
                const next = toggleMarkdownTaskAtLine(
                  activeTab.content,
                  lineIndex,
                );
                if (next !== activeTab.content) {
                  onChangeContent(activeTab.relativePath, next);
                }
              }}
              onReplaceBlock={(startLine, endLine, nextText, headingLevel) => {
                const next = replaceMarkdownBlockText(
                  activeTab.content,
                  startLine,
                  endLine,
                  nextText,
                  headingLevel,
                );
                if (next !== activeTab.content) {
                  onChangeContent(activeTab.relativePath, next);
                }
              }}
              onOpenRelativeLink={
                onOpenRelativeLink
                  ? (href) => onOpenRelativeLink(activeTab.relativePath, href)
                  : undefined
              }
            />
          </div>
        )}
      </div>
    </section>
  );
}
