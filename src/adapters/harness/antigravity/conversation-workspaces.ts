import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { statRegularFile } from '../transcript/source-files';

const DATABASE_FILE_NAME = 'conversation_summaries.db';

function parseWorkspacePaths(raw: unknown, platform: string): string[] {
  if (typeof raw !== 'string') {
    return [];
  }
  let uris: unknown;
  try {
    uris = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(uris)) {
    return [];
  }
  const paths: string[] = [];
  for (const uri of uris) {
    try {
      paths.push(fileURLToPath(uri, { windows: platform === 'win32' }));
    } catch {
      // Pasta remota ou endereço que não é de arquivo local.
    }
  }
  return paths;
}

/** Pastas de trabalho que o próprio Antigravity registra para cada conversa. */
export class ConversationWorkspaces {
  readonly #databasePath: string;
  readonly #platform: string;
  #loadedStamp: string | undefined;
  #workspaces = new Map<string, readonly string[]>();

  constructor(productDir: string, platform: string) {
    this.#databasePath = join(productDir, DATABASE_FILE_NAME);
    this.#platform = platform;
  }

  /** `undefined` quando o Antigravity ainda não registrou a conversa. */
  find(conversationId: string): readonly string[] | undefined {
    const known = this.#workspaces.get(conversationId);
    if (known) {
      return known;
    }
    this.#reloadIfChanged();
    return this.#workspaces.get(conversationId);
  }

  #reloadIfChanged(): void {
    const database = statRegularFile(this.#databasePath);
    if (!database) {
      return;
    }
    const wal = statRegularFile(`${this.#databasePath}-wal`);
    const stamp = [database, wal]
      .map((info) => `${info?.mtimeMs}:${info?.fileSize}`)
      .join('|');
    if (stamp === this.#loadedStamp) {
      return;
    }
    this.#loadedStamp = stamp;

    const url = pathToFileURL(this.#databasePath);
    // Sem WAL aberto pelo Antigravity, `immutable` evita criar arquivos ao lado do banco dele.
    const hasLiveWal =
      wal !== null && statRegularFile(`${this.#databasePath}-shm`) !== null;
    url.search = hasLiveWal ? '?mode=ro' : '?immutable=1';
    let connection: DatabaseSync | undefined;
    try {
      connection = new DatabaseSync(url, { readOnly: true });
      const rows = connection
        .prepare(
          'SELECT conversation_id, workspace_uris FROM conversation_summaries;',
        )
        .all();
      this.#workspaces = new Map(
        rows.flatMap((row) => {
          const paths = parseWorkspacePaths(row.workspace_uris, this.#platform);
          return typeof row.conversation_id === 'string' && paths.length > 0
            ? [[row.conversation_id, paths] as const]
            : [];
        }),
      );
    } catch {
      // Banco ocupado ou de outra versão: a atribuição usa o texto do transcript.
    } finally {
      connection?.close();
    }
  }
}
