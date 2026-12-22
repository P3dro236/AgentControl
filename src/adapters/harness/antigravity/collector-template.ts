import type { DetailProfile } from '../../../core/domain/integration';
import {
  SECRET_FIELD_PATTERN,
  SECRET_LOOKAHEAD_CHARS,
  SECRET_MASK,
  SECRET_RULES,
} from '../../../core/events';
import { DETAILED_MAX_CHARS, DIAGNOSTIC_MAX_CHARS } from './parser-utils';

const MAX_STDIN_BYTES = 2 * 1024 * 1024;

export function buildCollectorScriptContent(
  streamFilePath: string,
  detailProfile: DetailProfile = 'essential',
): string {
  return `import { closeSync, constants, fstatSync, lstatSync, mkdirSync, openSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

const STREAM_PATH = ${JSON.stringify(streamFilePath)};
const DETAIL_PROFILE = ${JSON.stringify(detailProfile)};
const MAX_BYTES = ${MAX_STDIN_BYTES};
const DETAILED_MAX_CHARS = ${DETAILED_MAX_CHARS};
const DIAGNOSTIC_MAX_CHARS = ${DIAGNOSTIC_MAX_CHARS};
const DETAILED_ARG_KEYS = ['CommandLine', 'Path', 'Role', 'TypeName', 'Recipient'];
const SECRET_MASK = ${JSON.stringify(SECRET_MASK)};
const SECRET_LOOKAHEAD_CHARS = ${SECRET_LOOKAHEAD_CHARS};
const SECRET_FIELD_REGEX = new RegExp(${JSON.stringify(SECRET_FIELD_PATTERN)}, 'i');
const SECRET_RULES = ${JSON.stringify(SECRET_RULES)};
const STOP_EVENT_REGEX = /"hookEventName"\\s*:\\s*"Stop"/;

function emitAndExit(hookEventName) {
  const output = hookEventName === 'Stop' ? '{"decision":"allow"}\\n' : '{}\\n';
  process.stdout.end(output, () => {
    process.exit(0);
  });
}

function maskSecrets(text) {
  return SECRET_RULES.reduce(
    (masked, rule) => masked.replace(new RegExp(rule.pattern, rule.flags), rule.replacement),
    text,
  );
}

function maskValue(value) {
  if (typeof value === 'string') {
    return maskSecrets(value);
  }
  if (Array.isArray(value)) {
    return value.map(maskValue);
  }
  if (!value || typeof value !== 'object') {
    return value;
  }
  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [
      key,
      typeof item === 'string' && item.length > 0 && SECRET_FIELD_REGEX.test(key) ? SECRET_MASK : maskValue(item),
    ]),
  );
}

function truncateText(text, maxChars) {
  const masked = maskSecrets(text.slice(0, maxChars + SECRET_LOOKAHEAD_CHARS));
  const isComplete = text.length <= maxChars + SECRET_LOOKAHEAD_CHARS && masked.length <= maxChars;
  return isComplete ? masked : masked.slice(0, maxChars) + '…';
}

function sanitizeArgs(args) {
  if (DETAIL_PROFILE === 'essential' || !args || typeof args !== 'object' || Array.isArray(args)) {
    return undefined;
  }
  if (DETAIL_PROFILE === 'detailed') {
    const summary = {};
    for (const key of DETAILED_ARG_KEYS) {
      if (Object.hasOwn(args, key)) {
        const val = args[key];
        summary[key] = typeof val === 'string' ? truncateText(val, DETAILED_MAX_CHARS) : maskValue(val);
      }
    }
    return Object.keys(summary).length > 0 ? summary : undefined;
  }
  const serialized = JSON.stringify(args);
  return serialized.length <= DIAGNOSTIC_MAX_CHARS
    ? maskValue(args)
    : { truncated: truncateText(serialized, DIAGNOSTIC_MAX_CHARS) };
}

function sanitizePayload(payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return payload;
  }
  const out = {};
  for (const key of ['hookEventName', 'conversationId', 'transcriptPath', 'terminationReason', 'executionNum', 'fullyIdle', 'continuationActive']) {
    if (Object.hasOwn(payload, key)) {
      out[key] = payload[key];
    }
  }
  if (payload.toolCall && typeof payload.toolCall === 'object' && !Array.isArray(payload.toolCall)) {
    const call = {};
    if (typeof payload.toolCall.id === 'string') {
      call.id = payload.toolCall.id;
    }
    if (typeof payload.toolCall.name === 'string') {
      call.name = payload.toolCall.name;
    }
    const shapedArgs = sanitizeArgs(payload.toolCall.args);
    if (shapedArgs !== undefined) {
      call.args = shapedArgs;
    }
    out.toolCall = call;
  }
  if (typeof payload.error === 'string' && payload.error.trim().length > 0) {
    if (DETAIL_PROFILE === 'essential') {
      out.error = 'redacted';
    } else {
      const cap = DETAIL_PROFILE === 'detailed' ? DETAILED_MAX_CHARS : DIAGNOSTIC_MAX_CHARS;
      out.error = truncateText(payload.error.trim(), cap);
    }
  }
  return out;
}

function appendSafeJsonl(targetPath, line) {
  const dir = dirname(targetPath);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const dirStats = lstatSync(dir);
  if (dirStats.isSymbolicLink() || !dirStats.isDirectory()) {
    return;
  }
  const noFollow = process.platform !== 'win32' && typeof constants.O_NOFOLLOW === 'number' ? constants.O_NOFOLLOW : 0;
  let preStats = null;
  try {
    preStats = lstatSync(targetPath);
    if (preStats.isSymbolicLink() || !preStats.isFile()) {
      return;
    }
  } catch (err) {
    if (!err || err.code !== 'ENOENT') {
      return;
    }
  }
  let fd;
  try {
    fd = openSync(targetPath, constants.O_WRONLY | constants.O_APPEND | constants.O_CREAT | noFollow, 0o600);
    const fdStats = fstatSync(fd);
    if (!fdStats.isFile()) {
      return;
    }
    if (process.platform !== 'win32' && preStats && (fdStats.ino !== preStats.ino || fdStats.dev !== preStats.dev)) {
      return;
    }
    writeFileSync(fd, line + '\\n', 'utf8');
  } finally {
    if (fd !== undefined) {
      closeSync(fd);
    }
  }
}

const chunks = [];
let totalBytes = 0;
let overflow = false;
let sawStopInStream = false;
let stopProbeTail = '';

process.stdin.on('data', (chunk) => {
  totalBytes += chunk.length;
  if (!sawStopInStream) {
    const probe = stopProbeTail + chunk.toString('utf8');
    if (STOP_EVENT_REGEX.test(probe)) {
      sawStopInStream = true;
    } else {
      stopProbeTail = probe.slice(-64);
    }
  }
  if (totalBytes <= MAX_BYTES) {
    chunks.push(chunk);
  } else {
    overflow = true;
  }
});

process.stdin.on('end', () => {
  let hookEventName = sawStopInStream ? 'Stop' : '';
  try {
    if (!overflow && chunks.length > 0) {
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      if (raw.length > 0) {
        const payload = JSON.parse(raw);
        if (payload && typeof payload === 'object' && typeof payload.hookEventName === 'string') {
          hookEventName = payload.hookEventName;
        }
        const line = JSON.stringify({
          capturedAt: new Date().toISOString(),
          payload: sanitizePayload(payload),
        });
        appendSafeJsonl(STREAM_PATH, line);
      }
    }
  } catch {
    // Fail-open: nunca bloquear a execução do Antigravity.
  }
  emitAndExit(hookEventName);
});

process.stdin.on('error', () => {
  emitAndExit(sawStopInStream ? 'Stop' : '');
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
