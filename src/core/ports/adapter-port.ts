import type {
  AdapterCapabilities,
  AdapterSyncSummary,
  CapabilityAvailability,
  ConfigurationPreview,
  DetailProfile,
  HarnessDetectionResult,
  IntegrationHarnessId,
  ProjectIntegrationRecord,
} from '../domain/integration';
import type { AppLocaleId } from '../domain/locale';
import type { ProjectRecord } from '../domain/project';

export type {
  AdapterCapabilities,
  CapabilityAvailability,
  IntegrationHarnessId,
};

export interface HarnessAdapterDescriptor {
  readonly id: IntegrationHarnessId;
  readonly displayName: string;
  readonly plannedPhase: number;
  readonly capabilities: AdapterCapabilities;
}

export interface ConfigureAdapterOptions {
  readonly project: ProjectRecord;
  readonly detailProfile: DetailProfile;
  readonly enableDiagnosticRule: boolean;
  readonly locale?: AppLocaleId;
}

export interface ApplyAdapterConfigurationOptions
  extends ConfigureAdapterOptions {
  readonly authorized: boolean;
}

export interface HarnessAdapterPort {
  readonly id: IntegrationHarnessId;
  readonly displayName: string;
  detect(): HarnessDetectionResult;
  inspectCapabilities(): AdapterCapabilities;
  previewConfiguration(options: ConfigureAdapterOptions): ConfigurationPreview;
  applyConfiguration(
    options: ApplyAdapterConfigurationOptions,
  ): ProjectIntegrationRecord;
  syncProject(project: ProjectRecord): AdapterSyncSummary;
  uninstall(project: ProjectRecord): void;
  /** Chamado depois que o projeto passou a apontar para outra pasta. */
  handleProjectRelocated?(project: ProjectRecord): void;
}
