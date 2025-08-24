import React from 'react';
import type { JobSummary } from '../types';
import { formatCurrency, formatDuration, formatPercent, metricColor } from '../utils/formatters';
import StatusPill from '../StatusPill';

const BucketEvaluationJobRow: React.FC<{ jobId: string; cache?: JobSummary; loading?: boolean; selected?: boolean; onToggle?: () => void; className?: string }> = ({ jobId, cache, loading, selected, onToggle, className }) => {
  if (loading) return (
    <tr>
        <td colSpan={13}>Loading…</td>
    </tr>
  );

  const payload = (cache && cache.payload) || {};
  const result = (cache && (cache.result as any)) || {};

  const bucketId = (payload as any)?.bucketId ?? result?.bucketId ?? '-';
  const totalSymbols = result?.totalSymbols ?? result?.completed ?? '-';
  const requestedTopN = result?.requestedTopN ?? (payload as any)?.topN ?? '-';
  const best = (result?.summary && result.summary[0]) || null;
  const bestSymbol = best?.symbol ?? '-';
  const bestNetProfit = best?.metrics?.netProfit ?? null;
  const avgNetProfit = (() => {
    if (!result?.summary || !Array.isArray(result.summary) || result.summary.length === 0) return null;
    const sum = result.summary.reduce((s: number, it: any) => s + (it?.metrics?.netProfit ?? 0), 0);
    return sum / result.summary.length;
  })();

  const allocationMethod = (payload as any)?.allocation?.method ?? (payload as any)?.allocationMethod ?? '-';
  const totalTrades = (result?.allocation || []).reduce((s: number, a: any) => s + (a?.metrics?.totalTrades ?? 0), 0) || (result?.totalTrades ?? '-');

  // Build compact allocation summary: show total allocation pct and count of symbols (e.g. "75% · 5 symbols")
  const allocationEntries = Array.isArray(result?.allocation) ? result.allocation : [];
  const allocationCount = allocationEntries.length;
  let allocationTotalPct: number | null = null;
    if (allocationCount > 0) {
      const total = allocationEntries.reduce((s: number, a: any) => {
        const w = (typeof a?.weight === 'number') ? a.weight : (typeof a?.pct === 'number' ? a.pct : (typeof a?.weightPct === 'number' ? a.weightPct : 0));
        return s + (typeof w === 'number' ? w : 0);
      }, 0);
      allocationTotalPct = total;
    } else if (typeof result?.allocation === 'number') {
      allocationTotalPct = result.allocation;
    }
    // Show up to 5 symbols in the compact display and provide a tooltip with top symbols & weights
    const shown = Math.min(5, allocationCount);
    const topSymbolsText = allocationEntries.slice(0, shown).map((a: any) => {
      const sym = a?.symbol ?? a?.symbolId ?? a?.name ?? '-';
      const w = (typeof a?.weight === 'number') ? a.weight : (typeof a?.pct === 'number' ? a.pct : (typeof a?.weightPct === 'number' ? a.weightPct : null));
      return w != null ? `${sym} (${(w * 100).toFixed(0)}%)` : sym;
    }).join(', ');
    const allocationDisplay = allocationTotalPct != null ? `${shown}/${allocationCount} symbols \u00B7 ${(allocationTotalPct * 100).toFixed(0)}%` : (allocationMethod || '-');
      // Removed duplicate allocationDisplay declaration

  const start = (payload as any)?.startDate ?? cache?.createdAt;
  const end = (payload as any)?.endDate ?? cache?.finishedAt;

    // CAGR: prefer explicit metrics field, then derive from allocation entries, then estimate from expected return + duration
    const cagrRaw = result?.metrics?.CAGR ?? result?.metrics?.cagr ?? (result?.metrics?.annualizedPct ?? result?.metrics?.annualized ?? null);
    let cagr = cagrRaw == null ? null : (typeof cagrRaw === 'number' ? cagrRaw : Number(cagrRaw));

    // If missing, try weighted average of allocation entries' metrics.CAGR
    if (cagr == null && allocationEntries.length > 0) {
      let weightSum = 0;
      let acc = 0;
      for (const a of allocationEntries) {
        const w = (typeof a?.weight === 'number') ? a.weight : (typeof a?.pct === 'number' ? a.pct : (typeof a?.weightPct === 'number' ? a.weightPct : null));
        const m = a?.metrics?.CAGR ?? a?.metrics?.cagr ?? a?.metrics?.annualizedPct ?? null;
        if (m != null) {
          const mw = (w != null) ? w : 1;
          acc += mw * Number(m);
          weightSum += mw;
        }
      }
      if (weightSum > 0) cagr = acc / weightSum;
    }

    // Final fallback: estimate from expected return or aggregated returns and duration
    if (cagr == null) {
      const expectedReturn = result?.metrics?.returns ?? result?.metrics?.returnsPct ?? result?.expectedReturn ?? result?.expected_return ?? null;
      if (expectedReturn != null && start && end) {
        const sMs = Date.parse(start);
        const eMs = Date.parse(end);
        if (!Number.isNaN(sMs) && !Number.isNaN(eMs) && eMs > sMs) {
          const years = (eMs - sMs) / (1000 * 60 * 60 * 24 * 365.25);
          if (years > 0) {
            try {
              const totalReturn = Number(expectedReturn);
              // If expectedReturn is a pct like 0.25, interpret as total return. If >1 and looks like percent, normalize
              const tr = Math.abs(totalReturn) > 1 && totalReturn <= 100 ? totalReturn / 100 : totalReturn;
              cagr = Math.pow(1 + tr, 1 / years) - 1;
            } catch (e) {
              /* ignore */
            }
          }
        }
      }
    }

  return (
    <tr className={className} style={{ cursor: 'pointer' }} onClick={() => { window.location.href = `/research/bucket-evaluation?be.job=${encodeURIComponent(jobId)}`; }}>
      <td style={{width: 40}}>
        <input type="checkbox" aria-label={`select ${jobId}`} checked={!!selected} onClick={e => { e.stopPropagation(); }} onChange={e => { e.stopPropagation(); if (onToggle) onToggle(); }} />
      </td>
      <td style={{fontFamily: 'monospace'}} title={jobId}>{jobId.slice(-5)}</td>
      <td>{String(bucketId)}</td>
      <td>{totalSymbols}</td>
      <td>{requestedTopN}</td>
      <td style={{fontFamily: 'monospace'}}>{bestSymbol}</td>
      <td>{bestNetProfit == null ? '-' : formatCurrency(Number(bestNetProfit))}</td>
      <td>{avgNetProfit == null ? '-' : formatCurrency(Number(avgNetProfit))}</td>
    <td style={{color: metricColor(cagr)}}>{cagr == null ? '-' : formatPercent(cagr)}</td>
    <td title={allocationCount > 0 ? `${topSymbolsText}${allocationCount > shown ? `, +${allocationCount - shown} more` : ''}` : undefined}>{allocationDisplay}</td>
      <td>{totalTrades}</td>
      <td>{formatDuration(start, end)}</td>
  <td><StatusPill status={cache?.status ?? undefined} /></td>
    </tr>
  );
};

export default BucketEvaluationJobRow;
