import type { AppLocaleId } from '../../core/domain/locale';
import { EN_US_MESSAGES } from './en-US';
import { PT_BR_MESSAGES, type TranslationKey } from './pt-BR';

export type TranslationParams = Readonly<Record<string, string | number>>;

const MESSAGES: Record<AppLocaleId, Record<TranslationKey, string>> = {
  'pt-BR': PT_BR_MESSAGES,
  'en-US': EN_US_MESSAGES,
};

export function translate(
  locale: AppLocaleId,
  key: TranslationKey,
  params?: TranslationParams,
): string {
  const template = MESSAGES[locale][key] ?? PT_BR_MESSAGES[key];
  if (!params) {
    return template;
  }
  return template.replace(/\{(\w+)\}/g, (_match, name: string) =>
    Object.hasOwn(params, name) ? String(params[name]) : `{${name}}`,
  );
}

export function formatInteger(locale: AppLocaleId, value: number): string {
  return new Intl.NumberFormat(locale, { maximumFractionDigits: 0 }).format(
    value,
  );
}

export function formatDecimal(
  locale: AppLocaleId,
  value: number,
  fractionDigits = 1,
): string {
  return new Intl.NumberFormat(locale, {
    minimumFractionDigits: fractionDigits,
    maximumFractionDigits: fractionDigits,
  }).format(value);
}

export function formatBytesLocale(locale: AppLocaleId, bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) {
    return '0 B';
  }
  if (bytes < 1024) {
    return `${formatInteger(locale, bytes)} B`;
  }
  if (bytes < 1024 * 1024) {
    return `${formatDecimal(locale, bytes / 1024, 1)} KB`;
  }
  return `${formatDecimal(locale, bytes / (1024 * 1024), 2)} MB`;
}

export function formatPercentLocale(
  locale: AppLocaleId,
  ratio: number | null,
): string {
  if (ratio === null || !Number.isFinite(ratio)) {
    return '—';
  }
  return `${formatDecimal(locale, ratio * 100, 1)}%`;
}

export function formatDurationMsLocale(
  locale: AppLocaleId,
  durationMs: number | null,
): string {
  if (durationMs === null || !Number.isFinite(durationMs) || durationMs < 0) {
    return '—';
  }
  if (durationMs < 1_000) {
    return `${formatInteger(locale, Math.round(durationMs))} ms`;
  }
  const totalTenths = Math.round(durationMs / 100);
  if (totalTenths < 600) {
    return `${formatDecimal(locale, totalTenths / 10, 1)} s`;
  }
  const totalSeconds = Math.round(durationMs / 1_000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  if (minutes < 60) {
    return seconds === 0 ? `${minutes}m` : `${minutes}m ${seconds}s`;
  }
  const hours = Math.floor(minutes / 60);
  const remMinutes = minutes % 60;
  return remMinutes === 0 ? `${hours}h` : `${hours}h ${remMinutes}m`;
}

export function formatSignedNumberLocale(
  locale: AppLocaleId,
  value: number,
): string {
  if (value > 0) {
    return `+${formatInteger(locale, value)}`;
  }
  return formatInteger(locale, value);
}

export function formatSignedDurationMsLocale(
  locale: AppLocaleId,
  deltaMs: number | null,
): string {
  if (deltaMs === null || !Number.isFinite(deltaMs)) {
    return '—';
  }
  if (deltaMs === 0) {
    return '0 ms';
  }
  const sign = deltaMs > 0 ? '+' : '−';
  return `${sign}${formatDurationMsLocale(locale, Math.abs(deltaMs))}`;
}

// --- Domain value translators ---

export function getThemeLabel(locale: AppLocaleId, id: string): string {
  if (locale === 'en-US') {
    if (id === 'dark') {
      return 'Dark';
    }
    if (id === 'light') {
      return 'Light';
    }
  }
  return id === 'dark' ? 'Escuro' : 'Claro';
}

export function getThemeDescription(locale: AppLocaleId, id: string): string {
  if (locale === 'en-US') {
    if (id === 'dark') {
      return 'Mineral obsidian';
    }
    if (id === 'light') {
      return 'Warm limestone';
    }
  }
  return id === 'dark' ? 'Obsidiana mineral' : 'Calcário quente';
}

export function getGraphLayoutLabel(
  locale: AppLocaleId,
  id: string,
  fallback: string,
): string {
  if (locale === 'en-US') {
    if (id === 'hierarchy') {
      return 'Hierarchical';
    }
    if (id === 'radial') {
      return 'Radial';
    }
  }
  return fallback;
}

export function getGraphLayoutBestFor(
  locale: AppLocaleId,
  id: string,
  fallback: string,
): string {
  if (locale === 'en-US') {
    if (id === 'hierarchy') {
      return 'Parent → subagent delegation.';
    }
    if (id === 'radial') {
      return 'Radial agent overview.';
    }
  }
  return fallback;
}

export function getDetailProfileLabel(
  locale: AppLocaleId,
  id: string,
  fallback: string,
): string {
  if (locale === 'en-US') {
    if (id === 'essential') {
      return 'Essential';
    }
    if (id === 'detailed') {
      return 'Detailed';
    }
    if (id === 'diagnostic') {
      return 'Diagnostic';
    }
  }
  return fallback;
}

export function getDetailProfileSummary(
  locale: AppLocaleId,
  id: string,
  fallback: string,
  localTranscript = false,
): string {
  if (locale === 'en-US') {
    if (localTranscript && id === 'detailed') {
      return 'Message and tool summaries. No extra token cost.';
    }
    if (localTranscript && id === 'diagnostic') {
      return 'Full payloads available in the local records. No extra token cost.';
    }
    if (id === 'essential') {
      return 'Lifecycle, phases, agents, and tool metadata without full text.';
    }
    if (id === 'detailed') {
      return 'Includes prompts, messages, commands, and file paths via hooks and transcripts.';
    }
    if (id === 'diagnostic') {
      return 'Maximum visibility with optional project rule for richer telemetry.';
    }
  }
  return fallback;
}

export function getDetailProfileTokenWarning(
  locale: AppLocaleId,
  fallback?: string,
): string | undefined {
  if (!fallback) {
    return undefined;
  }
  if (locale === 'en-US') {
    return 'The optional rule uses part of Antigravity’s 20,000-token rule limit.';
  }
  return fallback;
}

export function getProviderPrivacyNote(
  locale: AppLocaleId,
  providerId: string,
  fallback: string,
): string {
  if (locale === 'en-US') {
    switch (providerId) {
      case 'google-gemini':
        return 'Sent directly to Google Gemini API (store: false).';
      case 'openai':
        return 'Sent directly to OpenAI API (store: false).';
      case 'anthropic':
        return 'Sent directly to Anthropic API.';
    }
  }
  return fallback;
}

export function getSessionStatusLabel(
  locale: AppLocaleId,
  status: string,
): string {
  if (locale === 'en-US') {
    switch (status) {
      case 'running':
        return 'running';
      case 'completed':
        return 'completed';
      case 'failed':
        return 'failed';
      case 'unknown':
        return 'unknown';
      default:
        return status;
    }
  }
  switch (status) {
    case 'running':
      return 'em execução';
    case 'completed':
      return 'concluída';
    case 'failed':
      return 'falhou';
    case 'unknown':
      return 'desconhecida';
    default:
      return status;
  }
}

export function getActorKindLabel(locale: AppLocaleId, kind: string): string {
  if (locale === 'en-US') {
    if (kind === 'user') {
      return 'User';
    }
    if (kind === 'subagent') {
      return 'Subagent';
    }
    return 'Agent';
  }
  if (kind === 'user') {
    return 'Usuário';
  }
  if (kind === 'subagent') {
    return 'Subagente';
  }
  return 'Agente';
}

export function getActorDisplayLabel(
  locale: AppLocaleId,
  label: string,
): string {
  if (locale === 'en-US') {
    if (label === 'Usuário') {
      return 'User';
    }
    if (label === 'Agente principal') {
      return 'Main agent';
    }
  } else {
    if (label === 'User') {
      return 'Usuário';
    }
    if (label === 'Main agent') {
      return 'Agente principal';
    }
  }
  return label;
}

export function getActorPhaseLabel(
  locale: AppLocaleId,
  phase: string | undefined,
): string | undefined {
  if (!phase) {
    return undefined;
  }
  if (locale === 'pt-BR') {
    switch (phase) {
      case 'waiting':
        return 'aguardando';
      case 'planning':
        return 'planejando';
      case 'execution':
        return 'execução';
      default:
        return phase;
    }
  }
  return phase;
}

export function getEdgeLabelLocale(locale: AppLocaleId, label: string): string {
  if (locale === 'en-US') {
    return label
      .replace(/^delegação\b/, 'delegation')
      .replace(/^retorno\b/, 'return');
  }
  return label;
}

export function getInvocationStatusLabel(
  locale: AppLocaleId,
  status: string,
): string {
  if (locale === 'en-US') {
    switch (status) {
      case 'running':
        return 'running';
      case 'completed':
      case 'succeeded':
        return 'completed';
      case 'failed':
        return 'failed';
      case 'unknown':
        return 'unknown';
      default:
        return status;
    }
  }
  switch (status) {
    case 'running':
      return 'em execução';
    case 'completed':
    case 'succeeded':
      return 'concluída';
    case 'failed':
      return 'falhou';
    case 'unknown':
      return 'desconhecido';
    default:
      return status;
  }
}

export function getFileChangeLabel(
  locale: AppLocaleId,
  change: string,
): string {
  if (locale === 'en-US') {
    switch (change) {
      case 'created':
        return 'Added';
      case 'deleted':
        return 'Deleted';
      case 'renamed':
        return 'Renamed';
      default:
        return 'Modified';
    }
  }
  switch (change) {
    case 'created':
      return 'Adicionado';
    case 'deleted':
      return 'Removido';
    case 'renamed':
      return 'Renomeado';
    default:
      return 'Modificado';
  }
}

export function getDurationKindLabel(
  locale: AppLocaleId,
  kind: string,
): string {
  if (locale === 'en-US') {
    switch (kind) {
      case 'native':
        return 'native';
      case 'elapsed_active':
        return 'in progress';
      case 'observed_span':
        return 'observed span';
      default:
        return kind;
    }
  }
  switch (kind) {
    case 'native':
      return 'nativa';
    case 'elapsed_active':
      return 'em andamento';
    case 'observed_span':
      return 'intervalo observado';
    default:
      return kind;
  }
}

export function getRecommendationPriorityLabel(
  locale: AppLocaleId,
  priority: string,
): string {
  if (locale === 'en-US') {
    switch (priority) {
      case 'alta':
        return 'high';
      case 'media':
        return 'medium';
      case 'informativa':
        return 'info';
      default:
        return priority;
    }
  }
  return priority;
}

export function getEventFidelityLabel(
  locale: AppLocaleId,
  fidelity: string,
): string {
  if (locale === 'en-US') {
    return fidelity;
  }
  switch (fidelity) {
    case 'native':
      return 'nativo';
    case 'derived':
      return 'derivado';
    case 'inferred':
      return 'inferido';
    default:
      return fidelity;
  }
}

export function getSkillCategoryLabelLocale(
  locale: AppLocaleId,
  categoryLabel: string,
): string {
  if (locale === 'en-US' && categoryLabel === 'Sem categoria') {
    return 'Uncategorized';
  }
  if (locale === 'pt-BR' && categoryLabel === 'Uncategorized') {
    return 'Sem categoria';
  }
  return categoryLabel;
}

export function getEventCategoryLabel(
  locale: AppLocaleId,
  category: string,
): string {
  switch (category) {
    case 'all':
      return translate(locale, 'history.cat.all');
    case 'session':
      return translate(locale, 'history.cat.session');
    case 'agent':
      return translate(locale, 'history.cat.agent');
    case 'tool':
      return translate(locale, 'history.cat.tool');
    case 'file':
      return translate(locale, 'history.cat.file');
    case 'phase':
      return translate(locale, 'history.cat.phase');
    case 'diagnostic':
      return translate(locale, 'history.cat.diagnostic');
    default:
      return category;
  }
}

const MEMORY_SLOT_EN_LABELS: Readonly<
  Record<string, { readonly label: string; readonly purpose: string }>
> = {
  'README.md': {
    label: 'README.md',
    purpose: 'Index and reading guide for operational memory.',
  },
  'PROJECT_CONTEXT.md': {
    label: 'PROJECT_CONTEXT.md',
    purpose: 'Vision, scope, goals, constraints, and product context.',
  },
  'ARCHITECTURE.md': {
    label: 'ARCHITECTURE.md',
    purpose: 'Confirmed stack, modules, boundaries, and persistence.',
  },
  'CURRENT_STATE.md': {
    label: 'CURRENT_STATE.md',
    purpose: 'Current real state of the repository and open gaps.',
  },
  'DECISIONS.md': {
    label: 'DECISIONS.md',
    purpose: 'Confirmed technical and product decisions.',
  },
  'TODO.md': {
    label: 'TODO.md',
    purpose: 'Active backlog, investigations, and pending tasks.',
  },
  'logs/activity.md': {
    label: 'logs/activity.md',
    purpose: 'Concise chronological log of project milestones.',
  },
  'AGENT_INSTRUCTIONS.md': {
    label: 'AGENT_INSTRUCTIONS.md',
    purpose: 'Permanent working rules and conventions for agents.',
  },
  'IMPLEMENTATION_HISTORY.md': {
    label: 'IMPLEMENTATION_HISTORY.md',
    purpose: 'Chronological record of deliveries and validations.',
  },
  'design/DESIGN_SYSTEM.md': {
    label: 'design/DESIGN_SYSTEM.md',
    purpose: 'Confirmed visual tokens and design system decisions.',
  },
  'design/UI_UX.md': {
    label: 'design/UI_UX.md',
    purpose: 'Confirmed UI flows, layout, and UX guidelines.',
  },
  'GLOBAL_PROFILE.md': {
    label: 'GLOBAL_PROFILE.md',
    purpose: 'Developer preferences and working style across projects.',
  },
  'GLOBAL_RULES.md': {
    label: 'GLOBAL_RULES.md',
    purpose: 'Default engineering rules applied to all projects.',
  },
  'GLOBAL_STACK.md': {
    label: 'GLOBAL_STACK.md',
    purpose: 'Preferred languages, tools, and conventions.',
  },
};

export function getMemorySlotPurposeLocale(
  locale: AppLocaleId,
  relativePath: string,
  fallback: string,
): string {
  if (locale === 'en-US') {
    const match = MEMORY_SLOT_EN_LABELS[relativePath];
    if (match) {
      return match.purpose;
    }
  }
  return fallback;
}
