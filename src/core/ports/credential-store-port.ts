import type {
  CredentialReference,
  CredentialStoreStatus,
} from '../domain/credentials';
import type { AppLocaleId } from '../domain/locale';

export interface SetCredentialInput {
  readonly key: string;
  readonly label: string;
  readonly secret: string;
}

export interface CredentialStorePort {
  getStatus(locale?: AppLocaleId): CredentialStoreStatus;
  listReferences(): readonly CredentialReference[];
  setSecret(input: SetCredentialInput): CredentialReference;
  deleteSecret(key: string): boolean;
  /**
   * Uso exclusivo no processo principal (ex.: AI Gateway na Fase 6).
   * Nunca expor este método via IPC ou preload ao renderer.
   */
  readSecretInternal(key: string): string | null;
}
