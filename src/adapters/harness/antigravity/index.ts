import type { HarnessAdapterDescriptor } from '../../../core/ports/adapter-port';
import { UNAVAILABLE_HARNESS_CAPABILITIES } from '../shared';

export const antigravityAdapterDescriptor: HarnessAdapterDescriptor = {
  id: 'antigravity',
  displayName: 'Antigravity',
  plannedPhase: 2,
  capabilities: UNAVAILABLE_HARNESS_CAPABILITIES,
};
