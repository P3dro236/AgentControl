import { useCallback, useEffect, useRef, useState } from 'react';
import {
  LOOP_THRESHOLD_LIMITS,
  type LoopThresholds,
  type ModelPrice,
  parseUsageSettings,
  USAGE_CURRENCIES,
  type UsageCurrency,
  type UsageSettings,
} from '../../core/domain/usage-settings';
import { ChartIcon } from '../../shared/components/Icons';
import { type TranslationKey, useI18n } from '../../shared/i18n';

type PriceField = Exclude<keyof ModelPrice, 'model'>;

const PRICE_FIELDS: readonly (readonly [PriceField, TranslationKey])[] = [
  ['inputPerMillion', 'usage.input'],
  ['outputPerMillion', 'usage.output'],
  ['cacheReadPerMillion', 'usage.cacheRead'],
  ['cacheCreationPerMillion', 'usage.cacheCreation'],
];

const THRESHOLD_FIELDS: readonly (readonly [
  keyof LoopThresholds,
  TranslationKey,
])[] = [
  ['repeatedEdits', 'usageSettings.repeatedEdits'],
  ['repeatedFailures', 'usageSettings.repeatedFailures'],
  ['cycles', 'usageSettings.cycles'],
  ['windowMinutes', 'usageSettings.windowMinutes'],
];

/** Valores como digitados; campo vazio significa sem preço. */
interface PriceDraft {
  readonly id: string;
  readonly model: string;
  readonly values: Readonly<Record<PriceField, string>>;
}

interface SettingsDraft {
  readonly currency: UsageCurrency;
  readonly prices: readonly PriceDraft[];
  readonly loops: Readonly<Record<keyof LoopThresholds, string>>;
}

const EMPTY_VALUES: PriceDraft['values'] = {
  inputPerMillion: '',
  outputPerMillion: '',
  cacheReadPerMillion: '',
  cacheCreationPerMillion: '',
};

function toDraft(
  settings: UsageSettings,
  observedModels: readonly string[],
): SettingsDraft {
  const text = (value: number | undefined) =>
    value === undefined ? '' : String(value);
  const priced = settings.prices.map(({ model, ...values }) => ({
    id: model,
    model,
    values: {
      inputPerMillion: text(values.inputPerMillion),
      outputPerMillion: text(values.outputPerMillion),
      cacheReadPerMillion: text(values.cacheReadPerMillion),
      cacheCreationPerMillion: text(values.cacheCreationPerMillion),
    },
  }));
  const pricedModels = new Set(priced.map(({ model }) => model));
  const missing = observedModels
    .filter((model) => !pricedModels.has(model))
    .map((model) => ({ id: model, model, values: EMPTY_VALUES }));
  return {
    currency: settings.currency,
    prices: [...priced, ...missing],
    loops: {
      repeatedEdits: String(settings.loops.repeatedEdits),
      repeatedFailures: String(settings.loops.repeatedFailures),
      cycles: String(settings.loops.cycles),
      windowMinutes: String(settings.loops.windowMinutes),
    },
  };
}

function readNumber(value: string): number {
  const trimmed = value.trim().replace(',', '.');
  return trimmed.length > 0 ? Number(trimmed) : Number.NaN;
}

/** `null` quando algum valor não é aceito; linha sem nenhum preço é ignorada. */
function fromDraft(draft: SettingsDraft): UsageSettings | null {
  const prices = draft.prices
    .filter(({ values }) => Object.values(values).some((value) => value.trim()))
    .map(({ model, values }) => ({
      model,
      inputPerMillion: readNumber(values.inputPerMillion),
      outputPerMillion: readNumber(values.outputPerMillion),
      ...(values.cacheReadPerMillion.trim()
        ? { cacheReadPerMillion: readNumber(values.cacheReadPerMillion) }
        : {}),
      ...(values.cacheCreationPerMillion.trim()
        ? {
            cacheCreationPerMillion: readNumber(values.cacheCreationPerMillion),
          }
        : {}),
    }));
  return parseUsageSettings({
    currency: draft.currency,
    prices,
    loops: {
      repeatedEdits: readNumber(draft.loops.repeatedEdits),
      repeatedFailures: readNumber(draft.loops.repeatedFailures),
      cycles: readNumber(draft.loops.cycles),
      windowMinutes: readNumber(draft.loops.windowMinutes),
    },
  });
}

interface UsageSettingsSectionProps {
  readonly open: boolean;
  readonly onSaved?: () => void;
}

export function UsageSettingsSection({
  open,
  onSaved,
}: UsageSettingsSectionProps) {
  const { t } = useI18n();
  const [draft, setDraft] = useState<SettingsDraft | null>(null);
  const [newModel, setNewModel] = useState('');
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const reqIdRef = useRef(0);

  const load = useCallback(async () => {
    const reqId = reqIdRef.current + 1;
    reqIdRef.current = reqId;
    try {
      const res = await window.agentControl?.getUsageSettings?.();
      if (!res || reqIdRef.current !== reqId) {
        return;
      }
      if (res.ok) {
        setDraft(toDraft(res.data.settings, res.data.observedModels));
      } else {
        setErrorMessage(res.error.message);
      }
    } catch {
      if (reqIdRef.current === reqId) {
        setErrorMessage(t('usageSettings.errorLoad'));
      }
    }
  }, [t]);

  useEffect(() => {
    setFeedback(null);
    setErrorMessage(null);
    if (open) {
      void load();
    }
  }, [open, load]);

  const updateDraft = (change: Partial<SettingsDraft>) => {
    setFeedback(null);
    setDraft((current) => (current ? { ...current, ...change } : current));
  };

  const handleAddModel = () => {
    const model = newModel.trim();
    if (!draft || !model || draft.prices.some((row) => row.model === model)) {
      return;
    }
    updateDraft({
      prices: [...draft.prices, { id: model, model, values: EMPTY_VALUES }],
    });
    setNewModel('');
  };

  const handleSave = async () => {
    const settings = draft ? fromDraft(draft) : null;
    setFeedback(null);
    if (!settings) {
      setErrorMessage(t('usageSettings.errorInvalid'));
      return;
    }
    setSaving(true);
    setErrorMessage(null);
    try {
      const res = await window.agentControl?.saveUsageSettings(settings);
      if (!res?.ok) {
        setErrorMessage(res?.error.message ?? t('usageSettings.errorSave'));
        return;
      }
      setDraft(toDraft(res.data.settings, res.data.observedModels));
      setFeedback(t('usageSettings.saved'));
      onSaved?.();
    } catch {
      setErrorMessage(t('usageSettings.errorSave'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="drawer-section" aria-label={t('usageSettings.heading')}>
      <div className="rail-section-header">
        <ChartIcon size={14} />
        <h2 className="panel-heading">{t('usageSettings.heading')}</h2>
      </div>
      <p className="drawer-item-detail">{t('usageSettings.description')}</p>

      {draft && (
        <form
          className="usage-settings-form"
          onSubmit={(event) => {
            event.preventDefault();
            void handleSave();
          }}
        >
          <label className="ai-field usage-settings-currency">
            <span className="memory-field-caption">
              {t('usageSettings.currency')}
            </span>
            <select
              className="memory-location-select"
              value={draft.currency}
              onChange={(event) =>
                updateDraft({
                  currency:
                    USAGE_CURRENCIES.find((id) => id === event.target.value) ??
                    draft.currency,
                })
              }
            >
              {USAGE_CURRENCIES.map((id) => (
                <option key={id} value={id}>
                  {id}
                </option>
              ))}
            </select>
          </label>

          {draft.prices.length === 0 && (
            <p className="usage-note">{t('usageSettings.noModels')}</p>
          )}
          {draft.prices.map((row) => (
            <fieldset key={row.id} className="usage-price-row">
              <legend className="tabular">{row.model}</legend>
              {PRICE_FIELDS.map(([field, labelKey]) => (
                <label key={field} className="ai-field">
                  <span className="memory-field-caption">{t(labelKey)}</span>
                  <input
                    type="text"
                    inputMode="decimal"
                    className="memory-new-file-input tabular"
                    value={row.values[field]}
                    onChange={(event) =>
                      updateDraft({
                        prices: draft.prices.map((other) =>
                          other.id === row.id
                            ? {
                                ...other,
                                values: {
                                  ...other.values,
                                  [field]: event.target.value,
                                },
                              }
                            : other,
                        ),
                      })
                    }
                  />
                </label>
              ))}
            </fieldset>
          ))}

          <div className="usage-settings-add">
            <input
              type="text"
              className="memory-new-file-input tabular"
              aria-label={t('usageSettings.modelAria')}
              placeholder={t('usageSettings.modelPlaceholder')}
              value={newModel}
              onChange={(event) => setNewModel(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault();
                  handleAddModel();
                }
              }}
            />
            <button
              type="button"
              className="rail-action-btn"
              disabled={!newModel.trim()}
              onClick={handleAddModel}
            >
              {t('usageSettings.addModel')}
            </button>
          </div>

          <h3 className="panel-heading">{t('usageSettings.loopsHeading')}</h3>
          <p className="drawer-item-detail">
            {t('usageSettings.loopsDescription')}
          </p>
          <div className="usage-thresholds">
            {THRESHOLD_FIELDS.map(([field, labelKey]) => (
              <label key={field} className="ai-field">
                <span className="memory-field-caption">{t(labelKey)}</span>
                <input
                  type="number"
                  className="memory-new-file-input tabular"
                  min={LOOP_THRESHOLD_LIMITS[field].min}
                  max={LOOP_THRESHOLD_LIMITS[field].max}
                  step={1}
                  value={draft.loops[field]}
                  onChange={(event) =>
                    updateDraft({
                      loops: { ...draft.loops, [field]: event.target.value },
                    })
                  }
                />
              </label>
            ))}
          </div>

          <button
            type="submit"
            className="rail-action-btn rail-action-btn--primary"
            disabled={saving}
          >
            {saving ? t('common.saving') : t('usageSettings.save')}
          </button>
        </form>
      )}

      {errorMessage && (
        <p className="rail-error" role="alert">
          {errorMessage}
        </p>
      )}
      <p
        className={
          feedback
            ? 'memory-feedback memory-feedback--success'
            : 'memory-feedback sr-only'
        }
        role="status"
        aria-live="polite"
      >
        {feedback ?? ''}
      </p>
    </section>
  );
}
