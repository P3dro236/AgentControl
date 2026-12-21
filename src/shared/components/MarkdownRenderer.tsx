import { type ReactNode, useMemo, useState } from 'react';
import { useI18n } from '../i18n';
import {
  type MarkdownBlock,
  parseInlineTokens,
  parseMarkdownDocument,
} from '../utils/markdown-parser';

interface MarkdownRendererProps {
  readonly markdown: string;
  readonly onToggleTask?: (lineIndex: number) => void;
  readonly onReplaceBlock?: (
    startLine: number,
    endLine: number,
    nextText: string,
    headingLevel?: 1 | 2 | 3 | 4 | 5 | 6,
  ) => void;
  readonly onOpenRelativeLink?: (href: string) => void;
}

const EXTERNAL_HREF_REGEX = /^(?:https?:\/\/|mailto:)/i;

function renderInline(
  text: string,
  keyPrefix: string,
  onOpenRelativeLink?: (href: string) => void,
): ReactNode[] {
  const tokens = parseInlineTokens(text);
  let cursor = 0;
  return tokens.map((token): ReactNode => {
    const key = `${keyPrefix}-${cursor}-${token.kind}`;
    cursor += 1;
    switch (token.kind) {
      case 'text':
        return token.text;
      case 'strong':
        return <strong key={key}>{token.text}</strong>;
      case 'em':
        return <em key={key}>{token.text}</em>;
      case 'del':
        return <del key={key}>{token.text}</del>;
      case 'code':
        return (
          <code key={key} className="md-inline-code tabular">
            {token.text}
          </code>
        );
      case 'link': {
        const isExternal = EXTERNAL_HREF_REGEX.test(token.href);
        if (!isExternal) {
          if (onOpenRelativeLink) {
            return (
              <button
                key={key}
                type="button"
                className="md-link-btn"
                onClick={() => onOpenRelativeLink(token.href)}
              >
                {token.label}
              </button>
            );
          }
          return (
            <span
              key={key}
              className="md-link md-link--inert"
              title={token.href}
            >
              {token.label}
            </span>
          );
        }
        return (
          <a
            key={key}
            href={token.href}
            className="md-link"
            target="_blank"
            rel="noreferrer noopener"
          >
            {token.label}
          </a>
        );
      }
      default:
        return null;
    }
  });
}

function renderHeadingElement(
  level: 1 | 2 | 3 | 4 | 5 | 6,
  children: ReactNode,
) {
  switch (level) {
    case 1:
      return <h1 className="md-h1">{children}</h1>;
    case 2:
      return <h2 className="md-h2">{children}</h2>;
    case 3:
      return <h3 className="md-h3">{children}</h3>;
    case 4:
      return <h4 className="md-h4">{children}</h4>;
    case 5:
      return <h5 className="md-h5">{children}</h5>;
    case 6:
      return <h6 className="md-h6">{children}</h6>;
  }
}

export function MarkdownRenderer({
  markdown,
  onToggleTask,
  onReplaceBlock,
  onOpenRelativeLink,
}: MarkdownRendererProps) {
  const { t } = useI18n();
  const parsed = useMemo(() => parseMarkdownDocument(markdown), [markdown]);
  const [editingBlockState, setEditingBlock] = useState<{
    readonly sourceMarkdown: string;
    readonly startLine: number;
    readonly endLine: number;
    readonly headingLevel?: 1 | 2 | 3 | 4 | 5 | 6;
    readonly draft: string;
  } | null>(null);
  const editingBlock =
    editingBlockState?.sourceMarkdown === markdown ? editingBlockState : null;

  const commitBlockEdit = () => {
    if (!editingBlock || !onReplaceBlock) {
      setEditingBlock(null);
      return;
    }
    onReplaceBlock(
      editingBlock.startLine,
      editingBlock.endLine,
      editingBlock.draft,
      editingBlock.headingLevel,
    );
    setEditingBlock(null);
  };

  const renderBlock = (block: MarkdownBlock) => {
    const blockKey = `${block.kind}-${block.startLine}-${block.endLine}`;
    const isEditing =
      editingBlock !== null &&
      editingBlock.startLine === block.startLine &&
      editingBlock.endLine === block.endLine;

    if (
      isEditing &&
      (block.kind === 'heading' || block.kind === 'paragraph') &&
      onReplaceBlock
    ) {
      return (
        <div key={blockKey} className="md-inline-editor">
          {block.kind === 'heading' ? (
            <input
              type="text"
              className="md-inline-input"
              aria-label={t('markdown.editHeadingAria')}
              value={editingBlock.draft}
              onChange={(e) =>
                setEditingBlock({ ...editingBlock, draft: e.target.value })
              }
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  commitBlockEdit();
                } else if (e.key === 'Escape') {
                  setEditingBlock(null);
                }
              }}
            />
          ) : (
            <textarea
              className="md-inline-textarea"
              aria-label={t('markdown.editParagraphAria')}
              rows={3}
              value={editingBlock.draft}
              onChange={(e) =>
                setEditingBlock({ ...editingBlock, draft: e.target.value })
              }
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  setEditingBlock(null);
                } else if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                  e.preventDefault();
                  commitBlockEdit();
                }
              }}
            />
          )}
          <div className="md-inline-actions">
            <button
              type="button"
              className="rail-action-btn rail-action-btn--primary"
              onClick={commitBlockEdit}
            >
              {t('common.apply')}
            </button>
            <button
              type="button"
              className="rail-action-btn"
              onClick={() => setEditingBlock(null)}
            >
              {t('common.cancel')}
            </button>
          </div>
        </div>
      );
    }

    switch (block.kind) {
      case 'heading':
        return (
          <div key={blockKey} className="md-block-editable">
            {renderHeadingElement(
              block.level,
              renderInline(block.text, blockKey, onOpenRelativeLink),
            )}
            {onReplaceBlock && (
              <button
                type="button"
                className="md-block-edit-btn"
                aria-label={t('markdown.editBlockAria', {
                  line: block.startLine + 1,
                })}
                onClick={() =>
                  setEditingBlock({
                    sourceMarkdown: markdown,
                    startLine: block.startLine,
                    endLine: block.endLine,
                    headingLevel: block.level,
                    draft: block.text,
                  })
                }
              >
                {t('common.edit')}
              </button>
            )}
          </div>
        );

      case 'paragraph':
        return (
          <div key={blockKey} className="md-block-editable">
            <p className="md-paragraph">
              {renderInline(block.text, blockKey, onOpenRelativeLink)}
            </p>
            {onReplaceBlock && (
              <button
                type="button"
                className="md-block-edit-btn"
                aria-label={t('markdown.editBlockAria', {
                  line: block.startLine + 1,
                })}
                onClick={() =>
                  setEditingBlock({
                    sourceMarkdown: markdown,
                    startLine: block.startLine,
                    endLine: block.endLine,
                    draft: block.text,
                  })
                }
              >
                {t('common.edit')}
              </button>
            )}
          </div>
        );

      case 'list': {
        const items = block.items.map((item) => {
          const itemKey = `${blockKey}-li-${item.lineIndex}`;
          if (item.checked !== undefined) {
            return (
              <li key={itemKey} className="md-task-item">
                <label className="md-task-label">
                  <input
                    type="checkbox"
                    className="md-task-checkbox"
                    checked={item.checked}
                    disabled={!onToggleTask}
                    onChange={() => onToggleTask?.(item.lineIndex)}
                  />
                  <span
                    className={
                      item.checked
                        ? 'md-task-text md-task-text--done'
                        : 'md-task-text'
                    }
                  >
                    {renderInline(item.text, itemKey, onOpenRelativeLink)}
                  </span>
                </label>
              </li>
            );
          }
          return (
            <li key={itemKey} className="md-list-item">
              {renderInline(item.text, itemKey, onOpenRelativeLink)}
            </li>
          );
        });
        return block.ordered ? (
          <ol key={blockKey} className="md-list md-list--ordered">
            {items}
          </ol>
        ) : (
          <ul key={blockKey} className="md-list">
            {items}
          </ul>
        );
      }

      case 'blockquote': {
        let qIdx = 0;
        return (
          <blockquote key={blockKey} className="md-blockquote">
            {block.lines.map((line) => {
              const lineKey = `${blockKey}-q-${qIdx}`;
              qIdx += 1;
              return (
                <p key={lineKey} className="md-paragraph">
                  {renderInline(line, lineKey, onOpenRelativeLink)}
                </p>
              );
            })}
          </blockquote>
        );
      }

      case 'code':
        return (
          <div key={blockKey} className="md-code-block">
            {block.language && (
              <div className="md-code-lang tabular">{block.language}</div>
            )}
            <pre className="md-code-pre tabular">
              <code>{block.code}</code>
            </pre>
          </div>
        );

      case 'table': {
        let hIdx = 0;
        let rIdx = 0;
        return (
          <div key={blockKey} className="md-table-wrap">
            <table className="md-table">
              <thead>
                <tr>
                  {block.headers.map((header) => {
                    const hKey = `${blockKey}-h-${hIdx}`;
                    hIdx += 1;
                    return (
                      <th key={hKey}>
                        {renderInline(header, hKey, onOpenRelativeLink)}
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {block.rows.map((row) => {
                  const rowKey = `${blockKey}-r-${rIdx}`;
                  rIdx += 1;
                  let cIdx = 0;
                  return (
                    <tr key={rowKey}>
                      {row.map((cell) => {
                        const cKey = `${rowKey}-c-${cIdx}`;
                        cIdx += 1;
                        return (
                          <td key={cKey}>
                            {renderInline(cell, cKey, onOpenRelativeLink)}
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        );
      }

      case 'hr':
        return <hr key={blockKey} className="md-hr" />;
    }
  };

  if (parsed.frontmatter.length === 0 && parsed.blocks.length === 0) {
    return (
      <div className="md-empty">
        {t('markdown.emptyDocBefore')}
        <strong>⋯</strong>
        {t('markdown.emptyDocAfter')}
      </div>
    );
  }

  return (
    <article className="md-document">
      {parsed.frontmatter.length > 0 && (
        <dl
          className="md-frontmatter"
          aria-label={t('markdown.frontmatterAria')}
        >
          {parsed.frontmatter.map((entry) => (
            <div key={entry.key} className="md-frontmatter-row">
              <dt className="md-frontmatter-key tabular">{entry.key}</dt>
              <dd className="md-frontmatter-val">{entry.value}</dd>
            </div>
          ))}
        </dl>
      )}
      {parsed.blocks.map(renderBlock)}
    </article>
  );
}
