import {
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmdirSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { basename, delimiter, dirname, join, resolve } from 'node:path';
import {
  type ConfigurationFilePreview,
  type ConfigurationPreview,
  DETAIL_PROFILE_SPECS,
  type DetailProfile,
} from '../../../core/domain/integration';
import {
  type AppLocaleId,
  DEFAULT_APP_LOCALE,
} from '../../../core/domain/locale';
import type { ProjectRecord } from '../../../core/domain/project';
import { isRealDirectory } from '../transcript/source-files';
import {
  buildCollectorScriptContent,
  buildDiagnosticRuleContent,
  buildStructuredPrompt,
} from './collector-template';

export const HOOK_ENTRY_KEY = 'agent-control-observer';
const SAFE_PROJECT_ID_REGEX = /^[a-zA-Z0-9_-]+$/;
/** Caracteres que o shell interpreta mesmo entre aspas duplas; os demais são literais. */
const SHELL_META_REGEX = /["`$!\n\r]|%[^%]+%/;

export interface AntigravityPaths {
  readonly agentsDir: string;
  readonly hooksJsonPath: string;
  readonly hooksBackupPath: string;
  readonly rulesDir: string;
  readonly diagnosticRulePath: string;
  readonly collectorScriptPath: string;
  readonly streamFilePath: string;
}

export function resolveAntigravityProjectPaths(
  project: ProjectRecord,
  dataDir: string,
): AntigravityPaths {
  if (!SAFE_PROJECT_ID_REGEX.test(project.id)) {
    throw new Error('Identificador de projeto inválido para configuração.');
  }

  const rootAbs = resolve(project.rootPath);
  const dataAbs = resolve(dataDir);
  const agentsDir = join(rootAbs, '.agents');
  const rulesDir = join(agentsDir, 'rules');

  return {
    agentsDir,
    hooksJsonPath: join(agentsDir, 'hooks.json'),
    hooksBackupPath: join(agentsDir, 'hooks.json.bak'),
    rulesDir,
    diagnosticRulePath: join(rulesDir, 'agent-control-observability.md'),
    collectorScriptPath: join(
      dataAbs,
      'hooks',
      `antigravity-collector-${project.id}.mjs`,
    ),
    streamFilePath: join(
      dataAbs,
      'streams',
      project.id,
      'antigravity-hooks.jsonl',
    ),
  };
}

function assertNotSymlinkIfExists(targetPath: string): void {
  let stats: ReturnType<typeof lstatSync>;
  try {
    stats = lstatSync(targetPath);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return;
    }
    throw error;
  }
  if (stats.isSymbolicLink()) {
    throw new Error(
      `Operação bloqueada: caminho é um link simbólico (${targetPath}).`,
    );
  }
}

function isNodeOnPath(): boolean {
  const executable = process.platform === 'win32' ? 'node.exe' : 'node';
  return (process.env.PATH ?? '')
    .split(delimiter)
    .some(
      (folder) => folder.length > 0 && existsSync(join(folder, executable)),
    );
}

function buildHookCommand(collectorScriptPath: string): string {
  const posixPath = collectorScriptPath.replace(/\\/g, '/');
  if (SHELL_META_REGEX.test(posixPath) || posixPath.includes('\0')) {
    throw new Error(
      'Caminho do script coletor contém caracteres inválidos para shell.',
    );
  }
  return `node "${posixPath}"`;
}

function buildObserverHookConfig(
  command: string,
  detailProfile: DetailProfile,
): Record<string, unknown> {
  const handler = { type: 'command', command, timeout: 10 };
  const base: Record<string, unknown> = {
    enabled: true,
    SessionStart: [handler],
    PreToolUse: [{ matcher: '*', hooks: [handler] }],
    PostToolUse: [{ matcher: '*', hooks: [handler] }],
    Stop: [handler],
  };

  if (detailProfile === 'diagnostic') {
    base.PreInvocation = [handler];
    base.PostInvocation = [handler];
  }

  return base;
}

function readExistingHooksObject(
  hooksJsonPath: string,
): Record<string, unknown> {
  if (!existsSync(hooksJsonPath)) {
    return {};
  }
  assertNotSymlinkIfExists(hooksJsonPath);
  const raw = readFileSync(hooksJsonPath, 'utf8').trim();
  if (raw.length === 0) {
    return {};
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error(
      'Arquivo .agents/hooks.json existente contém JSON inválido. Corrija-o antes de prosseguir.',
    );
  }

  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new Error(
      'Arquivo .agents/hooks.json existente deve conter um objeto JSON na raiz.',
    );
  }

  return { ...(parsed as Record<string, unknown>) };
}

export function previewAntigravityConfiguration(
  project: ProjectRecord,
  dataDir: string,
  detailProfile: DetailProfile,
  enableDiagnosticRule: boolean,
  locale: AppLocaleId = DEFAULT_APP_LOCALE,
): ConfigurationPreview {
  const isEn = locale === 'en-US';
  const paths = resolveAntigravityProjectPaths(project, dataDir);
  assertNotSymlinkIfExists(resolve(project.rootPath));
  assertNotSymlinkIfExists(paths.agentsDir);
  assertNotSymlinkIfExists(paths.hooksJsonPath);

  const command = buildHookCommand(paths.collectorScriptPath);
  const existingHooks = readExistingHooksObject(paths.hooksJsonPath);
  const mergedHooks: Record<string, unknown> = {
    ...existingHooks,
    [HOOK_ENTRY_KEY]: buildObserverHookConfig(command, detailProfile),
  };

  const hooksExists = existsSync(paths.hooksJsonPath);
  const files: ConfigurationFilePreview[] = [
    {
      path: paths.hooksJsonPath,
      action: hooksExists ? 'update' : 'create',
      ...(hooksExists ? { backupPath: paths.hooksBackupPath } : {}),
      previewContent: `${JSON.stringify(mergedHooks, null, 2)}\n`,
      description: isEn
        ? hooksExists
          ? 'Adds/updates only the "agent-control-observer" key while preserving other hooks (with .bak backup).'
          : 'Creates Antigravity Lifecycle Hooks configuration for passive structured capture.'
        : hooksExists
          ? 'Adiciona/atualiza apenas a chave "agent-control-observer" preservando os demais hooks (com backup .bak).'
          : 'Cria configuração de Lifecycle Hooks do Antigravity para captura estruturada passiva.',
    },
    {
      path: paths.collectorScriptPath,
      action: existsSync(paths.collectorScriptPath) ? 'update' : 'create',
      previewContent: buildCollectorScriptContent(
        paths.streamFilePath,
        detailProfile,
      ),
      description: isEn
        ? 'Fail-open Node collector script that writes events to the local Agent Control directory (without polluting the repository).'
        : 'Script coletor Node fail-open que grava eventos no diretório local do Agent Control (sem poluir o repositório).',
    },
  ];

  const includeRule = detailProfile === 'diagnostic' && enableDiagnosticRule;
  if (includeRule) {
    files.push({
      path: paths.diagnosticRulePath,
      action: existsSync(paths.diagnosticRulePath) ? 'update' : 'create',
      previewContent: buildDiagnosticRuleContent(project.name),
      description: isEn
        ? 'Optional structured observability rule (uses part of the 20,000-token rule budget).'
        : 'Regra opcional de observabilidade estruturada (consome parte do orçamento de regras de 20.000 tokens).',
    });
  } else if (existsSync(paths.diagnosticRulePath)) {
    files.push({
      path: paths.diagnosticRulePath,
      action: 'delete',
      previewContent: '',
      description: isEn
        ? 'Removes the optional observability rule (Diagnostic profile disabled).'
        : 'Remove a regra opcional de observabilidade (perfil Diagnóstico desativado).',
    });
  }

  const profileSpec = DETAIL_PROFILE_SPECS.find((p) => p.id === detailProfile);
  const mayIncreaseTokens =
    includeRule || Boolean(profileSpec?.mayIncreaseTokens);
  const tokenWarning = profileSpec?.tokenWarning
    ? isEn
      ? 'The optional rule uses part of Antigravity’s 20,000-token rule limit.'
      : profileSpec.tokenWarning
    : undefined;

  const environmentWarning = isNodeOnPath()
    ? undefined
    : isEn
      ? 'Node.js was not found on this computer. Without it Antigravity cannot run the hooks: sessions are still captured, but take up to 2 minutes to show as finished.'
      : 'O Node.js não foi encontrado neste computador. Sem ele o Antigravity não executa os hooks: as sessões continuam sendo capturadas, mas levam até 2 minutos para aparecer como concluídas.';

  return {
    harness: 'antigravity',
    projectId: project.id,
    detailProfile,
    enableDiagnosticRule: includeRule,
    mayIncreaseTokens,
    ...(tokenWarning ? { tokenWarning } : {}),
    ...(environmentWarning ? { environmentWarning } : {}),
    files,
    structuredPrompt: buildStructuredPrompt(
      project.name,
      project.rootPath,
      paths.streamFilePath,
    ),
  };
}

function assertOutputDirectoriesSafe(paths: AntigravityPaths): void {
  const hooksDir = dirname(paths.collectorScriptPath);
  const streamDir = dirname(paths.streamFilePath);
  const streamsRoot = dirname(streamDir);
  assertNotSymlinkIfExists(hooksDir);
  assertNotSymlinkIfExists(streamsRoot);
  assertNotSymlinkIfExists(streamDir);
  assertNotSymlinkIfExists(paths.streamFilePath);
}

function backupHooksIfOriginal(
  paths: AntigravityPaths,
  existingHooks: Record<string, unknown>,
): void {
  if (!existsSync(paths.hooksJsonPath)) {
    return;
  }
  const alreadyHasBackup = existsSync(paths.hooksBackupPath);
  const alreadyManaged = HOOK_ENTRY_KEY in existingHooks;
  // Preserva o backup original do usuário em reconfigurações/remoções sucessivas.
  if (!alreadyHasBackup || !alreadyManaged) {
    assertNotSymlinkIfExists(paths.hooksBackupPath);
    copyFileSync(paths.hooksJsonPath, paths.hooksBackupPath);
  }
}

export function applyAntigravityConfiguration(
  project: ProjectRecord,
  dataDir: string,
  detailProfile: DetailProfile,
  enableDiagnosticRule: boolean,
): ConfigurationPreview {
  const paths = resolveAntigravityProjectPaths(project, dataDir);
  assertNotSymlinkIfExists(resolve(project.rootPath));
  assertNotSymlinkIfExists(paths.agentsDir);
  assertNotSymlinkIfExists(paths.hooksJsonPath);
  assertNotSymlinkIfExists(paths.hooksBackupPath);
  assertNotSymlinkIfExists(paths.rulesDir);
  assertNotSymlinkIfExists(paths.diagnosticRulePath);
  assertNotSymlinkIfExists(paths.collectorScriptPath);
  assertOutputDirectoriesSafe(paths);

  if (!isRealDirectory(resolve(project.rootPath))) {
    throw new Error(
      'A pasta do projeto não foi encontrada. Informe a pasta atual antes de ativar a integração.',
    );
  }

  const existingHooks = readExistingHooksObject(paths.hooksJsonPath);
  const preview = previewAntigravityConfiguration(
    project,
    dataDir,
    detailProfile,
    enableDiagnosticRule,
  );

  mkdirSync(dirname(paths.collectorScriptPath), { recursive: true });
  mkdirSync(dirname(paths.streamFilePath), { recursive: true });
  mkdirSync(paths.agentsDir, { recursive: true });

  backupHooksIfOriginal(paths, existingHooks);

  for (const file of preview.files) {
    if (file.action === 'delete') {
      assertNotSymlinkIfExists(file.path);
      if (existsSync(file.path)) {
        unlinkSync(file.path);
      }
      continue;
    }
    mkdirSync(dirname(file.path), { recursive: true });
    assertNotSymlinkIfExists(file.path);
    writeFileSync(file.path, file.previewContent, 'utf8');
  }

  return preview;
}

function assertProjectFilesSafe(paths: AntigravityPaths): void {
  assertNotSymlinkIfExists(dirname(paths.agentsDir));
  assertNotSymlinkIfExists(paths.agentsDir);
  assertNotSymlinkIfExists(paths.hooksJsonPath);
  assertNotSymlinkIfExists(paths.hooksBackupPath);
  assertNotSymlinkIfExists(paths.rulesDir);
  assertNotSymlinkIfExists(paths.diagnosticRulePath);
}

function removeFileIfExists(path: string): void {
  if (existsSync(path)) {
    unlinkSync(path);
  }
}

function removeDirectoryIfEmpty(path: string): void {
  if (isRealDirectory(path) && readdirSync(path).length === 0) {
    rmdirSync(path);
  }
}

/** A cópia de segurança só é apagada quando o arquivo atual já é igual a ela. */
function removeRedundantBackup(
  paths: AntigravityPaths,
  restoredHooks: Record<string, unknown>,
): void {
  if (!existsSync(paths.hooksBackupPath)) {
    return;
  }
  let original: Record<string, unknown>;
  try {
    original = readExistingHooksObject(paths.hooksBackupPath);
  } catch {
    return;
  }
  if (JSON.stringify(original) === JSON.stringify(restoredHooks)) {
    unlinkSync(paths.hooksBackupPath);
  }
}

/** Desfaz na pasta do projeto o que a ativação criou, preservando os hooks de terceiros. */
function removeProjectFiles(paths: AntigravityPaths): void {
  assertProjectFilesSafe(paths);
  if (existsSync(paths.hooksJsonPath)) {
    const existing = readExistingHooksObject(paths.hooksJsonPath);
    if (HOOK_ENTRY_KEY in existing) {
      delete existing[HOOK_ENTRY_KEY];
      if (Object.keys(existing).length > 0) {
        if (!existsSync(paths.hooksBackupPath)) {
          copyFileSync(paths.hooksJsonPath, paths.hooksBackupPath);
        }
        writeFileSync(
          paths.hooksJsonPath,
          `${JSON.stringify(existing, null, 2)}\n`,
          'utf8',
        );
      } else {
        unlinkSync(paths.hooksJsonPath);
      }
      removeRedundantBackup(paths, existing);
    }
  }
  removeFileIfExists(paths.diagnosticRulePath);
  removeDirectoryIfEmpty(paths.rulesDir);
  removeDirectoryIfEmpty(paths.agentsDir);
}

/** Uma pasta antiga pode ser hoje de outro projeto: só sai o hook que usa o coletor deste. */
function removeHooksFromPreviousRoots(
  project: ProjectRecord,
  dataDir: string,
): void {
  for (const rootPath of project.previousRootPaths ?? []) {
    const paths = resolveAntigravityProjectPaths(
      { ...project, rootPath },
      dataDir,
    );
    if (hasOwnHook(paths)) {
      removeProjectFiles(paths);
    }
  }
}

function hasOwnHook(paths: AntigravityPaths): boolean {
  try {
    assertProjectFilesSafe(paths);
    const observerHook = readExistingHooksObject(paths.hooksJsonPath)[
      HOOK_ENTRY_KEY
    ];
    return (JSON.stringify(observerHook) ?? '').includes(
      basename(paths.collectorScriptPath),
    );
  } catch {
    // Link simbólico ou arquivo ilegível na pasta antiga: nada é alterado nela, e a
    // remoção na pasta atual não pode depender disso.
    return false;
  }
}

export function uninstallAntigravityConfiguration(
  project: ProjectRecord,
  dataDir: string,
): void {
  const paths = resolveAntigravityProjectPaths(project, dataDir);
  assertNotSymlinkIfExists(paths.collectorScriptPath);
  assertOutputDirectoriesSafe(paths);

  removeProjectFiles(paths);
  removeHooksFromPreviousRoots(project, dataDir);
  removeFileIfExists(paths.collectorScriptPath);
  removeFileIfExists(paths.streamFilePath);
  removeFileIfExists(`${paths.streamFilePath}.rotated`);
}

/** Leva os hooks para a pasta atual do projeto e os retira das anteriores. */
export function moveAntigravityHooks(
  project: ProjectRecord,
  dataDir: string,
  profile: {
    readonly detailProfile: DetailProfile;
    readonly enableDiagnosticRule: boolean;
  },
): void {
  applyAntigravityConfiguration(
    project,
    dataDir,
    profile.detailProfile,
    profile.enableDiagnosticRule,
  );
  removeHooksFromPreviousRoots(project, dataDir);
}

/** Regrava o coletor quando ele difere do gerado por esta versão do aplicativo. */
export function refreshCollectorScript(
  project: ProjectRecord,
  dataDir: string,
  detailProfile: DetailProfile,
): void {
  const paths = resolveAntigravityProjectPaths(project, dataDir);
  if (!existsSync(paths.collectorScriptPath)) {
    return;
  }
  assertNotSymlinkIfExists(paths.collectorScriptPath);
  assertOutputDirectoriesSafe(paths);
  const current = buildCollectorScriptContent(
    paths.streamFilePath,
    detailProfile,
  );
  if (readFileSync(paths.collectorScriptPath, 'utf8') !== current) {
    writeFileSync(paths.collectorScriptPath, current, 'utf8');
  }
}
