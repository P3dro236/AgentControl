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
      'Sessões, agentes, ferramentas e arquivos. Sem texto de mensagens.',
    mayIncreaseTokens: false,
  },
  {
    id: 'detailed',
    label: 'Detalhado',
    summary: 'Resumos de mensagens e ferramentas. Sem custo extra de tokens.',
    mayIncreaseTokens: false,
  },
  {
    id: 'diagnostic',
    label: 'Diagnóstico',
    summary: 'Payloads completos e regra opcional de observabilidade.',
    mayIncreaseTokens: true,
    tokenWarning:
      'A regra opcional consome parte do limite de 20.000 tokens de regras do Antigravity.',
  },
] as const;

/** Perfis dos harnesses lidos só pelos transcripts locais: nenhum deles custa tokens. */
export const LOCAL_TRANSCRIPT_DETAIL_PROFILE_SPECS: readonly DetailProfileSpec[] =
  [
    {
      id: 'essential',
      label: 'Essencial',
      summary:
        'Sessões, agentes, ferramentas e arquivos. Sem texto de mensagens.',
      mayIncreaseTokens: false,
    },
    {
      id: 'detailed',
      label: 'Detalhado',
      summary: 'Resumos de mensagens e ferramentas. Sem custo extra de tokens.',
      mayIncreaseTokens: false,
    },
    {
      id: 'diagnostic',
      label: 'Diagnóstico',
      summary:
        'Payloads completos disponíveis nos registros locais. Sem custo extra de tokens.',
      mayIncreaseTokens: false,
    },
  ] as const;

export const INTEGRATION_HARNESS_IDS = [
  'antigravity',
  'claude-code',
  'codex',
] as const;

export type IntegrationHarnessId = (typeof INTEGRATION_HARNESS_IDS)[number];

export const INTEGRATION_HARNESS_LABELS: Readonly<
  Record<IntegrationHarnessId, string>
> = {
  antigravity: 'Antigravity',
  'claude-code': 'Claude Code',
  codex: 'Codex',
};

/** Harnesses observados só pela leitura de transcripts, sem alterar arquivos. */
export function isLocalTranscriptHarness(
  harness: IntegrationHarnessId,
): boolean {
  return harness !== 'antigravity';
}

export function getDetailProfileSpecs(
  harness: IntegrationHarnessId,
): readonly DetailProfileSpec[] {
  return isLocalTranscriptHarness(harness)
    ? LOCAL_TRANSCRIPT_DETAIL_PROFILE_SPECS
    : DETAIL_PROFILE_SPECS;
}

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
  /** Algo no computador impede parte da captura, como a falta do Node.js. */
  readonly environmentWarning?: string;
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
  /** Há registros ainda não lidos: a importação continua no próximo ciclo. */
  readonly hasPendingData?: boolean;
}

export interface HarnessIntegrationStatus {
  /** `false` quando a pasta registrada do projeto não existe mais neste caminho. */
  readonly projectFolderExists: boolean;
  readonly detection: HarnessDetectionResult;
  readonly integration: ProjectIntegrationRecord | null;
  readonly profiles: readonly DetailProfileSpec[];
}
