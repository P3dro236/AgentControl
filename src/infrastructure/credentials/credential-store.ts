import { randomBytes } from 'node:crypto';
import {
  closeSync,
  constants as fsConstants,
  fstatSync,
  lstatSync,
  mkdirSync,
  openSync,
  readSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import {
  type CredentialReference,
  type CredentialStoreStatus,
  isValidCredentialKey,
  MAX_CREDENTIAL_LABEL_LENGTH,
  MAX_CREDENTIAL_SECRET_BYTES,
} from '../../core/domain/credentials';
import { type AppLocaleId, DEFAULT_APP_LOCALE } from '../../core/domain/locale';
import type {
  CredentialStorePort,
  SetCredentialInput,
} from '../../core/ports/credential-store-port';
import type { PreferencesRepositoryPort } from '../../core/ports/persistence-port';

const REFERENCES_PREF_KEY = 'credentials.references';
const NOFOLLOW_FLAG = fsConstants.O_NOFOLLOW ?? 0;
const MAX_VAULT_BYTES = 1_024 * 1_024;

export interface SafeStorageBackend {
  isEncryptionAvailable(): boolean;
  getSelectedStorageBackend?(): string;
  encryptString(plainText: string): Buffer;
  decryptString(encrypted: Buffer): string;
}

export class CredentialStoreError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'CredentialStoreError';
    this.code = code;
  }
}

function isNodeError(error: unknown): error is NodeJS.ErrnoException {
  return error instanceof Error && 'code' in error;
}

function assertNoSymlinkIfExists(targetPath: string): void {
  try {
    const stats = lstatSync(targetPath);
    if (stats.isSymbolicLink()) {
      throw new CredentialStoreError(
        'SYMLINK_BLOCKED',
        'Links simbólicos não são permitidos no cofre de credenciais.',
      );
    }
  } catch (error) {
    if (isNodeError(error) && error.code === 'ENOENT') {
      return;
    }
    throw error;
  }
}

export class SafeStorageCredentialStore implements CredentialStorePort {
  readonly #backend: SafeStorageBackend;
  readonly #preferences: PreferencesRepositoryPort;
  readonly #vaultPath: string;
  readonly #now: () => Date;

  constructor(params: {
    readonly dataDir: string;
    readonly backend: SafeStorageBackend;
    readonly preferences: PreferencesRepositoryPort;
    readonly now?: () => Date;
  }) {
    this.#backend = params.backend;
    this.#preferences = params.preferences;
    this.#vaultPath = join(
      resolve(params.dataDir),
      'credentials',
      'credentials.vault.json',
    );
    this.#now = params.now ?? (() => new Date());
  }

  #inspectBackend(locale: AppLocaleId = DEFAULT_APP_LOCALE): {
    readonly available: boolean;
    readonly backend: string;
    readonly reason?: string;
  } {
    const isEn = locale === 'en-US';
    let available = false;
    try {
      available = this.#backend.isEncryptionAvailable();
    } catch {
      return {
        available: false,
        backend: 'unavailable',
        reason: isEn
          ? 'Failed to query the operating system secure vault.'
          : 'Falha ao consultar o cofre seguro do sistema operacional.',
      };
    }

    const fallbackName = available
      ? process.platform === 'win32'
        ? 'dpapi'
        : 'os-keyring'
      : 'unavailable';
    let backendName = fallbackName;
    if (this.#backend.getSelectedStorageBackend) {
      try {
        backendName = this.#backend.getSelectedStorageBackend();
      } catch {
        backendName = fallbackName;
      }
    }

    if (!available) {
      return {
        available: false,
        backend: backendName,
        reason: isEn
          ? 'Operating system encryption vault is unavailable. No secret will be stored in plaintext.'
          : 'Cofre de criptografia do sistema operacional indisponível. Nenhum segredo será salvo em texto puro.',
      };
    }
    if (backendName === 'basic_text' || backendName === 'unknown') {
      return {
        available: false,
        backend: backendName,
        reason: isEn
          ? 'Native operating system keyring not detected (basic_text/unknown backend rejected).'
          : 'Keyring nativo do sistema operacional não detectado (backend basic_text/unknown recusado).',
      };
    }
    return { available: true, backend: backendName };
  }

  #readReferences(): CredentialReference[] {
    const raw = this.#preferences.get(REFERENCES_PREF_KEY);
    if (!raw) {
      return [];
    }
    try {
      const parsed: unknown = JSON.parse(raw);
      if (!Array.isArray(parsed)) {
        return [];
      }
      return parsed.filter(
        (item): item is CredentialReference =>
          typeof item === 'object' &&
          item !== null &&
          typeof (item as CredentialReference).key === 'string' &&
          typeof (item as CredentialReference).label === 'string' &&
          typeof (item as CredentialReference).updatedAt === 'string',
      );
    } catch {
      return [];
    }
  }

  #writeReferences(refs: readonly CredentialReference[]): void {
    const sorted = [...refs].sort((a, b) => a.key.localeCompare(b.key));
    this.#preferences.set(
      REFERENCES_PREF_KEY,
      JSON.stringify(sorted),
      this.#now().toISOString(),
    );
  }

  #readVault(): Record<string, string> {
    assertNoSymlinkIfExists(dirname(this.#vaultPath));
    assertNoSymlinkIfExists(this.#vaultPath);
    let fd: number;
    try {
      fd = openSync(this.#vaultPath, fsConstants.O_RDONLY | NOFOLLOW_FLAG);
    } catch (error) {
      if (isNodeError(error) && error.code === 'ENOENT') {
        return Object.create(null) as Record<string, string>;
      }
      if (
        isNodeError(error) &&
        (error.code === 'ELOOP' || error.code === 'EMLINK')
      ) {
        throw new CredentialStoreError(
          'SYMLINK_BLOCKED',
          'Links simbólicos não são permitidos no cofre de credenciais.',
        );
      }
      throw new CredentialStoreError(
        'VAULT_IO_ERROR',
        'Não foi possível acessar o arquivo do cofre de credenciais.',
      );
    }
    try {
      const stats = fstatSync(fd);
      if (!stats.isFile() || stats.size > MAX_VAULT_BYTES) {
        throw new CredentialStoreError(
          'VAULT_CORRUPTED',
          'Arquivo do cofre de credenciais inválido ou excede 1 MB.',
        );
      }
      const buffer = Buffer.alloc(stats.size);
      let offset = 0;
      while (offset < stats.size) {
        const read = readSync(fd, buffer, offset, stats.size - offset, offset);
        if (read === 0) {
          break;
        }
        offset += read;
      }
      const raw = buffer.subarray(0, offset).toString('utf8');
      const parsed: unknown = JSON.parse(raw);
      const out = Object.create(null) as Record<string, string>;
      if (
        typeof parsed !== 'object' ||
        parsed === null ||
        Array.isArray(parsed)
      ) {
        throw new CredentialStoreError(
          'VAULT_CORRUPTED',
          'Arquivo do cofre de credenciais inválido ou corrompido.',
        );
      }
      for (const [k, v] of Object.entries(parsed)) {
        if (typeof v === 'string' && isValidCredentialKey(k)) {
          out[k] = v;
        }
      }
      return out;
    } catch (error) {
      if (error instanceof CredentialStoreError) {
        throw error;
      }
      if (error instanceof SyntaxError) {
        throw new CredentialStoreError(
          'VAULT_CORRUPTED',
          'Arquivo do cofre de credenciais inválido ou corrompido.',
        );
      }
      if (
        isNodeError(error) &&
        (error.code === 'ELOOP' || error.code === 'EMLINK')
      ) {
        throw new CredentialStoreError(
          'SYMLINK_BLOCKED',
          'Links simbólicos não são permitidos no cofre de credenciais.',
        );
      }
      throw new CredentialStoreError(
        'VAULT_IO_ERROR',
        'Não foi possível acessar o arquivo do cofre de credenciais.',
      );
    } finally {
      closeSync(fd);
    }
  }

  #writeVault(vault: Record<string, string>): void {
    const dir = dirname(this.#vaultPath);
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    assertNoSymlinkIfExists(dir);
    assertNoSymlinkIfExists(this.#vaultPath);

    const tmpPath = `${this.#vaultPath}.tmp.${randomBytes(6).toString('hex')}`;
    assertNoSymlinkIfExists(tmpPath);
    const fd = openSync(
      tmpPath,
      fsConstants.O_WRONLY |
        fsConstants.O_CREAT |
        fsConstants.O_EXCL |
        NOFOLLOW_FLAG,
      0o600,
    );
    try {
      writeFileSync(fd, JSON.stringify(vault, null, 2), 'utf8');
    } catch (error) {
      closeSync(fd);
      try {
        unlinkSync(tmpPath);
      } catch {
        // Ignora falha na limpeza do arquivo temporário.
      }
      throw error;
    }
    closeSync(fd);
    try {
      renameSync(tmpPath, this.#vaultPath);
    } catch (error) {
      try {
        unlinkSync(tmpPath);
      } catch {
        // Ignora falha na limpeza do arquivo temporário.
      }
      throw error;
    }
  }

  getStatus(locale: AppLocaleId = DEFAULT_APP_LOCALE): CredentialStoreStatus {
    const info = this.#inspectBackend(locale);
    let vaultReason: string | undefined;
    try {
      this.#readVault();
    } catch (error) {
      vaultReason =
        error instanceof Error
          ? error.message
          : locale === 'en-US'
            ? 'Credential vault file is invalid or corrupted.'
            : 'Arquivo do cofre de credenciais inválido ou corrompido.';
    }
    if (vaultReason) {
      return {
        available: false,
        backend: info.backend,
        keysCount: this.#readReferences().length,
        reason: vaultReason,
      };
    }
    return {
      available: info.available,
      backend: info.backend,
      keysCount: this.#readReferences().length,
      ...(info.reason ? { reason: info.reason } : {}),
    };
  }

  listReferences(): readonly CredentialReference[] {
    return this.#readReferences();
  }

  setSecret(input: SetCredentialInput): CredentialReference {
    const info = this.#inspectBackend();
    if (!info.available) {
      throw new CredentialStoreError(
        'CREDENTIAL_STORE_UNAVAILABLE',
        info.reason ?? 'Cofre de credenciais indisponível.',
      );
    }
    const key = input.key.trim();
    if (!isValidCredentialKey(key)) {
      throw new CredentialStoreError(
        'INVALID_CREDENTIAL_KEY',
        'Identificador de credencial inválido (use 2 a 64 caracteres: letras, números, ".", "_" ou "-").',
      );
    }
    const label = input.label.trim().slice(0, MAX_CREDENTIAL_LABEL_LENGTH);
    if (label.length === 0) {
      throw new CredentialStoreError(
        'INVALID_CREDENTIAL_LABEL',
        'Informe um rótulo descritivo para a credencial.',
      );
    }
    const trimmedSecret = input.secret.trim();
    if (
      trimmedSecret.length === 0 ||
      Buffer.byteLength(trimmedSecret, 'utf8') > MAX_CREDENTIAL_SECRET_BYTES
    ) {
      throw new CredentialStoreError(
        'INVALID_CREDENTIAL_SECRET',
        'Informe um segredo válido (até 8 KB).',
      );
    }

    const encrypted = this.#backend.encryptString(trimmedSecret);
    let vault: Record<string, string>;
    try {
      vault = this.#readVault();
    } catch (error) {
      if (
        error instanceof CredentialStoreError &&
        error.code === 'VAULT_CORRUPTED'
      ) {
        const backupPath = `${this.#vaultPath}.corrupt.${Date.now()}.${randomBytes(4).toString('hex')}`;
        assertNoSymlinkIfExists(this.#vaultPath);
        assertNoSymlinkIfExists(backupPath);
        renameSync(this.#vaultPath, backupPath);
        // Alinha referências para não deixar ponteiros órfãos após rotação do cofre corrompido.
        this.#writeReferences([]);
        vault = Object.create(null) as Record<string, string>;
      } else {
        throw error;
      }
    }
    vault[key] = encrypted.toString('base64');
    this.#writeVault(vault);

    const updatedAt = this.#now().toISOString();
    const reference: CredentialReference = { key, label, updatedAt };
    const nextRefs = [
      ...this.#readReferences().filter((r) => r.key !== key),
      reference,
    ];
    this.#writeReferences(nextRefs);
    return reference;
  }

  deleteSecret(key: string): boolean {
    const trimmed = key.trim();
    if (!isValidCredentialKey(trimmed)) {
      return false;
    }
    const refs = this.#readReferences();
    const existed = refs.some((r) => r.key === trimmed);
    let vault: Record<string, string> | null = null;
    try {
      vault = this.#readVault();
    } catch (error) {
      if (
        error instanceof CredentialStoreError &&
        error.code === 'VAULT_CORRUPTED'
      ) {
        vault = null;
      } else {
        throw error;
      }
    }
    const existedInVault = vault !== null && Object.hasOwn(vault, trimmed);
    if (!existed && !existedInVault) {
      return false;
    }
    if (vault && existedInVault) {
      delete vault[trimmed];
      this.#writeVault(vault);
    }
    if (existed) {
      this.#writeReferences(refs.filter((r) => r.key !== trimmed));
    }
    return true;
  }

  readSecretInternal(key: string): string | null {
    const info = this.#inspectBackend();
    if (!info.available) {
      return null;
    }
    const trimmed = key.trim();
    if (!isValidCredentialKey(trimmed)) {
      return null;
    }
    const vault = this.#readVault();
    if (!Object.hasOwn(vault, trimmed)) {
      return null;
    }
    const encoded = vault[trimmed];
    if (!encoded) {
      return null;
    }
    try {
      return this.#backend.decryptString(Buffer.from(encoded, 'base64'));
    } catch {
      return null;
    }
  }
}
