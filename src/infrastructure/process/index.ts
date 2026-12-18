export interface ProcessServiceDescriptor {
  readonly status: 'unavailable';
  readonly plannedPhase: 5;
  readonly reason: string;
}

export const processServiceDescriptor: ProcessServiceDescriptor = {
  status: 'unavailable',
  plannedPhase: 5,
  reason: 'Terminal real para gerenciamento de skills previsto para a Fase 5.',
};
