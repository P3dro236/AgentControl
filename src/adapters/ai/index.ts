export interface AiGatewayDescriptor {
  readonly status: 'unavailable';
  readonly plannedPhase: 6;
  readonly reason: string;
}

export const aiGatewayDescriptor: AiGatewayDescriptor = {
  status: 'unavailable',
  plannedPhase: 6,
  reason: 'Integracao opcional com provedores de IA prevista para a Fase 6.',
};
