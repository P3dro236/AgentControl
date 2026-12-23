import { appendFileSync, renameSync, statSync } from 'node:fs';

/** Ciclos a partir desta duração atrasam a interface e entram no registro. */
const SLOW_SYNC_MS = 500;
/** O intervalo normal vai até 3 s: acima disto a captura ficou parada. */
const PAUSE_GAP_MS = 10_000;
const MAX_LOG_BYTES = 1024 * 1024;

/**
 * Registra ciclos lentos, falhos ou retomados depois de uma pausa. Grava só
 * horários, durações e o tipo do erro, nunca conteúdo ou caminhos.
 */
export function createCaptureLog(path: string, now = () => Date.now()) {
  const lastByHarness = new Map<string, number>();

  const write = (line: string) => {
    try {
      if (
        (statSync(path, { throwIfNoEntry: false })?.size ?? 0) > MAX_LOG_BYTES
      ) {
        renameSync(path, `${path}.old`);
      }
      appendFileSync(path, `${line}\n`, 'utf8');
    } catch {
      // O diagnóstico nunca pode interromper a captura.
    }
  };

  return function measure<T>(harness: string, sync: () => T): T {
    const startedAt = now();
    const previous = lastByHarness.get(harness);
    const gapMs = previous === undefined ? 0 : startedAt - previous;
    let failure: string | undefined;
    try {
      return sync();
    } catch (error) {
      failure = error instanceof Error ? error.name : typeof error;
      throw error;
    } finally {
      const endedAt = now();
      lastByHarness.set(harness, endedAt);
      const durationMs = endedAt - startedAt;
      if (failure || durationMs >= SLOW_SYNC_MS || gapMs >= PAUSE_GAP_MS) {
        write(
          `${new Date(startedAt).toISOString()} ${harness} durationMs=${durationMs} gapMs=${gapMs}${failure ? ` error=${failure}` : ''}`,
        );
      }
    }
  };
}

export type CaptureLog = ReturnType<typeof createCaptureLog>;
