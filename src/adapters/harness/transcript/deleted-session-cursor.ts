import type {
  IngestionCursor,
  PersistencePort,
} from '../../../core/ports/persistence-port';

interface CursorLookup {
  readonly sourceKey: string;
  /** Chaves de versões anteriores do cursor, da mais nova para a mais antiga. */
  readonly legacySourceKeys: readonly string[];
  readonly sessionId: string;
}

/**
 * Trocar a versão do cursor relê o histórico. Um cursor antigo sem sessão indica que o usuário
 * a excluiu (ADR-0012): a leitura continua de onde parou, para não trazê-la de volta.
 */
export function findCursorKeepingDeletions(
  persistence: PersistencePort,
  { sourceKey, legacySourceKeys, sessionId }: CursorLookup,
): IngestionCursor | null {
  const cursor = persistence.cursors.findByKey(sourceKey);
  if (cursor || persistence.sessions.findById(sessionId)) {
    return cursor;
  }
  for (const legacySourceKey of legacySourceKeys) {
    const legacy = persistence.cursors.findByKey(legacySourceKey);
    if (legacy) {
      const migrated = { ...legacy, sourceKey };
      persistence.cursors.save(migrated);
      return migrated;
    }
  }
  return null;
}
