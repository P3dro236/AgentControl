import type { HarnessAdapterDescriptor } from '../../../core/ports/adapter-port';
import { UNAVAILABLE_HARNESS_CAPABILITIES } from '../shared';

export const claudeCodeAdapterDescriptor: HarnessAdapterDescriptor = {
  id: 'claude-code',
  displayName: 'Claude Code',
  plannedPhase: 8,
  capabilities: UNAVAILABLE_HARNESS_CAPABILITIES,
};
