import { describe, expect, it } from 'vitest';
import {
  AiOutputValidationError,
  BUILTIN_AI_PROVIDERS,
  buildMarkdownEditPrompt,
  buildSkillGenerationPrompt,
  buildSkillQuestionnairePrompt,
  DEFAULT_GEMINI_MODEL,
  isNonTextModel,
  normalizeOrRejectModelId,
  parseAdaptiveQuestionnaireOutput,
  parseGeneratedSkillOutput,
  parseMarkdownEditOutput,
} from '../../src/core/domain/ai';

describe('ai domain', () => {
  it('exposes curated providers with fixed HTTPS hosts and no legacy Gemini default', () => {
    const ids = BUILTIN_AI_PROVIDERS.map((p) => p.id);
    expect(ids).toEqual(['google-gemini', 'openai', 'anthropic']);
    const gemini = BUILTIN_AI_PROVIDERS.find((p) => p.id === 'google-gemini');
    expect(gemini?.host).toBe('generativelanguage.googleapis.com');
    expect(gemini?.endpointPath).toBe('/v1/interactions');
    expect(gemini?.defaultModel).toBe(DEFAULT_GEMINI_MODEL);
  });

  it('validates model IDs and flags legacy Gemini models', () => {
    expect(
      normalizeOrRejectModelId('google-gemini', '  gemini-4-hydrogen  '),
    ).toEqual({ ok: true, model: 'gemini-4-hydrogen' });
    expect(normalizeOrRejectModelId('openai', '../secret')).toMatchObject({
      ok: false,
      code: 'INVALID_MODEL_ID',
    });
    expect(normalizeOrRejectModelId('openai', '-flag')).toMatchObject({
      ok: false,
      code: 'INVALID_MODEL_ID',
    });
    expect(normalizeOrRejectModelId('anthropic', '/v1/foo')).toMatchObject({
      ok: false,
      code: 'INVALID_MODEL_ID',
    });
    expect(
      normalizeOrRejectModelId('google-gemini', 'gemini-2.5-flash'),
    ).toMatchObject({
      ok: false,
      code: 'DEPRECATED_MODEL',
      suggestedReplacement: DEFAULT_GEMINI_MODEL,
    });
    expect(
      normalizeOrRejectModelId('google-gemini', 'gemini-4-argon'),
    ).toMatchObject({
      ok: false,
      code: 'DEPRECATED_MODEL',
      suggestedReplacement: DEFAULT_GEMINI_MODEL,
    });
    expect(
      normalizeOrRejectModelId('google-gemini', 'models/gemini-2.5-flash'),
    ).toMatchObject({
      ok: false,
      code: 'DEPRECATED_MODEL',
      suggestedReplacement: DEFAULT_GEMINI_MODEL,
    });
    expect(
      normalizeOrRejectModelId('google-gemini', 'models/gemini-4-hydrogen'),
    ).toEqual({ ok: true, model: 'gemini-4-hydrogen' });
    expect(normalizeOrRejectModelId('google-gemini', 'models/')).toMatchObject({
      ok: false,
      code: 'INVALID_MODEL_ID',
    });
    expect(
      normalizeOrRejectModelId('google-gemini', 'models/models/'),
    ).toMatchObject({
      ok: false,
      code: 'INVALID_MODEL_ID',
    });
    expect(
      normalizeOrRejectModelId(
        'google-gemini',
        'models/models/gemini-4-hydrogen',
      ),
    ).toEqual({ ok: true, model: 'gemini-4-hydrogen' });
    expect(
      normalizeOrRejectModelId(
        'google-gemini',
        'models/models/gemini-2.5-flash',
      ),
    ).toMatchObject({
      ok: false,
      code: 'DEPRECATED_MODEL',
      suggestedReplacement: DEFAULT_GEMINI_MODEL,
    });

    for (const nonText of [
      'lyria-realtime-exp',
      'lyria-3.5',
      'models/imagen-4.0-generate-001',
      'veo-3.0-generate-001',
      'gemini-embedding-001',
      'gemini-embedding-2',
      'gemini-4-tts',
      'gemini-3.8-flash-tts',
      'gemini-3.5-transcribe',
      'gemini-3.8-live',
      'gemini-nano-banana-2.1',
      'gemini-3.1-flash-image',
      'gemini-omni-1.2-flash',
      'gemini-decision-1',
      'gemini-robotics-er-2-preview',
      'deep-research-preview-04-2026',
      'antigravity-preview-09-2026',
      'genie-4',
      'gemini-4-live',
      'aqa',
      'aqa-v1',
      'gemini-computer-use',
      'computer_use_preview',
      'deep_research_v1',
      'nano_banana_2',
      'text-bison-001',
      'paligemma-3b',
    ]) {
      expect(normalizeOrRejectModelId('google-gemini', nonText)).toMatchObject({
        ok: false,
        code: 'INVALID_MODEL_ID',
      });
    }

    expect(
      normalizeOrRejectModelId('google-gemini', 'gemini-1.0-pro'),
    ).toMatchObject({
      ok: false,
      code: 'DEPRECATED_MODEL',
      suggestedReplacement: DEFAULT_GEMINI_MODEL,
    });
    expect(
      normalizeOrRejectModelId('google-gemini', 'gemini-pro-vision'),
    ).toMatchObject({
      ok: false,
      code: 'DEPRECATED_MODEL',
      suggestedReplacement: DEFAULT_GEMINI_MODEL,
    });

    // Filtro unificado de modelos não textuais também atua em OpenAI e Anthropic.
    for (const nonTextOpenAi of [
      'dall-e-3',
      'dall_e_3',
      'gpt-image-1',
      'whisper-1',
      'tts-1-hd',
      'gpt-4o-mini-tts',
      'gpt-4o-transcribe',
      'text-embedding-3-large',
      'omni-moderation-latest',
      'gpt-4o-realtime-preview',
      'gpt-4o-audio-preview',
      'sora-2',
      'babbage-002',
      'gpt-3.5-turbo-instruct',
      'o3-deep-research',
      'computer-use-preview',
    ]) {
      expect(normalizeOrRejectModelId('openai', nonTextOpenAi)).toMatchObject({
        ok: false,
        code: 'INVALID_MODEL_ID',
      });
    }

    // Anti-falso-positivo: substrings de tokens/frases proibidos dentro de palavras maiores devem ser aceitas.
    expect(normalizeOrRejectModelId('google-gemini', 'gemini-4-olive')).toEqual(
      { ok: true, model: 'gemini-4-olive' },
    );
    expect(
      normalizeOrRejectModelId('google-gemini', 'gemini-4-omnibus'),
    ).toEqual({ ok: true, model: 'gemini-4-omnibus' });
    expect(normalizeOrRejectModelId('google-gemini', 'gemini-4-aqara')).toEqual(
      { ok: true, model: 'gemini-4-aqara' },
    );
    expect(
      normalizeOrRejectModelId('google-gemini', 'gemini-4-argonaut'),
    ).toEqual({ ok: true, model: 'gemini-4-argonaut' });
    expect(normalizeOrRejectModelId('anthropic', 'claude-4-adaptive')).toEqual({
      ok: true,
      model: 'claude-4-adaptive',
    });
    expect(normalizeOrRejectModelId('openai', 'gpt-5-randall-exp')).toEqual({
      ok: true,
      model: 'gpt-5-randall-exp',
    });

    // Validação direta de capacidades (outputTokenLimit e supportedGenerationMethods).
    expect(
      isNonTextModel('google-gemini', 'gemini-4-hydrogen', {
        outputTokenLimit: 0,
      }),
    ).toBe(true);
    expect(
      isNonTextModel('google-gemini', 'gemini-4-hydrogen', {
        outputTokenLimit: -1,
      }),
    ).toBe(true);
    expect(
      isNonTextModel('google-gemini', 'gemini-4-hydrogen', {
        outputTokenLimit: Number.NaN,
      }),
    ).toBe(false);
    expect(
      isNonTextModel('google-gemini', 'gemini-4-hydrogen', {
        outputTokenLimit: 8192,
        supportedGenerationMethods: ['embedContent'],
      }),
    ).toBe(true);
    expect(
      isNonTextModel('google-gemini', 'gemini-4-hydrogen', {
        outputTokenLimit: 8192,
        supportedGenerationMethods: ['createInteraction'],
      }),
    ).toBe(false);
    expect(
      isNonTextModel('google-gemini', 'gemini-4-hydrogen', {
        supportedGenerationMethods: [],
      }),
    ).toBe(false);

    // Invariante: todo defaultModel e curatedModels dos provedores embutidos deve ser aceito.
    for (const provider of BUILTIN_AI_PROVIDERS) {
      expect(
        normalizeOrRejectModelId(provider.id, provider.defaultModel).ok,
      ).toBe(true);
      for (const curated of provider.curatedModels) {
        expect(normalizeOrRejectModelId(provider.id, curated).ok).toBe(true);
      }
    }

    expect(normalizeOrRejectModelId('openai', 'gpt-4o')).toEqual({
      ok: true,
      model: 'gpt-4o',
    });
    expect(normalizeOrRejectModelId('openai', 'gpt-5.2')).toEqual({
      ok: true,
      model: 'gpt-5.2',
    });
    expect(normalizeOrRejectModelId('anthropic', 'claude-sonnet-4-5')).toEqual({
      ok: true,
      model: 'claude-sonnet-4-5',
    });
    expect(
      normalizeOrRejectModelId('anthropic', 'claude-embed-v1'),
    ).toMatchObject({
      ok: false,
      code: 'INVALID_MODEL_ID',
    });

    expect(
      normalizeOrRejectModelId('google-gemini', 'gemini-4-aquarium'),
    ).toEqual({ ok: true, model: 'gemini-4-aquarium' });
    expect(normalizeOrRejectModelId('google-gemini', 'gemma-4-31b-it')).toEqual(
      { ok: true, model: 'gemma-4-31b-it' },
    );
  });

  it('builds deterministic questionnaire, generation, and edit prompt packages', () => {
    const q1 = buildSkillQuestionnairePrompt({
      description: 'Criar checklist de migrações SQL seguras.',
      scope: 'project',
      projectName: 'AgentControl',
    });
    const q2 = buildSkillQuestionnairePrompt({
      description: 'Criar checklist de migrações SQL seguras.',
      scope: 'project',
      projectName: 'AgentControl',
    });
    expect(q1).toEqual(q2);
    expect(q1.operation).toBe('generate-skill-questions');
    expect(q1.totalBytes).toBeGreaterThan(0);
    expect(q1.userInput).toContain('AgentControl');

    const gen = buildSkillGenerationPrompt({
      description: 'Checklist SQL',
      scope: 'global',
      answers: [{ questionId: 'q1', prompt: 'Banco?', answer: 'SQLite' }],
    });
    expect(gen.operation).toBe('generate-skill-markdown');
    expect(gen.systemInstruction).toContain('Testing & QA');
    expect(gen.userInput).toContain('SQLite');

    const edit = buildMarkdownEditPrompt({
      targetKind: 'memory',
      documentPath: 'CURRENT_STATE.md',
      currentMarkdown: '# Estado\n\nFase 5.\n',
      instruction: 'Atualize para Fase 6.',
    });
    expect(edit.operation).toBe('edit-markdown');
    expect(edit.systemInstruction).toContain('SEM fazer perguntas');
    expect(edit.userInput).toContain('CURRENT_STATE.md');
  });

  it('parses adaptive questionnaire enforcing 3..10 bounds', () => {
    const two = JSON.stringify({
      questions: [
        { id: 'q1', prompt: 'Pergunta 1?' },
        { id: 'q2', prompt: 'Pergunta 2?' },
      ],
    });
    expect(() => parseAdaptiveQuestionnaireOutput(two)).toThrow(
      AiOutputValidationError,
    );

    const twelve = JSON.stringify({
      questions: Array.from({ length: 12 }, (_, idx) => ({
        id: `q${idx + 1}`,
        prompt: `Pergunta ${idx + 1}?`,
        kind: idx === 0 ? 'choice' : 'text',
        options: idx === 0 ? ['A', 'B'] : undefined,
      })),
    });
    const parsed = parseAdaptiveQuestionnaireOutput(
      `\`\`\`json\n${twelve}\n\`\`\``,
    );
    expect(parsed).toHaveLength(10);
    expect(parsed[0]).toMatchObject({
      id: 'q1',
      kind: 'choice',
      options: ['A', 'B'],
    });
  });

  it('parses generated skill output and supports custom categories', () => {
    const raw = JSON.stringify({
      title: 'SQLite Migrations',
      slug: 'sqlite-migrations',
      category: 'Backend',
      summary: 'Guia seguro de migrações.',
      markdown: '# SQLite Migrations\n\nPassos.',
    });
    const parsed = parseGeneratedSkillOutput(raw);
    expect(parsed.categoryLabel).toBe('Backend');
    expect(parsed.categoryFolder).toBe('backend');
    expect(parsed.isCustomCategory).toBe(false);
    expect(parsed.markdown.endsWith('\n')).toBe(true);

    const custom = parseGeneratedSkillOutput(
      JSON.stringify({
        title: 'Game Physics',
        category: 'Physics Engine',
        markdown: '# Game Physics',
      }),
    );
    expect(custom.categoryFolder).toBe('physics-engine');
    expect(custom.isCustomCategory).toBe(true);
    expect(custom.slug).toBe('game-physics');
  });

  it('parses markdown edit output and rejects empty content', () => {
    expect(() =>
      parseMarkdownEditOutput(JSON.stringify({ updatedMarkdown: '   ' })),
    ).toThrow(AiOutputValidationError);

    const parsed = parseMarkdownEditOutput(
      JSON.stringify({
        summary: 'Atualizou fase',
        updatedMarkdown: '# Estado\n\nFase 6.',
      }),
    );
    expect(parsed).toEqual({
      summary: 'Atualizou fase',
      updatedMarkdown: '# Estado\n\nFase 6.\n',
    });
  });

  it('M-11: extrai bloco JSON cercado mesmo com prosa contendo {chaves} ao redor', () => {
    const wrapped = [
      'Segue o resultado para o campo {updatedMarkdown}:',
      '```json',
      '{"summary":"OK","updatedMarkdown":"# Novo"}',
      '```',
      'Qualquer dúvida sobre {summary}, avise.',
    ].join('\n');
    const parsed = parseMarkdownEditOutput(wrapped);
    expect(parsed).toEqual({
      summary: 'OK',
      updatedMarkdown: '# Novo\n',
    });

    // JSON puro valido contendo snippet cercado dentro de string deve vencer o regex de fence.
    const nestedFence = JSON.stringify({
      summary: 'Com exemplo',
      updatedMarkdown: 'Exemplo:\n```json\n{}\n```\n',
    });
    expect(parseMarkdownEditOutput(nestedFence)).toEqual({
      summary: 'Com exemplo',
      updatedMarkdown: 'Exemplo:\n```json\n{}\n```\n',
    });
  });
});
