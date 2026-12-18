import { describe, expect, it } from 'vitest';
import {
  parseInlineTokens,
  parseMarkdownDocument,
  replaceMarkdownBlockText,
  toggleMarkdownTaskAtLine,
} from '../../src/shared/utils/markdown-parser';

describe('markdown-parser (Fase 4)', () => {
  it('parseia frontmatter, titulos, listas com tarefas, tabelas e blocos de codigo', () => {
    const md = [
      '---',
      'title: "Teste"',
      'updated: 2026-12-18',
      '---',
      '',
      '# Titulo Principal',
      '',
      'Paragrafo com **negrito** e `codigo`.',
      '',
      '- [ ] Tarefa aberta',
      '- [x] Tarefa concluida',
      '',
      '| Col A | Col B |',
      '|---|---|',
      '| 1 | 2 |',
      '',
      '```ts',
      'const x = 1;',
      '```',
    ].join('\n');

    const parsed = parseMarkdownDocument(md);
    expect(parsed.frontmatter).toEqual([
      { key: 'title', value: 'Teste' },
      { key: 'updated', value: '2026-12-18' },
    ]);
    expect(parsed.blocks.map((b) => b.kind)).toEqual([
      'heading',
      'paragraph',
      'list',
      'table',
      'code',
    ]);
    const list = parsed.blocks[2];
    if (list?.kind === 'list') {
      expect(list.items[0]?.checked).toBe(false);
      expect(list.items[1]?.checked).toBe(true);
    }
  });

  it('sanitiza links javascript:/data: em texto puro e preserva https/relativos', () => {
    const tokens = parseInlineTokens(
      '[Clique](javascript:alert(1)) e [Seguro](https://example.com) e [Doc](./README.md)',
    );
    expect(
      tokens.some((t) => t.kind === 'link' && t.href.includes('javascript')),
    ).toBe(false);
    expect(tokens.some((t) => t.kind === 'text' && t.text === 'Clique')).toBe(
      true,
    );
    expect(
      tokens.some((t) => t.kind === 'link' && t.href === 'https://example.com'),
    ).toBe(true);
    expect(
      tokens.some((t) => t.kind === 'link' && t.href === './README.md'),
    ).toBe(true);

    const bypassInputs = [
      '[d](data:text/html,<script>1</script>)',
      '[v](vbscript:msgbox(1))',
      '[t](java\tscript:alert(1))',
      '[c](\u0001javascript:alert(1))',
      '[p](//evil.com/x)',
      '[u](\\\\attacker\\share)',
      '[m](/\\evil.com)',
    ];
    for (const input of bypassInputs) {
      const parsed = parseInlineTokens(input);
      expect(
        parsed.some((t) => t.kind === 'link'),
        input,
      ).toBe(false);
    }
  });

  it('alterna checkbox e substitui texto de bloco preservando marcadores Markdown e EOL', () => {
    const md = '# Antigo\n\n- [ ] Item 1\n- [x] Item 2\n';
    const toggled = toggleMarkdownTaskAtLine(md, 2);
    expect(toggled).toContain('- [x] Item 1');
    expect(toggleMarkdownTaskAtLine(toggled, 2)).toContain('- [ ] Item 1');

    const renamed = replaceMarkdownBlockText(md, 0, 0, 'Novo Titulo', 1);
    expect(renamed.startsWith('# Novo Titulo\n')).toBe(true);

    const crlf = '- [ ] A\r\n- [ ] B\r\n';
    expect(toggleMarkdownTaskAtLine(crlf, 0)).toBe('- [x] A\r\n- [ ] B\r\n');
  });
});
