import type { MemoryLocation, ProjectRecord } from '../../core/domain/project';
import type { ProjectRepositoryPort } from '../../core/ports/persistence-port';
import type { SqliteDatabase } from './sqlite-database';

interface RawProjectRow {
  readonly id?: unknown;
  readonly name?: unknown;
  readonly root_path?: unknown;
  readonly memory_location?: unknown;
  readonly created_at?: unknown;
  readonly updated_at?: unknown;
}

function isMemoryLocation(value: unknown): value is MemoryLocation {
  return value === 'project' || value === 'central';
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

  return {
    id: row.id,
    name: row.name,
    rootPath: row.root_path,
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
        'SELECT id, name, root_path, memory_location, created_at, updated_at FROM projects ORDER BY updated_at DESC, name ASC;',
      )
      .all() as RawProjectRow[];

    return rows.map(mapProjectRow);
  }

  findById(id: string): ProjectRecord | null {
    assertNonEmpty(id, 'id');
    const row = this.#db.connection
      .prepare(
        'SELECT id, name, root_path, memory_location, created_at, updated_at FROM projects WHERE id = ?;',
      )
      .get(id) as RawProjectRow | undefined;

    return row ? mapProjectRow(row) : null;
  }

  findByRootPath(rootPath: string): ProjectRecord | null {
    assertNonEmpty(rootPath, 'rootPath');
    const row = this.#db.connection
      .prepare(
        'SELECT id, name, root_path, memory_location, created_at, updated_at FROM projects WHERE root_path = ?;',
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
        `INSERT INTO projects (id, name, root_path, memory_location, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           name = excluded.name,
           root_path = excluded.root_path,
           memory_location = excluded.memory_location,
           updated_at = excluded.updated_at;`,
      )
      .run(
        project.id,
        project.name,
        project.rootPath,
        project.memoryLocation,
        project.createdAt,
        project.updatedAt,
      );
  }
}
