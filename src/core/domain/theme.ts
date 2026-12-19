export const APP_THEME_IDS = ['dark', 'light'] as const;

export type AppThemeId = (typeof APP_THEME_IDS)[number];

export const DEFAULT_APP_THEME: AppThemeId = 'dark';

export const APP_THEME_PREF_KEY = 'ui.theme';
export const APP_THEME_STORAGE_KEY = 'agent-control.ui.theme';

export interface AppThemeSpec {
  readonly id: AppThemeId;
  readonly label: string;
  readonly description: string;
}

export const APP_THEME_SPECS: readonly AppThemeSpec[] = [
  {
    id: 'dark',
    label: 'Escuro',
    description: 'Obsidiana mineral',
  },
  {
    id: 'light',
    label: 'Claro',
    description: 'Calcário quente',
  },
] as const;

export const APP_THEME_WINDOW_BACKGROUNDS: Record<AppThemeId, string> = {
  dark: '#0E0F0E',
  light: '#EFECE6',
};

const APP_THEME_SET: ReadonlySet<string> = new Set(APP_THEME_IDS);

export function isAppThemeId(value: unknown): value is AppThemeId {
  return typeof value === 'string' && APP_THEME_SET.has(value);
}

export function parseAppTheme(value: unknown): AppThemeId {
  return isAppThemeId(value) ? value : DEFAULT_APP_THEME;
}
