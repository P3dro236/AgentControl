import { join } from 'node:path';
import {
  listProjectRoots,
  type ProjectRecord,
} from '../../../core/domain/project';
import { trimNonEmpty } from '../transcript/shaping';
import {
  findInTranscriptHead,
  isPathWithinRoots,
  isRealDirectory,
  listDirectory,
  projectRootCandidates,
  readSmallJsonObject,
  statRegularFile,
  type TranscriptSource,
} from '../transcript/source-files';

const MAX_SESSIONS = 50;
const SESSION_FILE_REGEX =
  /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.jsonl$/i;
const SUBAGENT_FILE_REGEX = /^agent-([a-zA-Z0-9_-]+)\.jsonl$/;
/** O Claude Code trunca nomes de diretório longos; comparar só o prefixo evita perdê-los. */
const MAX_COMPARED_DIR_CHARS = 150;

interface SubagentHead {
  readonly sessionId?: string;
  readonly occurredAt?: string;
}

function encodeProjectDirectory(rootPath: string): string {
  return rootPath
    .replace(/[^a-zA-Z0-9]/g, '-')
    .slice(0, MAX_COMPARED_DIR_CHARS)
    .toLowerCase();
}

/**
 * Localiza transcripts em `<configDir>/projects/<projeto>/<sessão>.jsonl` e subagentes em
 * `<sessão>/subagents/agent-<id>.jsonl`. O nome do diretório só filtra candidatos: quem
 * confirma o projeto é o `cwd` gravado no próprio transcript.
 */
export class ClaudeCodeSessionDiscovery {
  readonly #projectsDir: string;
  readonly #platform: string;
  readonly #cwdByPath = new Map<string, string>();
  readonly #subagentHeads = new Map<string, SubagentHead>();

  constructor(configDir: string, platform: string = process.platform) {
    this.#projectsDir = join(configDir, 'projects');
    this.#platform = platform;
  }

  discover(project: ProjectRecord): readonly TranscriptSource[] {
    const roots = listProjectRoots(project).flatMap(projectRootCandidates);
    const prefixes = roots.map(encodeProjectDirectory);
    const sessions: Array<TranscriptSource & { readonly directory: string }> =
      [];
    const flatSubagents: TranscriptSource[] = [];

    for (const name of listDirectory(this.#projectsDir)) {
      const lowered = name.toLowerCase();
      if (!prefixes.some((prefix) => lowered.startsWith(prefix))) {
        continue;
      }
      const directory = join(this.#projectsDir, name);
      for (const fileName of listDirectory(directory)) {
        const transcriptPath = join(directory, fileName);
        const sessionId = SESSION_FILE_REGEX.exec(fileName)?.[1];
        if (sessionId) {
          const info = statRegularFile(transcriptPath);
          const cwd = info ? this.#readCwd(transcriptPath) : undefined;
          if (info && cwd && isPathWithinRoots(cwd, roots, this.#platform)) {
            sessions.push({ sessionId, transcriptPath, directory, ...info });
          }
          continue;
        }
        // Versões antigas gravam subagentes ao lado da sessão, sem metadados.
        const subagent = this.#readSubagent(directory, fileName);
        if (subagent) {
          flatSubagents.push(subagent);
        }
      }
    }

    sessions.sort((a, b) => b.mtimeMs - a.mtimeMs);
    const recent = sessions.slice(0, MAX_SESSIONS);
    const recentIds = new Set(recent.map(({ sessionId }) => sessionId));
    const sources: TranscriptSource[] = [];
    for (const { directory, ...session } of recent) {
      sources.push(session);
      const subagentsDir = join(directory, session.sessionId, 'subagents');
      if (!isRealDirectory(join(directory, session.sessionId))) {
        continue;
      }
      for (const fileName of listDirectory(subagentsDir)) {
        const subagent = this.#readSubagent(
          subagentsDir,
          fileName,
          session.sessionId,
        );
        if (subagent) {
          sources.push(subagent);
        }
      }
    }
    for (const subagent of flatSubagents) {
      if (subagent.parent && recentIds.has(subagent.parent.parentSessionId)) {
        sources.push(subagent);
      }
    }
    return sources;
  }

  #readCwd(transcriptPath: string): string | undefined {
    const cached = this.#cwdByPath.get(transcriptPath);
    if (cached) {
      return cached;
    }
    const cwd = findInTranscriptHead(
      transcriptPath,
      (record) => trimNonEmpty(record.cwd),
      this.#platform,
    );
    if (cwd) {
      this.#cwdByPath.set(transcriptPath, cwd);
    }
    return cwd;
  }

  #readSubagent(
    directory: string,
    fileName: string,
    ownerSessionId?: string,
  ): TranscriptSource | null {
    const agentId = SUBAGENT_FILE_REGEX.exec(fileName)?.[1];
    if (!agentId) {
      return null;
    }
    const transcriptPath = join(directory, fileName);
    const info = statRegularFile(transcriptPath);
    const head = info ? this.#readSubagentHead(transcriptPath) : undefined;
    const sessionId = ownerSessionId ?? head?.sessionId;
    if (!info || !head || !sessionId) {
      return null;
    }
    const meta = readSmallJsonObject(
      join(directory, `agent-${agentId}.meta.json`),
      this.#platform,
    );
    const typeName = trimNonEmpty(meta?.agentType);
    return {
      sessionId: agentId,
      transcriptPath,
      ...info,
      parent: {
        // `parentAgentId` só existe quando outro subagente fez a delegação.
        parentSessionId: trimNonEmpty(meta?.parentAgentId) ?? sessionId,
        role: trimNonEmpty(meta?.description) ?? typeName ?? 'subagent',
        ...(typeName ? { typeName } : {}),
        ...(head.occurredAt ? { occurredAt: head.occurredAt } : {}),
      },
    };
  }

  #readSubagentHead(transcriptPath: string): SubagentHead | undefined {
    const cached = this.#subagentHeads.get(transcriptPath);
    if (cached) {
      return cached;
    }
    const head = findInTranscriptHead<SubagentHead>(
      transcriptPath,
      (record) => {
        if (record.type !== 'user' && record.type !== 'assistant') {
          return undefined;
        }
        const sessionId = trimNonEmpty(record.sessionId);
        const occurredAt = trimNonEmpty(record.timestamp);
        return {
          ...(sessionId ? { sessionId } : {}),
          ...(occurredAt ? { occurredAt } : {}),
        };
      },
      this.#platform,
    );
    if (head) {
      this.#subagentHeads.set(transcriptPath, head);
    }
    return head;
  }
}
