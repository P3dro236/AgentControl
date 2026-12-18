const MAX_STDIN_BYTES = 2 * 1024 * 1024;

export function buildCollectorScriptContent(streamFilePath: string): string {
  return `import { appendFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

const STREAM_PATH = ${JSON.stringify(streamFilePath)};
const MAX_BYTES = ${MAX_STDIN_BYTES};

function emitAndExit(hookEventName) {
  if (hookEventName === 'Stop') {
    process.stdout.write('{"decision":"allow"}\\n');
  } else {
    process.stdout.write('{}\\n');
  }
  process.exit(0);
}

const chunks = [];
let totalBytes = 0;
let overflow = false;

process.stdin.on('data', (chunk) => {
  totalBytes += chunk.length;
  if (totalBytes <= MAX_BYTES) {
    chunks.push(chunk);
  } else {
    overflow = true;
  }
});

process.stdin.on('end', () => {
  let hookEventName = '';
  try {
    if (!overflow && chunks.length > 0) {
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      if (raw.length > 0) {
        const payload = JSON.parse(raw);
        if (payload && typeof payload === 'object' && typeof payload.hookEventName === 'string') {
          hookEventName = payload.hookEventName;
        }
        mkdirSync(dirname(STREAM_PATH), { recursive: true });
        const line = JSON.stringify({
          capturedAt: new Date().toISOString(),
          payload,
        });
        appendFileSync(STREAM_PATH, line + '\\n', 'utf8');
      }
    }
  } catch {
    // Fail-open: nunca bloquear a execução do Antigravity.
  }
  emitAndExit(hookEventName);
});

process.stdin.on('error', () => {
  emitAndExit('');
});
`;
}

export function buildDiagnosticRuleContent(projectName: string): string {
  const safeName =
    projectName
      .replace(/[\r\n]+/g, ' ')
      .replaceAll('\0', '')
      .trim() || 'projeto';
  const description = JSON.stringify(
    `Diretriz opcional do Agent Control (perfil Diagnóstico) para melhorar a clareza de delegações e etapas em ${safeName}.`,
  );
  return `---
description: ${description}
---

# Observabilidade Estruturada — Agent Control

Ao delegar tarefas para subagentes (\`invoke_subagent\`) ou alternar fases neste projeto:
- Informe \`Role\` descritivo e objetivo no subagente.
- Ao concluir uma delegação, inclua um resumo breve do resultado e arquivos alterados.
- Não inclua segredos, chaves de API ou tokens nas mensagens.
`;
}

export function buildStructuredPrompt(
  projectName: string,
  rootPath: string,
  streamFilePath: string,
): string {
  return [
    `Projeto monitorado pelo Agent Control: ${projectName}`,
    `Caminho raiz: ${rootPath}`,
    `Stream local de hooks: ${streamFilePath}`,
    '',
    'A captura automática está configurada via .agents/hooks.json (chave "agent-control-observer")',
    'e leitura incremental de transcripts locais, sem alterar permissões do Antigravity.',
    'Não escreva segredos ou tokens em logs ou mensagens.',
  ].join('\n');
}
