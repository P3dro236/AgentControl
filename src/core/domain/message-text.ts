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
  'pasted_content',
]);

const MAX_TAG_ATTR_LEN = 200;

// Frase padrão injetada antes de <SYSTEM_MESSAGE> pelo runtime do agente.
const SYSTEM_MESSAGE_PREAMBLE_LINE_REGEX =
  /^The following is a\s*<SYSTEM_MESSAGE>\s*not actually sent by the user\./i;

// Cabeçalho técnico `[Message] timestamp=... sender=... priority=... content=...` (linear, sem backtracking).
const INTERNAL_MESSAGE_HEADER_REGEX =
  /^\[Message\]\s+timestamp=\S+\s+sender=\S+\s+priority=\S+\s+content=/i;

const EXCESS_BLANK_LINES_REGEX = /\n{3,}/g;

// Envelope que o Claude Code recebe em projetos: `<wake …><project …><message …>texto</message>…`.
const PROJECT_ENVELOPE_OPEN = '<wake ';
const PROJECT_ENVELOPE_PROJECT_REGEX = /^<wake [^<]*>\s*<project [^<]*>/;
const PROJECT_MESSAGE_REGEX =
  /<message(\s[^<>]*)?>([\s\S]*?)(?:<\/message>|$)/g;
const TRIGGER_ATTR_REGEX = /\strigger="true"/;
const ATTACHMENT_REGEX = /<attachment(\s[^<>]*)?>(?:\s*<\/attachment>)?/g;
const ATTACHMENT_NAME_REGEX = /\sname="([^"]*)"/;
// Caminhos `@"C:\…"` que a ferramenta antepõe à mensagem quando há anexos.
const FILE_REFERENCES_ONLY_REGEX = /^(?:@(?:"[^"]*"|[^\s"]+)\s*)+$/;

// Repasse entre agentes de um projeto, com as palavras da pessoa citadas.
const RELAY_OPEN_REGEX = /^\s*(?:<coordinator-relay>\s*)?<relay\s[^<>]*>/;
const RELAY_USER_CITATION_REGEX =
  /<cited\s[^<>]*author="user"[^<>]*>([\s\S]*?)<\/cited>/g;
const RELAY_NOTE_REGEX = /<note>([\s\S]*?)<\/note>/;

// Resposta do usuário a uma pergunta do Codex, gravada como JSON.
const QUESTION_REPLY_OPEN = '<send_user_message_question_reply>';
const QUESTION_REPLY_CLOSE = '</send_user_message_question_reply>';

const XML_ENTITIES: Readonly<Record<string, string>> = {
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&#39;': "'",
  '&apos;': "'",
  '&amp;': '&',
};

function decodeXmlEntities(text: string): string {
  return text.replace(
    /&(?:lt|gt|quot|#39|apos|amp);/g,
    (entity) => XML_ENTITIES[entity] ?? entity,
  );
}

/** Extrai só o que a pessoa escreveu dentro do envelope de projeto do Claude Code. */
function unwrapProjectEnvelope(text: string): string {
  const start = text.indexOf(PROJECT_ENVELOPE_OPEN);
  if (start === -1 || text.slice(0, start).includes('\n')) {
    return text;
  }
  const envelope = text.slice(start);
  if (!PROJECT_ENVELOPE_PROJECT_REGEX.test(envelope)) {
    return text;
  }
  const messages = [...envelope.matchAll(PROJECT_MESSAGE_REGEX)];
  // As demais mensagens do envelope são contexto; a de `trigger="true"` é a nova.
  const triggers = messages.filter((match) =>
    TRIGGER_ATTR_REGEX.test(match[1] ?? ''),
  );
  const bodies = (triggers.length > 0 ? triggers : messages).map((match) =>
    decodeXmlEntities(
      (match[2] ?? '').replace(ATTACHMENT_REGEX, (_tag, attrs?: string) => {
        const name = ATTACHMENT_NAME_REGEX.exec(attrs ?? '')?.[1];
        return name ? `[${name}]` : '';
      }),
    ).trim(),
  );
  if (bodies.length === 0) {
    return text;
  }
  const prefix = text.slice(0, start).trim();
  return [FILE_REFERENCES_ONLY_REGEX.test(prefix) ? '' : prefix, ...bodies]
    .filter((part) => part.length > 0)
    .join('\n\n');
}

/** Repasse de outro Claude: vale o que a pessoa escreveu ou, sem isso, a nota de quem repassou. */
function unwrapRelay(text: string): string {
  if (!RELAY_OPEN_REGEX.test(text)) {
    return text;
  }
  const bodies = [...text.matchAll(RELAY_USER_CITATION_REGEX)].map((match) =>
    decodeXmlEntities(match[1] ?? '').trim(),
  );
  const note = RELAY_NOTE_REGEX.exec(text)?.[1];
  const parts = bodies.length > 0 ? bodies : note ? [note.trim()] : [];
  return parts.length > 0 ? parts.join('\n\n') : text;
}

/** Verdadeiro quando o repasse traz uma mensagem escrita pela própria pessoa. */
export function isRelayedUserMessage(text: string): boolean {
  return (
    RELAY_OPEN_REGEX.test(text) && text.search(RELAY_USER_CITATION_REGEX) !== -1
  );
}

/** Converte a resposta em JSON do Codex em `pergunta → resposta`. */
function formatQuestionReply(text: string): string {
  const trimmed = text.trim();
  if (
    !trimmed.startsWith(QUESTION_REPLY_OPEN) ||
    !trimmed.endsWith(QUESTION_REPLY_CLOSE)
  ) {
    return text;
  }
  let replies: unknown;
  try {
    replies = JSON.parse(
      trimmed.slice(QUESTION_REPLY_OPEN.length, -QUESTION_REPLY_CLOSE.length),
    );
  } catch {
    return text;
  }
  if (!Array.isArray(replies) || replies.length === 0) {
    return text;
  }
  const lines: string[] = [];
  for (const reply of replies) {
    const { question, answer } = (reply ?? {}) as Record<string, unknown>;
    const answerText = Array.isArray(answer)
      ? answer.filter((part) => typeof part === 'string').join(', ')
      : answer;
    if (typeof question !== 'string' || typeof answerText !== 'string') {
      return text;
    }
    lines.push(`${question.trim()}\n→ ${answerText.trim()}`);
  }
  return lines.join('\n\n');
}

/** Títulos antigos foram gravados a partir do texto ainda com o envelope da ferramenta. */
export function isHarnessMarkupTitle(title: string): boolean {
  return (
    title.startsWith(PROJECT_ENVELOPE_OPEN) ||
    title.startsWith(QUESTION_REPLY_OPEN)
  );
}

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
  // Para tag com atributos curtos (o fechamento de `pasted_content` repete o id), exige espaço logo após o nome e sem '<' ou '>' internos.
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
  return { kind: isClose ? 'close' : 'open', name };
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

  const unwrapped = formatQuestionReply(
    unwrapRelay(unwrapProjectEnvelope(raw.replace(/\r\n/g, '\n'))),
  );
  const lines = unwrapped.split('\n');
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
