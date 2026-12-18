export interface FilesystemServiceDescriptor {
  readonly status: 'unavailable';
  readonly plannedPhase: 1;
  readonly reason: string;
}

export const filesystemServiceDescriptor: FilesystemServiceDescriptor = {
  status: 'unavailable',
  plannedPhase: 1,
  reason: 'File watcher e leitura incremental previstos para a Fase 1.',
};
