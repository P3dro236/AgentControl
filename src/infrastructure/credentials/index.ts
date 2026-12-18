export interface CredentialsServiceDescriptor {
  readonly status: 'unavailable';
  readonly plannedPhase: 5;
  readonly backend: 'electron-safeStorage';
  readonly reason: string;
}

export const credentialsServiceDescriptor: CredentialsServiceDescriptor = {
  status: 'unavailable',
  plannedPhase: 5,
  backend: 'electron-safeStorage',
  reason: 'Integracao com Electron safeStorage prevista para a Fase 5/6.',
};
