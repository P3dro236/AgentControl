import { describe, expect, it } from 'vitest';
import type { PersistedEvent } from '../../src/core/domain/event-query';
import {
  buildErrorSignature,
  detectLoops,
} from '../../src/core/domain/loop-detection';
import { normalizeCommand } from '../../src/core/domain/tool-target';
import { DEFAULT_USAGE_SETTINGS } from '../../src/core/domain/usage-settings';

const START_MS = Date.parse('2026-12-22T01:00:00.000Z');
const ERROR =
  'FAIL tests/soma.test.ts:12:3\nAssertionError: expected 3 to be 4';

/** Monta uma sessão passo a passo, um evento por minuto. */
function createSession() {
  const events: PersistedEvent[] = [];
  let minute = 0;
  const push = (
    type: string,
    data: Record<string, unknown>,
    correlationId?: string,
  ) => {
    const rowSeq = events.length + 1;
    const occurredAt = new Date(START_MS + minute * 60_000).toISOString();
    events.push({
      rowSeq,
      dedupKey: `k${rowSeq}`,
      event: {
        id: `e${rowSeq}`,
        schemaVersion: 1,
        source: { harness: 'claude-code', adapterVersion: '1' },
        projectId: 'p',
        sessionId: 's',
        occurredAt,
        receivedAt: occurredAt,
        sequence: rowSeq,
        ...(correlationId ? { correlationId } : {}),
        type,
        data,
        fidelity: 'native',
      },
    });
  };
  const session = {
    wait: (minutes: number) => {
      minute += minutes;
      return session;
    },
    edit: (...paths: string[]) => {
      minute += 1;
      const call = `edit-${events.length}`;
      for (const path of paths) {
        push('file.modified', { path, source: 'harness' }, call);
      }
      return session;
    },
    run: (command: string, error?: string) => {
      minute += 1;
      const call = `run-${events.length}`;
      push('tool.started', { toolName: 'Bash', input: { command } }, call);
      push(
        error === undefined ? 'tool.completed' : 'tool.failed',
        {
          toolName: 'Bash',
          status: error === undefined ? 'succeeded' : 'failed',
          ...(error ? { output: error } : {}),
        },
        call,
      );
      return session;
    },
    delegate: (role: string, minutes = 1) => {
      minute += minutes;
      push('agent.delegated', { toAgentId: `a${events.length}`, role });
      return session;
    },
    loops: (thresholds = {}) =>
      detectLoops({
        agentId: 's',
        events,
        thresholds: { ...DEFAULT_USAGE_SETTINGS.loops, ...thresholds },
      }).map(({ kind, repetitions, subjects }) => [
        kind,
        repetitions,
        subjects,
      ]),
  };
  return session;
}

describe('detecção de loops', () => {
  it('aponta o mesmo arquivo editado quatro vezes com o mesmo erro de teste', () => {
    const session = createSession();
    for (let round = 0; round < 4; round += 1) {
      session.edit('src/soma.ts').run('npm test', ERROR);
    }
    expect(session.loops()).toEqual([
      ['repeated-edit', 4, ['src/soma.ts']],
      ['repeated-failure', 4, ['npm test']],
    ]);
  });

  it('não acusa edições em sequência, sem falha entre elas', () => {
    const session = createSession();
    for (let round = 0; round < 6; round += 1) {
      session.edit('src/soma.ts');
    }
    expect(session.run('npm test').loops()).toEqual([]);
  });

  it('não acusa quando a falha é resolvida antes da próxima edição', () => {
    const session = createSession();
    for (let round = 0; round < 4; round += 1) {
      session.edit('src/soma.ts').run('npm test', ERROR).run('npm test');
    }
    expect(session.loops()).toEqual([]);
  });

  it('editar outro arquivo ou parar por muito tempo interrompe a contagem', () => {
    const other = createSession()
      .edit('a.ts')
      .run('x', 'erro 1')
      .edit('a.ts')
      .run('y', 'erro 2')
      .edit('b.ts')
      .run('z', 'erro 3')
      .edit('a.ts');
    expect(other.loops()).toEqual([]);
    const paused = createSession()
      .edit('a.ts')
      .run('x', 'erro 1')
      .edit('a.ts')
      .run('y', 'erro 2')
      .wait(20)
      .edit('a.ts');
    expect(paused.loops()).toEqual([]);
    expect(paused.loops({ windowMinutes: 60 })).toEqual([
      ['repeated-edit', 3, ['a.ts']],
    ]);
  });

  it('trata o patch de vários arquivos como uma edição do conjunto', () => {
    const session = createSession();
    for (let round = 0; round < 3; round += 1) {
      session.edit('a.ts', 'b.ts').run(`passo ${round}`, `erro ${round}`);
    }
    expect(session.loops()).toEqual([['repeated-edit', 3, ['a.ts', 'b.ts']]]);
  });

  it('erros que mudam são avanço, não loop', () => {
    const session = createSession();
    for (const failures of [5, 3, 1]) {
      session.run('npm test', `Tests: ${failures} failed`);
    }
    expect(session.loops()).toEqual([]);
  });

  it('sem o texto do erro não julga se a falha se repetiu', () => {
    const session = createSession();
    for (let round = 0; round < 5; round += 1) {
      session.run('npm test', '');
    }
    expect(session.loops()).toEqual([]);
  });

  it('aponta o vaivém entre dois arquivos só com falhas no caminho', () => {
    const failing = createSession();
    const healthy = createSession();
    for (let round = 0; round < 3; round += 1) {
      failing.edit('a.ts').edit('b.ts').run(`t${round}`, `erro ${round}`);
      healthy.edit('a.ts').edit('b.ts').run('npm test');
    }
    expect(failing.loops()).toEqual([['cycle', 3, ['a.ts', 'b.ts']]]);
    expect(healthy.loops()).toEqual([]);
  });

  it('aponta delegações alternadas e ignora lotes em paralelo', () => {
    const serial = createSession();
    const parallel = createSession();
    for (let round = 0; round < 3; round += 1) {
      serial.delegate('implementer').delegate('reviewer');
      parallel.delegate('implementer', 0).delegate('reviewer', 0);
    }
    expect(serial.loops()).toEqual([['cycle', 3, ['implementer', 'reviewer']]]);
    expect(parallel.loops()).toEqual([]);
  });

  it('compara erros sem caminho, linha, horário e duração', () => {
    expect(
      buildErrorSignature(
        '2026-12-22T01:00:00Z Error in /workspace/demo-app/a.ts:10:2 after 35ms',
      ),
    ).toBe(
      buildErrorSignature(
        '2026-12-22T01:09:41Z Error in C:\\workspace\\demo-app\\a.ts:99:7 after 1.2s',
      ),
    );
    expect(normalizeCommand('cd app && npm test 2>&1 | tail -20')).toBe(
      'npm test',
    );
    expect(normalizeCommand('npm test > out.log')).toBe('npm test');
  });
});
