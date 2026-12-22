import { describe, expect, it } from 'vitest';
import {
  createTranscriptCorrelationState,
  parseAntigravityTranscriptRecord,
} from '../../src/adapters/harness/antigravity/transcript-parser';
import {
  cleanAgentMessageText,
  cleanOptionalMessageText,
  isHarnessMarkupTitle,
} from '../../src/core/domain/message-text';
import { projectSessionGraph } from '../../src/core/domain/session-graph';
import { CANONICAL_EVENT_TYPES } from '../../src/core/events';

describe('cleanAgentMessageText', () => {
  it('remove tags de wrapper <USER_REQUEST> e blocos de metadados mantendo apenas a mensagem limpa', () => {
    const raw = [
      '<USER_REQUEST>',
      'Alterações',
      'As barras devem ser redimensionadas.',
      '</USER_REQUEST>',
      '<ADDITIONAL_METADATA>',
      'The current local time is: 2026-12-19T00:14:59-03:00.',
      '</ADDITIONAL_METADATA>',
      '<USER_SETTINGS_CHANGE>',
      'The user changed setting Model Selection.',
      '</USER_SETTINGS_CHANGE>',
    ].join('\n');

    expect(cleanAgentMessageText(raw)).toBe(
      'Alterações\nAs barras devem ser redimensionadas.',
    );
  });

  it('remove blocos truncados sem tag de fechamento e cabeçalhos internos de sistema', () => {
    const truncated =
      '<USER_REQUEST>\nCorrigir bug no grafo\n</USER_REQUEST>\n<ADDITIONAL_METADATA>\nThe current local ti…';
    expect(cleanAgentMessageText(truncated)).toBe('Corrigir bug no grafo');

    const systemWrapped =
      'The following is a <SYSTEM_MESSAGE> not actually sent by the user. It is provided by the system.\n<SYSTEM_MESSAGE>\n[Message] timestamp=2026-12-19T00:00:00Z sender=abc priority=HIGH content=Revisão concluída.\n</SYSTEM_MESSAGE>';
    expect(cleanAgentMessageText(systemWrapped)).toBe('Revisão concluída.');
  });

  it('preserva código JSX, genéricos TypeScript e operadores com < e >', () => {
    const codeMsg =
      'Atualizei <App /> e Array<string> onde count < 10 && count > 0.';
    expect(cleanAgentMessageText(codeMsg)).toBe(codeMsg);
    expect(cleanOptionalMessageText('   ')).toBeUndefined();
    expect(
      cleanOptionalMessageText(
        '<ADDITIONAL_METADATA>somente metadados</ADDITIONAL_METADATA>',
      ),
    ).toBeUndefined();
  });

  it('limpa <USER_REQUEST> já na ingestão de transcript e na projeção de eventos legados', () => {
    const parsed = parseAntigravityTranscriptRecord(
      {
        step_index: 0,
        source: 'USER_EXPLICIT',
        type: 'USER_INPUT',
        created_at: '2026-12-19T00:10:00.000Z',
        content:
          '<USER_REQUEST>\nSimplificar layout\n</USER_REQUEST>\n<ADDITIONAL_METADATA>\nlocal time\n</ADDITIONAL_METADATA>',
      },
      {
        projectId: 'proj-1',
        conversationId: 'conv-1',
        sourcePath: 'transcript.jsonl',
        detailProfile: 'detailed',
        receivedAt: '2026-12-19T00:10:01.000Z',
        state: createTranscriptCorrelationState(),
      },
    );

    const msgEvent = parsed.find(
      (e) => e.type === CANONICAL_EVENT_TYPES.AGENT_MESSAGE_RECEIVED,
    );
    expect(msgEvent?.data.summary).toBe('Simplificar layout');

    // Simula evento legado já salvo no SQLite com tags brutas.
    const graph = projectSessionGraph({
      projectId: 'proj-1',
      session: {
        id: 'conv-1',
        projectId: 'proj-1',
        harness: 'antigravity',
        status: 'completed',
        observedLate: false,
        firstEventAt: '2026-12-19T00:10:00.000Z',
        lastEventAt: '2026-12-19T00:10:05.000Z',
        eventCount: 1,
        createdAt: '2026-12-19T00:10:00.000Z',
        updatedAt: '2026-12-19T00:10:05.000Z',
      },
      sessionEvents: [
        {
          rowSeq: 1,
          dedupKey: 'k1',
          event: {
            id: 'ev-legacy-1',
            schemaVersion: 1,
            source: { harness: 'antigravity', adapterVersion: '0.2.0' },
            projectId: 'proj-1',
            sessionId: 'conv-1',
            occurredAt: '2026-12-19T00:10:00.000Z',
            receivedAt: '2026-12-19T00:10:01.000Z',
            actor: { kind: 'user' },
            type: CANONICAL_EVENT_TYPES.AGENT_MESSAGE_RECEIVED,
            data: {
              direction: 'inbound',
              fromAgentId: 'user',
              toAgentId: 'conv-1',
              visibility: 'full',
              content:
                '<USER_REQUEST>\nMensagem antiga limpa\n</USER_REQUEST>\n<CONTEXT_SUMMARY>\nDump grande\n</CONTEXT_SUMMARY>',
            },
            fidelity: 'native',
          },
        },
      ],
    });

    expect(graph.messages[0]?.content).toBe('Mensagem antiga limpa');
    expect(graph.timeline[0]?.summary).toBe('Mensagem antiga limpa');
  });

  it('preserva menções textuais de tags, blocos de código cercados e executa em tempo linear sem ReDoS', () => {
    const proseWithFooter = [
      '<USER_REQUEST>',
      'Remova <ADDITIONAL_METADATA> das respostas e corrija o grafo.',
      '```xml',
      '<ADDITIONAL_METADATA>',
      'exemplo literal no bloco de código',
      '</ADDITIONAL_METADATA>',
      '```',
      '</USER_REQUEST>',
      '<ADDITIONAL_METADATA>',
      'The current local time is: 2026-12-19T00:00:00Z',
      '</ADDITIONAL_METADATA>',
    ].join('\n');

    expect(cleanAgentMessageText(proseWithFooter)).toBe(
      [
        'Remova <ADDITIONAL_METADATA> das respostas e corrija o grafo.',
        '```xml',
        '<ADDITIONAL_METADATA>',
        'exemplo literal no bloco de código',
        '</ADDITIONAL_METADATA>',
        '```',
      ].join('\n'),
    );

    // Sem tag de fechamento, menção inline nunca deve apagar o restante da frase.
    const inlineOnly =
      'Evite exibir <ADDITIONAL_METADATA> e <attachments> no inspetor lateral.';
    expect(cleanAgentMessageText(inlineOnly)).toBe(inlineOnly);

    // Anti-ReDoS: entrada longa malformada deve rodar em poucos milissegundos.
    const adversarial = `${'<USER_REQUEST '.repeat(2000)}\n${'<attachments>'.repeat(2000)}`;
    const started = performance.now();
    const out = cleanAgentMessageText(adversarial);
    const elapsedMs = performance.now() - started;
    expect(typeof out).toBe('string');
    expect(elapsedMs).toBeLessThan(150);
  });
});

describe('envelopes do Claude Code e do Codex', () => {
  const wrap = (body: string, prefix = '') =>
    `${prefix}<wake reason="mention" current-time="2026-12-22T01:00:00Z">
<project id="p1" type="project">
<message trigger="false" from="human" id="m0">contexto anterior</message>
<message trigger="true" from="human" trust="principal" id="m1">${body}</message>
</project>
</wake>`;

  it('mostra só a mensagem escrita pela pessoa em um projeto do Claude Code', () => {
    expect(cleanAgentMessageText(wrap('Corrija o login\n\nse a &lt; b'))).toBe(
      'Corrija o login\n\nse a < b',
    );
  });

  it('troca anexos pelo nome e omite os caminhos antepostos pela ferramenta', () => {
    const raw = wrap(
      'veja a tela\n<attachment kind="image" name="tela.png" id="f1">\n</attachment>',
      '@"C:\\temp\\uploads\\f1" ',
    );
    expect(cleanAgentMessageText(raw)).toBe('veja a tela\n[tela.png]');
  });

  it('preserva texto desconhecido antes do envelope e envelopes cortados', () => {
    expect(cleanAgentMessageText(wrap('oi', 'nota: '))).toBe('nota:\n\noi');
    const cut = wrap('texto longo').split('</message>\n</project>')[0] ?? '';
    expect(cleanAgentMessageText(`${cut}…`)).toBe('texto longo…');
  });

  it('não altera mensagens que apenas citam as tags', () => {
    const text = 'O que significa <wake reason> e <message>x</message>?';
    expect(cleanAgentMessageText(text)).toBe(text);
  });

  it('apresenta respostas a perguntas do Codex sem JSON', () => {
    const reply = (json: string) =>
      `<send_user_message_question_reply>\n${json}\n</send_user_message_question_reply>`;
    expect(
      cleanAgentMessageText(
        reply(
          JSON.stringify([
            { questionItemId: 'q1', question: 'Qual banco?', answer: 'SQLite' },
            { questionItemId: 'q2', question: 'Onde?', answer: ['A', 'B'] },
          ]),
        ),
      ),
    ).toBe('Qual banco?\n→ SQLite\n\nOnde?\n→ A, B');
    expect(cleanAgentMessageText(reply('[{'))).toContain('[{');
  });

  it('reconhece títulos antigos gravados com a marcação', () => {
    expect(isHarnessMarkupTitle('<wake reason="mention" current…')).toBe(true);
    expect(isHarnessMarkupTitle('Corrigir login')).toBe(false);
  });
});
