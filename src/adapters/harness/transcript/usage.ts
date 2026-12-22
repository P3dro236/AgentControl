import type { TokenUsage } from '../../../core/events/canonical-event';

function readCount(value: unknown): number | undefined {
  return Number.isSafeInteger(value) && Number(value) >= 0
    ? Number(value)
    : undefined;
}

interface RawTokenCounts {
  readonly input: unknown;
  readonly output: unknown;
  readonly cacheRead: unknown;
  readonly cacheCreation?: unknown;
}

/**
 * Sem entrada ou saída não há medição, e nada é preenchido no lugar. O cache é opcional: os
 * harnesses o omitem quando ele não participou da resposta.
 */
export function readTokenUsage(raw: RawTokenCounts): TokenUsage | undefined {
  const inputTokens = readCount(raw.input);
  const outputTokens = readCount(raw.output);
  if (inputTokens === undefined || outputTokens === undefined) {
    return undefined;
  }
  const usage = {
    inputTokens,
    outputTokens,
    cacheReadTokens: readCount(raw.cacheRead) ?? 0,
    cacheCreationTokens: readCount(raw.cacheCreation) ?? 0,
  };
  return Object.values(usage).some((count) => count > 0) ? usage : undefined;
}
