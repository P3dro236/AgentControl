import type { UsageSlice } from '../../core/domain/session-usage';
import {
  formatEstimatedCost,
  formatShare,
  formatTokenCount,
} from '../../core/domain/usage-format';
import { useI18n } from '../../shared/i18n';

export interface UsageRowProps {
  readonly label: string;
  readonly detail?: string;
  readonly usage: UsageSlice;
  /** Maior fração da lista: a barra dela ocupa a largura toda. */
  readonly maxShare: number;
  readonly onOpen?: () => void;
}

export function UsageRow({
  label,
  detail,
  usage,
  maxShare,
  onOpen,
}: UsageRowProps) {
  const { locale } = useI18n();
  const cost = usage.cost ? formatEstimatedCost(usage.cost, locale) : null;
  const content = (
    <>
      <span className="usage-row-top">
        <span className="usage-row-label" title={label}>
          {label}
        </span>
        <span className="usage-row-value tabular">
          {formatTokenCount(usage.newTokens, locale)} ·{' '}
          {formatShare(usage.share, locale)}
        </span>
      </span>
      <span className="usage-bar" aria-hidden="true">
        <span
          className="usage-bar-fill"
          style={{
            width: `${maxShare > 0 ? (usage.share / maxShare) * 100 : 0}%`,
          }}
        />
      </span>
      {(detail || cost) && (
        <span className="usage-row-top usage-row-detail">
          <span className="usage-row-label">{detail}</span>
          {cost && <span className="tabular">{cost}</span>}
        </span>
      )}
    </>
  );
  return (
    <li>
      {onOpen ? (
        <button
          type="button"
          className="usage-row usage-row--btn"
          onClick={onOpen}
        >
          {content}
        </button>
      ) : (
        <div className="usage-row">{content}</div>
      )}
    </li>
  );
}

export function maxShareOf(rows: readonly UsageSlice[]): number {
  return rows.reduce((max, row) => Math.max(max, row.share), 0);
}
