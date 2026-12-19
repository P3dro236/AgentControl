import type { DetailProfile } from '../../../core/domain/integration';

export const ADAPTER_VERSION = '0.2.0';
export const DETAILED_MAX_CHARS = 280;
export const DIAGNOSTIC_MAX_CHARS = 16_384;

const DETAILED_ARG_KEYS = [
  'CommandLine',
  'Path',
  'Role',
  'TypeName',
  'Recipient',
] as const;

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

export function shapeToolArgs(args: unknown, profile: DetailProfile): unknown {
  if (profile === 'essential' || !isPlainObject(args)) {
    return undefined;
  }
  if (profile === 'detailed') {
    const summary: Record<string, unknown> = {};
    for (const key of DETAILED_ARG_KEYS) {
      if (Object.hasOwn(args, key)) {
        const val = args[key];
        summary[key] =
          typeof val === 'string' ? truncateText(val, DETAILED_MAX_CHARS) : val;
      }
    }
    return Object.keys(summary).length > 0 ? summary : undefined;
  }
  const serialized = JSON.stringify(args);
  return serialized.length <= DIAGNOSTIC_MAX_CHARS
    ? args
    : { truncated: truncateText(serialized, DIAGNOSTIC_MAX_CHARS) };
}
