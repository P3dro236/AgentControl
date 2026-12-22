import type { AdapterCapabilities } from '../../core/domain/integration';

/** Capacidades comprovadas pelos transcripts locais do Claude Code e do Codex. */
export const LOCAL_TRANSCRIPT_CAPABILITIES: AdapterCapabilities = {
  sessions: 'available',
  agents: 'available',
  delegation: 'available',
  messages: 'available',
  tools: 'available',
  phases: 'available',
  commands: 'available',
  files: 'available',
  runningSessions: 'available',
  cursorResume: 'available',
};
