import { useMemo, useState } from "react";
import styles from "./TradeList.module.css";
import type { Trade } from "../features/market/types";

type Props = {
  trades: Trade[];
  onRowClick?: (t: Trade) => void;
};

type SortKey = keyof Pick<Trade, 'entryTs' | 'exitTs' | 'entryPrice' | 'exitPrice' | 'size' | 'pnl' | 'side' | 'status'>;

export default function TradeList({ trades, onRowClick }: Props) {
  const [sortKey, setSortKey] = useState<SortKey>('entryTs');
  const [sortDir, setSortDir] = useState<1 | -1>(-1);

  const sorted = useMemo(() => {
    const arr = [...trades];
    arr.sort((a, b) => {
      const va = (a as any)[sortKey];
      const vb = (b as any)[sortKey];
      if (va == null && vb == null) return 0;
      if (va == null) return 1;
      if (vb == null) return -1;
      if (typeof va === 'number' && typeof vb === 'number') return (va - vb) * sortDir;
      return String(va).localeCompare(String(vb)) * sortDir;
    });
    return arr;
  }, [trades, sortKey, sortDir]);

  const labelFor: Record<SortKey, string> = {
    entryTs: 'Entry', exitTs: 'Exit', side: 'Side', size: 'Size',
    entryPrice: 'Entry Px', exitPrice: 'Exit Px', pnl: 'PnL', status: 'Status'
  };

  return (
    <div className={styles.root}>
      {/* Controls bar */}
      <div className={styles.toolbar}>
        <div className={styles.sortLabel}>Sort</div>
        <select
          value={sortKey}
          onChange={(e) => setSortKey(e.target.value as SortKey)}
          className={styles.select}
        >
          {Object.keys(labelFor).map((k) => (
            <option key={k} value={k}>{(labelFor as any)[k]}</option>
          ))}
        </select>
        <button
          onClick={() => setSortDir(sortDir === 1 ? -1 : 1)}
          title="Toggle sort direction"
          className={styles.iconBtn}
        >
          {sortDir === 1 ? '▲' : '▼'}
        </button>
        <div className={styles.count}>{sorted.length} trades</div>
      </div>

      {/* Grid list */}
      <div className={styles.listWrap}>
        <div className={styles.grid}>
          {sorted.map((t) => (
            <div
              key={t.id}
              onClick={() => onRowClick?.(t)}
              className={styles.card}
              style={{ cursor: onRowClick ? 'pointer' as const : 'default' as const }}
            >
              <div className={styles.cardHeader}>
                <div className={styles.headerTs}>{fmtTs(t.entryTs)}</div>
                <div className={styles.headerStatus}>{t.status}</div>
              </div>
              <div className={styles.fields}>
                <Field label="Exit" value={t.exitTs ? fmtTs(t.exitTs) : '—'} />
                <Field label="Side" value={t.side} />
                <Field label="Size" value={t.size.toString()} align="right" />
                <Field label="Entry Px" value={fmtNum(t.entryPrice)} align="right" />
                <Field label="Exit Px" value={t.exitPrice != null ? fmtNum(t.exitPrice) : '—'} align="right" />
                <Field label="PnL" value={t.pnl != null ? fmtNum(t.pnl) : '—'} align="right" color={(t.pnl ?? 0) >= 0 ? 'var(--success)' : 'var(--error)'} />
              </div>
            </div>
          ))}
          {sorted.length === 0 && (
            <div className={styles.empty}>No trades</div>
          )}
        </div>
      </div>
    </div>
  );
}

function Field({ label, value, align = 'left', color }: { label: string; value: string; align?: 'left' | 'right'; color?: string }) {
  return (
    <div>
      <div className={styles.fieldLabel}>{label}</div>
      <div className={`${styles.fieldValue} ${align === 'right' ? styles.right : ''}`} style={{ color: color ?? undefined }}>
        {value}
      </div>
    </div>
  );
}

function fmtNum(n: number) {
  return new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 }).format(n);
}

function fmtTs(s: string) {
  try {
    const d = new Date(s);
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    const hh = String(d.getHours()).padStart(2, '0');
    const mi = String(d.getMinutes()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd} ${hh}:${mi}`;
  } catch {
    return s;
  }
}
