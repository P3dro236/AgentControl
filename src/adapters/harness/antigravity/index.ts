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

export const antigravityAdapterDescriptor: HarnessAdapterDescriptor = {
  id: 'antigravity',
  displayName: 'Antigravity',
  plannedPhase: 2,
  capabilities: UNAVAILABLE_CAPABILITIES,
};
