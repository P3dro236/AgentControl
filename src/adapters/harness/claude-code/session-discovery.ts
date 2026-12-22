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
  listHarnessDirectory,
  projectRootCandidates,
  readSmallJsonObject,
  statRegularFile,
  type TranscriptSource,
} from '../transcript/source-files';

const MAX_SESSIONS = 50;
/** Fluxos de trabalho gravam subagentes em subpastas de `subagents/`. */
const MAX_SUBAGENT_DEPTH = 3;
const SESSION_FILE_REGEX =
  /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.jsonl$/i;
const SUBAGENT_FILE_REGEX = /^agent-([a-zA-Z0-9_-]+)\.jsonl$/;
/** O Claude Code trunca nomes de diretório longos; comparar só o prefixo evita perdê-los. */
const MAX_COMPARED_DIR_CHARS = 150;

interface SubagentHead {
  readonly sessionId?: string;
  readonly occurredAt?: string;
}

interface CachedCwd {
  readonly cwd: string | undefined;
  readonly fileSize: number;
}

interface CachedMetadata {
  readonly mtimeMs: number;
  readonly fileSize: number;
  readonly value: Record<string, unknown> | undefined;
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
  readonly #cwdByPath = new Map<string, CachedCwd>();
  readonly #metadataByPath = new Map<string, CachedMetadata>();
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

    for (const name of listHarnessDirectory(this.#projectsDir)) {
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
          const cwd = info
            ? this.#findProjectCwd(
                project.id,
                transcriptPath,
                info.fileSize,
                roots,
              )
            : undefined;
          if (info && cwd) {
            sessions.push({
              sessionId,
              transcriptPath,
              directory,
              cwd,
              ...info,
            });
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
      for (const subagent of this.#listSubagents(
        subagentsDir,
        session.sessionId,
        MAX_SUBAGENT_DEPTH,
      )) {
        sources.push({ ...subagent, cwd: session.cwd });
      }
    }
    for (const subagent of flatSubagents) {
      if (subagent.parent && recentIds.has(subagent.parent.parentSessionId)) {
        sources.push(subagent);
      }
    }
    return sources;
  }

  #listSubagents(
    directory: string,
    ownerSessionId: string,
    remainingLevels: number,
  ): TranscriptSource[] {
    const found: TranscriptSource[] = [];
    for (const name of listDirectory(directory)) {
      const subagent = this.#readSubagent(directory, name, ownerSessionId);
      if (subagent) {
        found.push(subagent);
      } else if (remainingLevels > 1 && !name.includes('.')) {
        found.push(
          ...this.#listSubagents(
            join(directory, name),
            ownerSessionId,
            remainingLevels - 1,
          ),
        );
      }
    }
    return found;
  }

  /**
   * Primeira pasta de trabalho da sessão que fica dentro do projeto: a sessão pode começar
   * em outra pasta e entrar nele depois.
   */
  #findProjectCwd(
    projectId: string,
    transcriptPath: string,
    fileSize: number,
    roots: readonly string[],
  ): string | undefined {
    const key = `${projectId}:${roots.join('|')}:${transcriptPath}`;
    const cached = this.#cwdByPath.get(key);
    if (cached && (cached.cwd || cached.fileSize === fileSize)) {
      return cached.cwd;
    }
    const cwd = findInTranscriptHead(
      transcriptPath,
      (record) => {
        const candidate = trimNonEmpty(record.cwd);
        return candidate && isPathWithinRoots(candidate, roots, this.#platform)
          ? candidate
          : undefined;
      },
      this.#platform,
    );
    this.#cwdByPath.set(key, { cwd, fileSize });
    return cwd;
  }

  /** Os metadados são reescritos ao fim do subagente; relê só quando o arquivo muda. */
  #readMetadata(metadataPath: string): Record<string, unknown> | undefined {
    const info = statRegularFile(metadataPath);
    if (!info) {
      return undefined;
    }
    const cached = this.#metadataByPath.get(metadataPath);
    if (cached?.mtimeMs === info.mtimeMs && cached.fileSize === info.fileSize) {
      return cached.value;
    }
    const value = readSmallJsonObject(metadataPath, this.#platform);
    if (value) {
      this.#metadataByPath.set(metadataPath, { ...info, value });
    }
    return value;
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
    const meta = this.#readMetadata(
      join(directory, `agent-${agentId}.meta.json`),
    );
    const invocationId = trimNonEmpty(meta?.toolUseId);
    // Um subagente retomado mantém as marcas do encerramento anterior.
    const ended =
      meta?.revivedAt !== undefined
        ? undefined
        : meta?.finished === true
          ? 'finished'
          : meta?.stoppedByUser === true
            ? 'stopped'
            : undefined;
    const typeName = trimNonEmpty(meta?.agentType);
    return {
      sessionId: agentId,
      transcriptPath,
      ...info,
      ...(ended ? { ended } : {}),
      parent: {
        // `parentAgentId` só existe quando outro subagente fez a delegação.
        parentSessionId: trimNonEmpty(meta?.parentAgentId) ?? sessionId,
        role: trimNonEmpty(meta?.description) ?? typeName ?? 'subagent',
        ...(typeName ? { typeName } : {}),
        ...(head.occurredAt ? { occurredAt: head.occurredAt } : {}),
        ...(invocationId ? { invocationId } : {}),
        ...(meta ? {} : { provisional: true }),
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
