import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { PreferencesRepositoryPort } from '../../src/core/ports/persistence-port';
import {
  CredentialStoreError,
  type SafeStorageBackend,
  SafeStorageCredentialStore,
} from '../../src/infrastructure/credentials';

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'ac-cred-'));
  tempDirs.push(dir);
  return dir;
}

function makeMemoryPrefs(): {
  readonly port: PreferencesRepositoryPort;
  readonly map: Map<string, string>;
} {
  const map = new Map<string, string>();
  return {
    map,
    port: {
      get: (key) => map.get(key) ?? null,
      set: (key, value) => {
        map.set(key, value);
      },
    },
  };
}

function makeAesBackend(): SafeStorageBackend {
  const key = randomBytes(32);
  return {
    isEncryptionAvailable: () => true,
    getSelectedStorageBackend: () => 'dpapi',
    encryptString: (plainText: string) => {
      const iv = randomBytes(12);
      const cipher = createCipheriv('aes-256-gcm', key, iv);
      const enc = Buffer.concat([
        cipher.update(plainText, 'utf8'),
        cipher.final(),
      ]);
      const tag = cipher.getAuthTag();
      return Buffer.concat([iv, tag, enc]);
    },
    decryptString: (encrypted: Buffer) => {
      const iv = encrypted.subarray(0, 12);
      const tag = encrypted.subarray(12, 28);
      const data = encrypted.subarray(28);
      const decipher = createDecipheriv('aes-256-gcm', key, iv);
      decipher.setAuthTag(tag);
      return Buffer.concat([decipher.update(data), decipher.final()]).toString(
        'utf8',
      );
    },
  };
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe('SafeStorageCredentialStore', () => {
  it('criptografa segredos no cofre, grava apenas referencias em app_preferences e suporta round-trip interno', () => {
    const dataDir = makeTempDir();
    const prefs = makeMemoryPrefs();
    const store = new SafeStorageCredentialStore({
      dataDir,
      backend: makeAesBackend(),
      preferences: prefs.port,
    });

    expect(store.getStatus()).toEqual({
      available: true,
      backend: 'dpapi',
      keysCount: 0,
    });

    const secretValue = 'sk-super-secret-value-12345';
    const ref = store.setSecret({
      key: 'openai.api_key',
      label: 'OpenAI Key',
      secret: secretValue,
    });
    expect(ref.key).toBe('openai.api_key');
    expect(ref.label).toBe('OpenAI Key');
    expect('secret' in ref).toBe(false);

    // Preferências contêm apenas referência (zero segredo/ciphertext).
    const prefsJson = prefs.map.get('credentials.references') ?? '';
    expect(prefsJson).toContain('openai.api_key');
    expect(prefsJson).not.toContain(secretValue);

    // Arquivo vault não contém segredo em texto puro.
    const vaultRaw = readFileSync(
      join(dataDir, 'credentials', 'credentials.vault.json'),
      'utf8',
    );
    expect(vaultRaw).not.toContain(secretValue);

    expect(store.readSecretInternal('openai.api_key')).toBe(secretValue);
    expect(store.listReferences()).toHaveLength(1);
    expect(store.getStatus().keysCount).toBe(1);

    expect(store.deleteSecret('openai.api_key')).toBe(true);
    expect(store.deleteSecret('openai.api_key')).toBe(false);
    expect(store.readSecretInternal('openai.api_key')).toBe(null);
    expect(store.listReferences()).toEqual([]);
  });

  it('rejeita basic_text (Linux sem keyring) e backend indisponivel sem gravar nada', () => {
    const dataDir = makeTempDir();
    const prefs = makeMemoryPrefs();
    const basicStore = new SafeStorageCredentialStore({
      dataDir,
      backend: {
        isEncryptionAvailable: () => true,
        getSelectedStorageBackend: () => 'basic_text',
        encryptString: (s) => Buffer.from(s, 'utf8'),
        decryptString: (b) => b.toString('utf8'),
      },
      preferences: prefs.port,
    });

    expect(basicStore.getStatus().available).toBe(false);
    expect(() =>
      basicStore.setSecret({
        key: 'github-token',
        label: 'GitHub',
        secret: 'ghp_123',
      }),
    ).toThrow(CredentialStoreError);
    expect(existsSync(join(dataDir, 'credentials'))).toBe(false);
    expect(prefs.map.size).toBe(0);
  });

  it('rejeita identificadores de credencial invalidos', () => {
    const dataDir = makeTempDir();
    const prefs = makeMemoryPrefs();
    const store = new SafeStorageCredentialStore({
      dataDir,
      backend: makeAesBackend(),
      preferences: prefs.port,
    });

    expect(() =>
      store.setSecret({ key: 'x', label: 'Too short', secret: 'abc' }),
    ).toThrow(CredentialStoreError);
    expect(() =>
      store.setSecret({ key: 'bad key!', label: 'Spaces', secret: 'abc' }),
    ).toThrow(CredentialStoreError);
    for (const protoKey of ['__proto__', 'constructor', 'prototype']) {
      expect(
        () => store.setSecret({ key: protoKey, label: 'Proto', secret: 'abc' }),
        protoKey,
      ).toThrow(CredentialStoreError);
    }
    expect(store.readSecretInternal('toString')).toBe(null);

    expect(() =>
      store.setSecret({
        key: 'too-big',
        label: 'Big',
        secret: 'x'.repeat(8_193),
      }),
    ).toThrow(CredentialStoreError);

    // Vault corrompido -> getStatus() reporta indisponível e readSecretInternal lança VAULT_CORRUPTED.
    mkdirSync(join(dataDir, 'credentials'), { recursive: true });
    writeFileSync(
      join(dataDir, 'credentials', 'credentials.vault.json'),
      '{not-json',
    );
    expect(store.getStatus().available).toBe(false);
    expect(() => store.readSecretInternal('openai.api_key')).toThrow(
      CredentialStoreError,
    );

    // Recuperação limpa em setSecret (com trim) e deleteSecret; referências antigas são limpas na rotação.
    store.setSecret({
      key: 'recovered.key',
      label: 'Recovered',
      secret: '  sk-recovered  \n',
    });
    expect(store.getStatus().available).toBe(true);
    expect(store.readSecretInternal('recovered.key')).toBe('sk-recovered');
    expect(store.listReferences().map((r) => r.key)).toEqual(['recovered.key']);
    expect(store.deleteSecret('recovered.key')).toBe(true);

    // Backend Linux 'unknown' recusado.
    const unknownStore = new SafeStorageCredentialStore({
      dataDir: makeTempDir(),
      backend: {
        isEncryptionAvailable: () => true,
        getSelectedStorageBackend: () => 'unknown',
        encryptString: (s) => Buffer.from(s, 'utf8'),
        decryptString: (b) => b.toString('utf8'),
      },
      preferences: makeMemoryPrefs().port,
    });
    expect(unknownStore.getStatus().available).toBe(false);
  });
});
