import type { HarnessAdapterDescriptor } from '../../../core/ports/adapter-port';
import { ANTIGRAVITY_CAPABILITIES } from './session-discovery';

export {
  AntigravityAdapter,
  type AntigravityAdapterOptions,
} from './antigravity-adapter';
export { parseAntigravityHookRecord } from './hook-parser';
export {
  ANTIGRAVITY_CAPABILITIES,
  detectAntigravityInstallation,
  discoverProjectTranscripts,
  isSafeExistingTranscriptPath,
  isTrustedTranscriptPath,
  textReferencesProjectRoot,
} from './session-discovery';
export {
  createTranscriptCorrelationState,
  parseAntigravityTranscriptRecord,
} from './transcript-parser';

export const antigravityAdapterDescriptor: HarnessAdapterDescriptor = {
  id: 'antigravity',
  displayName: 'Antigravity',
  plannedPhase: 2,
  capabilities: ANTIGRAVITY_CAPABILITIES,
};
