import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createCaptureLog } from '../../src/infrastructure/diagnostics/capture-log';

const sandboxes: string[] = [];
afterEach(() => {
  for (const sandbox of sandboxes.splice(0)) {
    rmSync(sandbox, { recursive: true, force: true });
  }
});

describe('registro de captura', () => {
  it('anota somente ciclos lentos, falhos ou depois de uma pausa', () => {
    const sandbox = mkdtempSync(join(tmpdir(), 'ac-log-'));
    sandboxes.push(sandbox);
    const path = join(sandbox, 'capture.log');
    let nowMs = Date.parse('2026-12-22T01:00:00.000Z');
    const measure = createCaptureLog(path, () => nowMs);
    const run = (gapMs: number, durationMs: number) => {
      nowMs += gapMs;
      return measure('claude-code', () => {
        nowMs += durationMs;
        return 'ok';
      });
    };

    expect(run(0, 10)).toBe('ok');
    run(3000, 10);
    run(3000, 700);
    run(60_000, 10);
    expect(() =>
      measure('claude-code', () => {
        throw new TypeError('/workspace/demo-app');
      }),
    ).toThrow(TypeError);

    const lines = readFileSync(path, 'utf8').trim().split('\n');
    expect(lines).toHaveLength(3);
    expect(lines[0]).toContain('durationMs=700');
    expect(lines[1]).toContain('gapMs=60000');
    expect(lines[2]).toContain('error=TypeError');
    expect(lines.join()).not.toContain('demo-app');
  });
});
