export interface MarkdownFrontmatterEntry {
  readonly key: string;
  readonly value: string;
}

export type InlineToken =
  | { readonly kind: 'text'; readonly text: string }
  | { readonly kind: 'strong'; readonly text: string }
  | { readonly kind: 'em'; readonly text: string }
  | { readonly kind: 'code'; readonly text: string }
  | { readonly kind: 'del'; readonly text: string }
  | { readonly kind: 'link'; readonly label: string; readonly href: string };

export interface MarkdownListItem {
  readonly text: string;
  readonly checked?: boolean;
  readonly lineIndex: number;
}

export type MarkdownBlock =
  | {
      readonly kind: 'heading';
      readonly level: 1 | 2 | 3 | 4 | 5 | 6;
      readonly text: string;
      readonly startLine: number;
      readonly endLine: number;
    }
  | {
      readonly kind: 'paragraph';
      readonly text: string;
      readonly startLine: number;
      readonly endLine: number;
    }
  | {
      readonly kind: 'list';
      readonly ordered: boolean;
      readonly items: readonly MarkdownListItem[];
      readonly startLine: number;
      readonly endLine: number;
    }
  | {
      readonly kind: 'blockquote';
      readonly lines: readonly string[];
      readonly startLine: number;
      readonly endLine: number;
    }
  | {
      readonly kind: 'code';
      readonly language: string;
      readonly code: string;
      readonly startLine: number;
      readonly endLine: number;
    }
  | {
      readonly kind: 'table';
      readonly headers: readonly string[];
      readonly rows: readonly (readonly string[])[];
      readonly startLine: number;
      readonly endLine: number;
    }
  | {
      readonly kind: 'hr';
      readonly startLine: number;
      readonly endLine: number;
    };

export interface ParsedMarkdownDocument {
  readonly frontmatter: readonly MarkdownFrontmatterEntry[];
  readonly blocks: readonly MarkdownBlock[];
}

const HEADING_REGEX = /^(#{1,6})\s+(.*)$/;
const HR_REGEX = /^(?:[-*_]\s*){3,}$/;
const FENCE_START_REGEX = /^```([a-zA-Z0-9_+-]*)\s*$/;
const FENCE_END_REGEX = /^```\s*$/;
const UNORDERED_ITEM_REGEX = /^\s*[-*+]\s+(?:\[([ xX])\]\s+)?(.*)$/;
const ORDERED_ITEM_REGEX = /^\s*\d+\.\s+(.*)$/;
const TABLE_SEP_REGEX = /^\|?(?:\s*:?-{2,}:?\s*\|)+\s*:?-{2,}:?\s*\|?$/;
const SAFE_HREF_REGEX = /^(?:https?:\/\/|mailto:)/i;

function hasAsciiControlChar(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) {
      return true;
    }
  }
  return false;
}

function sanitizeHref(raw: string): string | null {
  if (hasAsciiControlChar(raw)) {
    return null;
  }
  const trimmed = raw.trim();
  if (trimmed.length === 0 || /^[\\/]{2}/.test(trimmed)) {
    return null;
  }
  if (SAFE_HREF_REGEX.test(trimmed)) {
    return trimmed;
  }
  if (
    trimmed.startsWith('#') ||
    trimmed.startsWith('./') ||
    trimmed.startsWith('../')
  ) {
    return trimmed;
  }
  // Allowlist: caminho relativo sem ':' antes da primeira '/', '?' ou '#'.
  const colonIdx = trimmed.indexOf(':');
  if (colonIdx !== -1) {
    const firstSep = trimmed.search(/[/?#]/);
    if (firstSep === -1 || colonIdx < firstSep) {
      return null;
    }
  }
  return trimmed;
}

function splitTableRow(line: string): string[] {
  const trimmed = line.trim().replace(/^\|/, '').replace(/\|$/, '');
  return trimmed.split('|').map((cell) => cell.trim());
}

export function parseInlineTokens(text: string): InlineToken[] {
  const tokens: InlineToken[] = [];
  const pattern =
    /(`[^`\n]+`)|(\*\*[^*\n]+\*\*)|(\*[^*\n]+\*)|(~~[^~\n]+~~)|(\[[^\]\n]+\]\(([^)\n]+)\))/g;
  let lastIndex = 0;

  for (const match of text.matchAll(pattern)) {
    const idx = match.index ?? 0;
    if (idx > lastIndex) {
      tokens.push({ kind: 'text', text: text.slice(lastIndex, idx) });
    }
    const full = match[0];
    if (match[1]) {
      tokens.push({ kind: 'code', text: full.slice(1, -1) });
    } else if (match[2]) {
      tokens.push({ kind: 'strong', text: full.slice(2, -2) });
    } else if (match[3]) {
      tokens.push({ kind: 'em', text: full.slice(1, -1) });
    } else if (match[4]) {
      tokens.push({ kind: 'del', text: full.slice(2, -2) });
    } else if (match[5] && match[6]) {
      const labelMatch = /^\[([^\]\n]+)\]/.exec(full);
      const label = labelMatch?.[1] ?? full;
      const safeHref = sanitizeHref(match[6]);
      if (safeHref) {
        tokens.push({ kind: 'link', label, href: safeHref });
      } else {
        tokens.push({ kind: 'text', text: label });
      }
    }
    lastIndex = idx + full.length;
  }

  if (lastIndex < text.length) {
    tokens.push({ kind: 'text', text: text.slice(lastIndex) });
  }
  return tokens;
}

export function parseMarkdownDocument(
  markdown: string,
): ParsedMarkdownDocument {
  const normalized = markdown.replace(/\r\n/g, '\n');
  const lines = normalized.split('\n');
  const frontmatter: MarkdownFrontmatterEntry[] = [];
  const blocks: MarkdownBlock[] = [];
  let i = 0;

  // Frontmatter YAML opcional no início do arquivo.
  if (lines[0]?.trim() === '---') {
    let endIdx = -1;
    for (let j = 1; j < lines.length; j += 1) {
      if (lines[j]?.trim() === '---') {
        endIdx = j;
        break;
      }
    }
    if (endIdx > 0) {
      for (let j = 1; j < endIdx; j += 1) {
        const line = lines[j] ?? '';
        const colonIdx = line.indexOf(':');
        if (colonIdx > 0) {
          const key = line.slice(0, colonIdx).trim();
          const value = line
            .slice(colonIdx + 1)
            .trim()
            .replace(/^["']|["']$/g, '');
          if (key.length > 0) {
            frontmatter.push({ key, value });
          }
        }
      }
      i = endIdx + 1;
    }
  }

  while (i < lines.length) {
    const line = lines[i] ?? '';
    const trimmed = line.trim();

    if (trimmed.length === 0) {
      i += 1;
      continue;
    }

    const fenceMatch = FENCE_START_REGEX.exec(trimmed);
    if (fenceMatch) {
      const startLine = i;
      const language = fenceMatch[1] ?? '';
      const codeLines: string[] = [];
      i += 1;
      while (
        i < lines.length &&
        !FENCE_END_REGEX.test((lines[i] ?? '').trim())
      ) {
        codeLines.push(lines[i] ?? '');
        i += 1;
      }
      const endLine = i < lines.length ? i : lines.length - 1;
      if (i < lines.length) {
        i += 1;
      }
      blocks.push({
        kind: 'code',
        language,
        code: codeLines.join('\n'),
        startLine,
        endLine,
      });
      continue;
    }

    const headingMatch = HEADING_REGEX.exec(trimmed);
    if (headingMatch?.[1]) {
      const level = headingMatch[1].length as 1 | 2 | 3 | 4 | 5 | 6;
      blocks.push({
        kind: 'heading',
        level,
        text: (headingMatch[2] ?? '').trim(),
        startLine: i,
        endLine: i,
      });
      i += 1;
      continue;
    }

    if (HR_REGEX.test(trimmed)) {
      blocks.push({ kind: 'hr', startLine: i, endLine: i });
      i += 1;
      continue;
    }

    // Tabela GFM (cabeçalho + separador ---).
    if (
      trimmed.includes('|') &&
      i + 1 < lines.length &&
      TABLE_SEP_REGEX.test((lines[i + 1] ?? '').trim())
    ) {
      const startLine = i;
      const headers = splitTableRow(line);
      const rows: string[][] = [];
      i += 2;
      while (i < lines.length && (lines[i] ?? '').trim().includes('|')) {
        rows.push(splitTableRow(lines[i] ?? ''));
        i += 1;
      }
      blocks.push({
        kind: 'table',
        headers,
        rows,
        startLine,
        endLine: i - 1,
      });
      continue;
    }

    if (trimmed.startsWith('>')) {
      const startLine = i;
      const quoteLines: string[] = [];
      while (i < lines.length && (lines[i] ?? '').trim().startsWith('>')) {
        quoteLines.push((lines[i] ?? '').trim().replace(/^>\s?/, ''));
        i += 1;
      }
      blocks.push({
        kind: 'blockquote',
        lines: quoteLines,
        startLine,
        endLine: i - 1,
      });
      continue;
    }

    if (UNORDERED_ITEM_REGEX.test(line)) {
      const startLine = i;
      const items: MarkdownListItem[] = [];
      while (i < lines.length) {
        const current = lines[i] ?? '';
        const m = UNORDERED_ITEM_REGEX.exec(current);
        if (!m) {
          break;
        }
        const checkMark = m[1];
        items.push({
          text: m[2] ?? '',
          ...(checkMark !== undefined
            ? { checked: checkMark.toLowerCase() === 'x' }
            : {}),
          lineIndex: i,
        });
        i += 1;
      }
      blocks.push({
        kind: 'list',
        ordered: false,
        items,
        startLine,
        endLine: i - 1,
      });
      continue;
    }

    if (ORDERED_ITEM_REGEX.test(line)) {
      const startLine = i;
      const items: MarkdownListItem[] = [];
      while (i < lines.length) {
        const current = lines[i] ?? '';
        const m = ORDERED_ITEM_REGEX.exec(current);
        if (!m) {
          break;
        }
        items.push({ text: m[1] ?? '', lineIndex: i });
        i += 1;
      }
      blocks.push({
        kind: 'list',
        ordered: true,
        items,
        startLine,
        endLine: i - 1,
      });
      continue;
    }

    const startLine = i;
    const paraLines: string[] = [];
    while (i < lines.length) {
      const current = lines[i] ?? '';
      const t = current.trim();
      if (
        t.length === 0 ||
        HEADING_REGEX.test(t) ||
        FENCE_START_REGEX.test(t) ||
        HR_REGEX.test(t) ||
        t.startsWith('>') ||
        UNORDERED_ITEM_REGEX.test(current) ||
        ORDERED_ITEM_REGEX.test(current)
      ) {
        break;
      }
      paraLines.push(t);
      i += 1;
    }
    blocks.push({
      kind: 'paragraph',
      text: paraLines.join(' '),
      startLine,
      endLine: i - 1,
    });
  }

  return { frontmatter, blocks };
}

export function toggleMarkdownTaskAtLine(
  markdown: string,
  lineIndex: number,
): string {
  const eol = markdown.includes('\r\n') ? '\r\n' : '\n';
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  const target = lines[lineIndex];
  if (target === undefined) {
    return markdown;
  }
  const toggled = target.replace(
    /^(\s*[-*+]\s+)\[([ xX])\]/,
    (_full, prefix: string, mark: string) =>
      `${prefix}[${mark.toLowerCase() === 'x' ? ' ' : 'x'}]`,
  );
  if (toggled === target) {
    return markdown;
  }
  lines[lineIndex] = toggled;
  return lines.join(eol);
}

export function replaceMarkdownBlockText(
  markdown: string,
  startLine: number,
  endLine: number,
  replacementPlainText: string,
  headingLevel?: 1 | 2 | 3 | 4 | 5 | 6,
): string {
  const eol = markdown.includes('\r\n') ? '\r\n' : '\n';
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  if (startLine < 0 || endLine < startLine || endLine >= lines.length) {
    return markdown;
  }
  const clean = replacementPlainText.replace(/\r\n/g, '\n').trim();
  const nextLine = headingLevel
    ? `${'#'.repeat(headingLevel)} ${clean}`
    : clean;
  lines.splice(startLine, endLine - startLine + 1, ...nextLine.split('\n'));
  return lines.join(eol);
}
