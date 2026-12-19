import { type FSWatcher, lstatSync, readdirSync, watch } from 'node:fs';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import {
  CANONICAL_EVENT_TYPES,
  type FileChange,
  type IngestEventInput,
} from '../../core/events';
import { computeFileSha256 } from './hash';

const DEFAULT_IGNORED_DIRS = new Set([
  '.git',
  'node_modules',
  'out',
  'dist',
  'coverage',
  '.venv',
  'venv',
  'target',
  '.next',
  '.nuxt',
  '.turbo',
  '.cache',
  'build',
  '__pycache__',
  '.gradle',
  '.idea',
]);
const DEFAULT_IGNORED_SUFFIXES = ['.sqlite', '.sqlite-wal', '.sqlite-shm'];
const DEFAULT_DEBOUNCE_MS = 80;
const DEFAULT_MAX_WAIT_MS = 500;
const MAX_SCAN_DEPTH = 12;
const MAX_TRACKED_FILES = 15_000;
const MAX_BASELINE_HASH_FILES = 500;
const MAX_PENDING_PATHS = 2_000;
const MAX_TRANSIENT_RETRIES = 3;
const ADAPTER_VERSION = '0.1.0';

interface FileSnapshot {
  readonly size: number;
  readonly mtimeMs: number;
  readonly sha256?: string;
}

export interface LocalFileObserverOptions {
  readonly projectId: string;
  readonly rootPath: string;
  readonly debounceMs?: number;
  readonly maxWaitMs?: number;
  readonly maxHashBytes?: number;
  readonly onEvents: (events: readonly IngestEventInput[]) => void;
  readonly onError?: (error: unknown) => void;
  readonly onFatalError?: (error: unknown) => void;
  readonly now?: () => Date;
}

function toPosixRelative(rootAbs: string, targetAbs: string): string | null {
  const rel = relative(rootAbs, targetAbs);
  if (
    rel.length === 0 ||
    rel === '..' ||
    rel.startsWith(`..${sep}`) ||
    isAbsolute(rel)
  ) {
    return null;
  }
  return rel.replace(/\\/g, '/');
}

function isIgnoredRelativePath(relPosix: string): boolean {
  const segments = relPosix.split('/');
  for (const segment of segments) {
    if (DEFAULT_IGNORED_DIRS.has(segment)) {
      return true;
    }
  }
  const lower = relPosix.toLowerCase();
  return DEFAULT_IGNORED_SUFFIXES.some((suffix) => lower.endsWith(suffix));
}

export class LocalFileObserver {
  readonly #projectId: string;
  readonly #rootAbs: string;
  readonly #debounceMs: number;
  readonly #maxWaitMs: number;
  readonly #maxHashBytes: number | undefined;
  readonly #onEvents: (events: readonly IngestEventInput[]) => void;
  readonly #onError: (error: unknown) => void;
  readonly #onFatalError?: (error: unknown) => void;
  readonly #now: () => Date;

  readonly #knownFiles = new Map<string, FileSnapshot>();
  readonly #watchers = new Map<string, FSWatcher>();
  readonly #pendingPaths = new Set<string>();
  readonly #transientRetries = new Map<string, number>();
  #flushTimer: ReturnType<typeof setTimeout> | null = null;
  #maxWaitTimer: ReturnType<typeof setTimeout> | null = null;
  #running = false;
  #recursiveSupported = true;
  #fullRescanPending = false;

  constructor(options: LocalFileObserverOptions) {
    this.#projectId = options.projectId;
    this.#rootAbs = resolve(options.rootPath);
    this.#debounceMs = options.debounceMs ?? DEFAULT_DEBOUNCE_MS;
    this.#maxWaitMs = options.maxWaitMs ?? DEFAULT_MAX_WAIT_MS;
    this.#maxHashBytes = options.maxHashBytes;
    this.#onEvents = options.onEvents;
    this.#onError =
      options.onError ??
      ((error: unknown) => {
        const detail = error instanceof Error ? error.message : String(error);
        process.stderr.write(`[FileObserver:${this.#projectId}] ${detail}\n`);
      });
    this.#onFatalError = options.onFatalError;
    this.#now = options.now ?? (() => new Date());
  }

  start(): void {
    if (this.#running) {
      return;
    }
    this.#running = true;
    this.#scanDirectory(this.#rootAbs, true, 0, {
      filesSeen: 0,
      hashedCount: 0,
    });

    try {
      const watcher = watch(
        this.#rootAbs,
        { recursive: true },
        (_eventType, filename) => {
          this.#handleRawWatchEvent(this.#rootAbs, filename);
        },
      );
      watcher.on('error', (error) => this.#handleFatalWatcherError(error));
      this.#watchers.set(this.#rootAbs, watcher);
      this.#recursiveSupported = true;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException | undefined)?.code;
      if (code !== 'ERR_FEATURE_UNAVAILABLE_ON_PLATFORM') {
        this.#running = false;
        throw error;
      }
      this.#recursiveSupported = false;
      this.#attachNonRecursiveWatchers(this.#rootAbs);
    }
  }

  #handleFatalWatcherError(error: unknown): void {
    if (!this.#running) {
      return;
    }
    this.stop();
    this.#onError(error);
    this.#onFatalError?.(error);
  }

  stop(): void {
    if (!this.#running && this.#watchers.size === 0) {
      return;
    }
    this.#running = false;
    if (this.#flushTimer) {
      clearTimeout(this.#flushTimer);
      this.#flushTimer = null;
    }
    if (this.#maxWaitTimer) {
      clearTimeout(this.#maxWaitTimer);
      this.#maxWaitTimer = null;
    }
    this.#pendingPaths.clear();
    this.#transientRetries.clear();
    for (const watcher of this.#watchers.values()) {
      try {
        watcher.close();
      } catch {
        // Ignora erro ao encerrar watcher já fechado.
      }
    }
    this.#watchers.clear();
  }

  #attachNonRecursiveWatchers(dirAbs: string): void {
    if (this.#watchers.has(dirAbs)) {
      return;
    }
    try {
      const watcher = watch(dirAbs, (_eventType, filename) => {
        this.#handleRawWatchEvent(dirAbs, filename);
      });
      watcher.on('error', (error) => {
        if (dirAbs === this.#rootAbs) {
          this.#handleFatalWatcherError(error);
          return;
        }
        try {
          watcher.close();
        } catch {
          // Ignora erro ao fechar watcher de subdiretório.
        }
        this.#watchers.delete(dirAbs);
        this.#onError(error);
      });
      this.#watchers.set(dirAbs, watcher);
    } catch (error) {
      this.#onError(error);
      return;
    }

    let entries: string[] = [];
    try {
      entries = readdirSync(dirAbs);
    } catch {
      return;
    }

    for (const entry of entries) {
      const childAbs = join(dirAbs, entry);
      const relPosix = toPosixRelative(this.#rootAbs, childAbs);
      if (!relPosix || isIgnoredRelativePath(relPosix)) {
        continue;
      }
      try {
        const stats = lstatSync(childAbs);
        if (stats.isSymbolicLink()) {
          continue;
        }
        if (stats.isDirectory()) {
          this.#attachNonRecursiveWatchers(childAbs);
        }
      } catch {
        // Subdiretório removido durante o scan.
      }
    }
  }

  #scanDirectory(
    dirAbs: string,
    populateBaseline: boolean,
    depth = 0,
    budget: { filesSeen: number; hashedCount: number } = {
      filesSeen: 0,
      hashedCount: 0,
    },
  ): Set<string> {
    const found = new Set<string>();
    if (depth > MAX_SCAN_DEPTH || budget.filesSeen >= MAX_TRACKED_FILES) {
      return found;
    }
    let entries: string[] = [];
    try {
      entries = readdirSync(dirAbs);
    } catch {
      return found;
    }

    for (const entry of entries) {
      if (budget.filesSeen >= MAX_TRACKED_FILES) {
        break;
      }
      const childAbs = join(dirAbs, entry);
      const relPosix = toPosixRelative(this.#rootAbs, childAbs);
      if (!relPosix || isIgnoredRelativePath(relPosix)) {
        continue;
      }
      try {
        const stats = lstatSync(childAbs);
        if (stats.isSymbolicLink()) {
          continue;
        }
        if (stats.isDirectory()) {
          const nested = this.#scanDirectory(
            childAbs,
            populateBaseline,
            depth + 1,
            budget,
          );
          for (const item of nested) {
            found.add(item);
          }
        } else if (stats.isFile()) {
          budget.filesSeen += 1;
          found.add(relPosix);
          if (populateBaseline) {
            const shouldHash = budget.hashedCount < MAX_BASELINE_HASH_FILES;
            const sha256 = shouldHash
              ? computeFileSha256(childAbs, this.#maxHashBytes)
              : undefined;
            if (shouldHash) {
              budget.hashedCount += 1;
            }
            this.#knownFiles.set(relPosix, {
              size: stats.size,
              mtimeMs: stats.mtimeMs,
              ...(sha256 !== undefined ? { sha256 } : {}),
            });
          }
        }
      } catch {
        // Arquivo removido durante a leitura.
      }
    }
    return found;
  }

  #handleRawWatchEvent(
    baseDirAbs: string,
    filename: string | Buffer | null,
  ): void {
    if (!this.#running) {
      return;
    }
    if (!filename) {
      this.#fullRescanPending = true;
      this.#scheduleFlush();
      return;
    }

    const nameStr =
      typeof filename === 'string' ? filename : filename.toString('utf8');
    const targetAbs = resolve(baseDirAbs, nameStr);
    const relPosix = toPosixRelative(this.#rootAbs, targetAbs);
    if (!relPosix || isIgnoredRelativePath(relPosix)) {
      return;
    }

    if (this.#pendingPaths.size >= MAX_PENDING_PATHS) {
      this.#fullRescanPending = true;
      this.#pendingPaths.clear();
    } else {
      this.#pendingPaths.add(relPosix);
    }
    this.#scheduleFlush();
  }

  #scheduleFlush(): void {
    if (this.#flushTimer) {
      clearTimeout(this.#flushTimer);
    }
    const triggerFlush = () => {
      if (this.#flushTimer) {
        clearTimeout(this.#flushTimer);
        this.#flushTimer = null;
      }
      if (this.#maxWaitTimer) {
        clearTimeout(this.#maxWaitTimer);
        this.#maxWaitTimer = null;
      }
      if (this.#running) {
        this.#flushPending();
      }
    };
    this.#flushTimer = setTimeout(triggerFlush, this.#debounceMs);
    if (!this.#maxWaitTimer) {
      this.#maxWaitTimer = setTimeout(triggerFlush, this.#maxWaitMs);
    }
  }

  #flushPending(): void {
    const candidates = new Set(this.#pendingPaths);
    this.#pendingPaths.clear();

    if (this.#fullRescanPending) {
      this.#fullRescanPending = false;
      const diskFiles = this.#scanDirectory(this.#rootAbs, false);
      for (const path of diskFiles) {
        candidates.add(path);
      }
      for (const path of this.#knownFiles.keys()) {
        candidates.add(path);
      }
    }

    const created: Array<{ path: string; snapshot: FileSnapshot }> = [];
    const deleted: Array<{ path: string; previous: FileSnapshot }> = [];
    const modified: Array<{
      path: string;
      previous: FileSnapshot;
      next: FileSnapshot;
    }> = [];

    const retryLater = new Set<string>();
    for (const relPosix of candidates) {
      const absPath = join(this.#rootAbs, relPosix.split('/').join(sep));
      const previous = this.#knownFiles.get(relPosix);

      let stats: ReturnType<typeof lstatSync> | null = null;
      let transientError = false;
      try {
        stats = lstatSync(absPath);
      } catch (error) {
        const code = (error as NodeJS.ErrnoException | undefined)?.code;
        if (code === 'EBUSY' || code === 'EPERM' || code === 'EACCES') {
          transientError = true;
        } else if (code !== 'ENOENT' && code !== 'ENOTDIR') {
          continue;
        }
        stats = null;
      }

      if (transientError) {
        const attempts = (this.#transientRetries.get(relPosix) ?? 0) + 1;
        if (attempts <= MAX_TRANSIENT_RETRIES) {
          this.#transientRetries.set(relPosix, attempts);
          retryLater.add(relPosix);
        } else {
          this.#transientRetries.delete(relPosix);
        }
        continue;
      }
      this.#transientRetries.delete(relPosix);

      if (stats?.isSymbolicLink()) {
        if (previous) {
          this.#knownFiles.delete(relPosix);
          deleted.push({ path: relPosix, previous });
        }
        continue;
      }

      if (stats?.isDirectory()) {
        if (previous) {
          this.#knownFiles.delete(relPosix);
          deleted.push({ path: relPosix, previous });
        }
        if (!this.#recursiveSupported) {
          this.#attachNonRecursiveWatchers(absPath);
        }
        const nested = this.#scanDirectory(absPath, false);
        for (const nestedPath of nested) {
          candidates.add(nestedPath);
        }
        continue;
      }

      if (!stats?.isFile()) {
        if (previous) {
          this.#knownFiles.delete(relPosix);
          deleted.push({ path: relPosix, previous });
          continue;
        }
        const dirPrefix = `${relPosix}/`;
        for (const [knownPath, knownSnap] of [...this.#knownFiles.entries()]) {
          if (knownPath.startsWith(dirPrefix)) {
            this.#knownFiles.delete(knownPath);
            deleted.push({ path: knownPath, previous: knownSnap });
          }
        }
        for (const [watchedDir, watcher] of [...this.#watchers.entries()]) {
          const watchedRel = toPosixRelative(this.#rootAbs, watchedDir);
          if (watchedRel === relPosix || watchedRel?.startsWith(dirPrefix)) {
            try {
              watcher.close();
            } catch {
              // Ignora watcher já fechado.
            }
            this.#watchers.delete(watchedDir);
          }
        }
        continue;
      }

      const sha256 = computeFileSha256(absPath, this.#maxHashBytes);
      const next: FileSnapshot = {
        size: stats.size,
        mtimeMs: stats.mtimeMs,
        ...(sha256 !== undefined ? { sha256 } : {}),
      };

      if (!previous) {
        this.#knownFiles.set(relPosix, next);
        created.push({ path: relPosix, snapshot: next });
        continue;
      }

      const changed =
        previous.sha256 !== undefined && next.sha256 !== undefined
          ? previous.sha256 !== next.sha256
          : previous.size !== next.size || previous.mtimeMs !== next.mtimeMs;

      this.#knownFiles.set(relPosix, next);
      if (changed) {
        modified.push({ path: relPosix, previous, next });
      }
    }

    const nowIso = this.#now().toISOString();
    const events: IngestEventInput[] = [];

    // Detecta renomeação inferida apenas quando houver hash único não vazio no mesmo lote.
    const deletedByHash = new Map<
      string,
      Array<{ path: string; previous: FileSnapshot }>
    >();
    for (const item of deleted) {
      if (item.previous.sha256 && item.previous.size > 0) {
        const list = deletedByHash.get(item.previous.sha256) ?? [];
        list.push(item);
        deletedByHash.set(item.previous.sha256, list);
      }
    }

    const matchedDeletedPaths = new Set<string>();
    const matchedCreatedPaths = new Set<string>();

    const createdByHash = new Map<
      string,
      Array<{ path: string; snapshot: FileSnapshot }>
    >();
    for (const item of created) {
      if (item.snapshot.sha256 && item.snapshot.size > 0) {
        const list = createdByHash.get(item.snapshot.sha256) ?? [];
        list.push(item);
        createdByHash.set(item.snapshot.sha256, list);
      }
    }

    for (const [hash, delList] of deletedByHash.entries()) {
      const creList = createdByHash.get(hash);
      if (delList.length === 1 && creList && creList.length === 1) {
        const delItem = delList[0];
        const creItem = creList[0];
        if (delItem && creItem) {
          matchedDeletedPaths.add(delItem.path);
          matchedCreatedPaths.add(creItem.path);
          events.push(
            this.#toEvent(
              CANONICAL_EVENT_TYPES.FILE_RENAMED,
              {
                path: creItem.path,
                previousPath: delItem.path,
                change: 'renamed',
                source: 'filesystem',
                beforeHash: hash,
                afterHash: hash,
              },
              'inferred',
              nowIso,
            ),
          );
        }
      }
    }

    for (const item of created) {
      if (matchedCreatedPaths.has(item.path)) {
        continue;
      }
      events.push(
        this.#toEvent(
          CANONICAL_EVENT_TYPES.FILE_CREATED,
          {
            path: item.path,
            change: 'created',
            source: 'filesystem',
            ...(item.snapshot.sha256 !== undefined
              ? { afterHash: item.snapshot.sha256 }
              : {}),
          },
          'native',
          nowIso,
        ),
      );
    }

    for (const item of modified) {
      events.push(
        this.#toEvent(
          CANONICAL_EVENT_TYPES.FILE_MODIFIED,
          {
            path: item.path,
            change: 'modified',
            source: 'filesystem',
            ...(item.previous.sha256 !== undefined
              ? { beforeHash: item.previous.sha256 }
              : {}),
            ...(item.next.sha256 !== undefined
              ? { afterHash: item.next.sha256 }
              : {}),
          },
          'native',
          nowIso,
        ),
      );
    }

    for (const item of deleted) {
      if (matchedDeletedPaths.has(item.path)) {
        continue;
      }
      events.push(
        this.#toEvent(
          CANONICAL_EVENT_TYPES.FILE_DELETED,
          {
            path: item.path,
            change: 'deleted',
            source: 'filesystem',
            ...(item.previous.sha256 !== undefined
              ? { beforeHash: item.previous.sha256 }
              : {}),
          },
          'native',
          nowIso,
        ),
      );
    }

    if (events.length > 0) {
      try {
        this.#onEvents(events);
      } catch (error) {
        this.#onError(error);
      }
    }

    if (retryLater.size > 0 && this.#running) {
      for (const path of retryLater) {
        this.#pendingPaths.add(path);
      }
      this.#scheduleFlush();
    }
  }

  #toEvent(
    type: string,
    payload: FileChange,
    fidelity: 'native' | 'inferred',
    nowIso: string,
  ): IngestEventInput {
    return {
      source: {
        harness: 'filesystem',
        adapterVersion: ADAPTER_VERSION,
        sourcePath: payload.path,
      },
      projectId: this.#projectId,
      occurredAt: nowIso,
      receivedAt: nowIso,
      type,
      data: { ...payload },
      fidelity,
    };
  }
}
