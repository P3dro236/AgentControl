import { describe, expect, it, vi } from 'vitest';
import {
  HttpAiGateway,
  HttpAiGatewayError,
} from '../../src/adapters/ai/http-ai-gateway';
import type { CredentialStorePort } from '../../src/core/ports/credential-store-port';
import type { PreferencesRepositoryPort } from '../../src/core/ports/persistence-port';

function createMemoryPrefs(): PreferencesRepositoryPort {
  const store = new Map<string, string>();
  return {
    get: (key) => store.get(key) ?? null,
    set: (key, value) => {
      store.set(key, value);
    },
  };
}

function createMemoryCredentials(
  secrets: Record<string, string>,
): CredentialStorePort {
  const map = new Map(Object.entries(secrets));
  return {
    getStatus: () => ({
      available: true,
      backend: 'dpapi',
      keysCount: map.size,
    }),
    listReferences: () =>
      [...map.keys()].map((key) => ({
        key,
        label: key,
        updatedAt: '2026-01-01T00:00:00.000Z',
      })),
    setSecret: () => {
      throw new Error('not used');
    },
    deleteSecret: () => false,
    readSecretInternal: (key) => map.get(key) ?? null,
  };
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('HttpAiGateway', () => {
  it('calls Google Gemini v1/interactions with store:false and parses model_output steps', async () => {
    const fetchFn = vi.fn().mockResolvedValue(
      jsonResponse({
        steps: [
          { type: 'thought', content: [{ type: 'text', text: 'thinking' }] },
          {
            type: 'model_output',
            content: [
              {
                type: 'text',
                text: JSON.stringify({
                  questions: [
                    { id: 'q1', prompt: 'Qual runtime?' },
                    { id: 'q2', prompt: 'Qual escopo?' },
                    { id: 'q3', prompt: 'Qual validação?' },
                  ],
                }),
              },
            ],
          },
        ],
      }),
    );

    const gateway = new HttpAiGateway({
      preferences: createMemoryPrefs(),
      credentialStore: createMemoryCredentials({
        'gemini-key': 'secret-gem-1',
      }),
      fetchFn,
    });
    gateway.setConfig({
      providerId: 'google-gemini',
      model: 'gemini-4-hydrogen',
      credentialKey: 'gemini-key',
    });

    const result = await gateway.generateSkillQuestions({
      requestId: 'req-gem-1',
      description: 'Criar skill de revisão SQL.',
      scope: 'global',
    });

    expect(result.questions).toHaveLength(3);
    expect(fetchFn).toHaveBeenCalledTimes(1);
    const [url, init] = fetchFn.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(
      'https://generativelanguage.googleapis.com/v1/interactions',
    );
    expect(init.redirect).toBe('error');
    expect((init.headers as Record<string, string>)['x-goog-api-key']).toBe(
      'secret-gem-1',
    );
    const parsedBody = JSON.parse(String(init.body)) as Record<string, unknown>;
    expect(parsedBody.store).toBe(false);
    expect(parsedBody.model).toBe('gemini-4-hydrogen');
  });

  it('calls OpenAI and Anthropic endpoints and parses their outputs', async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  title: 'API Lint',
                  slug: 'api-lint',
                  category: 'Backend',
                  summary: 'Valida contratos REST.',
                  markdown: '# API Lint\n',
                }),
              },
            },
          ],
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          content: [
            {
              type: 'text',
              text: JSON.stringify({
                summary: 'Atualizou seção.',
                updatedMarkdown: '# Atualizado\n',
              }),
            },
          ],
        }),
      );

    const gateway = new HttpAiGateway({
      preferences: createMemoryPrefs(),
      credentialStore: createMemoryCredentials({
        'openai-key': 'sk-test-openai',
        'anthropic-key': 'sk-ant-test',
      }),
      fetchFn,
    });

    gateway.setConfig({
      providerId: 'openai',
      model: 'gpt-5.2',
      credentialKey: 'openai-key',
    });
    const draft = await gateway.generateSkillMarkdown({
      requestId: 'req-oai-1',
      description: 'Lint de API',
      scope: 'global',
      answers: [{ questionId: 'q1', prompt: 'Formato?', answer: 'OpenAPI' }],
    });
    expect(draft.slug).toBe('api-lint');
    expect(fetchFn.mock.calls[0]?.[0]).toBe(
      'https://api.openai.com/v1/chat/completions',
    );

    gateway.setConfig({
      providerId: 'anthropic',
      model: 'claude-sonnet-4-5',
      credentialKey: 'anthropic-key',
    });
    const edit = await gateway.editMarkdown({
      requestId: 'req-ant-1',
      targetKind: 'memory',
      documentPath: 'CURRENT_STATE.md',
      currentMarkdown: '# Antigo\n',
      instruction: 'Atualize o título.',
    });
    expect(edit.updatedMarkdown).toBe('# Atualizado\n');
    expect(fetchFn.mock.calls[1]?.[0]).toBe(
      'https://api.anthropic.com/v1/messages',
    );
  });

  it('lists remote models, caches them, and filters legacy and non-text Gemini models', async () => {
    const prefs = createMemoryPrefs();
    const fetchFn = vi.fn().mockResolvedValue(
      jsonResponse({
        models: [
          { name: 'models/gemini-1.5-pro' },
          { name: 'models/gemini-2.5-flash' },
          { name: 'models/gemini-4-argon' },
          { name: 'models/lyria-realtime-exp' },
          {
            name: 'models/imagen-4.0-generate-001',
            supportedGenerationMethods: ['predict'],
          },
          {
            name: 'models/veo-3.0-generate-001',
            supportedGenerationMethods: ['predictLongRunning'],
          },
          {
            name: 'models/gemini-4-tts',
            supportedGenerationMethods: ['generateContent'],
          },
          {
            name: 'models/gemini-embedding-001',
            supportedGenerationMethods: ['embedContent'],
          },
          {
            name: 'models/gemini-4-image',
            supportedGenerationMethods: ['generateContent'],
          },
          { name: 'models/gemini-omni-1.2-flash' },
          { name: 'models/gemini-decision-1', outputTokenLimit: 0 },
          { name: 'models/deep-research-preview-04-2026' },
          { name: 'models/antigravity-preview-09-2026' },
          {
            name: 'models/zero-output-model',
            supportedGenerationMethods: ['generateContent'],
            outputTokenLimit: 0,
          },
          { name: 'models/genie-4' },
          {
            name: 'models/custom-non-text',
            supportedGenerationMethods: ['bidiGenerateMusic'],
          },
          {
            name: 'models/gemini-4-hydrogen',
            supportedGenerationMethods: ['generateContent', 'countTokens'],
          },
          {
            name: 'models/gemini-4-neon',
            supportedGenerationMethods: ['createInteraction'],
          },
        ],
      }),
    );

    const gateway = new HttpAiGateway({
      preferences: prefs,
      credentialStore: createMemoryCredentials({
        'gemini-key': 'gem-secret',
        'openai-key': 'oai-secret',
        'anthropic-key': 'ant-secret',
      }),
      fetchFn,
    });

    const cached = await gateway.listRemoteModels({
      requestId: 'req-models-1',
      providerId: 'google-gemini',
      credentialKey: 'gemini-key',
    });
    expect(cached.models).toEqual(['gemini-4-hydrogen', 'gemini-4-neon']);
    expect(
      gateway.getConfigSnapshot().discoveredModels['google-gemini']?.models,
    ).toEqual(['gemini-4-hydrogen', 'gemini-4-neon']);

    // Também filtra modelos não textuais retornados pela API da OpenAI.
    fetchFn.mockResolvedValueOnce(
      jsonResponse({
        data: [
          { id: 'dall-e-3' },
          { id: 'whisper-1' },
          { id: 'tts-1' },
          { id: 'text-embedding-3-small' },
          { id: 'gpt-4o-realtime-preview' },
          { id: 'omni-moderation-latest' },
          { id: 'sora-2' },
          { id: 'gpt-3.5-turbo-instruct' },
          { id: 'gpt-5.2' },
          { id: 'gpt-4o-mini' },
        ],
      }),
    );
    const openAiCached = await gateway.listRemoteModels({
      requestId: 'req-models-oai-1',
      providerId: 'openai',
      credentialKey: 'openai-key',
    });
    expect(openAiCached.models).toEqual(['gpt-4o-mini', 'gpt-5.2']);

    // Também filtra modelos não textuais retornados pela API da Anthropic.
    fetchFn.mockResolvedValueOnce(
      jsonResponse({
        data: [
          { id: 'claude-embed-v1' },
          { id: 'claude-sonnet-4-5' },
          { id: 'claude-haiku-4-5' },
        ],
      }),
    );
    const anthropicCached = await gateway.listRemoteModels({
      requestId: 'req-models-ant-1',
      providerId: 'anthropic',
      credentialKey: 'anthropic-key',
    });
    expect(anthropicCached.models).toEqual([
      'claude-haiku-4-5',
      'claude-sonnet-4-5',
    ]);
  });

  it('sanitizes pre-populated cached non-text Gemini models and rejects saving them', () => {
    const prefs = createMemoryPrefs();
    const now = '2026-12-19T00:00:00.000Z';
    prefs.set(
      'ai.config',
      JSON.stringify({
        providerId: 'google-gemini',
        model: 'lyria-realtime-exp',
        credentialKey: null,
        updatedAt: now,
      }),
      now,
    );
    prefs.set(
      'ai.discovered_models',
      JSON.stringify({
        'google-gemini': {
          providerId: 'google-gemini',
          models: [
            'lyria-realtime-exp',
            'imagen-4.0-generate-001',
            'gemini-embedding-001',
            'gemini-4-live',
            'models/gemini-4-hydrogen',
            '  gemini-4-hydrogen  ',
          ],
          fetchedAt: now,
        },
        openai: {
          providerId: 'openai',
          models: ['dall-e-3', 'whisper-1', '  gpt-5.2  ', 'gpt-5.2'],
          fetchedAt: now,
        },
        anthropic: {
          providerId: 'anthropic',
          models: ['claude-embed-v1', 'claude-sonnet-4-5'],
          fetchedAt: now,
        },
      }),
      now,
    );

    const gateway = new HttpAiGateway({
      preferences: prefs,
      credentialStore: createMemoryCredentials({}),
    });

    const snapshot = gateway.getConfigSnapshot();
    expect(snapshot.config.model).toBe('gemini-4-hydrogen');
    expect(snapshot.discoveredModels['google-gemini']?.models).toEqual([
      'gemini-4-hydrogen',
    ]);
    expect(snapshot.discoveredModels.openai?.models).toEqual(['gpt-5.2']);
    expect(snapshot.discoveredModels.anthropic?.models).toEqual([
      'claude-sonnet-4-5',
    ]);
    expect(() =>
      gateway.setConfig({
        providerId: 'google-gemini',
        model: 'lyria-realtime-exp',
        credentialKey: null,
      }),
    ).toThrow(expect.objectContaining({ code: 'INVALID_MODEL_ID' }));
  });

  it('fails with AI_CREDENTIAL_MISSING when credential is absent', async () => {
    const gateway = new HttpAiGateway({
      preferences: createMemoryPrefs(),
      credentialStore: createMemoryCredentials({}),
    });
    await expect(
      gateway.generateSkillQuestions({
        requestId: 'req-no-cred',
        description: 'Teste',
        scope: 'global',
      }),
    ).rejects.toMatchObject({ code: 'AI_CREDENTIAL_MISSING' });
  });

  it('redacts apiKey from HTTP error messages', async () => {
    const secret = 'super-secret-api-key-999';
    const fetchFn = vi
      .fn()
      .mockResolvedValue(
        new Response(`Invalid key: ${secret}`, { status: 401 }),
      );
    const gateway = new HttpAiGateway({
      preferences: createMemoryPrefs(),
      credentialStore: createMemoryCredentials({ 'gemini-key': secret }),
      fetchFn,
    });
    gateway.setConfig({
      providerId: 'google-gemini',
      model: 'gemini-4-hydrogen',
      credentialKey: 'gemini-key',
    });

    await expect(
      gateway.generateSkillQuestions({
        requestId: 'req-err-1',
        description: 'Teste',
        scope: 'global',
      }),
    ).rejects.toSatisfy((err: unknown) => {
      expect(err).toBeInstanceOf(HttpAiGatewayError);
      const msg = (err as Error).message;
      expect(msg).not.toContain(secret);
      expect(msg).toContain('[REDACTED]');
      return true;
    });
  });

  it('rejects responses larger than 1 MB', async () => {
    const oversized = new Uint8Array(1024 * 1024 + 16).fill(65);
    const fetchFn = vi
      .fn()
      .mockResolvedValue(new Response(oversized, { status: 200 }));
    const gateway = new HttpAiGateway({
      preferences: createMemoryPrefs(),
      credentialStore: createMemoryCredentials({ 'gemini-key': 'gem-secret' }),
      fetchFn,
    });
    gateway.setConfig({
      providerId: 'google-gemini',
      model: 'gemini-4-hydrogen',
      credentialKey: 'gemini-key',
    });

    await expect(
      gateway.generateSkillQuestions({
        requestId: 'req-big-1',
        description: 'Teste',
        scope: 'global',
      }),
    ).rejects.toMatchObject({ code: 'AI_RESPONSE_TOO_LARGE' });
  });

  it('cancels an in-flight request with AI_CANCELED', async () => {
    const fetchFn = vi.fn(
      (_url: string, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            reject(Object.assign(new Error('Aborted'), { name: 'AbortError' }));
          });
        }),
    );
    const gateway = new HttpAiGateway({
      preferences: createMemoryPrefs(),
      credentialStore: createMemoryCredentials({ 'gemini-key': 'gem-secret' }),
      fetchFn,
    });
    gateway.setConfig({
      providerId: 'google-gemini',
      model: 'gemini-4-hydrogen',
      credentialKey: 'gemini-key',
    });

    const promise = gateway.generateSkillQuestions({
      requestId: 'req-cancel-1',
      description: 'Teste',
      scope: 'global',
    });
    expect(gateway.cancelRequest('req-cancel-1')).toBe(true);
    await expect(promise).rejects.toMatchObject({ code: 'AI_CANCELED' });
    expect(gateway.cancelRequest('req-cancel-1')).toBe(false);
  });

  it('rejects prompt when expectedConfig diverges from stored config (TOCTOU)', async () => {
    const gateway = new HttpAiGateway({
      preferences: createMemoryPrefs(),
      credentialStore: createMemoryCredentials({
        'gemini-key': 'gem-secret',
        'openai-key': 'oai-secret',
      }),
    });
    gateway.setConfig({
      providerId: 'openai',
      model: 'gpt-5.2',
      credentialKey: 'openai-key',
    });

    await expect(
      gateway.generateSkillQuestions({
        requestId: 'req-toctou',
        description: 'Teste',
        scope: 'global',
        expectedConfig: {
          providerId: 'google-gemini',
          model: 'gemini-4-hydrogen',
          credentialKey: 'gemini-key',
        },
      }),
    ).rejects.toMatchObject({ code: 'AI_CONFIG_CHANGED' });
  });

  it('rejeita credentialKey inexistente em setConfig, aplica trim no segredo e bloqueia controles HTTP', async () => {
    const fetchFn = vi.fn().mockResolvedValue(
      jsonResponse({
        models: [{ name: 'models/gemini-4-hydrogen' }],
      }),
    );
    const gateway = new HttpAiGateway({
      preferences: createMemoryPrefs(),
      credentialStore: createMemoryCredentials({
        'trimmed-key': '  sk-trim-ok  ',
        'bad-crlf': 'sk-bad\r\nInjected: 1',
      }),
      fetchFn,
    });

    expect(() =>
      gateway.setConfig({
        providerId: 'google-gemini',
        model: 'gemini-4-hydrogen',
        credentialKey: 'does-not-exist',
      }),
    ).toThrow(HttpAiGatewayError);

    gateway.setConfig({
      providerId: 'google-gemini',
      model: 'gemini-4-hydrogen',
      credentialKey: 'trimmed-key',
    });
    await gateway.listRemoteModels({
      requestId: 'req-trim-1',
      providerId: 'google-gemini',
      credentialKey: 'trimmed-key',
    });
    const [, init] = fetchFn.mock.calls[0] as [string, RequestInit];
    expect((init.headers as Record<string, string>)['x-goog-api-key']).toBe(
      'sk-trim-ok',
    );

    await expect(
      gateway.listRemoteModels({
        requestId: 'req-bad-crlf',
        providerId: 'google-gemini',
        credentialKey: 'bad-crlf',
      }),
    ).rejects.toMatchObject({ code: 'AI_INVALID_CREDENTIAL' });
  });

  it('aborta leitura de stream em cancelAll e nao grava cache apos shutdown', async () => {
    const prefs = createMemoryPrefs();
    const setSpy = vi.spyOn(prefs, 'set');
    const fetchFn = vi.fn().mockImplementation(async () => {
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new TextEncoder().encode('{"models":['));
        },
      });
      return new Response(body, {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });

    const gateway = new HttpAiGateway({
      preferences: prefs,
      credentialStore: createMemoryCredentials({
        'gemini-key': 'sk-gem',
      }),
      fetchFn,
    });
    gateway.setConfig({
      providerId: 'google-gemini',
      model: 'gemini-4-hydrogen',
      credentialKey: 'gemini-key',
    });
    setSpy.mockClear();

    const pending = gateway.listRemoteModels({
      requestId: 'req-stream-cancel',
      providerId: 'google-gemini',
      credentialKey: 'gemini-key',
    });
    await Promise.resolve();
    await Promise.resolve();
    gateway.cancelAll();

    await expect(pending).rejects.toMatchObject({ code: 'AI_CANCELED' });
    expect(setSpy).not.toHaveBeenCalled();
  });

  it('M-29: pagina nextPageToken no Gemini e rejeita payload invalido sem sobrescrever cache', async () => {
    const prefs = createMemoryPrefs();
    const fetchFn = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse({
          models: [{ name: 'models/gemini-4-hydrogen' }],
          nextPageToken: 'tok-2',
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          models: [{ name: 'models/gemini-4-neon' }],
        }),
      )
      .mockResolvedValueOnce(jsonResponse({ unexpected: true }));

    const gateway = new HttpAiGateway({
      preferences: prefs,
      credentialStore: createMemoryCredentials({ 'gemini-key': 'sk-gem' }),
      fetchFn,
    });
    gateway.setConfig({
      providerId: 'google-gemini',
      model: 'gemini-4-hydrogen',
      credentialKey: 'gemini-key',
    });

    const listed = await gateway.listRemoteModels({
      requestId: 'req-page-1',
      providerId: 'google-gemini',
      credentialKey: 'gemini-key',
    });
    expect(listed.models).toEqual(['gemini-4-hydrogen', 'gemini-4-neon']);
    expect(String(fetchFn.mock.calls[1]?.[0])).toContain('pageToken=tok-2');

    await expect(
      gateway.listRemoteModels({
        requestId: 'req-bad-shape',
        providerId: 'google-gemini',
        credentialKey: 'gemini-key',
      }),
    ).rejects.toMatchObject({ code: 'AI_INVALID_RESPONSE' });

    expect(
      gateway.getConfigSnapshot().discoveredModels['google-gemini']?.models,
    ).toEqual(['gemini-4-hydrogen', 'gemini-4-neon']);

    // Paginacao Anthropic via has_more + last_id -> after_id.
    const anthFetch = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse({
          data: [{ id: 'claude-sonnet-4-5' }],
          has_more: true,
          last_id: 'claude-sonnet-4-5',
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          data: [{ id: 'claude-opus-4-5' }],
          has_more: false,
        }),
      );
    const anthGateway = new HttpAiGateway({
      preferences: createMemoryPrefs(),
      credentialStore: createMemoryCredentials({ 'anth-key': 'sk-ant' }),
      fetchFn: anthFetch,
    });
    const anthListed = await anthGateway.listRemoteModels({
      requestId: 'req-anth-page',
      providerId: 'anthropic',
      credentialKey: 'anth-key',
    });
    expect(anthListed.models).toEqual(['claude-opus-4-5', 'claude-sonnet-4-5']);
    expect(String(anthFetch.mock.calls[1]?.[0])).toContain(
      'after_id=claude-sonnet-4-5',
    );
  });
});
