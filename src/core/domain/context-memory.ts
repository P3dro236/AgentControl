import { type AppLocaleId, DEFAULT_APP_LOCALE } from './locale';
import type { MemoryLocation } from './project';

export const MEMORY_SCOPES = ['project', 'global'] as const;

export type MemoryScope = (typeof MEMORY_SCOPES)[number];

export type MemorySlotKind = 'required' | 'optional' | 'recommended';

export interface MemorySlotSpec {
  readonly relativePath: string;
  readonly label: string;
  readonly kind: MemorySlotKind;
  readonly purpose: string;
}

export const REQUIRED_PROJECT_MEMORY_FILES: readonly MemorySlotSpec[] = [
  {
    relativePath: 'README.md',
    label: 'README',
    kind: 'required',
    purpose: 'Índice e guia de leitura da memória operacional do projeto.',
  },
  {
    relativePath: 'PROJECT_CONTEXT.md',
    label: 'Contexto do Projeto',
    kind: 'required',
    purpose: 'Visão, problema, público, objetivos, restrições e não objetivos.',
  },
  {
    relativePath: 'ARCHITECTURE.md',
    label: 'Arquitetura',
    kind: 'required',
    purpose: 'Stack, módulos, responsabilidades, fluxos e fronteiras.',
  },
  {
    relativePath: 'CURRENT_STATE.md',
    label: 'Estado Atual',
    kind: 'required',
    purpose: 'Separação rigorosa entre o que existe e o que está planejado.',
  },
  {
    relativePath: 'DECISIONS.md',
    label: 'Decisões',
    kind: 'required',
    purpose: 'Decisões técnicas e de produto confirmadas com referências.',
  },
  {
    relativePath: 'TODO.md',
    label: 'TODO e Pendências',
    kind: 'required',
    purpose: 'Investigações, próximas entregas, lacunas e itens adiados.',
  },
  {
    relativePath: 'logs/activity.md',
    label: 'Log de Atividades',
    kind: 'required',
    purpose:
      'Registro cronológico conciso de marcos (não transcrição integral).',
  },
] as const;

export const OPTIONAL_PROJECT_MEMORY_FILES: readonly MemorySlotSpec[] = [
  {
    relativePath: 'AGENT_INSTRUCTIONS.md',
    label: 'Instruções para Agentes',
    kind: 'optional',
    purpose: 'Regras permanentes de governança, revisão e versionamento.',
  },
  {
    relativePath: 'IMPLEMENTATION_HISTORY.md',
    label: 'Histórico de Implementações',
    kind: 'optional',
    purpose: 'Registro detalhado das entregas técnicas e commits.',
  },
  {
    relativePath: 'design/DESIGN_SYSTEM.md',
    label: 'Design System',
    kind: 'optional',
    purpose: 'Tokens, paleta e tipografia confirmados (quando houver UI).',
  },
  {
    relativePath: 'design/UI_UX.md',
    label: 'UI/UX',
    kind: 'optional',
    purpose: 'Fluxos, navegação e estados de tela (quando houver UI).',
  },
] as const;

export const GLOBAL_RECOMMENDED_MEMORY_FILES: readonly MemorySlotSpec[] = [
  {
    relativePath: 'README.md',
    label: 'Índice Global',
    kind: 'recommended',
    purpose: 'Mapa do contexto global do desenvolvedor entre projetos.',
  },
  {
    relativePath: 'DEVELOPER_PROFILE.md',
    label: 'Perfil e Preferências',
    kind: 'recommended',
    purpose: 'Stack habitual, convenções pessoais e ambiente de trabalho.',
  },
  {
    relativePath: 'GLOBAL_RULES.md',
    label: 'Diretrizes Globais',
    kind: 'recommended',
    purpose: 'Regras transversais de engenharia, segurança e qualidade.',
  },
] as const;

export const PROJECT_MEMORY_DIRECTORIES = ['', 'design', 'logs'] as const;

export type MemorySlotStatus = 'present' | 'empty' | 'missing' | 'too_large';

export interface MemorySlotCheck {
  readonly relativePath: string;
  readonly label: string;
  readonly kind: MemorySlotKind;
  readonly purpose: string;
  readonly status: MemorySlotStatus;
  readonly sizeBytes?: number;
  readonly updatedAt?: string;
}

export interface MemoryFileDescriptor {
  readonly relativePath: string;
  readonly name: string;
  readonly sizeBytes: number;
  readonly updatedAt: string;
  readonly slotKind: MemorySlotKind | 'custom';
}

export interface MemoryStatusReport {
  readonly scope: MemoryScope;
  readonly projectId?: string;
  readonly memoryLocation?: MemoryLocation;
  readonly memoryRootPath: string;
  readonly directoriesExist: boolean;
  readonly onboardingCompleted: boolean;
  readonly requiredTotal: number;
  readonly requiredPresent: number;
  readonly slots: readonly MemorySlotCheck[];
  readonly files: readonly MemoryFileDescriptor[];
  readonly truncated?: boolean;
  readonly onboardingPrompt: string;
}

export interface MemoryDocument {
  readonly scope: MemoryScope;
  readonly projectId?: string;
  readonly relativePath: string;
  readonly absolutePath: string;
  readonly content: string;
  readonly sizeBytes: number;
  readonly updatedAt: string;
}

export type ConsistencyCategory =
  | 'broken_path'
  | 'divergent_command'
  | 'dependency_mismatch'
  | 'code_incompatibility';

export type ConsistencySeverity = 'warning' | 'info';

export interface ConsistencyFinding {
  readonly id: string;
  readonly category: ConsistencyCategory;
  readonly severity: ConsistencySeverity;
  readonly documentPath: string;
  readonly reference?: string;
  readonly message: string;
}

export interface ConsistencyReport {
  readonly projectId: string;
  readonly memoryRootPath: string;
  readonly checkedAt: string;
  readonly filesChecked: number;
  readonly findings: readonly ConsistencyFinding[];
  readonly reconciliationPrompt: string;
}

export interface ProjectOnboardingPromptParams {
  readonly projectName: string;
  readonly projectRootPath: string;
  readonly memoryRootPath: string;
  readonly memoryLocation: MemoryLocation;
  readonly existingProjectDocs: readonly string[];
  readonly existingMemoryFiles: readonly string[];
  readonly locale?: AppLocaleId;
}

export function buildProjectOnboardingPrompt(
  params: ProjectOnboardingPromptParams,
): string {
  const isEn = (params.locale ?? DEFAULT_APP_LOCALE) === 'en-US';
  const locationLabel = isEn
    ? params.memoryLocation === 'project'
      ? 'inside project (.agent-control/)'
      : 'central Agent Control folder (outside the repository)'
    : params.memoryLocation === 'project'
      ? 'dentro do projeto (.agent-control/)'
      : 'pasta central do Agent Control (fora do repositório)';
  const docsList =
    params.existingProjectDocs.length > 0
      ? params.existingProjectDocs.map((d) => `  - ${d}`).join('\n')
      : isEn
        ? '  - (no README/docs files detected automatically)'
        : '  - (nenhum arquivo README/docs detectado automaticamente)';
  const memList =
    params.existingMemoryFiles.length > 0
      ? params.existingMemoryFiles.map((f) => `  - ${f}`).join('\n')
      : isEn
        ? '  - (no Markdown files populated yet)'
        : '  - (nenhum arquivo Markdown preenchido ainda)';
  const requiredList = REQUIRED_PROJECT_MEMORY_FILES.map(
    (s) => `  - \`${s.relativePath}\` — ${s.purpose}`,
  ).join('\n');
  const optionalList = OPTIONAL_PROJECT_MEMORY_FILES.map(
    (s) => `  - \`${s.relativePath}\` — ${s.purpose}`,
  ).join('\n');

  if (isEn) {
    return [
      `# Operational Memory Onboarding — ${params.projectName}`,
      '',
      'You are initializing or updating this project’s Markdown operational memory for **Agent Control**.',
      '',
      '## Exact paths',
      `- **Project root:** \`${params.projectRootPath}\``,
      `- **Memory directory (${locationLabel}):** \`${params.memoryRootPath}\``,
      '',
      '## Existing documentation detected in project',
      docsList,
      '',
      '## Files already present in the memory folder',
      memList,
      '',
      '## Minimum required files to complete onboarding (7)',
      requiredList,
      '',
      '## Complementary / conditional files (4)',
      optionalList,
      '',
      '## Mandatory instructions',
      '1. Inspect the source code, config files, and existing documentation before proposing any content.',
      '2. **Do not invent** technologies, requirements, endpoints, decisions, or missing behaviors.',
      '3. **Do not overwrite** valid existing information without comparing first.',
      '4. Clearly separate confirmed facts, explicit decisions, hypotheses, and open questions.',
      '5. Never store secrets, tokens, passwords, or API keys in Markdown files.',
      '6. **Before writing or changing any file, present a summary of what will be created/updated and wait for explicit confirmation.**',
      '7. After confirmation, write the Markdown files to the memory path above. Then I will click refresh in Agent Control to validate the minimum files.',
      '8. In future tasks, consult these documents before starting and update `CURRENT_STATE.md`, `TODO.md`, and `DECISIONS.md` after relevant changes.',
    ].join('\n');
  }

  return [
    `# Onboarding de Memória Operacional — ${params.projectName}`,
    '',
    'Você está inicializando ou atualizando a memória operacional em Markdown deste projeto para o **Agent Control**.',
    '',
    '## Caminhos exatos',
    `- **Raiz do projeto:** \`${params.projectRootPath}\``,
    `- **Diretório de memória (${locationLabel}):** \`${params.memoryRootPath}\``,
    '',
    '## Documentação existente detectada no projeto',
    docsList,
    '',
    '## Arquivos já presentes na pasta de memória',
    memList,
    '',
    '## Arquivos mínimos obrigatórios para concluir o onboarding (7)',
    requiredList,
    '',
    '## Arquivos complementares / condicionais (4)',
    optionalList,
    '',
    '## Instruções obrigatórias',
    '1. Inspecione o código-fonte, arquivos de configuração e documentação existente antes de propor qualquer conteúdo.',
    '2. **Não invente** tecnologias, requisitos, endpoints, decisões ou comportamentos ausentes.',
    '3. **Não sobrescreva** informações válidas já existentes sem comparar antes.',
    '4. Separe claramente fatos confirmados, decisões explícitas, hipóteses e dúvidas.',
    '5. Nunca salve segredos, tokens, senhas ou chaves de API nos arquivos Markdown.',
    '6. **Antes de gravar ou alterar qualquer arquivo, apresente um resumo do que será criado/atualizado e aguarde minha confirmação explícita.**',
    '7. Após minha confirmação, escreva os arquivos Markdown no caminho de memória acima. Em seguida, eu clicarei em atualizar no Agent Control para validar os arquivos mínimos.',
    '8. Em tarefas futuras, consulte estes documentos antes de começar e atualize `CURRENT_STATE.md`, `TODO.md` e `DECISIONS.md` após mudanças relevantes.',
  ].join('\n');
}

export interface GlobalOnboardingPromptParams {
  readonly globalMemoryRootPath: string;
  readonly existingFiles: readonly string[];
  readonly locale?: AppLocaleId;
}

export function buildGlobalOnboardingPrompt(
  params: GlobalOnboardingPromptParams,
): string {
  const isEn = (params.locale ?? DEFAULT_APP_LOCALE) === 'en-US';
  const existing =
    params.existingFiles.length > 0
      ? params.existingFiles.map((f) => `  - ${f}`).join('\n')
      : isEn
        ? '  - (no Markdown files created yet)'
        : '  - (nenhum arquivo Markdown criado ainda)';
  const recommended = GLOBAL_RECOMMENDED_MEMORY_FILES.map(
    (s) => `  - \`${s.relativePath}\` — ${s.purpose}`,
  ).join('\n');

  if (isEn) {
    return [
      '# Global Developer Context — Agent Control',
      '',
      'Organize my global operational memory in Markdown (shared across projects).',
      '',
      `- **Absolute directory:** \`${params.globalMemoryRootPath}\``,
      '',
      '## Existing files',
      existing,
      '',
      '## Recommended files',
      recommended,
      '',
      '## Rules',
      '1. Keep files concise, objective, and free of secrets or credentials.',
      '2. **Propose changes and wait for explicit confirmation before creating or overwriting any file.**',
    ].join('\n');
  }

  return [
    '# Contexto Global do Desenvolvedor — Agent Control',
    '',
    'Organize minha memória operacional global em Markdown (compartilhada entre projetos).',
    '',
    `- **Diretório absoluto:** \`${params.globalMemoryRootPath}\``,
    '',
    '## Arquivos já existentes',
    existing,
    '',
    '## Arquivos recomendados',
    recommended,
    '',
    '## Regras',
    '1. Mantenha os arquivos concisos, objetivos e sem segredos/credenciais.',
    '2. **Proponha as alterações e aguarde minha confirmação antes de criar ou sobrescrever qualquer arquivo.**',
  ].join('\n');
}

export function buildConsistencyReconciliationPrompt(params: {
  readonly projectName: string;
  readonly memoryRootPath: string;
  readonly findings: readonly ConsistencyFinding[];
  readonly locale?: AppLocaleId;
}): string {
  const isEn = (params.locale ?? DEFAULT_APP_LOCALE) === 'en-US';
  if (params.findings.length === 0) {
    return isEn
      ? `No consistency divergences detected in the memory of ${params.projectName}.`
      : `Nenhuma divergência de consistência detectada na memória de ${params.projectName}.`;
  }
  const lines = params.findings.map(
    (f, idx) =>
      `${idx + 1}. [${f.category}] \`${f.documentPath}\`${f.reference ? ` (\`${f.reference}\`)` : ''}: ${f.message}`,
  );
  if (isEn) {
    return [
      `# Memory Consistency Review — ${params.projectName}`,
      '',
      `Memory directory: \`${params.memoryRootPath}\``,
      '',
      'The automatic read-only diagnostic in Agent Control detected the following items:',
      '',
      ...lines,
      '',
      '## How to proceed',
      '1. Verify each item against the current source code and `package.json`.',
      '2. **Do not edit automatically without approval:** present a short fix plan (or explain why the item is historical/intentional) and wait for confirmation before updating the Markdown files.',
    ].join('\n');
  }
  return [
    `# Revisão de Consistência da Memória — ${params.projectName}`,
    '',
    `Diretório de memória: \`${params.memoryRootPath}\``,
    '',
    'O diagnóstico automático do Agent Control (somente leitura) detectou os seguintes pontos:',
    '',
    ...lines,
    '',
    '## Como proceder',
    '1. Verifique cada item contra o código-fonte e `package.json` atuais.',
    '2. **Não edite automaticamente sem minha aprovação:** apresente um plano curto de correção (ou justifique por que o item é histórico/intencional) e aguarde confirmação antes de atualizar os arquivos Markdown.',
  ].join('\n');
}

export interface PackageJsonSnapshot {
  readonly name?: string;
  readonly scripts?: Readonly<Record<string, string>>;
  readonly dependencies?: Readonly<Record<string, string>>;
  readonly devDependencies?: Readonly<Record<string, string>>;
  readonly peerDependencies?: Readonly<Record<string, string>>;
}

export interface AnalyzeMemoryConsistencyInput {
  readonly projectId: string;
  readonly projectName: string;
  readonly memoryRootPath: string;
  readonly documents: readonly {
    readonly relativePath: string;
    readonly content: string;
  }[];
  readonly requiredMissingOrEmpty: readonly {
    readonly relativePath: string;
    readonly status: 'missing' | 'empty' | 'too_large';
  }[];
  readonly packageJson?: PackageJsonSnapshot | null;
  readonly hasSourceFiles: boolean;
  readonly projectPathExists: (relPosix: string) => boolean;
  readonly memoryPathExists: (relPosix: string) => boolean;
  readonly memoryIsInsideProject: boolean;
  readonly checkedAt: string;
}

const FENCE_MARKER_REGEX = /^\s*(`{3,}|~{3,})/;
const MARKDOWN_LINK_REGEX = /!?\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;
const INLINE_CODE_REGEX = /`([^`\n]+)`/g;
const NPM_RUN_REGEX = /\bnpm\s+run\s+([a-zA-Z0-9:_-]+)/g;
const PKG_VERSION_REGEX =
  /^(@?[a-z0-9._-]+(?:\/[a-z0-9._-]+)?)@[\^~]?(\d+)(?:\.\d+){0,2}$/;
const SCHEME_REGEX = /^[a-zA-Z][a-zA-Z0-9+.-]*:/;
const PLACEHOLDER_CHARS_REGEX = /[*?<>|{}()[\]]|\.\.\./;
const REPO_ROOT_FILES = new Set([
  'package.json',
  'tsconfig.json',
  'tsconfig.node.json',
  'tsconfig.web.json',
  'electron.vite.config.ts',
  'vitest.config.ts',
  'biome.json',
]);
const REPO_PATH_PREFIXES = [
  'src/',
  'docs/',
  'tests/',
  'scripts/',
  '.agent-control/',
] as const;

function resolvePosixRelative(baseDir: string, target: string): string {
  const parts = baseDir.length > 0 ? baseDir.split('/') : [];
  for (const seg of target.split('/')) {
    if (seg === '' || seg === '.') {
      continue;
    }
    if (seg === '..') {
      if (parts.length > 0 && parts[parts.length - 1] !== '..') {
        parts.pop();
      } else {
        parts.push('..');
      }
    } else {
      parts.push(seg);
    }
  }
  return parts.join('/');
}

function dirnamePosix(relPath: string): string {
  const idx = relPath.lastIndexOf('/');
  return idx === -1 ? '' : relPath.slice(0, idx);
}

function extractDeclaredMajors(versionRange: string): Set<number> {
  const majors = new Set<number>();
  for (const branch of versionRange.split('||')) {
    const trimmed = branch.trim();
    if (!trimmed) {
      continue;
    }
    if (trimmed === '*' || /^x$/i.test(trimmed)) {
      return new Set();
    }
    const match = /(\d+)/.exec(trimmed);
    if (match?.[1]) {
      majors.add(Number.parseInt(match[1], 10));
    }
  }
  return majors;
}

function stripFencedBlocks(content: string): string {
  const lines = content.replace(/\r\n/g, '\n').split('\n');
  const kept: string[] = [];
  let activeChar: string | null = null;
  let activeLen = 0;

  for (const line of lines) {
    const match = FENCE_MARKER_REGEX.exec(line);
    if (match?.[1]) {
      const marker = match[1];
      const ch = marker[0] ?? '`';
      const rest = line.slice(match[0].length);
      if (activeChar === null) {
        // CommonMark: cerca com crase não pode conter crase na info string.
        if (ch === '`' && rest.includes('`')) {
          kept.push(line);
          continue;
        }
        activeChar = ch;
        activeLen = marker.length;
        continue;
      }
      if (
        ch === activeChar &&
        marker.length >= activeLen &&
        rest.trim().length === 0
      ) {
        activeChar = null;
        activeLen = 0;
        continue;
      }
    }
    if (activeChar === null) {
      kept.push(line);
    }
  }
  return kept.join('\n');
}

export function analyzeMemoryConsistency(
  input: AnalyzeMemoryConsistencyInput,
): ConsistencyReport {
  const findings: ConsistencyFinding[] = [];
  const seenKeys = new Set<string>();
  let seq = 0;

  const pushFinding = (finding: Omit<ConsistencyFinding, 'id'>) => {
    const dedupKey = `${finding.category}|${finding.documentPath}|${finding.reference ?? ''}|${finding.message}`;
    if (seenKeys.has(dedupKey)) {
      return;
    }
    seenKeys.add(dedupKey);
    seq += 1;
    findings.push({ id: `cf-${seq}`, ...finding });
  };

  // 1. Arquivos mínimos ausentes ou vazios.
  for (const slot of input.requiredMissingOrEmpty) {
    pushFinding({
      category: 'code_incompatibility',
      severity: 'warning',
      documentPath: slot.relativePath,
      reference: slot.relativePath,
      message:
        slot.status === 'missing'
          ? 'Arquivo obrigatório não criado.'
          : slot.status === 'too_large'
            ? 'Arquivo obrigatório excede o limite máximo de 512 KB.'
            : 'Arquivo obrigatório vazio.',
    });
  }

  const declaredScripts = input.packageJson?.scripts
    ? new Set(Object.keys(input.packageJson.scripts))
    : null;
  const declaredDeps = new Map<string, string>();
  if (input.packageJson) {
    // Precedência: dependencies > devDependencies > peerDependencies.
    for (const bucket of [
      input.packageJson.peerDependencies,
      input.packageJson.devDependencies,
      input.packageJson.dependencies,
    ]) {
      if (!bucket) {
        continue;
      }
      for (const [name, version] of Object.entries(bucket)) {
        declaredDeps.set(name, version);
      }
    }
  }

  for (const doc of input.documents) {
    const stripped = stripFencedBlocks(doc.content);
    const docDir = dirnamePosix(doc.relativePath);
    const isHistoricalLog =
      doc.relativePath === 'IMPLEMENTATION_HISTORY.md' ||
      doc.relativePath === 'logs/activity.md';

    // 2. Links Markdown relativos quebrados.
    for (const match of stripped.matchAll(MARKDOWN_LINK_REGEX)) {
      const rawTarget = match[1]?.trim() ?? '';
      if (
        rawTarget.length === 0 ||
        rawTarget.startsWith('#') ||
        SCHEME_REGEX.test(rawTarget) ||
        PLACEHOLDER_CHARS_REGEX.test(rawTarget)
      ) {
        continue;
      }
      const withoutAnchor = (rawTarget.split('#')[0] ?? '').replace(/\\/g, '/');
      if (withoutAnchor.length === 0) {
        continue;
      }
      if (withoutAnchor.startsWith('//')) {
        continue;
      }
      if (withoutAnchor.startsWith('/')) {
        const rootRel = resolvePosixRelative(
          '',
          withoutAnchor.replace(/^\/+/, ''),
        );
        if (
          input.memoryIsInsideProject &&
          rootRel.length > 0 &&
          !rootRel.startsWith('../') &&
          !input.projectPathExists(rootRel)
        ) {
          pushFinding({
            category: 'broken_path',
            severity: 'warning',
            documentPath: doc.relativePath,
            reference: rawTarget,
            message: `Caminho ausente no projeto: ${rootRel}.`,
          });
        }
        continue;
      }
      const resolved = resolvePosixRelative(docDir, withoutAnchor);
      if (resolved.startsWith('../')) {
        if (input.memoryIsInsideProject) {
          const projRel = resolved.slice(3);
          if (
            !projRel.startsWith('../') &&
            projRel.length > 0 &&
            !input.projectPathExists(projRel)
          ) {
            pushFinding({
              category: 'broken_path',
              severity: 'warning',
              documentPath: doc.relativePath,
              reference: rawTarget,
              message: `Caminho ausente no projeto: ${projRel}.`,
            });
          }
        }
      } else if (resolved.length > 0 && !input.memoryPathExists(resolved)) {
        pushFinding({
          category: 'broken_path',
          severity: 'warning',
          documentPath: doc.relativePath,
          reference: rawTarget,
          message: `Caminho ausente na memória: ${resolved}.`,
        });
      }
    }

    // 3. Code spans com caminhos de repositório ou versões pkg@major.
    for (const match of stripped.matchAll(INLINE_CODE_REGEX)) {
      const token = match[1]?.trim() ?? '';
      if (
        token.length === 0 ||
        token.includes(' ') ||
        token.includes('\\') ||
        token.includes('..') ||
        PLACEHOLDER_CHARS_REGEX.test(token)
      ) {
        continue;
      }

      if (!isHistoricalLog && !token.includes(':')) {
        const isRepoRef =
          REPO_ROOT_FILES.has(token) ||
          REPO_PATH_PREFIXES.some((prefix) => token.startsWith(prefix));
        if (isRepoRef && token !== '.agent-control/') {
          const normalized = token.replace(/\/+$/, '');
          if (normalized.length > 0 && !input.projectPathExists(normalized)) {
            pushFinding({
              category: 'broken_path',
              severity: 'warning',
              documentPath: doc.relativePath,
              reference: token,
              message: `Caminho ausente no projeto: ${normalized}.`,
            });
          }
        }
      }

      if (declaredDeps.size > 0) {
        const pkgMatch = PKG_VERSION_REGEX.exec(token);
        if (pkgMatch?.[1] && pkgMatch[2]) {
          const pkgName = pkgMatch[1];
          const citedMajor = Number.parseInt(pkgMatch[2], 10);
          if (pkgName === input.packageJson?.name) {
            continue;
          }
          const declaredRange = declaredDeps.get(pkgName);
          if (!declaredRange) {
            pushFinding({
              category: 'dependency_mismatch',
              severity: 'warning',
              documentPath: doc.relativePath,
              reference: token,
              message: `"${pkgName}" ausente em package.json.`,
            });
          } else {
            const declaredMajors = extractDeclaredMajors(declaredRange);
            if (declaredMajors.size > 0 && !declaredMajors.has(citedMajor)) {
              pushFinding({
                category: 'dependency_mismatch',
                severity: 'warning',
                documentPath: doc.relativePath,
                reference: token,
                message: `Versão (${token}) diverge de package.json (${declaredRange}).`,
              });
            }
          }
        }
      }
    }

    // 4. Comandos `npm run <script>` divergentes de package.json.
    if (declaredScripts) {
      for (const match of stripped.matchAll(NPM_RUN_REGEX)) {
        const scriptName = match[1];
        if (scriptName && !declaredScripts.has(scriptName)) {
          pushFinding({
            category: 'divergent_command',
            severity: 'warning',
            documentPath: doc.relativePath,
            reference: `npm run ${scriptName}`,
            message: `Script "npm run ${scriptName}" ausente em package.json.`,
          });
        }
      }
    }

    // 5. Incompatibilidade estrutural óbvia em CURRENT_STATE.md.
    if (doc.relativePath === 'CURRENT_STATE.md') {
      const lower = stripped.toLowerCase();
      const claimsNoCode =
        lower.includes('zero código-fonte') ||
        lower.includes('0% de código') ||
        lower.includes('ainda não contém código-fonte');
      if (input.hasSourceFiles && claimsNoCode) {
        pushFinding({
          category: 'code_incompatibility',
          severity: 'warning',
          documentPath: doc.relativePath,
          message:
            'CURRENT_STATE.md indica ausência de código, mas há arquivos em src/.',
        });
      }
    }
  }

  return {
    projectId: input.projectId,
    memoryRootPath: input.memoryRootPath,
    checkedAt: input.checkedAt,
    filesChecked: input.documents.length,
    findings,
    reconciliationPrompt: buildConsistencyReconciliationPrompt({
      projectName: input.projectName,
      memoryRootPath: input.memoryRootPath,
      findings,
    }),
  };
}
