/**
 * Limpa wrappers e metadados automáticos injetados por harnesses/agentes
 * (ex.: `<USER_REQUEST>`, `<ADDITIONAL_METADATA>`, `<SYSTEM_MESSAGE>`)
 * preservando o conteúdo útil da mensagem com varredura linear O(n).
 */

const STRIP_BLOCK_TAG_SET: ReadonlySet<string> = new Set([
  'additional_metadata',
  'user_settings_change',
  'context_summary',
  'memory_context',
  'environment_details',
  'open_files',
  'active_document',
  'current_state',
  'ephemeral_message',
  'system-reminder',
  'ide_opened_file',
  'ide_selection',
  'task_notification',
  'attachments',
]);

const UNWRAP_TAG_SET: ReadonlySet<string> = new Set([
  'user_request',
  'user_query',
  'system_message',
]);

const MAX_TAG_ATTR_LEN = 200;

// Frase padrão injetada antes de <SYSTEM_MESSAGE> pelo runtime do agente.
const SYSTEM_MESSAGE_PREAMBLE_LINE_REGEX =
  /^The following is a\s*<SYSTEM_MESSAGE>\s*not actually sent by the user\./i;

// Cabeçalho técnico `[Message] timestamp=... sender=... priority=... content=...` (linear, sem backtracking).
const INTERNAL_MESSAGE_HEADER_REGEX =
  /^\[Message\]\s+timestamp=\S+\s+sender=\S+\s+priority=\S+\s+content=/i;

const EXCESS_BLANK_LINES_REGEX = /\n{3,}/g;

interface ParsedStandaloneTag {
  readonly kind: 'open' | 'close';
  readonly name: string;
}

function isValidTagNameChar(ch: string): boolean {
  const code = ch.charCodeAt(0);
  return (
    (code >= 65 && code <= 90) || // A-Z
    (code >= 97 && code <= 122) || // a-z
    (code >= 48 && code <= 57) || // 0-9
    ch === '_' ||
    ch === '-'
  );
}

/**
 * Reconhece uma tag isolada ocupando a linha inteira (ex.: `<USER_REQUEST>` ou `</ADDITIONAL_METADATA>`).
 * Complexidade O(k) onde k <= linha, sem regex com quantificadores aninhados.
 */
function parseStandaloneTag(trimmed: string): ParsedStandaloneTag | null {
  if (
    trimmed.length < 3 ||
    trimmed[0] !== '<' ||
    trimmed[trimmed.length - 1] !== '>'
  ) {
    return null;
  }
  const isClose = trimmed[1] === '/';
  let i = isClose ? 2 : 1;
  const nameStart = i;
  while (i < trimmed.length - 1 && isValidTagNameChar(trimmed[i] ?? '')) {
    i += 1;
  }
  if (i === nameStart) {
    return null;
  }
  const name = trimmed.slice(nameStart, i).toLowerCase();
  if (i === trimmed.length - 1) {
    return { kind: isClose ? 'close' : 'open', name };
  }
  if (isClose) {
    return null;
  }
  // Para tag de abertura com atributos curtos, exige espaço logo após o nome e sem '<' ou '>' internos.
  const nextChar = trimmed[i];
  if (nextChar !== ' ' && nextChar !== '\t') {
    return null;
  }
  const attrSegment = trimmed.slice(i, trimmed.length - 1);
  if (
    attrSegment.length > MAX_TAG_ATTR_LEN ||
    attrSegment.includes('<') ||
    attrSegment.includes('>')
  ) {
    return null;
  }
  return { kind: 'open', name };
}

/**
 * Reconhece uma linha inteira no formato `<TAG>conteudo</TAG>` para tags conhecidas.
 */
function parseSingleLineTaggedBlock(
  trimmed: string,
): { readonly name: string; readonly inner: string } | null {
  if (trimmed.length < 7 || trimmed[0] !== '<') {
    return null;
  }
  const openEnd = trimmed.indexOf('>');
  if (openEnd <= 1 || openEnd > MAX_TAG_ATTR_LEN + 40) {
    return null;
  }
  const openTag = parseStandaloneTag(trimmed.slice(0, openEnd + 1));
  if (openTag?.kind !== 'open') {
    return null;
  }
  const closeSuffix = `</${openTag.name}>`;
  const lowerTrimmed = trimmed.toLowerCase();
  const firstCloseIdx = lowerTrimmed.indexOf(closeSuffix, openEnd + 1);
  if (
    firstCloseIdx === -1 ||
    firstCloseIdx + closeSuffix.length !== trimmed.length
  ) {
    return null;
  }
  return {
    name: openTag.name,
    inner: trimmed.slice(openEnd + 1, firstCloseIdx),
  };
}

function detectFenceMarker(trimmed: string): '```' | '~~~' | null {
  if (trimmed.startsWith('```')) {
    return '```';
  }
  if (trimmed.startsWith('~~~')) {
    return '~~~';
  }
  return null;
}

export function cleanAgentMessageText(raw: string): string {
  if (raw.length === 0) {
    return '';
  }

  const lines = raw.replace(/\r\n/g, '\n').split('\n');
  const output: string[] = [];
  let activeFence: '```' | '~~~' | null = null;
  let skippingBlockTag: string | null = null;

  for (const line of lines) {
    const trimmed = line.trim();

    if (skippingBlockTag !== null) {
      const tag = parseStandaloneTag(trimmed);
      if (tag?.kind === 'close' && tag.name === skippingBlockTag) {
        skippingBlockTag = null;
      }
      continue;
    }

    const fence = detectFenceMarker(trimmed);
    if (fence !== null) {
      if (activeFence === null) {
        activeFence = fence;
      } else if (activeFence === fence) {
        activeFence = null;
      }
      output.push(line);
      continue;
    }

    if (activeFence !== null) {
      output.push(line);
      continue;
    }

    if (SYSTEM_MESSAGE_PREAMBLE_LINE_REGEX.test(trimmed)) {
      continue;
    }

    const singleLineBlock = parseSingleLineTaggedBlock(trimmed);
    if (singleLineBlock) {
      if (STRIP_BLOCK_TAG_SET.has(singleLineBlock.name)) {
        continue;
      }
      if (UNWRAP_TAG_SET.has(singleLineBlock.name)) {
        const unwrapped = singleLineBlock.inner.trim();
        if (unwrapped.length > 0) {
          output.push(unwrapped);
        }
        continue;
      }
    }

    const standaloneTag = parseStandaloneTag(trimmed);
    if (standaloneTag) {
      if (
        standaloneTag.kind === 'open' &&
        STRIP_BLOCK_TAG_SET.has(standaloneTag.name)
      ) {
        skippingBlockTag = standaloneTag.name;
        continue;
      }
      if (
        standaloneTag.kind === 'close' &&
        STRIP_BLOCK_TAG_SET.has(standaloneTag.name)
      ) {
        continue;
      }
      if (UNWRAP_TAG_SET.has(standaloneTag.name)) {
        continue;
      }
    }

    if (INTERNAL_MESSAGE_HEADER_REGEX.test(trimmed)) {
      const strippedHeader = trimmed
        .replace(INTERNAL_MESSAGE_HEADER_REGEX, '')
        .trim();
      if (strippedHeader.length > 0) {
        output.push(strippedHeader);
      }
      continue;
    }

    output.push(line);
  }

  return output.join('\n').replace(EXCESS_BLANK_LINES_REGEX, '\n\n').trim();
}

export function cleanOptionalMessageText(value: unknown): string | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }
  const cleaned = cleanAgentMessageText(value);
  return cleaned.length > 0 ? cleaned : undefined;
}
