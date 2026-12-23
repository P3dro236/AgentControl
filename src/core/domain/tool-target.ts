const COMMAND_INPUT_KEYS = ['command', 'cmd', 'CommandLine'] as const;
const PATH_INPUT_KEYS = ['file_path', 'notebook_path', 'path', 'Path'] as const;
const OTHER_INPUT_KEYS = ['url'] as const;

/** Alvo de uma chamada de ferramenta, como registrado na entrada dela. */
export interface ToolTarget {
  readonly text: string;
  /** Só caminhos podem ser encurtados em relação à pasta do projeto. */
  readonly isPath: boolean;
}

export function readText(value: unknown): string | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function readFirst(
  record: Readonly<Record<string, unknown>>,
  keys: readonly string[],
): string | undefined {
  for (const key of keys) {
    const value = record[key];
    const text = Array.isArray(value)
      ? readText(value.join(' '))
      : readText(value);
    if (text) {
      return text;
    }
  }
  return undefined;
}

/** `cd app && npm test 2>&1 | tail -20` e `npm test` são a mesma tentativa. */
export function normalizeCommand(command: string): string {
  return command
    .replace(/^\s*cd\s+[^&;]+(?:&&|;)\s*/, '')
    .replace(/\s\|\s*(?:tail|head|grep|cat|less|tee)\b.*$/s, '')
    .replace(/\s\d?>(?:&\d|\s?\S+)/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** `undefined` quando a entrada não foi gravada, como no perfil Essencial. */
export function readToolTarget(input: unknown): ToolTarget | undefined {
  if (typeof input !== 'object' || input === null) {
    return undefined;
  }
  const record = input as Readonly<Record<string, unknown>>;
  const command = readFirst(record, COMMAND_INPUT_KEYS);
  if (command) {
    return { text: normalizeCommand(command), isPath: false };
  }
  const path = readFirst(record, PATH_INPUT_KEYS);
  if (path) {
    return { text: path, isPath: true };
  }
  const other = readFirst(record, OTHER_INPUT_KEYS);
  return other ? { text: other, isPath: false } : undefined;
}
