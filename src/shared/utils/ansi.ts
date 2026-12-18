const ESC = String.fromCharCode(0x1b);
const BEL = String.fromCharCode(0x07);

// Constrói RegExp em runtime sem caracteres de controle literais no código-fonte.
const ANSI_OSC_REGEX = new RegExp(
  `${ESC}\\][^${BEL}${ESC}]*(?:${BEL}|${ESC}\\\\)`,
  'g',
);
const ANSI_CSI_REGEX = new RegExp(`${ESC}\\[[0-?]*[ -/]*[@-~]`, 'g');
const ANSI_SINGLE_REGEX = new RegExp(`${ESC}[@-_]`, 'g');

export function stripAnsiSequences(input: string): string {
  const withoutAnsi = input
    .replace(ANSI_OSC_REGEX, '')
    .replace(ANSI_CSI_REGEX, '')
    .replace(ANSI_SINGLE_REGEX, '');

  let out = '';
  for (let i = 0; i < withoutAnsi.length; i += 1) {
    const ch = withoutAnsi[i] ?? '';
    const code = withoutAnsi.charCodeAt(i);
    if (ch === '\r') {
      continue;
    }
    if (code === 0x09 || code === 0x0a || (code >= 0x20 && code !== 0x7f)) {
      out += ch;
    }
  }
  return out;
}
