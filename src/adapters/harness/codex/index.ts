import type { HarnessAdapterDescriptor } from '../../../core/ports/adapter-port';
import { UNAVAILABLE_HARNESS_CAPABILITIES } from '../shared';

export const codexAdapterDescriptor: HarnessAdapterDescriptor = {
  id: 'codex',
  displayName: 'Codex',
  plannedPhase: 8,
  capabilities: UNAVAILABLE_HARNESS_CAPABILITIES,
};
