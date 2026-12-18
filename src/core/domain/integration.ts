export const DETAIL_PROFILES = ['essential', 'detailed', 'diagnostic'] as const;

export type DetailProfile = (typeof DETAIL_PROFILES)[number];

export type CapabilityAvailability = 'available' | 'unavailable';

export interface AdapterCapabilities {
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
}

export interface DetailProfileSpec {
  readonly id: DetailProfile;
  readonly label: string;
  readonly summary: string;
  readonly mayIncreaseTokens: boolean;
  readonly tokenWarning?: string;
}

export const DETAIL_PROFILE_SPECS: readonly DetailProfileSpec[] = [
  {
    id: 'essential',
    label: 'Essencial',
    summary:
      'Status de sessão, agentes/subagentes, delegações, ferramentas (sem payloads), fases e arquivos. Mensagens apenas como metadados.',
    mayIncreaseTokens: false,
  },
  {
    id: 'detailed',
    label: 'Detalhado',
    summary:
      'Inclui resumos truncados seguros de mensagens e entradas/saídas resumidas de ferramentas. Leitura passiva sem tokens extras.',
    mayIncreaseTokens: false,
  },
  {
    id: 'diagnostic',
    label: 'Diagnóstico',
    summary:
      'Payloads completos disponíveis (com limite de segurança), eventos PreInvocation/PostInvocation e regra opcional de observabilidade.',
    mayIncreaseTokens: true,
    tokenWarning:
      'Atenção: o perfil Diagnóstico pode aumentar o volume de dados locais e, ao ativar a regra opcional (.agents/rules/agent-control-observability.md), consome parte do orçamento de regras do Antigravity (20.000 tokens). Os modos Essencial e Detalhado não consomem tokens extras.',
  },
] as const;

export const INTEGRATION_HARNESS_IDS = [
  'antigravity',
  'claude-code',
  'codex',
] as const;

export type IntegrationHarnessId = (typeof INTEGRATION_HARNESS_IDS)[number];

export interface HarnessDetectionResult {
  readonly detected: boolean;
  readonly detectedPaths: readonly string[];
  readonly capabilities: AdapterCapabilities;
}

export interface ConfigurationFilePreview {
  readonly path: string;
  readonly action: 'create' | 'update' | 'delete';
  readonly backupPath?: string;
  readonly previewContent: string;
  readonly description: string;
}

export interface ConfigurationPreview {
  readonly harness: IntegrationHarnessId;
  readonly projectId: string;
  readonly detailProfile: DetailProfile;
  readonly enableDiagnosticRule: boolean;
  readonly mayIncreaseTokens: boolean;
  readonly tokenWarning?: string;
  readonly files: readonly ConfigurationFilePreview[];
  readonly structuredPrompt: string;
}

export interface ProjectIntegrationRecord {
  readonly projectId: string;
  readonly harness: IntegrationHarnessId;
  readonly enabled: boolean;
  readonly detailProfile: DetailProfile;
  readonly enableDiagnosticRule: boolean;
  readonly authorizedAt: string;
  readonly updatedAt: string;
}

export interface AdapterSyncSummary {
  readonly sessionsDiscovered: number;
  readonly eventsAccepted: number;
  readonly duplicatesSkipped: number;
  readonly diagnosticsEmitted: number;
  readonly sourcesRead: number;
}

export interface AntigravityIntegrationStatus {
  readonly detection: HarnessDetectionResult;
  readonly integration: ProjectIntegrationRecord | null;
  readonly profiles: readonly DetailProfileSpec[];
}
