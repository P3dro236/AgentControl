import { CANONICAL_EVENT_TYPES } from './canonical-event';
import type { ValidatedEventDraft } from './validator';

export interface PrivacyFilterConfig {
  readonly redactMessageContent?: boolean;
  readonly redactToolArguments?: boolean;
  readonly redactToolOutputs?: boolean;
}

const MESSAGE_EVENT_TYPES = new Set<string>([
  CANONICAL_EVENT_TYPES.AGENT_MESSAGE_SENT,
  CANONICAL_EVENT_TYPES.AGENT_MESSAGE_RECEIVED,
]);

const SESSION_TITLE_EVENT_TYPES = new Set<string>([
  CANONICAL_EVENT_TYPES.SESSION_STARTED,
  CANONICAL_EVENT_TYPES.SESSION_UPDATED,
]);

const TOOL_EVENT_TYPES = new Set<string>([
  CANONICAL_EVENT_TYPES.TOOL_STARTED,
  CANONICAL_EVENT_TYPES.TOOL_COMPLETED,
  CANONICAL_EVENT_TYPES.TOOL_FAILED,
]);

export function applyPrivacyFilter(
  draft: ValidatedEventDraft,
  config: PrivacyFilterConfig = {},
): ValidatedEventDraft {
  if (
    !config.redactMessageContent &&
    !config.redactToolArguments &&
    !config.redactToolOutputs
  ) {
    return draft;
  }

  if (config.redactMessageContent && MESSAGE_EVENT_TYPES.has(draft.type)) {
    const nextData: Record<string, unknown> = { ...draft.data };
    delete nextData.content;
    delete nextData.summary;
    delete nextData.title;
    nextData.visibility = 'redacted';
    return { ...draft, data: nextData };
  }

  if (
    config.redactMessageContent &&
    SESSION_TITLE_EVENT_TYPES.has(draft.type)
  ) {
    if (!('title' in draft.data)) {
      return draft;
    }
    const nextData: Record<string, unknown> = { ...draft.data };
    delete nextData.title;
    return { ...draft, data: nextData };
  }

  if (
    (config.redactToolArguments || config.redactToolOutputs) &&
    TOOL_EVENT_TYPES.has(draft.type)
  ) {
    const nextData: Record<string, unknown> = { ...draft.data };
    if (config.redactToolArguments) {
      delete nextData.input;
    }
    if (config.redactToolOutputs) {
      delete nextData.output;
      delete nextData.error;
      delete nextData.message;
      delete nextData.summary;
    }
    return { ...draft, data: nextData };
  }

  return draft;
}
