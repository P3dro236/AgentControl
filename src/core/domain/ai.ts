import { type AppLocaleId, DEFAULT_APP_LOCALE } from './locale';
import {
  resolveCategoryFolderAndLabel,
  type SkillScope,
  STANDARD_SKILL_CATEGORIES,
  slugifySkillSegment,
} from './skills';

export const AI_PROVIDER_IDS = [
  'google-gemini',
  'openai',
  'anthropic',
] as const;

export type AiProviderId = (typeof AI_PROVIDER_IDS)[number];

export const DEFAULT_AI_PROVIDER_ID: AiProviderId = 'google-gemini';
export const DEFAULT_GEMINI_MODEL = 'gemini-4-hydrogen';

export const MODEL_ID_REGEX = /^[a-zA-Z0-9][a-zA-Z0-9._:/-]{0,127}$/;
export const AI_REQUEST_ID_REGEX = /^[a-zA-Z0-9._-]{1,128}$/;

export const MIN_ADAPTIVE_QUESTIONS = 3;
export const MAX_ADAPTIVE_QUESTIONS = 10;

export const MAX_AI_DESCRIPTION_CHARS = 8_000;
export const MAX_AI_INSTRUCTION_CHARS = 8_000;
export const MAX_AI_ANSWER_CHARS = 4_000;
export const MAX_AI_DOCUMENT_BYTES = 512 * 1024;
export const MAX_AI_RESPONSE_BYTES = 1024 * 1024;
export const DEFAULT_AI_TIMEOUT_MS = 60_000;

export const LEGACY_GEMINI_MODEL_PREFIXES = [
  'gemini-1.0-',
  'gemini-1.5-',
  'gemini-2.0-',
  'gemini-2.5-',
  'gemini-4-argon-',
] as const;

const LEGACY_GEMINI_EXACT_MODELS: ReadonlySet<string> = new Set([
  'gemini-pro',
  'gemini-pro-vision',
  'gemini-4-argon',
]);

// Tokens por segmento (separados por "-", "_", ".", "/", ":") que identificam
// modelos não textuais ou incompatíveis com geração síncrona de Markdown/JSON em qualquer provedor.
const NON_TEXT_MODEL_TOKENS: ReadonlySet<string> = new Set([
  'lyria',
  'music',
  'imagen',
  'image',
  'veo',
  'video',
  'genie',
  'sora',
  'omni',
  'embedding',
  'embed',
  'rerank',
  'tts',
  'audio',
  'chirp',
  'whisper',
  'speech',
  'voice',
  'transcribe',
  'translate',
  'live',
  'realtime',
  'dialog',
  'vision',
  'robotics',
  'decision',
  'moderation',
  'aqa',
  'bison',
  'gecko',
  'learnlm',
  'paligemma',
  'shieldgemma',
  'babbage',
  'davinci',
  'curie',
  'ada',
  'instruct',
  'antigravity',
]);

const NON_TEXT_MODEL_PHRASES = [
  'nano-banana',
  'computer-use',
  'deep-research',
  'dall-e',
] as const;

const TEXT_GENERATION_METHODS: ReadonlySet<string> = new Set([
  'generateContent',
  'createInteraction',
]);

export interface RemoteModelCapabilities {
  readonly supportedGenerationMethods?: readonly string[];
  readonly outputTokenLimit?: number;
}

const textEncoder = new TextEncoder();

export function utf8ByteLength(value: string): number {
  return textEncoder.encode(value).length;
}

export interface AiProviderSpec {
  readonly id: AiProviderId;
  readonly label: string;
  readonly host: string;
  readonly endpointPath: string;
  readonly modelsPath: string;
  readonly defaultModel: string;
  readonly curatedModels: readonly string[];
  readonly privacyNote: string;
}

export const BUILTIN_AI_PROVIDERS: readonly AiProviderSpec[] = [
  {
    id: 'google-gemini',
    label: 'Google Gemini',
    host: 'generativelanguage.googleapis.com',
    endpointPath: '/v1/interactions',
    modelsPath: '/v1/models',
    defaultModel: DEFAULT_GEMINI_MODEL,
    curatedModels: [
      'gemini-4-hydrogen',
      'gemini-4-neon',
      'gemini-4-carbon',
      'gemini-3.5-flash-lite',
    ],
    privacyNote: 'Envio direto à API Google Gemini (store: false).',
  },
  {
    id: 'openai',
    label: 'OpenAI',
    host: 'api.openai.com',
    endpointPath: '/v1/chat/completions',
    modelsPath: '/v1/models',
    defaultModel: 'gpt-5.2',
    curatedModels: ['gpt-5.2', 'gpt-5-mini', 'o4-mini'],
    privacyNote: 'Envio direto à API OpenAI (store: false).',
  },
  {
    id: 'anthropic',
    label: 'Anthropic',
    host: 'api.anthropic.com',
    endpointPath: '/v1/messages',
    modelsPath: '/v1/models',
    defaultModel: 'claude-sonnet-4-5',
    curatedModels: ['claude-sonnet-4-5', 'claude-opus-4-5', 'claude-haiku-4-5'],
    privacyNote: 'Envio direto à API Anthropic.',
  },
] as const;

const PROVIDER_BY_ID = new Map<AiProviderId, AiProviderSpec>(
  BUILTIN_AI_PROVIDERS.map((spec) => [spec.id, spec]),
);

export function isAiProviderId(value: unknown): value is AiProviderId {
  return typeof value === 'string' && PROVIDER_BY_ID.has(value as AiProviderId);
}

export function getAiProviderSpec(providerId: AiProviderId): AiProviderSpec {
  const spec = PROVIDER_BY_ID.get(providerId);
  if (!spec) {
    throw new Error(`Provedor de IA desconhecido: ${String(providerId)}`);
  }
  return spec;
}

function stripGeminiModelPrefix(value: string): string {
  return value.replace(/^(?:models\/)+/i, '');
}

function normalizeModelIdForCheck(
  providerId: AiProviderId,
  modelId: string,
): string {
  const trimmed = modelId.trim();
  const stripped =
    providerId === 'google-gemini' ? stripGeminiModelPrefix(trimmed) : trimmed;
  return stripped.toLowerCase();
}

export function isLegacyGeminiModel(modelId: string): boolean {
  const normalized = normalizeModelIdForCheck('google-gemini', modelId);
  if (LEGACY_GEMINI_EXACT_MODELS.has(normalized)) {
    return true;
  }
  return LEGACY_GEMINI_MODEL_PREFIXES.some(
    (prefix) => normalized === prefix || normalized.startsWith(prefix),
  );
}

export function isNonTextModel(
  providerId: AiProviderId,
  modelId: string,
  capabilities?: RemoteModelCapabilities,
): boolean {
  const normalized = normalizeModelIdForCheck(providerId, modelId);
  const tokens = normalized.split(/[-_./:]+/).filter(Boolean);
  if (tokens.some((token) => NON_TEXT_MODEL_TOKENS.has(token))) {
    return true;
  }
  const canonicalTokens = `-${tokens.join('-')}-`;
  if (
    NON_TEXT_MODEL_PHRASES.some((phrase) =>
      canonicalTokens.includes(`-${phrase}-`),
    )
  ) {
    return true;
  }
  if (
    typeof capabilities?.outputTokenLimit === 'number' &&
    Number.isFinite(capabilities.outputTokenLimit) &&
    capabilities.outputTokenLimit <= 0
  ) {
    return true;
  }
  const methods = capabilities?.supportedGenerationMethods;
  if (
    Array.isArray(methods) &&
    methods.length > 0 &&
    !methods.some((method) => TEXT_GENERATION_METHODS.has(method))
  ) {
    return true;
  }
  return false;
}

export function isNonTextGeminiModel(
  modelId: string,
  supportedGenerationMethods?: readonly string[],
): boolean {
  return isNonTextModel(
    'google-gemini',
    modelId,
    supportedGenerationMethods ? { supportedGenerationMethods } : undefined,
  );
}

export type ModelIdValidationResult =
  | { readonly ok: true; readonly model: string }
  | {
      readonly ok: false;
      readonly code: 'INVALID_MODEL_ID' | 'DEPRECATED_MODEL';
      readonly message: string;
      readonly suggestedReplacement?: string;
    };

export function normalizeOrRejectModelId(
  providerId: AiProviderId,
  rawModel: string,
  capabilities?: RemoteModelCapabilities,
  locale: AppLocaleId = DEFAULT_APP_LOCALE,
): ModelIdValidationResult {
  const isEn = locale === 'en-US';
  const rawTrimmed = rawModel.trim();
  const trimmed =
    providerId === 'google-gemini'
      ? stripGeminiModelPrefix(rawTrimmed)
      : rawTrimmed;
  if (trimmed.length === 0) {
    return {
      ok: false,
      code: 'INVALID_MODEL_ID',
      message: isEn
        ? 'Enter the model identifier.'
        : 'Informe o identificador do modelo.',
    };
  }
  if (trimmed.startsWith('-') || trimmed.startsWith('/')) {
    return {
      ok: false,
      code: 'INVALID_MODEL_ID',
      message: isEn
        ? 'Model ID cannot start with "-" or "/".'
        : 'O ID do modelo não pode começar com "-" ou "/".',
    };
  }
  if (trimmed.includes('..')) {
    return {
      ok: false,
      code: 'INVALID_MODEL_ID',
      message: isEn
        ? 'Model ID cannot contain "..".'
        : 'O ID do modelo não pode conter "..".',
    };
  }
  if (!MODEL_ID_REGEX.test(trimmed)) {
    return {
      ok: false,
      code: 'INVALID_MODEL_ID',
      message: isEn
        ? 'Invalid model ID. Use only letters, numbers, ".", "_", ":", "/" and "-".'
        : 'ID de modelo inválido. Use apenas letras, números, ".", "_", ":", "/" e "-".',
    };
  }
  if (providerId === 'google-gemini' && isLegacyGeminiModel(trimmed)) {
    return {
      ok: false,
      code: 'DEPRECATED_MODEL',
      message: isEn
        ? `Legacy model "${trimmed}" has been deprecated. Use "${DEFAULT_GEMINI_MODEL}" or another current model.`
        : `O modelo legado "${trimmed}" foi descontinuado. Utilize "${DEFAULT_GEMINI_MODEL}" ou outro modelo atual.`,
      suggestedReplacement: DEFAULT_GEMINI_MODEL,
    };
  }
  if (isNonTextModel(providerId, trimmed, capabilities)) {
    return {
      ok: false,
      code: 'INVALID_MODEL_ID',
      message: isEn
        ? `Model "${trimmed}" does not support text Markdown/JSON generation.`
        : `O modelo "${trimmed}" não suporta geração textual de Markdown/JSON.`,
    };
  }
  return { ok: true, model: trimmed };
}

let aiRequestSeq = 0;

export function createAiRequestId(prefix: string): string {
  aiRequestSeq += 1;
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}-${Date.now()}-${aiRequestSeq}-${rand}`;
}

export function isValidAiRequestId(requestId: unknown): requestId is string {
  return typeof requestId === 'string' && AI_REQUEST_ID_REGEX.test(requestId);
}

export interface AiProviderConfig {
  readonly providerId: AiProviderId;
  readonly model: string;
  readonly credentialKey: string | null;
  readonly updatedAt: string | null;
}

export interface AiDiscoveredModelsCache {
  readonly providerId: AiProviderId;
  readonly models: readonly string[];
  readonly fetchedAt: string;
}

export interface AiConfigSnapshot {
  readonly config: AiProviderConfig;
  readonly providers: readonly AiProviderSpec[];
  readonly discoveredModels: Partial<
    Record<AiProviderId, AiDiscoveredModelsCache>
  >;
}

export function createDefaultAiConfig(): AiProviderConfig {
  const defaultSpec = getAiProviderSpec(DEFAULT_AI_PROVIDER_ID);
  return {
    providerId: defaultSpec.id,
    model: defaultSpec.defaultModel,
    credentialKey: null,
    updatedAt: null,
  };
}

export type AiOperationKind =
  | 'list-models'
  | 'generate-skill-questions'
  | 'generate-skill-markdown'
  | 'edit-markdown';

export interface AiScopeItem {
  readonly label: string;
  readonly source: string;
  readonly bytes: number;
}

export interface AiPromptPackage {
  readonly operation: Exclude<AiOperationKind, 'list-models'>;
  readonly systemInstruction: string;
  readonly userInput: string;
  readonly scopeItems: readonly AiScopeItem[];
  readonly totalBytes: number;
}

export interface AiAdaptiveQuestion {
  readonly id: string;
  readonly prompt: string;
  readonly kind: 'text' | 'choice';
  readonly options?: readonly string[];
  readonly placeholder?: string;
  readonly required: boolean;
}

export interface AiQuestionAnswer {
  readonly questionId: string;
  readonly prompt: string;
  readonly answer: string;
}

export interface AiQuestionnaireResult {
  readonly requestId: string;
  readonly questions: readonly AiAdaptiveQuestion[];
  readonly providerId: AiProviderId;
  readonly model: string;
}

export interface ParsedGeneratedSkill {
  readonly title: string;
  readonly slug: string;
  readonly categoryLabel: string;
  readonly categoryFolder: string;
  readonly isCustomCategory: boolean;
  readonly summary: string;
  readonly markdown: string;
}

export interface AiGeneratedSkillDraft extends ParsedGeneratedSkill {
  readonly requestId: string;
  readonly providerId: AiProviderId;
  readonly model: string;
}

export type AiMarkdownEditTarget = 'skill' | 'memory';

export interface ParsedMarkdownEdit {
  readonly updatedMarkdown: string;
  readonly summary: string;
}

export interface AiMarkdownEditResult extends ParsedMarkdownEdit {
  readonly requestId: string;
  readonly providerId: AiProviderId;
  readonly model: string;
}

export class AiOutputValidationError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'AiOutputValidationError';
    this.code = code;
  }
}

export interface BuildSkillQuestionnaireInput {
  readonly description: string;
  readonly scope: SkillScope;
  readonly projectName?: string | null;
  readonly locale?: AppLocaleId;
}

export function buildSkillQuestionnairePrompt(
  input: BuildSkillQuestionnaireInput,
): AiPromptPackage {
  const isEn = (input.locale ?? DEFAULT_APP_LOCALE) === 'en-US';
  const description = input.description.trim();
  const scopeLabel = isEn
    ? input.scope === 'global'
      ? 'Global (all projects)'
      : 'Current project'
    : input.scope === 'global'
      ? 'Global (todos os projetos)'
      : 'Projeto atual';
  const systemInstruction = isEn
    ? [
        'You are a software engineering assistant inside Agent Control.',
        'Your task is to draft an adaptive questionnaire of 3 to 10 concise questions in English (en-US) to clarify requirements before generating a Markdown skill (SKILL.md).',
        'Respond EXCLUSIVELY with a valid JSON object (no text before or after) in this format:',
        '{"questions":[{"id":"q1","prompt":"...","kind":"text","placeholder":"...","required":true},{"id":"q2","prompt":"...","kind":"choice","options":["Option A","Option B"],"required":true}]}',
        'Rules: between 3 and 10 questions; ask only useful questions that remove ambiguity; use kind="choice" only when there are 2 to 6 clear options; never ask for secrets, passwords, or API keys.',
      ].join('\n')
    : [
        'Você é um assistente de engenharia de software do Agent Control.',
        'Sua tarefa é elaborar um questionário adaptativo de 3 a 10 perguntas objetivas em português (pt-BR) para esclarecer requisitos antes de gerar uma skill em Markdown (SKILL.md).',
        'Responda EXCLUSIVAMENTE com um objeto JSON válido (sem texto antes ou depois) no formato:',
        '{"questions":[{"id":"q1","prompt":"...","kind":"text","placeholder":"...","required":true},{"id":"q2","prompt":"...","kind":"choice","options":["Opção A","Opção B"],"required":true}]}',
        'Regras: entre 3 e 10 perguntas; faça apenas perguntas úteis que evitem ambiguidades; use kind="choice" apenas quando houver de 2 a 6 opções claras; nunca solicite segredos, senhas ou chaves de API.',
      ].join('\n');

  const lines: string[] = [
    isEn ? `Skill scope: ${scopeLabel}` : `Escopo da skill: ${scopeLabel}`,
  ];
  const scopeItems: AiScopeItem[] = [
    {
      label: isEn ? 'Target scope' : 'Escopo alvo',
      source: input.scope,
      bytes: utf8ByteLength(scopeLabel),
    },
  ];

  const cleanProject = input.projectName?.trim() ?? '';
  if (cleanProject.length > 0 && input.scope === 'project') {
    lines.push(isEn ? `Project: ${cleanProject}` : `Projeto: ${cleanProject}`);
    scopeItems.push({
      label: isEn ? 'Project name' : 'Nome do projeto',
      source: isEn ? 'active-project' : 'projeto-ativo',
      bytes: utf8ByteLength(cleanProject),
    });
  }

  lines.push(
    '',
    isEn
      ? 'Free-form description provided by the user:'
      : 'Descrição livre fornecida pelo usuário:',
    description,
  );
  scopeItems.push({
    label: isEn ? 'Description' : 'Descrição',
    source: isEn ? 'creation-form' : 'formulario-criacao',
    bytes: utf8ByteLength(description),
  });

  const userInput = lines.join('\n');
  const systemBytes = utf8ByteLength(systemInstruction);
  scopeItems.unshift({
    label: isEn ? 'System instructions' : 'Instruções de sistema',
    source: isEn ? 'default-prompt' : 'prompt-padrao',
    bytes: systemBytes,
  });

  return {
    operation: 'generate-skill-questions',
    systemInstruction,
    userInput,
    scopeItems,
    totalBytes: systemBytes + utf8ByteLength(userInput),
  };
}

export interface BuildSkillGenerationInput {
  readonly description: string;
  readonly scope: SkillScope;
  readonly answers: readonly AiQuestionAnswer[];
  readonly projectName?: string | null;
  readonly locale?: AppLocaleId;
}

export function buildSkillGenerationPrompt(
  input: BuildSkillGenerationInput,
): AiPromptPackage {
  const isEn = (input.locale ?? DEFAULT_APP_LOCALE) === 'en-US';
  const description = input.description.trim();
  const scopeLabel = isEn
    ? input.scope === 'global'
      ? 'Global (all projects)'
      : 'Current project'
    : input.scope === 'global'
      ? 'Global (todos os projetos)'
      : 'Projeto atual';
  const categoriesList = STANDARD_SKILL_CATEGORIES.map((c) => c.label).join(
    ', ',
  );

  const systemInstruction = isEn
    ? [
        'You are a software engineering assistant inside Agent Control.',
        'Generate the complete contents of a Markdown skill (SKILL.md) in English (en-US) based on the user description and answers.',
        `Classify the skill into one of the 10 standard categories: ${categoriesList}. If none fits well, suggest a short custom category.`,
        'Respond EXCLUSIVELY with a valid JSON object (no text before or after) in this format:',
        '{"title":"Skill Name","slug":"skill-name","category":"Backend","summary":"Short summary","markdown":"---\\nname: Skill Name\\ndescription: ...\\n---\\n\\n# Skill Name\\n..."}',
        'Rules: the markdown field must include simple YAML frontmatter (name and description) and practical sections (When to use, Procedure, Constraints, Verification). Never invent personal paths, secrets, or API keys.',
      ].join('\n')
    : [
        'Você é um assistente de engenharia de software do Agent Control.',
        'Gere o conteúdo completo de uma skill em Markdown (SKILL.md) em português (pt-BR) com base na descrição e nas respostas do usuário.',
        `Classifique a skill em uma das 10 categorias padrão: ${categoriesList}. Se nenhuma se encaixar bem, sugira uma categoria própria curta.`,
        'Responda EXCLUSIVAMENTE com um objeto JSON válido (sem texto antes ou depois) no formato:',
        '{"title":"Nome da Skill","slug":"nome-da-skill","category":"Backend","summary":"Resumo curto","markdown":"---\\nname: Nome da Skill\\ndescription: ...\\n---\\n\\n# Nome da Skill\\n..."}',
        'Regras: o campo markdown deve incluir frontmatter YAML simples (name e description) e seções práticas (Quando usar, Procedimento, Restrições, Verificação). Nunca invente caminhos pessoais, segredos ou chaves de API.',
      ].join('\n');

  const lines: string[] = [
    isEn ? `Skill scope: ${scopeLabel}` : `Escopo da skill: ${scopeLabel}`,
  ];
  const scopeItems: AiScopeItem[] = [
    {
      label: isEn ? 'Target scope' : 'Escopo alvo',
      source: input.scope,
      bytes: utf8ByteLength(scopeLabel),
    },
  ];

  const cleanProject = input.projectName?.trim() ?? '';
  if (cleanProject.length > 0 && input.scope === 'project') {
    lines.push(isEn ? `Project: ${cleanProject}` : `Projeto: ${cleanProject}`);
    scopeItems.push({
      label: isEn ? 'Project name' : 'Nome do projeto',
      source: isEn ? 'active-project' : 'projeto-ativo',
      bytes: utf8ByteLength(cleanProject),
    });
  }

  lines.push('', isEn ? 'Description:' : 'Descrição livre:', description);
  scopeItems.push({
    label: isEn ? 'Description' : 'Descrição',
    source: isEn ? 'creation-form' : 'formulario-criacao',
    bytes: utf8ByteLength(description),
  });

  if (input.answers.length > 0) {
    const formattedAnswers = input.answers
      .map(
        (item, idx) =>
          `${idx + 1}. ${item.prompt.trim()}\n   ${isEn ? 'Answer' : 'Resposta'}: ${item.answer.trim()}`,
      )
      .join('\n');
    lines.push(
      '',
      isEn
        ? 'Adaptive questionnaire answers:'
        : 'Respostas do questionário adaptativo:',
      formattedAnswers,
    );
    scopeItems.push({
      label: isEn
        ? `Answers (${input.answers.length})`
        : `Respostas (${input.answers.length})`,
      source: isEn ? 'adaptive-questionnaire' : 'questionario-adaptativo',
      bytes: utf8ByteLength(formattedAnswers),
    });
  }

  const userInput = lines.join('\n');
  const systemBytes = utf8ByteLength(systemInstruction);
  scopeItems.unshift({
    label: isEn ? 'System instructions' : 'Instruções de sistema',
    source: isEn ? 'default-prompt' : 'prompt-padrao',
    bytes: systemBytes,
  });

  return {
    operation: 'generate-skill-markdown',
    systemInstruction,
    userInput,
    scopeItems,
    totalBytes: systemBytes + utf8ByteLength(userInput),
  };
}

export interface BuildMarkdownEditInput {
  readonly targetKind: AiMarkdownEditTarget;
  readonly documentPath: string;
  readonly currentMarkdown: string;
  readonly instruction: string;
  readonly projectName?: string | null;
  readonly locale?: AppLocaleId;
}

export function buildMarkdownEditPrompt(
  input: BuildMarkdownEditInput,
): AiPromptPackage {
  const isEn = (input.locale ?? DEFAULT_APP_LOCALE) === 'en-US';
  const instruction = input.instruction.trim();
  const docLabel = isEn
    ? input.targetKind === 'skill'
      ? 'skill (SKILL.md)'
      : 'memory document'
    : input.targetKind === 'skill'
      ? 'skill (SKILL.md)'
      : 'documento de memória';

  const systemInstruction = isEn
    ? [
        'You are a Markdown editing assistant inside Agent Control.',
        `Apply the user instruction directly to the provided ${docLabel}, WITHOUT asking follow-up questions.`,
        'Preserve sections, conventions, and metadata unrelated to the instruction. Make minimal, surgical edits.',
        'Respond EXCLUSIVELY with a valid JSON object (no text before or after) in this format:',
        '{"summary":"Concise summary of changes","updatedMarkdown":"<full updated Markdown content>"}',
        'Rules: updatedMarkdown must contain the full resulting document (not just a diff). Never insert secrets, credentials, or personal paths.',
      ].join('\n')
    : [
        'Você é um assistente de edição Markdown do Agent Control.',
        `Aplique a instrução direta do usuário ao ${docLabel} fornecido, SEM fazer perguntas.`,
        'Preserve seções, convenções e metadados não relacionados à instrução. Faça edições mínimas e cirúrgicas.',
        'Responda EXCLUSIVAMENTE com um objeto JSON válido (sem texto antes ou depois) no formato:',
        '{"summary":"Resumo objetivo das alterações","updatedMarkdown":"<conteúdo Markdown completo atualizado>"}',
        'Regras: updatedMarkdown deve conter o documento completo resultante (não apenas o diff). Nunca insira segredos, credenciais ou caminhos pessoais.',
      ].join('\n');

  const lines: string[] = [
    isEn ? `Document type: ${docLabel}` : `Tipo de documento: ${docLabel}`,
    isEn
      ? `Relative path: ${input.documentPath}`
      : `Caminho relativo: ${input.documentPath}`,
  ];
  const scopeItems: AiScopeItem[] = [
    {
      label: isEn ? 'Edit instruction' : 'Instrução de edição',
      source: isEn ? 'assisted-edit' : 'edicao-assistida',
      bytes: utf8ByteLength(instruction),
    },
    {
      label: isEn
        ? `Current content (${input.documentPath})`
        : `Conteúdo atual (${input.documentPath})`,
      source: input.targetKind,
      bytes: utf8ByteLength(input.currentMarkdown),
    },
  ];

  const cleanProject = input.projectName?.trim() ?? '';
  if (cleanProject.length > 0) {
    lines.push(isEn ? `Project: ${cleanProject}` : `Projeto: ${cleanProject}`);
    scopeItems.push({
      label: isEn ? 'Project name' : 'Nome do projeto',
      source: isEn ? 'active-project' : 'projeto-ativo',
      bytes: utf8ByteLength(cleanProject),
    });
  }

  lines.push(
    '',
    isEn ? 'User instruction:' : 'Instrução do usuário:',
    instruction,
    '',
    isEn ? 'Current Markdown content:' : 'Conteúdo Markdown atual:',
    '<<<MARKDOWN>>>',
    input.currentMarkdown,
    '<<<END_MARKDOWN>>>',
  );

  const userInput = lines.join('\n');
  const systemBytes = utf8ByteLength(systemInstruction);
  scopeItems.unshift({
    label: isEn ? 'System instructions' : 'Instruções de sistema',
    source: isEn ? 'default-prompt' : 'prompt-padrao',
    bytes: systemBytes,
  });

  return {
    operation: 'edit-markdown',
    systemInstruction,
    userInput,
    scopeItems,
    totalBytes: systemBytes + utf8ByteLength(userInput),
  };
}

function extractJsonObject(
  rawText: string,
  locale: AppLocaleId = DEFAULT_APP_LOCALE,
): Record<string, unknown> {
  const isEn = locale === 'en-US';
  const trimmed = rawText.trim();
  if (trimmed.length === 0) {
    throw new AiOutputValidationError(
      'INVALID_AI_JSON',
      isEn
        ? 'The provider returned an empty response.'
        : 'O provedor retornou uma resposta vazia.',
    );
  }

  const tryParse = (text: string): unknown | null => {
    try {
      return JSON.parse(text);
    } catch {
      return null;
    }
  };
  const isPlainObject = (value: unknown): value is Record<string, unknown> =>
    value !== null && typeof value === 'object' && !Array.isArray(value);

  // Tenta JSON puro primeiro (evita que trechos ```json {}``` dentro de strings capturem objeto falso).
  let parsed: unknown | null = tryParse(trimmed);
  if (!isPlainObject(parsed)) {
    const fencedRegex = /```(?:json)?\s*\r?\n?([\s\S]*?)\r?\n?```/gi;
    for (const match of trimmed.matchAll(fencedRegex)) {
      const block = match[1]?.trim();
      if (!block) {
        continue;
      }
      const blockParsed = tryParse(block);
      if (isPlainObject(blockParsed)) {
        parsed = blockParsed;
        break;
      }
    }
  }
  if (!isPlainObject(parsed)) {
    const firstBrace = trimmed.indexOf('{');
    const lastBrace = trimmed.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      parsed = tryParse(trimmed.slice(firstBrace, lastBrace + 1));
    }
  }

  if (!isPlainObject(parsed)) {
    throw new AiOutputValidationError(
      'INVALID_AI_JSON',
      isEn
        ? 'The provider response does not contain a valid JSON object.'
        : 'A resposta do provedor não contém um objeto JSON válido.',
    );
  }
  return parsed;
}

export function parseAdaptiveQuestionnaireOutput(
  rawText: string,
  locale: AppLocaleId = DEFAULT_APP_LOCALE,
): readonly AiAdaptiveQuestion[] {
  const isEn = locale === 'en-US';
  const obj = extractJsonObject(rawText, locale);
  const rawQuestions = obj.questions;
  if (!Array.isArray(rawQuestions)) {
    throw new AiOutputValidationError(
      'INVALID_QUESTIONNAIRE',
      isEn
        ? 'The response does not contain the "questions" array field.'
        : 'A resposta não contém o campo "questions" como lista.',
    );
  }

  const seenIds = new Set<string>();
  const questions: AiAdaptiveQuestion[] = [];

  for (let i = 0; i < rawQuestions.length; i += 1) {
    const item = rawQuestions[i];
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      continue;
    }
    const record = item as Record<string, unknown>;
    const prompt =
      typeof record.prompt === 'string' ? record.prompt.trim() : '';
    if (prompt.length === 0) {
      continue;
    }

    const rawId = typeof record.id === 'string' ? record.id.trim() : '';
    let id =
      rawId.length > 0 && /^[a-zA-Z0-9._-]{1,48}$/.test(rawId)
        ? rawId
        : `q${questions.length + 1}`;
    while (seenIds.has(id)) {
      id = `${id}-${questions.length + 1}`;
    }
    seenIds.add(id);

    const rawOptions = Array.isArray(record.options)
      ? record.options
          .filter((opt): opt is string => typeof opt === 'string')
          .map((opt) => opt.trim())
          .filter((opt) => opt.length > 0)
      : [];
    const kind: 'text' | 'choice' =
      record.kind === 'choice' && rawOptions.length >= 2 ? 'choice' : 'text';
    const placeholder =
      typeof record.placeholder === 'string' &&
      record.placeholder.trim().length > 0
        ? record.placeholder.trim()
        : undefined;
    const required =
      typeof record.required === 'boolean' ? record.required : true;

    questions.push({
      id,
      prompt,
      kind,
      ...(kind === 'choice' ? { options: rawOptions.slice(0, 8) } : {}),
      ...(placeholder ? { placeholder } : {}),
      required,
    });
  }

  if (questions.length < MIN_ADAPTIVE_QUESTIONS) {
    throw new AiOutputValidationError(
      'INVALID_QUESTION_COUNT',
      isEn
        ? `The adaptive questionnaire requires at least ${MIN_ADAPTIVE_QUESTIONS} valid questions (received: ${questions.length}).`
        : `O questionário adaptativo exige pelo menos ${MIN_ADAPTIVE_QUESTIONS} perguntas válidas (recebidas: ${questions.length}).`,
    );
  }

  return questions.slice(0, MAX_ADAPTIVE_QUESTIONS);
}

const STANDARD_CATEGORY_FOLDERS = new Set(
  STANDARD_SKILL_CATEGORIES.map((c) => c.folderSlug),
);

export function parseGeneratedSkillOutput(
  rawText: string,
  locale: AppLocaleId = DEFAULT_APP_LOCALE,
): ParsedGeneratedSkill {
  const isEn = locale === 'en-US';
  const obj = extractJsonObject(rawText, locale);
  const markdown = typeof obj.markdown === 'string' ? obj.markdown.trim() : '';
  if (markdown.length === 0) {
    throw new AiOutputValidationError(
      'INVALID_SKILL_MARKDOWN',
      isEn
        ? 'The provider response does not contain valid Markdown content for the skill.'
        : 'A resposta do provedor não contém conteúdo Markdown válido para a skill.',
    );
  }
  const normalizedMarkdown = `${markdown}\n`;
  if (utf8ByteLength(normalizedMarkdown) > MAX_AI_DOCUMENT_BYTES) {
    throw new AiOutputValidationError(
      'SKILL_TOO_LARGE',
      isEn
        ? 'The generated Markdown exceeds the 512 KB limit.'
        : 'O Markdown gerado excede o limite de 512 KB.',
    );
  }

  const rawTitle = typeof obj.title === 'string' ? obj.title.trim() : '';
  const rawSlug = typeof obj.slug === 'string' ? obj.slug.trim() : '';
  const rawCategory =
    typeof obj.category === 'string' ? obj.category.trim() : '';
  const rawSummary = typeof obj.summary === 'string' ? obj.summary.trim() : '';

  const resolvedCategory = resolveCategoryFolderAndLabel(rawCategory) ?? {
    folderSlug: 'workflow',
    label: 'Workflow',
  };
  const isCustomCategory = !STANDARD_CATEGORY_FOLDERS.has(
    resolvedCategory.folderSlug,
  );
  const slug =
    slugifySkillSegment(rawSlug) ??
    slugifySkillSegment(rawTitle) ??
    (isEn ? 'new-skill' : 'nova-skill');
  const title = rawTitle.length > 0 ? rawTitle.slice(0, 120) : slug;
  const summary =
    rawSummary.length > 0
      ? rawSummary.slice(0, 400)
      : isEn
        ? 'AI-generated skill.'
        : 'Skill gerada por IA.';

  return {
    title,
    slug,
    categoryLabel: resolvedCategory.label,
    categoryFolder: resolvedCategory.folderSlug,
    isCustomCategory,
    summary,
    markdown: normalizedMarkdown,
  };
}

export function parseMarkdownEditOutput(
  rawText: string,
  locale: AppLocaleId = DEFAULT_APP_LOCALE,
): ParsedMarkdownEdit {
  const isEn = locale === 'en-US';
  const obj = extractJsonObject(rawText, locale);
  const updatedMarkdown =
    typeof obj.updatedMarkdown === 'string' ? obj.updatedMarkdown : '';
  if (updatedMarkdown.trim().length === 0) {
    throw new AiOutputValidationError(
      'INVALID_EDIT_MARKDOWN',
      isEn
        ? 'The provider response does not contain a non-empty "updatedMarkdown" field.'
        : 'A resposta do provedor não contém o campo "updatedMarkdown" preenchido.',
    );
  }
  const normalizedMarkdown = updatedMarkdown.endsWith('\n')
    ? updatedMarkdown
    : `${updatedMarkdown}\n`;
  if (utf8ByteLength(normalizedMarkdown) > MAX_AI_DOCUMENT_BYTES) {
    throw new AiOutputValidationError(
      'DOCUMENT_TOO_LARGE',
      isEn
        ? 'The updated document exceeds the 512 KB limit.'
        : 'O documento atualizado excede o limite de 512 KB.',
    );
  }
  const rawSummary = typeof obj.summary === 'string' ? obj.summary.trim() : '';

  return {
    updatedMarkdown: normalizedMarkdown,
    summary:
      rawSummary.length > 0
        ? rawSummary.slice(0, 400)
        : isEn
          ? 'AI-proposed changes.'
          : 'Alterações propostas pela IA.',
  };
}
