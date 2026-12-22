export const SECRET_MASK = '[segredo oculto]';

interface SecretRule {
  readonly pattern: string;
  readonly flags: string;
  /** Texto de substituição; `$1` preserva o que vem antes do segredo. */
  readonly replacement: string;
}

const SECRET_NAME =
  'api[_-]?key|access[_-]?key|secret[_-]?key|private[_-]?key|client[_-]?secret|auth[_-]?token|access[_-]?token|refresh[_-]?token|token|secret|password|passwd|senha';

/**
 * Dados puros porque o coletor de hooks, um script independente, recebe esta mesma lista.
 * A ordem importa: formatos conhecidos antes dos pares nome/valor.
 */
export const SECRET_RULES: readonly SecretRule[] = [
  {
    pattern:
      '-----BEGIN [A-Z ]*PRIVATE KEY-----[\\s\\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)',
    flags: 'g',
    replacement: SECRET_MASK,
  },
  {
    pattern: [
      'sk-[A-Za-z0-9_-]{20,}',
      '(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{16,}',
      'whsec_[A-Za-z0-9]{16,}',
      'gh[pousr]_[A-Za-z0-9]{30,}',
      'github_pat_[A-Za-z0-9_]{30,}',
      'glpat-[A-Za-z0-9_-]{20,}',
      'xox[abeoprs]-[A-Za-z0-9-]{10,}',
      '(?:AKIA|ASIA)[A-Z0-9]{16}',
      'AIza[A-Za-z0-9_-]{35}',
      'ya29\\.[A-Za-z0-9_-]{20,}',
      'npm_[A-Za-z0-9]{30,}',
      'hf_[A-Za-z0-9]{30,}',
      'eyJ[A-Za-z0-9_-]{10,}\\.eyJ[A-Za-z0-9_-]{10,}\\.[A-Za-z0-9_-]{10,}',
    ]
      .map((format) => `\\b${format}`)
      .join('|'),
    flags: 'g',
    replacement: SECRET_MASK,
  },
  {
    pattern: '\\b(Bearer\\s+)[A-Za-z0-9._~+/=-]{16,}',
    flags: 'gi',
    replacement: `$1${SECRET_MASK}`,
  },
  {
    pattern:
      '(\\bAuthorization["\']?\\s{0,3}[:=]\\s{0,3}["\']?Basic\\s+)[A-Za-z0-9+/=]{8,}',
    flags: 'gi',
    replacement: `$1${SECRET_MASK}`,
  },
  {
    // Argumento de linha de comando: --token valor
    pattern: `(--(?:[a-z0-9]{1,20}-){0,3}(?:${SECRET_NAME})(?:=|\\s{1,3})["']?)(?![-$<\\[{])[^\\s"']{6,}`,
    flags: 'gi',
    replacement: `$1${SECRET_MASK}`,
  },
  {
    // Senha com símbolos e sem aspas; parêntese indica chamada de função.
    pattern:
      '(\\b(?:password|passwd|senha)=)(?=[^\\s"\'()]{0,200}\\d)(?=[^\\s"\'()]{0,200}[A-Za-z])[^\\s"\'();&,]{6,200}(?![(\\w])',
    flags: 'gi',
    replacement: `$1${SECRET_MASK}`,
  },
  {
    // Senha dentro de um endereço: postgres://usuario:senha@servidor
    pattern:
      '(\\b[a-z][a-z0-9+.-]{1,20}://[^\\s:/@"\']{1,100}:)[^\\s/@"\']{1,200}(?=@)',
    flags: 'gi',
    replacement: `$1${SECRET_MASK}`,
  },
  {
    // Variável de ambiente: qualquer valor literal conta como segredo.
    pattern:
      '\\b([A-Z0-9_]{0,60}(?:API_KEY|ACCESS_KEY|SECRET|TOKEN|PASSWORD|PASSWD|PRIVATE_KEY)(?:_[A-Z0-9_]{1,40})?=["\']?)(?![$<\\[{])[^\\s"\',;]{6,}',
    flags: 'g',
    replacement: `$1${SECRET_MASK}`,
  },
  {
    // Em código e JSON o valor precisa misturar letras e números, para não esconder tipos e nomes.
    pattern: `(\\b[A-Za-z0-9_-]{0,40}(?:${SECRET_NAME})\\\\?["']?\\s{0,3}[:=]\\s{0,3}\\\\?["'])(?=[^"'\\s\\\\]{0,200}\\d)(?=[^"'\\s\\\\]{0,200}[A-Za-z])[^"'\\s\\\\]{8,}`,
    flags: 'gi',
    replacement: `$1${SECRET_MASK}`,
  },
  {
    // Sem aspas (YAML, linha de comando); um ponto ou parêntese depois indica código.
    pattern: `(\\b[A-Za-z0-9_-]{0,40}(?:${SECRET_NAME})\\s{0,3}[:=]\\s{0,3})(?=[A-Za-z0-9_+/=-]{0,200}\\d)(?=[A-Za-z0-9_+/=-]{0,200}[A-Za-z])[A-Za-z0-9_+/=-]{8,200}(?![A-Za-z0-9_+/=.(-])`,
    flags: 'gi',
    replacement: `$1${SECRET_MASK}`,
  },
];

const COMPILED_RULES = SECRET_RULES.map(({ pattern, flags, replacement }) => ({
  regex: new RegExp(pattern, flags),
  replacement,
}));

export function maskSecrets(text: string): string {
  return COMPILED_RULES.reduce(
    (masked, { regex, replacement }) => masked.replace(regex, replacement),
    text,
  );
}

export const SECRET_FIELD_PATTERN = `^(?:[A-Za-z0-9_-]{0,40}[_-])?(?:${SECRET_NAME})$`;
const SECRET_FIELD_REGEX = new RegExp(SECRET_FIELD_PATTERN, 'i');

function maskSecretsInValue(value: unknown): unknown {
  if (typeof value === 'string') {
    return maskSecrets(value);
  }
  if (Array.isArray(value)) {
    return value.map(maskSecretsInValue);
  }
  return typeof value === 'object' && value !== null
    ? maskSecretsInRecord(value)
    : value;
}

/** Mascara textos em qualquer profundidade; campos com nome de segredo somem por inteiro. */
export function maskSecretsInRecord(record: object): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(record).map(([key, item]) => [
      key,
      typeof item === 'string' &&
      item.length > 0 &&
      SECRET_FIELD_REGEX.test(key)
        ? SECRET_MASK
        : maskSecretsInValue(item),
    ]),
  );
}

/** Folga lida além do corte, para reconhecer um segredo que o corte partiria ao meio. */
export const SECRET_LOOKAHEAD_CHARS = 4096;

export function maskAndTruncate(text: string, maxChars: number): string {
  const masked = maskSecrets(text.slice(0, maxChars + SECRET_LOOKAHEAD_CHARS));
  const isComplete =
    text.length <= maxChars + SECRET_LOOKAHEAD_CHARS &&
    masked.length <= maxChars;
  return isComplete ? masked : `${masked.slice(0, maxChars)}…`;
}
