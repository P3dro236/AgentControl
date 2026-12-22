import { join } from 'node:path';
import {
  listProjectRoots,
  type ProjectRecord,
} from '../../../core/domain/project';
import { isPlainObject, trimNonEmpty } from '../transcript/shaping';
import {
  findInTranscriptHead,
  isPathWithinRoots,
  listDirectory,
  projectRootCandidates,
  statRegularFile,
  type TranscriptParentLink,
  type TranscriptSource,
} from '../transcript/source-files';

const MAX_INSPECTED_ROLLOUTS = 500;
const MAX_SOURCES = 200;
const ROLLOUT_FILE_REGEX = /^rollout-.+\.jsonl$/;
const DATE_SEGMENT_REGEX = /^\d{2,4}$/;
const SAFE_THREAD_ID_REGEX = /^[a-zA-Z0-9_-]+$/;

interface RolloutHeader {
  readonly threadId: string;
  readonly cwd: string;
  readonly parent?: TranscriptParentLink;
}

export interface CodexSubagentOrigin {
  readonly parentThreadId: string;
  readonly nickname?: string;
  readonly role?: string;
  readonly path?: string;
}

/** Lê a origem de subagente em `session_meta` (campo direto ou `source.subagent.thread_spawn`). */
export function readSubagentOrigin(
  meta: Record<string, unknown>,
): CodexSubagentOrigin | undefined {
  const subagent = isPlainObject(meta.source)
    ? meta.source.subagent
    : undefined;
  const spawn =
    isPlainObject(subagent) && isPlainObject(subagent.thread_spawn)
      ? subagent.thread_spawn
      : {};
  const parentThreadId =
    trimNonEmpty(meta.parent_thread_id) ?? trimNonEmpty(spawn.parent_thread_id);
  if (!parentThreadId) {
    return undefined;
  }
  const nickname =
    trimNonEmpty(meta.agent_nickname) ?? trimNonEmpty(spawn.agent_nickname);
  const role = trimNonEmpty(meta.agent_role) ?? trimNonEmpty(spawn.agent_role);
  const path = trimNonEmpty(meta.agent_path) ?? trimNonEmpty(spawn.agent_path);
  return {
    parentThreadId,
    ...(nickname ? { nickname } : {}),
    ...(role ? { role } : {}),
    ...(path ? { path } : {}),
  };
}

function parseHeader(
  record: Record<string, unknown>,
): RolloutHeader | null | undefined {
  if (record.type !== 'session_meta' || !isPlainObject(record.payload)) {
    // Todo rollout atual começa por `session_meta`; sem ele não há projeto a confirmar.
    return null;
  }
  const meta = record.payload;
  const threadId = trimNonEmpty(meta.id);
  const cwd = trimNonEmpty(meta.cwd);
  if (!threadId || !cwd || !SAFE_THREAD_ID_REGEX.test(threadId)) {
    return null;
  }
  const origin = readSubagentOrigin(meta);
  if (!origin || origin.parentThreadId === threadId) {
    return { threadId, cwd };
  }
  const occurredAt =
    trimNonEmpty(record.timestamp) ?? trimNonEmpty(meta.timestamp);
  const taskName = origin.path?.split('/').pop();
  return {
    threadId,
    cwd,
    parent: {
      parentSessionId: origin.parentThreadId,
      role: taskName || origin.nickname || origin.role || 'subagent',
      typeName: origin.role ?? 'subagent',
      ...(occurredAt ? { occurredAt } : {}),
    },
  };
}

/**
 * Localiza rollouts em `<codexHome>/sessions/AAAA/MM/DD/rollout-*.jsonl` e
 * `<codexHome>/archived_sessions/`, confirmando o projeto pelo `cwd` do `session_meta`.
 */
export class CodexSessionDiscovery {
  readonly #codexHome: string;
  readonly #platform: string;
  readonly #headers = new Map<string, RolloutHeader | null>();

  constructor(codexHome: string, platform: string = process.platform) {
    this.#codexHome = codexHome;
    this.#platform = platform;
  }

  discover(project: ProjectRecord): readonly TranscriptSource[] {
    const roots = listProjectRoots(project).flatMap(projectRootCandidates);
    const byThreadId = new Map<string, TranscriptSource>();
    for (const rollout of this.#listRecentRollouts()) {
      if (byThreadId.size >= MAX_SOURCES) {
        break;
      }
      const header = this.#readHeader(rollout.transcriptPath);
      if (
        !header ||
        byThreadId.has(header.threadId) ||
        !isPathWithinRoots(header.cwd, roots, this.#platform)
      ) {
        continue;
      }
      byThreadId.set(header.threadId, {
        sessionId: header.threadId,
        ...rollout,
        ...(header.parent ? { parent: header.parent } : {}),
      });
    }
    // Pais antes dos filhos, para que a sessão-pai exista ao registrar a delegação.
    return [...byThreadId.values()].sort(
      (a, b) => Number(Boolean(a.parent)) - Number(Boolean(b.parent)),
    );
  }

  #listRecentRollouts(): readonly {
    readonly transcriptPath: string;
    readonly mtimeMs: number;
    readonly fileSize: number;
  }[] {
    const rollouts: Array<{
      transcriptPath: string;
      mtimeMs: number;
      fileSize: number;
    }> = [];
    const visit = (directory: string, remainingLevels: number): void => {
      for (const name of listDirectory(directory)) {
        const entryPath = join(directory, name);
        if (ROLLOUT_FILE_REGEX.test(name)) {
          const info = statRegularFile(entryPath);
          if (info) {
            rollouts.push({ transcriptPath: entryPath, ...info });
          }
        } else if (remainingLevels > 0 && DATE_SEGMENT_REGEX.test(name)) {
          visit(entryPath, remainingLevels - 1);
        }
      }
    };
    visit(join(this.#codexHome, 'sessions'), 3);
    visit(join(this.#codexHome, 'archived_sessions'), 0);
    rollouts.sort((a, b) => b.mtimeMs - a.mtimeMs);
    return rollouts.slice(0, MAX_INSPECTED_ROLLOUTS);
  }

  #readHeader(transcriptPath: string): RolloutHeader | null | undefined {
    const cached = this.#headers.get(transcriptPath);
    if (cached !== undefined) {
      return cached;
    }
    const header = findInTranscriptHead(
      transcriptPath,
      parseHeader,
      this.#platform,
    );
    // `undefined` = primeira linha ainda incompleta; tenta de novo no próximo ciclo.
    if (header !== undefined) {
      this.#headers.set(transcriptPath, header);
    }
    return header;
  }
}
