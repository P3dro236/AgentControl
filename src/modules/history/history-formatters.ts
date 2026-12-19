import type { EventCategoryFilter } from '../../core/domain/history-analytics';
import {
  formatDurationMs,
  formatPercent,
  formatSignedDurationMs,
  formatSignedNumber,
} from '../../core/domain/history-reports';
import { cleanOptionalMessageText } from '../../core/domain/message-text';
import type { PersistedEvent } from '../../shared/ipc/contracts';

export {
  formatDurationMs,
  formatPercent,
  formatSignedDurationMs,
  formatSignedNumber,
};

export const CATEGORY_LABELS: Readonly<Record<EventCategoryFilter, string>> = {
  all: 'Todas',
  session: 'Sessão',
  agent: 'Agente',
  tool: 'Ferramenta',
  file: 'Arquivo',
  phase: 'Fase',
  diagnostic: 'Diagnóstico',
};

export const FAILURE_CATEGORY_LABELS = {
  session: 'Sessão',
  agent: 'Agente',
  tool: 'Ferramenta',
  diagnostic: 'Diagnóstico',
} as const;

export function formatBytes(bytes: number): string {
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function formatShortIso(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) {
    return iso;
  }
  return `${d.toISOString().slice(0, 10)} ${d.toISOString().slice(11, 19)}`;
}

export function summarizeEvent(record: PersistedEvent): string {
  const { data } = record.event;
  if (typeof data.toolName === 'string') {
    const msg =
      typeof data.message === 'string' && data.message.trim().length > 0
        ? ` — ${data.message.trim()}`
        : '';
    return `${data.toolName}${msg}`;
  }
  if (typeof data.path === 'string') {
    return data.path;
  }
  const cleanedMessage = cleanOptionalMessageText(data.message);
  if (cleanedMessage) {
    return cleanedMessage;
  }
  const cleanedSummary = cleanOptionalMessageText(data.summary);
  if (cleanedSummary) {
    return cleanedSummary;
  }
  const cleanedContent = cleanOptionalMessageText(data.content);
  if (cleanedContent) {
    return cleanedContent;
  }
  if (typeof data.code === 'string') {
    return data.code;
  }
  return '—';
}

export async function copyToClipboard(text: string): Promise<boolean> {
  if (!navigator.clipboard?.writeText) {
    return false;
  }
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}
