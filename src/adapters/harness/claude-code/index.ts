import type { HarnessAdapterDescriptor } from '../../../core/ports/adapter-port';

const UNAVAILABLE_CAPABILITIES = {
  sessions: 'unavailable',
  agents: 'unavailable',
  delegation: 'unavailable',
  messages: 'unavailable',
  tools: 'unavailable',
  phases: 'unavailable',
  commands: 'unavailable',
  files: 'unavailable',
  runningSessions: 'unavailable',
  cursorResume: 'unavailable',
} as const;

export const claudeCodeAdapterDescriptor: HarnessAdapterDescriptor = {
  id: 'claude-code',
  displayName: 'Claude Code',
  plannedPhase: 8,
  capabilities: UNAVAILABLE_CAPABILITIES,
};
