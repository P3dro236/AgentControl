import type {
  AiConfigSnapshot,
  AiDiscoveredModelsCache,
  AiGeneratedSkillDraft,
  AiMarkdownEditResult,
  AiMarkdownEditTarget,
  AiProviderConfig,
  AiProviderId,
  AiQuestionAnswer,
  AiQuestionnaireResult,
} from '../domain/ai';
import type { SkillScope } from '../domain/skills';

export interface SetAiConfigInput {
  readonly providerId: AiProviderId;
  readonly model: string;
  readonly credentialKey: string | null;
}

export interface ListAiModelsInput {
  readonly requestId: string;
  readonly providerId: AiProviderId;
  readonly credentialKey: string;
}

export interface AiExpectedConfig {
  readonly providerId: AiProviderId;
  readonly model: string;
  readonly credentialKey: string | null;
}

export interface GenerateSkillQuestionsInput {
  readonly requestId: string;
  readonly description: string;
  readonly scope: SkillScope;
  readonly projectName?: string | null;
  readonly expectedConfig?: AiExpectedConfig;
}

export interface GenerateSkillMarkdownInput {
  readonly requestId: string;
  readonly description: string;
  readonly scope: SkillScope;
  readonly answers: readonly AiQuestionAnswer[];
  readonly projectName?: string | null;
  readonly expectedConfig?: AiExpectedConfig;
}

export interface EditMarkdownWithAiInput {
  readonly requestId: string;
  readonly targetKind: AiMarkdownEditTarget;
  readonly documentPath: string;
  readonly currentMarkdown: string;
  readonly instruction: string;
  readonly projectName?: string | null;
  readonly expectedConfig?: AiExpectedConfig;
}

export interface AiGatewayPort {
  getConfigSnapshot(): AiConfigSnapshot;
  setConfig(input: SetAiConfigInput): AiProviderConfig;
  listRemoteModels(input: ListAiModelsInput): Promise<AiDiscoveredModelsCache>;
  generateSkillQuestions(
    input: GenerateSkillQuestionsInput,
  ): Promise<AiQuestionnaireResult>;
  generateSkillMarkdown(
    input: GenerateSkillMarkdownInput,
  ): Promise<AiGeneratedSkillDraft>;
  editMarkdown(input: EditMarkdownWithAiInput): Promise<AiMarkdownEditResult>;
  cancelRequest(requestId: string): boolean;
  cancelAll(): void;
}
