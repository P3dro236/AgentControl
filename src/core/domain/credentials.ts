export const CREDENTIAL_KEY_REGEX = /^[a-zA-Z0-9._-]{2,64}$/;
export const MAX_CREDENTIAL_LABEL_LENGTH = 120;
export const MAX_CREDENTIAL_SECRET_BYTES = 8_192;

export interface CredentialReference {
  readonly key: string;
  readonly label: string;
  readonly updatedAt: string;
}

export interface CredentialStoreStatus {
  readonly available: boolean;
  readonly backend: string;
  readonly keysCount: number;
  readonly reason?: string;
}

const RESERVED_CREDENTIAL_KEYS = new Set([
  '__proto__',
  'constructor',
  'prototype',
]);

export function isValidCredentialKey(key: string): boolean {
  return CREDENTIAL_KEY_REGEX.test(key) && !RESERVED_CREDENTIAL_KEYS.has(key);
}
