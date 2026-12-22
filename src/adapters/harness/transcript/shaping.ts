import type { DetailProfile } from '../../../core/domain/integration';
import { cleanAgentMessageText } from '../../../core/domain/message-text';

export const DETAILED_MAX_CHARS = 280;
export const DIAGNOSTIC_MAX_CHARS = 16_384;

export function isPlainObject(
  value: unknown,
): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function trimNonEmpty(value: unknown): string | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

export function truncateText(text: string, maxChars: number): string {
  return text.length <= maxChars ? text : `${text.slice(0, maxChars)}…`;
}

export function shapeToolOutput(
  content: string | undefined,
  profile: DetailProfile,
): unknown {
  if (profile === 'essential' || !content) {
    return undefined;
  }
  if (profile === 'detailed') {
    return truncateText(content, DETAILED_MAX_CHARS);
  }
  return truncateText(content, DIAGNOSTIC_MAX_CHARS);
}

/** Listas e objetos longos viram texto cortado: o perfil Detalhado só guarda resumos. */
function shapeDetailedValue(value: unknown): unknown {
  if (typeof value === 'string') {
    return truncateText(value, DETAILED_MAX_CHARS);
  }
  const serialized = JSON.stringify(value) ?? '';
  if (serialized.length <= DETAILED_MAX_CHARS) {
    return value;
  }
  const isTextList =
    Array.isArray(value) && value.every((part) => typeof part === 'string');
  return truncateText(
    isTextList ? value.join(' ') : serialized,
    DETAILED_MAX_CHARS,
  );
}

export function shapeToolArgs(
  args: unknown,
  profile: DetailProfile,
  detailedKeys: readonly string[],
): unknown {
  if (profile === 'essential' || !isPlainObject(args)) {
    return undefined;
  }
  if (profile === 'detailed') {
    const summary: Record<string, unknown> = {};
    for (const key of detailedKeys) {
      if (args[key] !== undefined) {
        summary[key] = shapeDetailedValue(args[key]);
      }
    }
    return Object.keys(summary).length > 0 ? summary : undefined;
  }
  const serialized = JSON.stringify(args);
  return serialized.length <= DIAGNOSTIC_MAX_CHARS
    ? args
    : { truncated: truncateText(serialized, DIAGNOSTIC_MAX_CHARS) };
}

export function shapeMessageData(
  base: Record<string, unknown>,
  rawText: string | undefined,
  profile: DetailProfile,
): Record<string, unknown> {
  if (profile === 'essential' || rawText === undefined) {
    return { ...base, visibility: 'metadata-only' };
  }
  const cleaned = cleanAgentMessageText(rawText);
  if (cleaned.length === 0) {
    return { ...base, visibility: 'metadata-only' };
  }
  if (profile === 'detailed') {
    return {
      ...base,
      visibility: 'summary',
      summary: truncateText(cleaned, DETAILED_MAX_CHARS),
    };
  }
  return {
    ...base,
    visibility: 'full',
    content: truncateText(cleaned, DIAGNOSTIC_MAX_CHARS),
  };
}

export function parseOptionalIso(
  value: string | undefined,
): string | undefined {
  if (!value) {
    return undefined;
  }
  const trimmed = value.trim();
  const ms = Date.parse(trimmed);
  return Number.isNaN(ms) ? undefined : new Date(ms).toISOString();
}
