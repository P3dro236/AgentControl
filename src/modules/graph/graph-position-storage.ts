import type { GraphPositionOverrides, Point2D } from './graph-layouts';

export const POSITIONS_STORAGE_KEY = 'agent-control:graph-positions:v1';
export const MAX_STORED_SCOPES = 50;
export const MAX_COORD_ABS = 50_000;

const RESERVED_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export type StoredPositionsMap = Record<string, GraphPositionOverrides>;

export function isSafeStorageKey(key: string): boolean {
  return key.length > 0 && !RESERVED_KEYS.has(key);
}

export function hasOwnScope(
  map: StoredPositionsMap,
  scopeKey: string,
): boolean {
  return isSafeStorageKey(scopeKey) && Object.hasOwn(map, scopeKey);
}

function isValidCoord(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isFinite(value) &&
    Math.abs(value) <= MAX_COORD_ABS
  );
}

export function sanitizeStoredPositions(parsed: unknown): StoredPositionsMap {
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return {};
  }

  const validEntries: [string, GraphPositionOverrides][] = [];
  for (const [scope, entry] of Object.entries(parsed)) {
    if (
      !isSafeStorageKey(scope) ||
      typeof entry !== 'object' ||
      entry === null ||
      Array.isArray(entry)
    ) {
      continue;
    }

    const validPoints: Record<string, Point2D> = Object.create(null);
    let pointCount = 0;
    for (const [key, pt] of Object.entries(entry)) {
      if (!isSafeStorageKey(key) || typeof pt !== 'object' || pt === null) {
        continue;
      }
      const rawX = (pt as { x?: unknown }).x;
      const rawY = (pt as { y?: unknown }).y;
      if (!isValidCoord(rawX) || !isValidCoord(rawY)) {
        continue;
      }
      validPoints[key] = { x: rawX, y: rawY };
      pointCount += 1;
    }

    if (pointCount > 0) {
      validEntries.push([scope, validPoints]);
    }
  }

  const trimmed =
    validEntries.length > MAX_STORED_SCOPES
      ? validEntries.slice(validEntries.length - MAX_STORED_SCOPES)
      : validEntries;

  const result: StoredPositionsMap = Object.create(null);
  for (const [scope, points] of trimmed) {
    result[scope] = points;
  }
  return result;
}

export function pruneStoredPositions(
  positions: StoredPositionsMap,
): StoredPositionsMap {
  const entries = Object.entries(positions).filter(([scope]) =>
    isSafeStorageKey(scope),
  );
  if (entries.length <= MAX_STORED_SCOPES) {
    return positions;
  }
  const pruned: StoredPositionsMap = Object.create(null);
  for (const [scope, points] of entries.slice(
    entries.length - MAX_STORED_SCOPES,
  )) {
    pruned[scope] = points;
  }
  return pruned;
}

interface MinimalStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function getLocalStorage(): MinimalStorage | null {
  try {
    const scope = globalThis as { readonly localStorage?: MinimalStorage };
    return scope.localStorage ?? null;
  } catch {
    return null;
  }
}

export function loadStoredPositions(): StoredPositionsMap {
  try {
    const storage = getLocalStorage();
    if (!storage) {
      return {};
    }
    const raw = storage.getItem(POSITIONS_STORAGE_KEY);
    if (!raw) {
      return {};
    }
    return sanitizeStoredPositions(JSON.parse(raw));
  } catch {
    return {};
  }
}

export function persistStoredPositions(positions: StoredPositionsMap): void {
  try {
    const storage = getLocalStorage();
    if (!storage) {
      return;
    }
    const pruned = pruneStoredPositions(positions);
    storage.setItem(POSITIONS_STORAGE_KEY, JSON.stringify(pruned));
  } catch {
    // Ignora falhas de persistência em ambientes restritos.
  }
}
