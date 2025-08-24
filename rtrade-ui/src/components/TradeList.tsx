import { useMemo, useState } from 'react';
import styles from './TradeList.module.css';
import type { Trade } from '../features/market/types';

type Props = { trades: Trade[]; onRowClick?: (t: Trade) => void };

type SortKey = 'entryTs' | 'pct' | 'entryPrice';

export default function TradeList({ trades, onRowClick }: Props) {
  const [sortKey, setSortKey] = useState<SortKey>('entryTs');
  const [sortDir, setSortDir] = useState<1 | -1>(-1);

  // Precompute percent for rows where possible
  const rows = useMemo(() => trades.map((t) => ({
    t,
    pct: computePct(t),
  })), [trades]);

  const sorted = useMemo(() => {
    const arr = [...rows];
    arr.sort((a, b) => {
      const ka = (a as Record<string, unknown>)[sortKey];
      const kb = (b as Record<string, unknown>)[sortKey];
      // treat undefined/NaN as greater so they appear last
      const na = ka == null || Number.isNaN(ka);
      const nb = kb == null || Number.isNaN(kb);
      if (na && nb) return 0;
      if (na) return 1;
      if (nb) return -1;
      if (typeof ka === 'number' && typeof kb === 'number') return (ka - kb) * sortDir;
      return String(ka).localeCompare(String(kb)) * sortDir;
    });
    return arr;
  }, [rows, sortKey, sortDir]);

  return (
    <div className={styles.root}>
      <div className={styles.toolbar}>
        <div className={styles.sortLabel}>Sort</div>
        <select value={sortKey} onChange={(e) => setSortKey(e.target.value as SortKey)} className={styles.select}>
          <option value="entryTs">Entry</option>
          <option value="pct">% Gain/Loss</option>
          <option value="entryPrice">Entry Px</option>
        </select>
        <button onClick={() => setSortDir(sortDir === 1 ? -1 : 1)} title="Toggle sort direction" className={styles.iconBtn}>
          {sortDir === 1 ? '▲' : '▼'}
        </button>
        <div className={styles.count}>{sorted.length} trades</div>
      </div>

      <div className={styles.tableWrap}>
        <table className={styles.table}>
          <thead>
            <tr>
              <th scope="col">Entry</th>
              <th scope="col">Side</th>
              <th scope="col" style={{ textAlign: 'right' }}>Size</th>
              <th scope="col" style={{ textAlign: 'right' }}>PnL</th>
              <th scope="col" style={{ textAlign: 'right' }}>Result</th>
            </tr>
          </thead>
          <tbody>
            {sorted.length === 0 ? (
              <tr><td colSpan={5} className={styles.empty}>No trades</td></tr>
            ) : (
              sorted.map(({ t, pct }) => (
                <tr key={t.id}
                    className={styles.row}
                    onClick={() => onRowClick?.(t)}
                    tabIndex={onRowClick ? 0 : -1}
                    onKeyDown={(e) => { if (onRowClick && (e.key === 'Enter' || e.key === ' ')) onRowClick(t); }}>
                  <td className={styles.entryCell} title={`Entry: ${fmtTs(t.entryTs)} • Entry Px: ${fmtNum(t.entryPrice)}`}>
                    <div className={styles.entryPrice}>{fmtNum(t.entryPrice)}</div>
                    <div className={styles.entryDate}>{fmtTs(t.entryTs)}</div>
                  </td>
                  <td className={styles.sideCell}>
                    <span className={`${styles.sideBadge} ${styles[`side-${t.side}`]}`}>
                      {t.side.toUpperCase()}
                    </span>
                  </td>
                  <td className={styles.sizeCell} style={{ textAlign: 'right' }}>
                    {fmtNum(t.size)}
                  </td>
                  <td className={styles.pnlCell} style={{ textAlign: 'right' }}>
                    <span style={{ color: t.pnl != null && t.pnl >= 0 ? 'var(--success)' : 'var(--error)' }}>
                      {fmtNum(t.pnl)}
                    </span>
                  </td>
                  <td className={styles.pctCell} title={pctTooltip(t, pct)} aria-label={pctAriaLabel(t, pct)}>
                    <div className={styles.pctValue} style={{ color: pct != null && pct >= 0 ? 'var(--success)' : 'var(--error)' }}>
                      {formatPct(pct)}
                    </div>
                    <div className={styles.pctSub}>{t.exitTs ? fmtTs(t.exitTs) : 'open'}</div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function computePct(t: Trade) {
  // prefer price-based percent when both prices are present
  const e = t.entryPrice;
  const x = t.exitPrice;
  if (e == null || !isFinite(e)) return NaN;
  if (x == null || !isFinite(x)) return NaN;
  // For longs: (exit - entry)/entry. For short, invert sign if needed depending on side semantics.
  let pct = ((x - e) / e) * 100;
  if (t.side && String(t.side).toLowerCase().startsWith('short')) pct = -pct;
  return pct;
}

function formatPct(v: number | null | undefined) {
  if (v == null || !isFinite(v)) return '—';
  const sign = v > 0 ? '+' : '';
  return sign + v.toFixed(2) + '%';
}

function pctTooltip(t: Trade, pct: number | null | undefined) {
  const parts = [] as string[];
  parts.push(`Entry: ${fmtNum(t.entryPrice)} • ${fmtTs(t.entryTs)}`);
  if (t.exitPrice != null) parts.push(`Exit: ${fmtNum(t.exitPrice)} • ${fmtTs(t.exitTs)}`);
  parts.push(`Size: ${t.size}`);
  parts.push(`PnL: ${t.pnl != null ? fmtNum(t.pnl) : '—'} (${formatPct(pct)})`);
  parts.push(`Status: ${t.status}`);
  return parts.join('\n');
}

function pctAriaLabel(t: Trade, pct: number | null | undefined) {
  if (pct == null || !isFinite(pct)) return 'Percent unavailable';
  return `${pct > 0 ? 'Profit' : 'Loss'} ${formatPct(pct)}; PnL ${t.pnl != null ? fmtNum(t.pnl) : '—'}`;
}

function fmtNum(n: number | null | undefined) {
  if (n == null || !isFinite(n)) return '—';
  return new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 }).format(n);
}

function fmtTs(s: string | null | undefined) {
  if (!s) return '—';
  try {
    const d = new Date(s);
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    const hh = String(d.getHours()).padStart(2, '0');
    const mi = String(d.getMinutes()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd} ${hh}:${mi}`;
  } catch {
    return String(s);
  }
}
