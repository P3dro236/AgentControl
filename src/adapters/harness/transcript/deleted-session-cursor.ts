import type {
  IngestionCursor,
  PersistencePort,
} from '../../../core/ports/persistence-port';

interface CursorLookup {
  readonly sourceKey: string;
  /** Chave usada antes de o cursor mudar de versão. */
  readonly legacySourceKey: string;
  readonly sessionId: string;
}

/**
 * Trocar a versão do cursor relê o histórico. Um cursor antigo sem sessão indica que o usuário
 * a excluiu (ADR-0012): a leitura continua de onde parou, para não trazê-la de volta.
 */
export function findCursorKeepingDeletions(
  persistence: PersistencePort,
  { sourceKey, legacySourceKey, sessionId }: CursorLookup,
): IngestionCursor | null {
  const cursor = persistence.cursors.findByKey(sourceKey);
  if (cursor || persistence.sessions.findById(sessionId)) {
    return cursor;
  }
  const legacy = persistence.cursors.findByKey(legacySourceKey);
  if (!legacy) {
    return null;
  }
  const migrated = { ...legacy, sourceKey };
  persistence.cursors.save(migrated);
  return migrated;
}
