import {
  type AiConfigSnapshot,
  type AiDiscoveredModelsCache,
  type AiGeneratedSkillDraft,
  type AiMarkdownEditResult,
  type AiProviderConfig,
  type AiProviderId,
  type AiQuestionnaireResult,
  BUILTIN_AI_PROVIDERS,
  buildMarkdownEditPrompt,
  buildSkillGenerationPrompt,
  buildSkillQuestionnairePrompt,
  createDefaultAiConfig,
  DEFAULT_AI_TIMEOUT_MS,
  getAiProviderSpec,
  isAiProviderId,
  isValidAiRequestId,
  MAX_AI_RESPONSE_BYTES,
  normalizeOrRejectModelId,
  parseAdaptiveQuestionnaireOutput,
  parseGeneratedSkillOutput,
  parseMarkdownEditOutput,
  type RemoteModelCapabilities,
} from '../../core/domain/ai';
import { isValidCredentialKey } from '../../core/domain/credentials';
import {
  APP_LOCALE_PREF_KEY,
  type AppLocaleId,
  parseAppLocale,
} from '../../core/domain/locale';
import type {
  AiExpectedConfig,
  AiGatewayPort,
  EditMarkdownWithAiInput,
  GenerateSkillMarkdownInput,
  GenerateSkillQuestionsInput,
  ListAiModelsInput,
  SetAiConfigInput,
} from '../../core/ports/ai-gateway-port';
import type { CredentialStorePort } from '../../core/ports/credential-store-port';
import type { PreferencesRepositoryPort } from '../../core/ports/persistence-port';

const AI_CONFIG_PREF_KEY = 'ai.config';
const AI_DISCOVERED_MODELS_PREF_KEY = 'ai.discovered_models';
const MAX_ERROR_SNIPPET_BYTES = 4_096;
const ANTHROPIC_API_VERSION = '2023-06-01';
const ANTHROPIC_MAX_TOKENS = 16_384;

export class HttpAiGatewayError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'HttpAiGatewayError';
    this.code = code;
  }
}

export type FetchLike = (
  input: string,
  init?: RequestInit,
) => Promise<Response>;

export interface HttpAiGatewayOptions {
  readonly preferences: PreferencesRepositoryPort;
  readonly credentialStore: CredentialStorePort;
  readonly fetchFn?: FetchLike;
  readonly timeoutMs?: number;
  readonly now?: () => Date;
}

export function redactSecret(text: string, secret: string): string {
  if (!text || !secret) {
    return text;
  }
  const trimmed = secret.trim();
  let result = text.split(secret).join('[REDACTED]');
  if (trimmed.length > 0 && trimmed !== secret) {
    result = result.split(trimmed).join('[REDACTED]');
  }
  return result;
}

function isAbortError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'name' in error &&
    (error as { name?: unknown }).name === 'AbortError'
  );
}

async function readBoundedText(
  response: Response,
  maxBytes: number,
  signal?: AbortSignal,
): Promise<string> {
  if (signal?.aborted) {
    await response.body?.cancel().catch(() => undefined);
    throw Object.assign(new Error('Aborted'), { name: 'AbortError' });
  }
  const headerLength = response.headers?.get('content-length');
  if (headerLength !== null && headerLength !== undefined) {
    const parsedLength = Number.parseInt(headerLength, 10);
    if (Number.isFinite(parsedLength) && parsedLength > maxBytes) {
      await response.body?.cancel().catch(() => undefined);
      throw new HttpAiGatewayError(
        'AI_RESPONSE_TOO_LARGE',
        `A resposta do provedor excede o limite de ${Math.round(maxBytes / 1024)} KB.`,
      );
    }
  }

  if (!response.body) {
    const buf = await response.arrayBuffer();
    if (signal?.aborted) {
      throw Object.assign(new Error('Aborted'), { name: 'AbortError' });
    }
    if (buf.byteLength > maxBytes) {
      throw new HttpAiGatewayError(
        'AI_RESPONSE_TOO_LARGE',
        `A resposta do provedor excede o limite de ${Math.round(maxBytes / 1024)} KB.`,
      );
    }
    return new TextDecoder('utf-8').decode(buf);
  }

  const reader = response.body.getReader();
  const onAbort = () => {
    void reader.cancel().catch(() => undefined);
  };
  signal?.addEventListener('abort', onAbort, { once: true });
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  try {
    while (true) {
      if (signal?.aborted) {
        await reader.cancel().catch(() => undefined);
        throw Object.assign(new Error('Aborted'), { name: 'AbortError' });
      }
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      if (!value) {
        continue;
      }
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        await reader.cancel().catch(() => undefined);
        throw new HttpAiGatewayError(
          'AI_RESPONSE_TOO_LARGE',
          `A resposta do provedor excede o limite de ${Math.round(maxBytes / 1024)} KB.`,
        );
      }
      chunks.push(value);
    }
    if (signal?.aborted) {
      throw Object.assign(new Error('Aborted'), { name: 'AbortError' });
    }
  } finally {
    signal?.removeEventListener('abort', onAbort);
    reader.releaseLock();
  }

  const merged = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder('utf-8').decode(merged);
}

function extractGeminiText(payload: unknown): string {
  if (!payload || typeof payload !== 'object') {
    throw new HttpAiGatewayError(
      'AI_INVALID_RESPONSE',
      'Resposta inválida da API Google Gemini.',
    );
  }
  const record = payload as Record<string, unknown>;
  if (
    record.status === 'incomplete' ||
    record.finish_reason === 'MAX_TOKENS' ||
    record.finishReason === 'MAX_TOKENS'
  ) {
    throw new HttpAiGatewayError(
      'AI_OUTPUT_TRUNCATED',
      'A resposta da API Google Gemini foi truncada pelo limite de tokens.',
    );
  }
  if (Array.isArray(record.steps)) {
    const trailingModelOutputs: Record<string, unknown>[] = [];
    for (let i = record.steps.length - 1; i >= 0; i -= 1) {
      const step = record.steps[i];
      if (!step || typeof step !== 'object') {
        break;
      }
      const stepRecord = step as Record<string, unknown>;
      if (stepRecord.type === 'model_output') {
        trailingModelOutputs.unshift(stepRecord);
      } else if (trailingModelOutputs.length > 0) {
        break;
      }
    }
    const parts: string[] = [];
    for (const step of trailingModelOutputs) {
      if (!Array.isArray(step.content)) {
        continue;
      }
      for (const part of step.content) {
        if (
          part &&
          typeof part === 'object' &&
          (part as Record<string, unknown>).type === 'text' &&
          typeof (part as Record<string, unknown>).text === 'string'
        ) {
          parts.push((part as Record<string, unknown>).text as string);
        }
      }
    }
    const joined = parts.join('');
    if (joined.trim().length > 0) {
      return joined;
    }
  }
  if (typeof record.output_text === 'string' && record.output_text.trim()) {
    return record.output_text;
  }
  throw new HttpAiGatewayError(
    'AI_INVALID_RESPONSE',
    'A API Google Gemini não retornou texto em steps/model_output.',
  );
}

function extractOpenAiText(payload: unknown): string {
  if (!payload || typeof payload !== 'object') {
    throw new HttpAiGatewayError(
      'AI_INVALID_RESPONSE',
      'Resposta inválida da API OpenAI.',
    );
  }
  const choices = (payload as Record<string, unknown>).choices;
  if (!Array.isArray(choices) || choices.length === 0) {
    throw new HttpAiGatewayError(
      'AI_INVALID_RESPONSE',
      'A API OpenAI não retornou escolhas válidas.',
    );
  }
  const first = choices[0];
  if (!first || typeof first !== 'object') {
    throw new HttpAiGatewayError(
      'AI_INVALID_RESPONSE',
      'A API OpenAI não retornou mensagem válida.',
    );
  }
  if ((first as Record<string, unknown>).finish_reason === 'length') {
    throw new HttpAiGatewayError(
      'AI_OUTPUT_TRUNCATED',
      'A resposta da API OpenAI foi truncada pelo limite de tokens.',
    );
  }
  const message = (first as Record<string, unknown>).message;
  if (!message || typeof message !== 'object') {
    throw new HttpAiGatewayError(
      'AI_INVALID_RESPONSE',
      'A API OpenAI não retornou mensagem válida.',
    );
  }
  const content = (message as Record<string, unknown>).content;
  if (typeof content === 'string' && content.trim().length > 0) {
    return content;
  }
  if (Array.isArray(content)) {
    const joined = content
      .filter(
        (part): part is { type: string; text: string } =>
          Boolean(part) &&
          typeof part === 'object' &&
          (part as Record<string, unknown>).type === 'text' &&
          typeof (part as Record<string, unknown>).text === 'string',
      )
      .map((part) => part.text)
      .join('');
    if (joined.trim().length > 0) {
      return joined;
    }
  }
  throw new HttpAiGatewayError(
    'AI_INVALID_RESPONSE',
    'A API OpenAI retornou conteúdo textual vazio.',
  );
}

function extractAnthropicText(payload: unknown): string {
  if (!payload || typeof payload !== 'object') {
    throw new HttpAiGatewayError(
      'AI_INVALID_RESPONSE',
      'Resposta inválida da API Anthropic.',
    );
  }
  const record = payload as Record<string, unknown>;
  if (record.stop_reason === 'max_tokens') {
    throw new HttpAiGatewayError(
      'AI_OUTPUT_TRUNCATED',
      'A resposta da API Anthropic foi truncada pelo limite de tokens.',
    );
  }
  const content = record.content;
  if (!Array.isArray(content)) {
    throw new HttpAiGatewayError(
      'AI_INVALID_RESPONSE',
      'A API Anthropic não retornou blocos de conteúdo.',
    );
  }
  const joined = content
    .filter(
      (block): block is { type: string; text: string } =>
        Boolean(block) &&
        typeof block === 'object' &&
        (block as Record<string, unknown>).type === 'text' &&
        typeof (block as Record<string, unknown>).text === 'string',
    )
    .map((block) => block.text)
    .join('');
  if (joined.trim().length > 0) {
    return joined;
  }
  throw new HttpAiGatewayError(
    'AI_INVALID_RESPONSE',
    'A API Anthropic retornou conteúdo textual vazio.',
  );
}

function buildProviderGenerationRequest(
  providerId: AiProviderId,
  model: string,
  systemInstruction: string,
  userInput: string,
  apiKey: string,
): {
  readonly url: string;
  readonly headers: Record<string, string>;
  readonly body: string;
} {
  const spec = getAiProviderSpec(providerId);
  const url = `https://${spec.host}${spec.endpointPath}`;

  if (providerId === 'google-gemini') {
    return {
      url,
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey,
      },
      body: JSON.stringify({
        model,
        system_instruction: systemInstruction,
        input: userInput,
        store: false,
      }),
    };
  }

  if (providerId === 'openai') {
    return {
      url,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        store: false,
        messages: [
          { role: 'system', content: systemInstruction },
          { role: 'user', content: userInput },
        ],
      }),
    };
  }

  return {
    url,
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': apiKey,
      'anthropic-version': ANTHROPIC_API_VERSION,
    },
    body: JSON.stringify({
      model,
      max_tokens: ANTHROPIC_MAX_TOKENS,
      system: systemInstruction,
      messages: [{ role: 'user', content: userInput }],
    }),
  };
}

function buildProviderModelsHeaders(
  providerId: AiProviderId,
  apiKey: string,
): Record<string, string> {
  if (providerId === 'google-gemini') {
    return { 'x-goog-api-key': apiKey };
  }
  if (providerId === 'openai') {
    return { Authorization: `Bearer ${apiKey}` };
  }
  return {
    'x-api-key': apiKey,
    'anthropic-version': ANTHROPIC_API_VERSION,
  };
}

const MAX_MODEL_PAGES = 10;

function extractRemoteModelsPage(
  providerId: AiProviderId,
  payload: unknown,
): {
  readonly models: readonly {
    readonly id: string;
    readonly capabilities?: RemoteModelCapabilities;
  }[];
  readonly nextCursor?: string;
} {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new HttpAiGatewayError(
      'AI_INVALID_RESPONSE',
      'O provedor retornou uma resposta inválida ao listar modelos.',
    );
  }
  const record = payload as Record<string, unknown>;
  const candidates: {
    readonly id: string;
    readonly capabilities?: RemoteModelCapabilities;
  }[] = [];

  if (providerId === 'google-gemini') {
    if (!Array.isArray(record.models)) {
      throw new HttpAiGatewayError(
        'AI_INVALID_RESPONSE',
        'A resposta do Gemini não contém a lista "models".',
      );
    }
    for (const item of record.models) {
      if (item && typeof item === 'object') {
        const entry = item as Record<string, unknown>;
        const name = entry.name;
        const methods = Array.isArray(entry.supportedGenerationMethods)
          ? entry.supportedGenerationMethods.filter(
              (m): m is string => typeof m === 'string',
            )
          : undefined;
        const outputTokenLimit =
          typeof entry.outputTokenLimit === 'number' &&
          Number.isFinite(entry.outputTokenLimit)
            ? entry.outputTokenLimit
            : undefined;
        const capabilities: RemoteModelCapabilities | undefined =
          methods !== undefined || outputTokenLimit !== undefined
            ? {
                ...(methods !== undefined
                  ? { supportedGenerationMethods: methods }
                  : {}),
                ...(outputTokenLimit !== undefined ? { outputTokenLimit } : {}),
              }
            : undefined;
        if (typeof name === 'string') {
          candidates.push({
            id: name,
            ...(capabilities ? { capabilities } : {}),
          });
        }
      }
    }
    const nextToken =
      typeof record.nextPageToken === 'string' &&
      record.nextPageToken.trim().length > 0
        ? record.nextPageToken.trim()
        : undefined;
    return {
      models: candidates,
      ...(nextToken ? { nextCursor: nextToken } : {}),
    };
  }

  if (!Array.isArray(record.data)) {
    throw new HttpAiGatewayError(
      'AI_INVALID_RESPONSE',
      'A resposta do provedor não contém a lista "data".',
    );
  }
  for (const item of record.data) {
    if (item && typeof item === 'object') {
      const id = (item as Record<string, unknown>).id;
      if (typeof id === 'string') {
        candidates.push({ id });
      }
    }
  }
  if (
    providerId === 'anthropic' &&
    record.has_more === true &&
    typeof record.last_id === 'string' &&
    record.last_id.trim().length > 0
  ) {
    return { models: candidates, nextCursor: record.last_id.trim() };
  }
  return { models: candidates };
}

function finalizeRemoteModelIds(
  providerId: AiProviderId,
  candidates: readonly {
    readonly id: string;
    readonly capabilities?: RemoteModelCapabilities;
  }[],
): readonly string[] {
  const unique = new Set<string>();
  for (const candidate of candidates) {
    const validation = normalizeOrRejectModelId(
      providerId,
      candidate.id,
      candidate.capabilities,
    );
    if (validation.ok) {
      unique.add(validation.model);
    }
  }
  return Array.from(unique).sort((a, b) => a.localeCompare(b));
}

export class HttpAiGateway implements AiGatewayPort {
  readonly #preferences: PreferencesRepositoryPort;
  readonly #credentialStore: CredentialStorePort;
  readonly #fetchFn: FetchLike;
  readonly #timeoutMs: number;
  readonly #now: () => Date;
  readonly #activeControllers = new Map<string, AbortController>();
  readonly #canceledRequestIds = new Set<string>();
  #disposed = false;

  constructor(options: HttpAiGatewayOptions) {
    this.#preferences = options.preferences;
    this.#credentialStore = options.credentialStore;
    this.#fetchFn =
      options.fetchFn ?? ((input, init) => globalThis.fetch(input, init));
    this.#timeoutMs = options.timeoutMs ?? DEFAULT_AI_TIMEOUT_MS;
    this.#now = options.now ?? (() => new Date());
  }

  #getActiveLocale(): AppLocaleId {
    return parseAppLocale(this.#preferences.get(APP_LOCALE_PREF_KEY));
  }

  #readStoredConfig(): AiProviderConfig {
    const raw = this.#preferences.get(AI_CONFIG_PREF_KEY);
    if (!raw) {
      return createDefaultAiConfig();
    }
    try {
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        return createDefaultAiConfig();
      }
      if (!isAiProviderId(parsed.providerId)) {
        return createDefaultAiConfig();
      }
      const spec = getAiProviderSpec(parsed.providerId);
      const rawModel = typeof parsed.model === 'string' ? parsed.model : '';
      const modelCheck = normalizeOrRejectModelId(spec.id, rawModel);
      const credentialKey =
        typeof parsed.credentialKey === 'string' &&
        isValidCredentialKey(parsed.credentialKey)
          ? parsed.credentialKey
          : null;
      const updatedAt =
        typeof parsed.updatedAt === 'string' ? parsed.updatedAt : null;

      return {
        providerId: spec.id,
        model: modelCheck.ok ? modelCheck.model : spec.defaultModel,
        credentialKey,
        updatedAt,
      };
    } catch {
      return createDefaultAiConfig();
    }
  }

  #readDiscoveredModels(): Partial<
    Record<AiProviderId, AiDiscoveredModelsCache>
  > {
    const raw = this.#preferences.get(AI_DISCOVERED_MODELS_PREF_KEY);
    if (!raw) {
      return {};
    }
    try {
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        return {};
      }
      const result: Partial<Record<AiProviderId, AiDiscoveredModelsCache>> = {};
      for (const spec of BUILTIN_AI_PROVIDERS) {
        const entry = parsed[spec.id];
        if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
          continue;
        }
        const entryRec = entry as Record<string, unknown>;
        if (
          !Array.isArray(entryRec.models) ||
          typeof entryRec.fetchedAt !== 'string'
        ) {
          continue;
        }
        const normalizedSet = new Set<string>();
        for (const item of entryRec.models) {
          if (typeof item !== 'string') {
            continue;
          }
          const check = normalizeOrRejectModelId(spec.id, item);
          if (check.ok) {
            normalizedSet.add(check.model);
          }
        }
        result[spec.id] = {
          providerId: spec.id,
          models: Array.from(normalizedSet),
          fetchedAt: entryRec.fetchedAt,
        };
      }
      return result;
    } catch {
      return {};
    }
  }

  getConfigSnapshot(): AiConfigSnapshot {
    return {
      config: this.#readStoredConfig(),
      providers: BUILTIN_AI_PROVIDERS,
      discoveredModels: this.#readDiscoveredModels(),
    };
  }

  setConfig(input: SetAiConfigInput): AiProviderConfig {
    const locale = this.#getActiveLocale();
    const isEn = locale === 'en-US';
    if (!isAiProviderId(input.providerId)) {
      throw new HttpAiGatewayError(
        'INVALID_PROVIDER',
        isEn ? 'Unsupported AI provider.' : 'Provedor de IA não suportado.',
      );
    }
    const modelCheck = normalizeOrRejectModelId(
      input.providerId,
      input.model,
      undefined,
      locale,
    );
    if (!modelCheck.ok) {
      throw new HttpAiGatewayError(modelCheck.code, modelCheck.message);
    }

    let credentialKey: string | null = null;
    if (input.credentialKey !== null) {
      const trimmed = input.credentialKey.trim();
      if (trimmed.length > 0) {
        if (!isValidCredentialKey(trimmed)) {
          throw new HttpAiGatewayError(
            'INVALID_CREDENTIAL_KEY',
            isEn
              ? 'Invalid credential identifier.'
              : 'Identificador de credencial inválido.',
          );
        }
        const availableRefs = this.#credentialStore.listReferences();
        if (!availableRefs.some((ref) => ref.key === trimmed)) {
          throw new HttpAiGatewayError(
            'AI_CREDENTIAL_MISSING',
            `A credencial "${trimmed}" não existe no cofre do sistema operacional.`,
          );
        }
        credentialKey = trimmed;
      }
    }

    const updatedAt = this.#now().toISOString();
    const nextConfig: AiProviderConfig = {
      providerId: input.providerId,
      model: modelCheck.model,
      credentialKey,
      updatedAt,
    };
    this.#preferences.set(
      AI_CONFIG_PREF_KEY,
      JSON.stringify(nextConfig),
      updatedAt,
    );
    return nextConfig;
  }

  #resolveApiKey(credentialKey: string | null): string {
    if (!credentialKey) {
      throw new HttpAiGatewayError(
        'AI_CREDENTIAL_MISSING',
        'Nenhuma credencial de API configurada para o provedor de IA.',
      );
    }
    const rawSecret = this.#credentialStore.readSecretInternal(credentialKey);
    const secret = rawSecret?.trim() ?? '';
    if (secret.length === 0) {
      throw new HttpAiGatewayError(
        'AI_CREDENTIAL_MISSING',
        `A credencial "${credentialKey}" não foi encontrada no cofre do sistema operacional.`,
      );
    }
    for (let i = 0; i < secret.length; i += 1) {
      const code = secret.charCodeAt(i);
      if (code <= 0x1f || code === 0x7f) {
        throw new HttpAiGatewayError(
          'AI_INVALID_CREDENTIAL',
          `A credencial "${credentialKey}" contém caracteres inválidos para cabeçalho HTTP.`,
        );
      }
    }
    return secret;
  }

  async #executeJsonRequest(params: {
    readonly requestId: string;
    readonly url: string;
    readonly method: 'GET' | 'POST';
    readonly headers: Record<string, string>;
    readonly body?: string;
    readonly apiKey: string;
  }): Promise<unknown> {
    if (!isValidAiRequestId(params.requestId)) {
      throw new HttpAiGatewayError(
        'INVALID_REQUEST_ID',
        'Identificador de requisição inválido.',
      );
    }
    if (this.#disposed) {
      throw new HttpAiGatewayError(
        'AI_CANCELED',
        'Requisição de IA cancelada pelo encerramento do aplicativo.',
      );
    }
    if (this.#activeControllers.has(params.requestId)) {
      throw new HttpAiGatewayError(
        'DUPLICATE_REQUEST_ID',
        'Já existe uma requisição de IA em andamento com este identificador.',
      );
    }

    const controller = new AbortController();
    this.#activeControllers.set(params.requestId, controller);
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, this.#timeoutMs);
    timer.unref?.();

    try {
      const response = await this.#fetchFn(params.url, {
        method: params.method,
        headers: params.headers,
        body: params.body,
        redirect: 'error',
        signal: controller.signal,
      });

      if (!response.ok) {
        let snippet = '';
        try {
          snippet = await readBoundedText(
            response,
            MAX_ERROR_SNIPPET_BYTES,
            controller.signal,
          );
        } catch {
          snippet = '';
        }
        if (this.#canceledRequestIds.has(params.requestId) || this.#disposed) {
          throw new HttpAiGatewayError(
            'AI_CANCELED',
            'Requisição de IA cancelada pelo usuário.',
          );
        }
        const safeSnippet = redactSecret(snippet.trim(), params.apiKey).slice(
          0,
          300,
        );
        const detail = safeSnippet ? `: ${safeSnippet}` : '';
        throw new HttpAiGatewayError(
          'AI_PROVIDER_HTTP_ERROR',
          `O provedor retornou HTTP ${response.status}${detail}`,
        );
      }

      const rawText = await readBoundedText(
        response,
        MAX_AI_RESPONSE_BYTES,
        controller.signal,
      );
      if (this.#canceledRequestIds.has(params.requestId) || this.#disposed) {
        throw new HttpAiGatewayError(
          'AI_CANCELED',
          'Requisição de IA cancelada pelo usuário.',
        );
      }
      if (timedOut) {
        throw new HttpAiGatewayError(
          'AI_TIMEOUT',
          'A requisição de IA excedeu o tempo limite configurado.',
        );
      }
      try {
        return JSON.parse(rawText);
      } catch {
        throw new HttpAiGatewayError(
          'AI_INVALID_RESPONSE',
          'O provedor retornou um corpo que não é JSON válido.',
        );
      }
    } catch (error) {
      if (this.#canceledRequestIds.has(params.requestId) || this.#disposed) {
        throw new HttpAiGatewayError(
          'AI_CANCELED',
          'Requisição de IA cancelada pelo usuário.',
        );
      }
      if (timedOut || isAbortError(error)) {
        throw new HttpAiGatewayError(
          'AI_TIMEOUT',
          'A requisição de IA excedeu o tempo limite configurado.',
        );
      }
      if (error instanceof HttpAiGatewayError) {
        throw new HttpAiGatewayError(
          error.code,
          redactSecret(error.message, params.apiKey),
        );
      }
      const message = error instanceof Error ? error.message : String(error);
      throw new HttpAiGatewayError(
        'AI_NETWORK_ERROR',
        `Falha de rede ao consultar o provedor: ${redactSecret(message, params.apiKey)}`,
      );
    } finally {
      clearTimeout(timer);
      this.#activeControllers.delete(params.requestId);
      this.#canceledRequestIds.delete(params.requestId);
    }
  }

  async #invokePrompt(params: {
    readonly requestId: string;
    readonly systemInstruction: string;
    readonly userInput: string;
    readonly expectedConfig?: AiExpectedConfig;
  }): Promise<{
    readonly text: string;
    readonly providerId: AiProviderId;
    readonly model: string;
  }> {
    const config = this.#readStoredConfig();
    if (
      params.expectedConfig &&
      (params.expectedConfig.providerId !== config.providerId ||
        params.expectedConfig.model !== config.model ||
        params.expectedConfig.credentialKey !== config.credentialKey)
    ) {
      throw new HttpAiGatewayError(
        'AI_CONFIG_CHANGED',
        'A configuração de IA foi alterada após a revisão do escopo. Revise novamente antes de enviar.',
      );
    }
    const apiKey = this.#resolveApiKey(config.credentialKey);
    const req = buildProviderGenerationRequest(
      config.providerId,
      config.model,
      params.systemInstruction,
      params.userInput,
      apiKey,
    );

    const json = await this.#executeJsonRequest({
      requestId: params.requestId,
      url: req.url,
      method: 'POST',
      headers: req.headers,
      body: req.body,
      apiKey,
    });

    let text: string;
    if (config.providerId === 'google-gemini') {
      text = extractGeminiText(json);
    } else if (config.providerId === 'openai') {
      text = extractOpenAiText(json);
    } else {
      text = extractAnthropicText(json);
    }

    return {
      text,
      providerId: config.providerId,
      model: config.model,
    };
  }

  async listRemoteModels(
    input: ListAiModelsInput,
  ): Promise<AiDiscoveredModelsCache> {
    if (!isAiProviderId(input.providerId)) {
      throw new HttpAiGatewayError(
        'INVALID_PROVIDER',
        'Provedor de IA não suportado.',
      );
    }
    const apiKey = this.#resolveApiKey(input.credentialKey);
    const spec = getAiProviderSpec(input.providerId);
    const baseUrl = `https://${spec.host}${spec.modelsPath}`;
    const headers = buildProviderModelsHeaders(input.providerId, apiKey);
    const collectedCandidates: {
      readonly id: string;
      readonly capabilities?: RemoteModelCapabilities;
    }[] = [];
    const seenCursors = new Set<string>();
    let cursor: string | undefined;

    for (let page = 0; page < MAX_MODEL_PAGES; page += 1) {
      const url = cursor
        ? input.providerId === 'google-gemini'
          ? `${baseUrl}?pageToken=${encodeURIComponent(cursor)}`
          : `${baseUrl}?after_id=${encodeURIComponent(cursor)}`
        : baseUrl;

      const json = await this.#executeJsonRequest({
        requestId: input.requestId,
        url,
        method: 'GET',
        headers,
        apiKey,
      });
      if (this.#disposed) {
        throw new HttpAiGatewayError(
          'AI_CANCELED',
          'Requisição de IA cancelada pelo encerramento do aplicativo.',
        );
      }

      const parsedPage = extractRemoteModelsPage(input.providerId, json);
      collectedCandidates.push(...parsedPage.models);
      if (!parsedPage.nextCursor || seenCursors.has(parsedPage.nextCursor)) {
        break;
      }
      seenCursors.add(parsedPage.nextCursor);
      cursor = parsedPage.nextCursor;
    }

    const models = finalizeRemoteModelIds(
      input.providerId,
      collectedCandidates,
    );
    const fetchedAt = this.#now().toISOString();
    const cacheEntry: AiDiscoveredModelsCache = {
      providerId: input.providerId,
      models,
      fetchedAt,
    };

    const existing = this.#readDiscoveredModels();
    existing[input.providerId] = cacheEntry;
    this.#preferences.set(
      AI_DISCOVERED_MODELS_PREF_KEY,
      JSON.stringify(existing),
      fetchedAt,
    );
    return cacheEntry;
  }

  async generateSkillQuestions(
    input: GenerateSkillQuestionsInput,
  ): Promise<AiQuestionnaireResult> {
    const locale = this.#getActiveLocale();
    const prompt = buildSkillQuestionnairePrompt({
      description: input.description,
      scope: input.scope,
      projectName: input.projectName,
      locale,
    });
    const result = await this.#invokePrompt({
      requestId: input.requestId,
      systemInstruction: prompt.systemInstruction,
      userInput: prompt.userInput,
      expectedConfig: input.expectedConfig,
    });
    const questions = parseAdaptiveQuestionnaireOutput(result.text, locale);
    return {
      requestId: input.requestId,
      questions,
      providerId: result.providerId,
      model: result.model,
    };
  }

  async generateSkillMarkdown(
    input: GenerateSkillMarkdownInput,
  ): Promise<AiGeneratedSkillDraft> {
    const locale = this.#getActiveLocale();
    const prompt = buildSkillGenerationPrompt({
      description: input.description,
      scope: input.scope,
      answers: input.answers,
      projectName: input.projectName,
      locale,
    });
    const result = await this.#invokePrompt({
      requestId: input.requestId,
      systemInstruction: prompt.systemInstruction,
      userInput: prompt.userInput,
      expectedConfig: input.expectedConfig,
    });
    const parsed = parseGeneratedSkillOutput(result.text, locale);
    return {
      requestId: input.requestId,
      ...parsed,
      providerId: result.providerId,
      model: result.model,
    };
  }

  async editMarkdown(
    input: EditMarkdownWithAiInput,
  ): Promise<AiMarkdownEditResult> {
    const locale = this.#getActiveLocale();
    const prompt = buildMarkdownEditPrompt({
      targetKind: input.targetKind,
      documentPath: input.documentPath,
      currentMarkdown: input.currentMarkdown,
      instruction: input.instruction,
      projectName: input.projectName,
      locale,
    });
    const result = await this.#invokePrompt({
      requestId: input.requestId,
      systemInstruction: prompt.systemInstruction,
      userInput: prompt.userInput,
      expectedConfig: input.expectedConfig,
    });
    const parsed = parseMarkdownEditOutput(result.text, locale);
    return {
      requestId: input.requestId,
      ...parsed,
      providerId: result.providerId,
      model: result.model,
    };
  }

  cancelRequest(requestId: string): boolean {
    const controller = this.#activeControllers.get(requestId);
    if (!controller) {
      return false;
    }
    this.#canceledRequestIds.add(requestId);
    controller.abort();
    return true;
  }

  cancelAll(): void {
    this.#disposed = true;
    for (const [requestId, controller] of this.#activeControllers.entries()) {
      this.#canceledRequestIds.add(requestId);
      controller.abort();
    }
  }
}
