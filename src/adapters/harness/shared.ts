import type { HarnessAdapterDescriptor } from '../../core/ports/adapter-port';

export const UNAVAILABLE_HARNESS_CAPABILITIES: HarnessAdapterDescriptor['capabilities'] =
  {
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
  };
