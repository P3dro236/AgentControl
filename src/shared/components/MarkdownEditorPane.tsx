import { useEffect, useRef, useState } from 'react';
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
  emptyMessage = 'Selecione um arquivo Markdown na barra lateral para visualizar ou editar, ou abra o fluxo de Onboarding.',
  editorAriaLabel = 'Editor de memória Markdown',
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
  const [menuOpen, setMenuOpen] = useState(false);
  const [confirmClosePath, setConfirmClosePath] = useState<string | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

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
        setMenuOpen(false);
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
  }, [tabs, confirmClosePath]);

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
        <p className="diagnostics-message">{emptyMessage}</p>
      </div>
    );
  }

  return (
    <section
      className="memory-editor-pane"
      aria-label={editorAriaLabel}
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
      <div className="memory-tabs" role="tablist" aria-label="Arquivos abertos">
        {tabs.map((tab) => {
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
                type="button"
                role="tab"
                aria-selected={selected}
                className="memory-tab-select"
                title={tab.relativePath}
                onClick={() => onSelectTab(tab.relativePath)}
              >
                <span className="memory-tab-name">
                  {getTabLabel(tab.relativePath)}
                </span>
                {tabDirty && (
                  <span
                    className="memory-tab-dirty"
                    aria-hidden="true"
                    title="Alterações não salvas"
                  />
                )}
              </button>
              <button
                type="button"
                className="memory-tab-close"
                aria-label={`Fechar ${tab.relativePath}`}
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
            Descartar alterações não salvas em{' '}
            <code className="tabular">{confirmClosePath}</code>?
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
              Descartar e fechar
            </button>
            <button
              type="button"
              className="rail-action-btn"
              onClick={() => setConfirmClosePath(null)}
            >
              Manter aberto
            </button>
          </div>
        </div>
      )}

      <div className="memory-editor-toolbar">
        <div className="memory-editor-meta">
          <span
            className="memory-editor-path tabular"
            title={activeTab.absolutePath}
          >
            {activeTab.relativePath}
          </span>
          <span className="module-badge tabular">
            {activeTab.mode === 'visual' ? 'Visual' : 'Raw'}
          </span>
          {isDirty && (
            <span className="memory-dirty-label tabular">Modificado</span>
          )}
          {feedback && (
            <span className="memory-feedback" role="status">
              {feedback}
            </span>
          )}
        </div>

        <div className="memory-editor-actions">
          <button
            type="button"
            className="rail-action-btn"
            disabled={activeTab.past.length === 0 || saving}
            onClick={() => onUndo(activeTab.relativePath)}
          >
            Desfazer
          </button>
          <button
            type="button"
            className="rail-action-btn"
            disabled={activeTab.future.length === 0 || saving}
            onClick={() => onRedo(activeTab.relativePath)}
          >
            Refazer
          </button>
          <button
            type="button"
            className="rail-action-btn"
            onClick={() => onCopyRaw(activeTab.relativePath)}
          >
            Copiar
          </button>
          <button
            type="button"
            className="rail-action-btn rail-action-btn--primary"
            disabled={!isDirty || saving}
            onClick={() => onSave(activeTab.relativePath)}
          >
            {saving ? 'Salvando...' : 'Salvar'}
          </button>

          <div className="memory-menu-wrap" ref={menuRef}>
            <button
              type="button"
              className="memory-menu-trigger"
              aria-label="Mais opções do editor"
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
                    ? 'Alternar para modo Raw'
                    : 'Alternar para modo Visual'}
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="memory-menu-item"
                  disabled={saving}
                  onClick={() => {
                    setMenuOpen(false);
                    onReload(activeTab.relativePath);
                  }}
                >
                  Recarregar do disco
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="memory-editor-body">
        {activeTab.mode === 'raw' ? (
          <textarea
            className="memory-raw-textarea tabular"
            aria-label={`Editor Markdown Raw de ${activeTab.relativePath}`}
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
