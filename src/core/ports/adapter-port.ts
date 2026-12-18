export type CapabilityAvailability = 'available' | 'unavailable';

export interface HarnessAdapterDescriptor {
  readonly id: 'antigravity' | 'claude-code' | 'codex';
  readonly displayName: string;
  readonly plannedPhase: number;
  readonly capabilities: {
    readonly sessions: CapabilityAvailability;
    readonly agents: CapabilityAvailability;
    readonly delegation: CapabilityAvailability;
    readonly messages: CapabilityAvailability;
    readonly tools: CapabilityAvailability;
    readonly phases: CapabilityAvailability;
    readonly commands: CapabilityAvailability;
    readonly files: CapabilityAvailability;
    readonly runningSessions: CapabilityAvailability;
    readonly cursorResume: CapabilityAvailability;
  };
}
