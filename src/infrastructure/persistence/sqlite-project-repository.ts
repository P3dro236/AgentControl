import type { MemoryLocation, ProjectRecord } from '../../core/domain/project';
import type { ProjectRepositoryPort } from '../../core/ports/persistence-port';
import type { SqliteDatabase } from './sqlite-database';

interface RawProjectRow {
  readonly id?: unknown;
  readonly name?: unknown;
  readonly root_path?: unknown;
  readonly previous_root_paths_json?: unknown;
  readonly memory_location?: unknown;
  readonly created_at?: unknown;
  readonly updated_at?: unknown;
}

function isMemoryLocation(value: unknown): value is MemoryLocation {
  return value === 'project' || value === 'central';
}

function parsePreviousRoots(value: unknown): readonly string[] {
  if (typeof value !== 'string') {
    return [];
  }
  try {
    const parsed: unknown = JSON.parse(value);
    return Array.isArray(parsed)
      ? parsed.filter((item): item is string => typeof item === 'string')
      : [];
  } catch {
    return [];
  }
}

function mapProjectRow(row: RawProjectRow): ProjectRecord {
  if (
    typeof row.id !== 'string' ||
    typeof row.name !== 'string' ||
    typeof row.root_path !== 'string' ||
    !isMemoryLocation(row.memory_location) ||
    typeof row.created_at !== 'string' ||
    typeof row.updated_at !== 'string'
  ) {
    throw new Error('Registro invalido encontrado na tabela projects.');
  }

  const previousRootPaths = parsePreviousRoots(row.previous_root_paths_json);
  return {
    id: row.id,
    name: row.name,
    rootPath: row.root_path,
    ...(previousRootPaths.length > 0 ? { previousRootPaths } : {}),
    memoryLocation: row.memory_location,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function assertNonEmpty(value: string, fieldName: string): void {
  if (value.trim().length === 0) {
    throw new Error(`O campo ${fieldName} do projeto nao pode estar vazio.`);
  }
}

export class SqliteProjectRepository implements ProjectRepositoryPort {
  readonly #db: SqliteDatabase;

  constructor(db: SqliteDatabase) {
    this.#db = db;
  }

  listAll(): readonly ProjectRecord[] {
    const rows = this.#db.connection
      .prepare(
        'SELECT id, name, root_path, previous_root_paths_json, memory_location, created_at, updated_at FROM projects ORDER BY updated_at DESC, name ASC;',
      )
      .all() as RawProjectRow[];

    return rows.map(mapProjectRow);
  }

  findById(id: string): ProjectRecord | null {
    assertNonEmpty(id, 'id');
    const row = this.#db.connection
      .prepare(
        'SELECT id, name, root_path, previous_root_paths_json, memory_location, created_at, updated_at FROM projects WHERE id = ?;',
      )
      .get(id) as RawProjectRow | undefined;

    return row ? mapProjectRow(row) : null;
  }

  findByRootPath(rootPath: string): ProjectRecord | null {
    assertNonEmpty(rootPath, 'rootPath');
    const row = this.#db.connection
      .prepare(
        'SELECT id, name, root_path, previous_root_paths_json, memory_location, created_at, updated_at FROM projects WHERE root_path = ?;',
      )
      .get(rootPath) as RawProjectRow | undefined;

    return row ? mapProjectRow(row) : null;
  }

  save(project: ProjectRecord): void {
    assertNonEmpty(project.id, 'id');
    assertNonEmpty(project.name, 'name');
    assertNonEmpty(project.rootPath, 'rootPath');
    assertNonEmpty(project.createdAt, 'createdAt');
    assertNonEmpty(project.updatedAt, 'updatedAt');

    if (!isMemoryLocation(project.memoryLocation)) {
      throw new Error('Localizacao de memoria invalida para o projeto.');
    }

    this.#db.connection
      .prepare(
        `INSERT INTO projects (id, name, root_path, previous_root_paths_json, memory_location, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           name = excluded.name,
           root_path = excluded.root_path,
           previous_root_paths_json = excluded.previous_root_paths_json,
           memory_location = excluded.memory_location,
           updated_at = excluded.updated_at;`,
      )
      .run(
        project.id,
        project.name,
        project.rootPath,
        JSON.stringify(project.previousRootPaths ?? []),
        project.memoryLocation,
        project.createdAt,
        project.updatedAt,
      );
  }

  absorbInto(sourceId: string, target: ProjectRecord): void {
    assertNonEmpty(sourceId, 'id');
    if (sourceId === target.id) {
      throw new Error('Um projeto nao pode ser unido a ele mesmo.');
    }
    const conn = this.#db.connection;
    // `dedup_key` e `source_key` contêm o id do projeto: sem trocá-lo, uma releitura duplicaria tudo.
    // `OR IGNORE` mantém o registro do destino quando os dois têm o mesmo; o resto cai em cascata.
    conn
      .prepare('UPDATE sessions SET project_id = ? WHERE project_id = ?;')
      .run(target.id, sourceId);
    conn
      .prepare(
        `UPDATE OR IGNORE events
         SET project_id = ?, dedup_key = REPLACE(dedup_key, ?, ?)
         WHERE project_id = ?;`,
      )
      .run(
        target.id,
        JSON.stringify(sourceId),
        JSON.stringify(target.id),
        sourceId,
      );
    conn
      .prepare(
        `UPDATE OR IGNORE usage_records
         SET project_id = ?, dedup_key = REPLACE(dedup_key, ?, ?)
         WHERE project_id = ?;`,
      )
      .run(
        target.id,
        JSON.stringify(sourceId),
        JSON.stringify(target.id),
        sourceId,
      );
    conn
      .prepare(
        `UPDATE OR IGNORE ingestion_cursors
         SET project_id = ?, source_key = REPLACE(source_key, ?, ?)
         WHERE project_id = ?;`,
      )
      .run(target.id, sourceId, target.id, sourceId);
    conn
      .prepare(
        'UPDATE OR IGNORE project_integrations SET project_id = ? WHERE project_id = ?;',
      )
      .run(target.id, sourceId);
    conn.prepare('DELETE FROM projects WHERE id = ?;').run(sourceId);
    this.save(target);
  }
}
