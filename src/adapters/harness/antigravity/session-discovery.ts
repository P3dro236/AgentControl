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

const PRODUCT_DIRS = [
  'antigravity',
  'antigravity-cli',
  'antigravity-ide',
] as const;
const MAX_DISCOVERED_TRANSCRIPTS = 50;
const SAMPLE_BYTES = 64 * 1024;
const BOUNDARY_CHARS = new Set(['/', '\\', '"', "'", ' ', '\n', '\r', '\t']);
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
}

function isRealDirectory(targetPath: string): boolean {
  try {
    const stats = lstatSync(targetPath);
    return !stats.isSymbolicLink() && stats.isDirectory();
  } catch {
    return false;
  }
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
  // Normaliza escapes duplos/simples de barras do JSON para '/'.
  const unified = value
    .replace(/\\\\/g, '/')
    .replace(/\\/g, '/')
    .replace(/\/+$/, '');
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
    const nextChar = haystack[idx + needle.length];
    const prevOk = prevChar === undefined || !/[a-zA-Z0-9._-]/.test(prevChar);
    const nextOk = nextChar === undefined || BOUNDARY_CHARS.has(nextChar);
    if (prevOk && nextOk) {
      return true;
    }
    startIndex = idx + 1;
  }
  return false;
}

function readSampleText(filePath: string): string | null {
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

export function discoverProjectTranscripts(
  geminiHomeDir: string,
  projectRootPath: string,
  platform: string = process.platform,
): readonly DiscoveredTranscript[] {
  const homeAbs = resolve(geminiHomeDir);
  const candidates: DiscoveredTranscript[] = [];

  for (const product of PRODUCT_DIRS) {
    const brainDir = join(homeAbs, product, 'brain');
    if (!isRealDirectory(brainDir)) {
      continue;
    }

    let entries: string[] = [];
    try {
      entries = readdirSync(brainDir);
    } catch {
      continue;
    }

    for (const conversationId of entries) {
      const convDir = join(brainDir, conversationId);
      const sysDir = join(convDir, '.system_generated');
      const logsDir = join(sysDir, 'logs');
      if (
        !isRealDirectory(convDir) ||
        !isRealDirectory(sysDir) ||
        !isRealDirectory(logsDir)
      ) {
        continue;
      }
      const transcriptPath = join(logsDir, 'transcript.jsonl');
      try {
        const stats = lstatSync(transcriptPath);
        if (!stats.isSymbolicLink() && stats.isFile()) {
          candidates.push({
            conversationId,
            transcriptPath,
            mtimeMs: stats.mtimeMs,
          });
        }
      } catch {
        // Transcript não existe nesta conversa.
      }
    }
  }

  candidates.sort((a, b) => b.mtimeMs - a.mtimeMs);
  const recent = candidates.slice(0, MAX_DISCOVERED_TRANSCRIPTS);

  const matched: DiscoveredTranscript[] = [];
  for (const item of recent) {
    const sample = readSampleText(item.transcriptPath);
    if (
      sample !== null &&
      textReferencesProjectRoot(sample, projectRootPath, platform)
    ) {
      matched.push(item);
    }
  }
  return matched;
}
