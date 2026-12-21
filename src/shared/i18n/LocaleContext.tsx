import { createContext, type ReactNode, useContext, useMemo } from 'react';
import { type AppLocaleId, DEFAULT_APP_LOCALE } from '../../core/domain/locale';
import type { TranslationKey } from './pt-BR';
import {
  formatBytesLocale,
  formatDurationMsLocale,
  formatInteger,
  formatPercentLocale,
  type TranslationParams,
  translate,
} from './translate';

export interface I18nContextValue {
  readonly locale: AppLocaleId;
  readonly t: (key: TranslationKey, params?: TranslationParams) => string;
  readonly formatInteger: (value: number) => string;
  readonly formatBytes: (bytes: number) => string;
  readonly formatPercent: (ratio: number | null) => string;
  readonly formatDurationMs: (durationMs: number | null) => string;
}

function createI18nValue(locale: AppLocaleId): I18nContextValue {
  return {
    locale,
    t: (key, params) => translate(locale, key, params),
    formatInteger: (value) => formatInteger(locale, value),
    formatBytes: (bytes) => formatBytesLocale(locale, bytes),
    formatPercent: (ratio) => formatPercentLocale(locale, ratio),
    formatDurationMs: (durationMs) =>
      formatDurationMsLocale(locale, durationMs),
  };
}

const DEFAULT_I18N_VALUE = createI18nValue(DEFAULT_APP_LOCALE);

const LocaleContext = createContext<I18nContextValue>(DEFAULT_I18N_VALUE);

export function LocaleProvider({
  locale,
  children,
}: {
  readonly locale: AppLocaleId;
  readonly children: ReactNode;
}) {
  const value = useMemo(() => createI18nValue(locale), [locale]);
  return (
    <LocaleContext.Provider value={value}>{children}</LocaleContext.Provider>
  );
}

export function useI18n(): I18nContextValue {
  return useContext(LocaleContext);
}
