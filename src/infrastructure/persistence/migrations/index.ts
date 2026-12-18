import type { MigrationDefinition } from '../../../core/ports/persistence-port';
import { migration0001InitialFoundation } from './0001_initial_foundation';

export const ALL_MIGRATIONS: readonly MigrationDefinition[] = [
  migration0001InitialFoundation,
] as const;
