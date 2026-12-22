import {
  closeSync,
  fstatSync,
  lstatSync,
  openSync,
  readdirSync,
  readSync,
  realpathSync,
} from 'node:fs';
import { join, posix, resolve, win32 } from 'node:path';
import type {
  AdapterCapabilities,
  HarnessDetectionResult,
} from '../../../core/domain/integration';
import { isRealDirectory, statRegularFile } from '../transcript/source-files';

export const PRODUCT_DIRS = [
  'antigravity',
  'antigravity-cli',
  'antigravity-ide',
] as const;
export const SAMPLE_BYTES = 64 * 1024;
const PATH_END_REGEX = /^(?:$|[\\/"'`\n\r\t,;:)\]}>|]|\.(?![a-z0-9]))/i;
/** "C:/App 2/src" cita outra pasta; "C:/App e depois" cita a raiz. */
const SPACE_CONTINUES_FOLDER_NAME_REGEX = /^ [^/"'`:\n\r\t]{1,60}\//;
const LOOKAHEAD_CHARS = 64;
const SAFE_CONVERSATION_ID_REGEX = /^[a-zA-Z0-9_-]+$/;

export const ANTIGRAVITY_CAPABILITIES: AdapterCapabilities = {
  sessions: 'available',
  agents: 'available',
  delegation: 'available',
  messages: 'available',
  tools: 'available',
  phases: 'available',
  commands: 'available',
  files: 'available',
  runningSessions: 'available',
  cursorResume: 'available',
};

export interface DiscoveredTranscript {
  readonly conversationId: string;
  readonly transcriptPath: string;
  readonly mtimeMs: number;
  readonly fileSize: number;
  readonly product: (typeof PRODUCT_DIRS)[number];
}

export function isTrustedTranscriptPath(
  candidatePath: string,
  geminiHomeDir: string,
  platform: string = process.platform,
): boolean {
  if (candidatePath.trim().length === 0 || geminiHomeDir.trim().length === 0) {
    return false;
  }
  const pathImpl = platform === 'win32' ? win32 : posix;
  const resolvedCandidate = normalizeForMatch(
    pathImpl.resolve(candidatePath),
    platform,
  );
  const resolvedHome = normalizeForMatch(
    pathImpl.resolve(geminiHomeDir),
    platform,
  );

  for (const product of PRODUCT_DIRS) {
    const prefix = `${resolvedHome}/${product}/brain/`;
    const suffix = '/.system_generated/logs/transcript.jsonl';
    if (
      resolvedCandidate.startsWith(prefix) &&
      resolvedCandidate.endsWith(suffix)
    ) {
      const conversationId = resolvedCandidate.slice(
        prefix.length,
        resolvedCandidate.length - suffix.length,
      );
      if (SAFE_CONVERSATION_ID_REGEX.test(conversationId)) {
        return true;
      }
    }
  }
  return false;
}

export function isSafeExistingTranscriptPath(
  candidatePath: string,
  geminiHomeDir: string,
  platform: string = process.platform,
): boolean {
  if (!isTrustedTranscriptPath(candidatePath, geminiHomeDir, platform)) {
    return false;
  }
  const homeAbs = resolve(geminiHomeDir);
  if (!isRealDirectory(homeAbs)) {
    return false;
  }
  const candidateAbs = resolve(candidatePath);
  const normalizedCandidate = normalizeForMatch(candidateAbs, platform);
  const normalizedHome = normalizeForMatch(homeAbs, platform);

  for (const product of PRODUCT_DIRS) {
    const prefix = `${normalizedHome}/${product}/brain/`;
    const suffix = '/.system_generated/logs/transcript.jsonl';
    if (
      !normalizedCandidate.startsWith(prefix) ||
      !normalizedCandidate.endsWith(suffix)
    ) {
      continue;
    }
    const conversationId = normalizedCandidate.slice(
      prefix.length,
      normalizedCandidate.length - suffix.length,
    );
    const productDir = join(homeAbs, product);
    const brainDir = join(productDir, 'brain');
    const convDir = join(brainDir, conversationId);
    const sysDir = join(convDir, '.system_generated');
    const logsDir = join(sysDir, 'logs');
    if (
      !isRealDirectory(productDir) ||
      !isRealDirectory(brainDir) ||
      !isRealDirectory(convDir) ||
      !isRealDirectory(sysDir) ||
      !isRealDirectory(logsDir)
    ) {
      return false;
    }
    try {
      const stats = lstatSync(candidateAbs);
      if (stats.isSymbolicLink() || !stats.isFile()) {
        return false;
      }
      const realBrain = normalizeForMatch(realpathSync(brainDir), platform);
      const realFile = normalizeForMatch(realpathSync(candidateAbs), platform);
      return realFile.startsWith(`${realBrain}/`);
    } catch {
      return false;
    }
  }
  return false;
}

export function detectAntigravityInstallation(
  geminiHomeDir: string,
): HarnessDetectionResult {
  const homeAbs = resolve(geminiHomeDir);
  const candidates = [
    ...PRODUCT_DIRS.map((dir) => join(homeAbs, dir)),
    join(homeAbs, 'config'),
  ];
  const detectedPaths = candidates.filter(isRealDirectory);

  return {
    detected: detectedPaths.length > 0,
    detectedPaths,
    capabilities: ANTIGRAVITY_CAPABILITIES,
  };
}

function normalizeForMatch(value: string, platform: string): string {
  // Colapsa sequências de barras invertidas (ex.: JSON double-encoded `\\\\`) para '/'.
  const unified = value.replace(/\\+/g, '/').replace(/\/+$/, '');
  return platform === 'win32' ? unified.toLowerCase() : unified;
}

export function textReferencesProjectRoot(
  sampleText: string,
  projectRootPath: string,
  platform: string = process.platform,
): boolean {
  const resolvedRoot =
    platform === 'win32'
      ? win32.resolve(projectRootPath)
      : posix.resolve(projectRootPath);
  const needle = normalizeForMatch(resolvedRoot, platform);
  if (needle.length <= 1) {
    return false;
  }

  const haystack = normalizeForMatch(sampleText, platform);
  let startIndex = 0;
  while (startIndex < haystack.length) {
    const idx = haystack.indexOf(needle, startIndex);
    if (idx === -1) {
      return false;
    }
    const prevChar = idx > 0 ? haystack[idx - 1] : undefined;
    const rest = haystack.slice(
      idx + needle.length,
      idx + needle.length + LOOKAHEAD_CHARS,
    );
    const prevOk = prevChar === undefined || !/[a-zA-Z0-9._-]/.test(prevChar);
    const nextOk =
      PATH_END_REGEX.test(rest) ||
      (rest.startsWith(' ') && !SPACE_CONTINUES_FOLDER_NAME_REGEX.test(rest));
    if (prevOk && nextOk) {
      return true;
    }
    startIndex = idx + 1;
  }
  return false;
}

export function readSampleText(filePath: string): string | null {
  let fd: number | undefined;
  try {
    const stats = lstatSync(filePath);
    if (stats.isSymbolicLink() || !stats.isFile() || stats.size === 0) {
      return null;
    }
    fd = openSync(filePath, 'r');
    const len = Math.min(SAMPLE_BYTES, fstatSync(fd).size);
    const buffer = Buffer.allocUnsafe(len);
    const read = readSync(fd, buffer, 0, len, 0);
    return read > 0 ? buffer.subarray(0, read).toString('utf8') : null;
  } catch {
    return null;
  } finally {
    if (fd !== undefined) {
      try {
        closeSync(fd);
      } catch {
        // Ignora erro ao fechar descritor.
      }
    }
  }
}

/** Conversas com transcript, da mais recente para a mais antiga. */
export function listTranscripts(
  geminiHomeDir: string,
): readonly DiscoveredTranscript[] {
  const homeAbs = resolve(geminiHomeDir);
  const found: DiscoveredTranscript[] = [];
  for (const product of PRODUCT_DIRS) {
    const brainDir = join(homeAbs, product, 'brain');
    if (!isRealDirectory(brainDir)) {
      continue;
    }
    for (const entry of readdirSync(brainDir, { withFileTypes: true })) {
      if (
        !entry.isDirectory() ||
        !SAFE_CONVERSATION_ID_REGEX.test(entry.name)
      ) {
        continue;
      }
      const transcriptPath = join(
        brainDir,
        entry.name,
        '.system_generated',
        'logs',
        'transcript.jsonl',
      );
      const info = statRegularFile(transcriptPath);
      if (info) {
        found.push({
          conversationId: entry.name,
          transcriptPath,
          product,
          ...info,
        });
      }
    }
  }
  return found.sort((a, b) => b.mtimeMs - a.mtimeMs);
}
