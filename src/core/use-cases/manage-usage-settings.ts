import {
  DEFAULT_USAGE_SETTINGS,
  parseUsageSettings,
  type UsageSettings,
} from '../domain/usage-settings';
import type { PreferencesRepositoryPort } from '../ports/persistence-port';

const USAGE_SETTINGS_KEY = 'usage.settings';

export function loadUsageSettings(
  preferences: PreferencesRepositoryPort,
): UsageSettings {
  const stored = preferences.get(USAGE_SETTINGS_KEY);
  if (!stored) {
    return DEFAULT_USAGE_SETTINGS;
  }
  try {
    return parseUsageSettings(JSON.parse(stored)) ?? DEFAULT_USAGE_SETTINGS;
  } catch {
    return DEFAULT_USAGE_SETTINGS;
  }
}

export function saveUsageSettings(
  preferences: PreferencesRepositoryPort,
  settings: UsageSettings,
  updatedAt: string,
): void {
  preferences.set(USAGE_SETTINGS_KEY, JSON.stringify(settings), updatedAt);
}
