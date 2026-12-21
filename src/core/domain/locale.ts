export const APP_LOCALE_IDS = ['pt-BR', 'en-US'] as const;

export type AppLocaleId = (typeof APP_LOCALE_IDS)[number];

export const DEFAULT_APP_LOCALE: AppLocaleId = 'pt-BR';

export const APP_LOCALE_PREF_KEY = 'ui.locale';
export const APP_LOCALE_STORAGE_KEY = 'agent-control.ui.locale';

export interface AppLocaleSpec {
  readonly id: AppLocaleId;
  /** Autonym — always displayed in its own language so any user can recognize it. */
  readonly nativeLabel: string;
  readonly shortLabel: string;
}

export const APP_LOCALE_SPECS: readonly AppLocaleSpec[] = [
  {
    id: 'pt-BR',
    nativeLabel: 'Português (Brasil)',
    shortLabel: 'PT-BR',
  },
  {
    id: 'en-US',
    nativeLabel: 'English',
    shortLabel: 'EN-US',
  },
] as const;

const APP_LOCALE_SET: ReadonlySet<string> = new Set(APP_LOCALE_IDS);

export function isAppLocaleId(value: unknown): value is AppLocaleId {
  return typeof value === 'string' && APP_LOCALE_SET.has(value);
}

export function parseAppLocale(value: unknown): AppLocaleId {
  return isAppLocaleId(value) ? value : DEFAULT_APP_LOCALE;
}
