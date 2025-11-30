import React from 'react';
import { useSearchParams } from 'react-router-dom';
import { useJobHub } from '../JobHubProvider';
import { bulkDeleteJobs } from '../utils/bulkDeleteJobs';
import { useJobDetails } from '../hooks/useJobDetails';
import { extractBacktestMetrics } from '../utils/data-extraction';
import { formatPercent, formatPeriod, formatCurrency, metricColor } from '../utils/formatters';
import type { JobSummary } from '../types';
import styles from './BacktestJobsTable.module.css';
import timelineStyles from './BacktestTimeline.module.css';
import shared from '../JobsShared.module.css';
import StatusPill from '../StatusPill';

type Props = {
  jobIds: string[];
};

export const BacktestJobsTable: React.FC<Props> = ({ jobIds }) => {
  const { details, loading } = useJobDetails(jobIds);

  const [sortField, setSortField] = React.useState<string>('createdAt');
  const [sortOrder, setSortOrder] = React.useState<'asc' | 'desc'>('desc');

  const onSort = (field: string) => {
    if (sortField === field) setSortOrder(prev => prev === 'asc' ? 'desc' : 'asc');
    else { setSortField(field); setSortOrder('desc'); }
  };

  // derive display order using details when available
  const sortedIds = React.useMemo(() => {
    if (!jobIds || jobIds.length === 0) return [];
    const arr = [...jobIds];
    arr.sort((a, b) => {
      const getVal = (id: string) => {
        const det = details.get(id);
        if (!det) return 0;
        const res = det.result as any;
        switch (sortField) {
          case 'netProfit': return res?.metrics?.netProfit ?? 0;
          case 'winRate': return res?.metrics?.winRate ?? 0;
          case 'totalTrades': return res?.metrics?.totalTrades ?? 0;
          case 'cagr': return res?.metrics?.CAGR ?? res?.metrics?.cagr ?? 0;
          case 'createdAt': return new Date(det.createdAt).getTime();
          default: return 0;
        }
      };
      const av = getVal(a);
      const bv = getVal(b);
      return sortOrder === 'asc' ? (av - bv) : (bv - av);
    });
    return arr;
  }, [jobIds.join(','), details, sortField, sortOrder]);
  // pagination (simple, page-scoped selection)
  const ITEMS_PER_PAGE = 15;
  const [searchParams, setSearchParams] = useSearchParams();
  const [currentPage, setCurrentPage] = React.useState(() => {
    const p = Number(searchParams.get('page') || '1');
    return Number.isNaN(p) || p < 1 ? 1 : p;
  });
  const totalPages = Math.max(1, Math.ceil(sortedIds.length / ITEMS_PER_PAGE));
  const paginatedIds = React.useMemo(() => {
    const start = (currentPage - 1) * ITEMS_PER_PAGE;
    return sortedIds.slice(start, start + ITEMS_PER_PAGE);
  }, [sortedIds, currentPage]);

  const [selected, setSelected] = React.useState<Record<string, boolean>>({});
  const [removedIds, setRemovedIds] = React.useState<Record<string, boolean>>({});
  const [deletingIds, setDeletingIds] = React.useState<Record<string, boolean>>({});
  const [failedDeletes, setFailedDeletes] = React.useState<Record<string, string>>({});

  // clear selection when page changes (page-scoped selection)
  React.useEffect(() => { setSelected({}); }, [currentPage]);
  // keep URL in sync when page changes
  React.useEffect(() => {
    setSearchParams(prev => {
      const next = new URLSearchParams(prev);
      if (currentPage <= 1) {
        next.delete('page');
      } else {
        next.set('page', String(currentPage));
      }
      return next;
    });
  }, [currentPage, setSearchParams]);

  const toggle = (id: string) => setSelected(prev => ({ ...prev, [id]: !prev[id] }));
  const selectAll = (on: boolean, ids: string[]) => {
    if (!on) setSelected({});
    else {
      const map: Record<string, boolean> = {};
      ids.forEach(i => map[i] = true);
      setSelected(map);
    }
  };

  const selectedIds = React.useMemo(() => Object.keys(selected).filter(k => selected[k]), [selected]);
  const deletingRef = React.useRef(false);
  const headerCheckboxRef = React.useRef<HTMLInputElement | null>(null);

  React.useEffect(() => {
    const el = headerCheckboxRef.current;
    if (!el) return;
    const visible = paginatedIds.filter(id => !removedIds[id]);
    const total = visible.length;
    const sel = selectedIds.filter(id => !removedIds[id]).length;
    el.indeterminate = sel > 0 && sel < total;
  }, [selectedIds, paginatedIds, removedIds]);

  const { deleteJob: providerDeleteJob } = useJobHub();

  const bulkDelete = async () => {
    const toDelete = selectedIds.filter(id => !removedIds[id]);
    if (toDelete.length === 0) return;
    if (!window.confirm(`Delete ${toDelete.length} job(s)? This action cannot be undone.`)) return;

    // optimistic: hide rows immediately
    const removedSnapshot: Record<string, boolean> = {};
    toDelete.forEach(id => { removedSnapshot[id] = true; });
    setRemovedIds(prev => ({ ...prev, ...removedSnapshot }));
    // clear selection for removed
    setSelected(prev => {
      const next: Record<string, boolean> = { ...prev };
      toDelete.forEach(id => { delete next[id]; });
      return next;
    });

    deletingRef.current = true;
    setDeletingIds(prev => {
      const next = { ...prev };
      toDelete.forEach(id => next[id] = true);
      return next;
    });

    try {
      const results = await bulkDeleteJobs(toDelete, 4);
      const failures = results.filter(r => !r.ok);
      if (failures.length > 0) {
        // restore failed rows and record errors
        setRemovedIds(prev => {
          const next = { ...prev };
          failures.forEach(f => { delete next[f.id]; });
          return next;
        });
        setFailedDeletes(prev => {
          const next = { ...prev };
          failures.forEach(f => { next[f.id] = f.err ?? 'delete failed'; });
          return next;
        });
        // notify user
        window.alert(`Failed to delete ${failures.length} job(s): ${failures.map(f => f.id).join(', ')}`);
      } else {
        // success: clear any previous errors for these ids and remove from provider cache
        setFailedDeletes(prev => {
          const next = { ...prev };
          toDelete.forEach(id => { delete next[id]; });
          return next;
        });
        // remove from JobHubProvider cache so other views update
        toDelete.forEach(id => { providerDeleteJob(id).catch(() => {}); });
      }
    } finally {
      deletingRef.current = false;
      setDeletingIds(prev => {
        const next = { ...prev };
        toDelete.forEach(id => { delete next[id]; });
        return next;
      });
    }
  };

  return (
    <section className={timelineStyles.timeline}>
      <div className={timelineStyles.header}>
        <h2>Backtest jobs</h2>
        <div className={styles.toolbar}>
          <button className={timelineStyles.deleteButton} disabled={selectedIds.filter(id => !removedIds[id]).length === 0 || deletingRef.current || Object.keys(deletingIds).length > 0} onClick={bulkDelete}>{deletingRef.current ? 'Deleting...' : `Delete (${selectedIds.filter(id => !removedIds[id]).length})`}</button>
        </div>
      </div>
      {jobIds.length === 0 ? (
        <div className={timelineStyles.emptyState}>
          <h4 className={timelineStyles.emptyCopy}>No backtest jobs yet</h4>
          <p className={timelineStyles.emptyCopy}>Run a backtest from the Backtest page to see performance metrics here.</p>
        </div>
      ) : (
        <>
  <table className={`${timelineStyles.jobTable} ${shared.jobTable}`}>
        <thead>
          <tr>
            <th style={{width: 40}} className={styles.th}><input ref={headerCheckboxRef} type="checkbox" aria-label="select all" onClick={e => { e.stopPropagation(); }} onChange={e => selectAll(e.target.checked, paginatedIds.filter(id => !removedIds[id]))} checked={paginatedIds.filter(id => !removedIds[id]).length > 0 && selectedIds.filter(id => !removedIds[id]).length === paginatedIds.filter(id => !removedIds[id]).length} /></th>
            <th className={styles.th} style={{textAlign: 'left'}}>Job</th>
            <th className={`${styles.th}`}>Symbol</th>
            <th className={`${styles.th}`}>Strategy</th>
            <th className={`${styles.th}`}>Period</th>
            <th className={`${styles.th}`}>Status</th>
            <th className={`${styles.th} ${styles.sortable}`} onClick={() => onSort('netProfit')}>Net Profit {sortField === 'netProfit' ? (sortOrder === 'asc' ? '↑' : '↓') : ''}</th>
            <th className={`${styles.th}`}>Max Drawdown</th>
            <th className={`${styles.th} ${styles.sortable}`} onClick={() => onSort('winRate')}>Win Rate {sortField === 'winRate' ? (sortOrder === 'asc' ? '↑' : '↓') : ''}</th>
            <th className={`${styles.th} ${styles.sortable}`} onClick={() => onSort('totalTrades')}>Total Trades {sortField === 'totalTrades' ? (sortOrder === 'asc' ? '↑' : '↓') : ''}</th>
            <th className={`${styles.th} ${styles.sortable}`} onClick={() => onSort('cagr')}>CAGR {sortField === 'cagr' ? (sortOrder === 'asc' ? '↑' : '↓') : ''}</th>
            {/* actions column removed - selection + row click navigate used */}
          </tr>
        </thead>
          <tbody>
          {paginatedIds.filter(id => !removedIds[id]).map(id => (
            <BacktestJobRow key={id} jobId={id} cache={details.get(id)} loading={loading.has(id)} selected={!!selected[id]} onToggle={() => toggle(id)} className={timelineStyles.jobRow} />
          ))}
          {/* render rows for failed deletes so user can see error state (restored) */}
          {Object.keys(failedDeletes).map(id => (
            <tr key={`failed-${id}`} className={timelineStyles.jobRow}>
              <td colSpan={11} style={{color: 'var(--danger-strong, #ff6b6b)'}}>Failed to delete job {id}: {failedDeletes[id]}</td>
            </tr>
          ))}
        </tbody>
  </table>
        {/* pagination footer */}
        <div className={shared.pagination}>
          <button className={shared.pageButton} onClick={() => setCurrentPage(p => Math.max(1, p - 1))} disabled={currentPage <= 1}>Previous</button>
          <div className={shared.pageInfo}>Page {currentPage} of {totalPages}</div>
          <button className={shared.pageButton} onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))} disabled={currentPage >= totalPages}>Next</button>
        </div>
        </>
      )}
    </section>
    );
  };

const BacktestJobRow: React.FC<{jobId: string; cache: JobSummary | undefined; loading: boolean; selected?: boolean; onToggle?: () => void; className?: string}> = ({ jobId, cache, loading, selected, onToggle, className }) => {
  if (loading) {
    return (
      <tr>
        <td colSpan={11}>Loading…</td>
      </tr>
    );
  }

  // cache is the full JobSummary (if fetched). Pass it directly to extractor which supports multiple shapes.
  const metrics = extractBacktestMetrics(cache || {});

  const payload = (cache && cache.payload) || {};
  const result = (cache && (cache.result as any)) || {};

  const symbol = (payload as any).symbol ?? (result?.symbol) ?? '-';
  // strategy can come in different shapes: payload.template or payload.strategy.template
  const strategy = (payload as any)?.strategy?.template ?? (payload as any)?.template ?? (payload as any)?.strategy ?? '-';

  // period: support payload.start/payload.end or payload.startDate/payload.endDate or cached start/end
  const start = (payload as any)?.start ?? (payload as any)?.startDate ?? (cache && (cache as any).start) ?? (cache && (cache as any).createdAt);
  const end = (payload as any)?.end ?? (payload as any)?.endDate ?? (cache && (cache as any).end) ?? (cache && (cache as any).finishedAt);
  const period = formatPeriod(start, end);

  const netProfit = result?.metrics?.netProfit ?? metrics.returnsPct ?? null; // metrics.returnsPct may be a ratio; backend netProfit preferred
  const maxDrawdown = result?.metrics?.maxDrawdown ?? metrics.maxDrawdownPct ?? null;
  const winRate = result?.metrics?.winRate ?? null;
  const totalTrades = result?.metrics?.totalTrades ?? metrics.trades ?? null;
  const cagr = result?.metrics?.CAGR ?? result?.metrics?.cagr ?? metrics.annualizedPct ?? null;

  

  return (
  <tr className={className} style={{ cursor: 'pointer' }} onClick={() => { window.location.href = `/backtests?bt.job=${encodeURIComponent(jobId)}`; }}>
        <td style={{width: 40}}>
        <input type="checkbox" aria-label={`select ${jobId}`} checked={!!selected} onClick={e => { e.stopPropagation(); }} onChange={e => { e.stopPropagation(); if (onToggle) onToggle(); }} />
      </td>
      { /* show last 5 chars of job id with full id in tooltip */ }
      <td style={{fontFamily: 'monospace'}} title={jobId} aria-label={`job id ${jobId}`}>
        <a href={`/backtests?bt.job=${encodeURIComponent(jobId)}`} onClick={e => { e.stopPropagation(); }} style={{ textDecoration: 'none', color: 'inherit' }}>{jobId.slice(-5)}</a>
      </td>
      <td>{String(symbol).toUpperCase()}</td>
      <td>{String(strategy)}</td>
      <td>{period}</td>
  <td><StatusPill status={cache?.status} /></td>
      <td style={{color: metricColor(netProfit)}}>{netProfit == null ? '-' : formatCurrency(typeof netProfit === 'number' ? netProfit : Number(netProfit))}</td>
      <td>{maxDrawdown == null ? '-' : formatPercent(typeof maxDrawdown === 'number' ? maxDrawdown : Number(maxDrawdown))}</td>
      <td>{winRate == null ? '-' : formatPercent(typeof winRate === 'number' ? winRate : Number(winRate))}</td>
      <td>{totalTrades == null ? '-' : totalTrades}</td>
      <td>{cagr == null ? '-' : formatPercent(typeof cagr === 'number' ? cagr : Number(cagr))}</td>
      {/* actions removed - selection + row click navigate used */}
    </tr>
  );
};

export default BacktestJobsTable;
