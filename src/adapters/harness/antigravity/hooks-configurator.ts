import {
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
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
import {
  buildCollectorScriptContent,
  buildDiagnosticRuleContent,
  buildStructuredPrompt,
} from './collector-template';

export const HOOK_ENTRY_KEY = 'agent-control-observer';
const SAFE_PROJECT_ID_REGEX = /^[a-zA-Z0-9_-]+$/;
const SHELL_META_REGEX = /["'`$&|;<>%!^\n\r]/;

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

  return {
    harness: 'antigravity',
    projectId: project.id,
    detailProfile,
    enableDiagnosticRule: includeRule,
    mayIncreaseTokens,
    ...(tokenWarning ? { tokenWarning } : {}),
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

export function uninstallAntigravityConfiguration(
  project: ProjectRecord,
  dataDir: string,
): void {
  const paths = resolveAntigravityProjectPaths(project, dataDir);
  assertNotSymlinkIfExists(resolve(project.rootPath));
  assertNotSymlinkIfExists(paths.agentsDir);
  assertNotSymlinkIfExists(paths.hooksJsonPath);
  assertNotSymlinkIfExists(paths.hooksBackupPath);
  assertNotSymlinkIfExists(paths.rulesDir);
  assertNotSymlinkIfExists(paths.diagnosticRulePath);
  assertNotSymlinkIfExists(paths.collectorScriptPath);
  assertOutputDirectoriesSafe(paths);

  if (existsSync(paths.hooksJsonPath)) {
    const existing = readExistingHooksObject(paths.hooksJsonPath);
    if (HOOK_ENTRY_KEY in existing) {
      delete existing[HOOK_ENTRY_KEY];
      const hasThirdPartyKeys = Object.keys(existing).length > 0;
      if (hasThirdPartyKeys) {
        if (!existsSync(paths.hooksBackupPath)) {
          assertNotSymlinkIfExists(paths.hooksBackupPath);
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
    }
  }

  if (existsSync(paths.diagnosticRulePath)) {
    unlinkSync(paths.diagnosticRulePath);
  }

  if (existsSync(paths.collectorScriptPath)) {
    unlinkSync(paths.collectorScriptPath);
  }

  if (existsSync(paths.streamFilePath)) {
    assertNotSymlinkIfExists(paths.streamFilePath);
    unlinkSync(paths.streamFilePath);
  }
}
