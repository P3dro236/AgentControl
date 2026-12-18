import type { AgentControlBridge } from '../ipc/contracts';

declare global {
  interface Window {
    readonly agentControl?: AgentControlBridge;
  }
}
