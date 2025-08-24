import { useMemo, useState } from "react";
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
    <div style={{
      border: '1px solid #333',
      borderRadius: 6,
      overflow: 'hidden',
      background: 'rgba(0,0,0,0.2)',
      height: '100%',
      display: 'flex',
      flexDirection: 'column'
    }}>
      {/* Controls bar */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '6px 8px', background: '#1f1f1f', borderBottom: '1px solid #2a2a2a' }}>
        <div style={{ fontSize: 11, color: '#bbb' }}>Sort</div>
        <select
          value={sortKey}
          onChange={(e) => setSortKey(e.target.value as SortKey)}
          style={{ background: '#242424', color: '#ddd', border: '1px solid #333', borderRadius: 4, padding: '3px 6px', fontSize: 11 }}
        >
          {Object.keys(labelFor).map((k) => (
            <option key={k} value={k}>{(labelFor as any)[k]}</option>
          ))}
        </select>
        <button
          onClick={() => setSortDir(sortDir === 1 ? -1 : 1)}
          title="Toggle sort direction"
          style={{ marginLeft: 4, background: '#242424', color: '#ddd', border: '1px solid #333', borderRadius: 4, padding: '3px 6px', fontSize: 11, cursor: 'pointer' }}
        >
          {sortDir === 1 ? '▲' : '▼'}
        </button>
        <div style={{ marginLeft: 'auto', fontSize: 11, color: '#888' }}>{sorted.length} trades</div>
      </div>

  {/* Grid list */}
  <div style={{ flex: 1, overflow: 'auto', padding: 8 }}>
        <div style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))',
          gap: 8,
          alignItems: 'start'
        }}>
          {sorted.map((t) => (
            <div
              key={t.id}
              onClick={() => onRowClick?.(t)}
              style={{
                background: '#1e1e1e',
                border: '1px solid #2a2a2a',
                borderRadius: 4,
                padding: 6,
                boxShadow: '0 1px 3px rgba(0,0,0,0.25)',
                cursor: onRowClick ? 'pointer' : 'default'
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 2 }}>
                <div style={{ fontWeight: 600, fontSize: 11, color: '#ddd' }}>{fmtTs(t.entryTs)}</div>
                <div style={{ marginLeft: 'auto', fontSize: 10, textTransform: 'capitalize', color: '#aaa' }}>{t.status}</div>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 4, fontSize: 11, lineHeight: 1.15 }}>
                <Field label="Exit" value={t.exitTs ? fmtTs(t.exitTs) : '—'} />
                <Field label="Side" value={t.side} />
                <Field label="Size" value={t.size.toString()} align="right" />
                <Field label="Entry Px" value={fmtNum(t.entryPrice)} align="right" />
                <Field label="Exit Px" value={t.exitPrice != null ? fmtNum(t.exitPrice) : '—'} align="right" />
                <Field label="PnL" value={t.pnl != null ? fmtNum(t.pnl) : '—'} align="right" color={(t.pnl ?? 0) >= 0 ? '#00C851' : '#FF4444'} />
              </div>
            </div>
          ))}
          {sorted.length === 0 && (
            <div style={{ gridColumn: '1 / -1', color: '#777', padding: 10 }}>No trades</div>
          )}
        </div>
      </div>
    </div>
  );
}

function Field({ label, value, align = 'left', color }: { label: string; value: string; align?: 'left' | 'right'; color?: string }) {
  return (
    <div>
      <div style={{ color: '#888', fontSize: 10, lineHeight: 1.1 }}>{label}</div>
      <div style={{ color: color || '#ddd', textAlign: align, fontSize: 11, lineHeight: 1.1 }}>{value}</div>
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
