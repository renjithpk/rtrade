import React from 'react';
import { useSearchParams } from 'react-router-dom';
import { useJobDetails } from '../hooks/useJobDetails';
import { useJobHub } from '../JobHubProvider';
import { bulkDeleteJobs } from '../utils/bulkDeleteJobs';
import BucketEvaluationJobRow from './BucketEvaluationJobRow';
import styles from './BacktestJobsTable.module.css';
import timelineStyles from './BacktestTimeline.module.css';
import shared from '../JobsShared.module.css';

type Props = {
  jobIds: string[];
};

const BucketEvaluationJobsTable: React.FC<Props> = ({ jobIds }) => {
  const { details, loading } = useJobDetails(jobIds);
  const { deleteJob: providerDeleteJob } = useJobHub();
  const [searchParams, setSearchParams] = useSearchParams();
  const [selected, setSelected] = React.useState<Record<string, boolean>>({});
  const [removedIds, setRemovedIds] = React.useState<Record<string, boolean>>({});
  const [deletingIds, setDeletingIds] = React.useState<Record<string, boolean>>({});
  const [failedDeletes, setFailedDeletes] = React.useState<Record<string, string>>({});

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
    const visible = jobIds.filter(id => !removedIds[id]);
    const total = visible.length;
    const sel = selectedIds.filter(id => !removedIds[id]).length;
    el.indeterminate = sel > 0 && sel < total;
  }, [selectedIds, jobIds, removedIds]);

  // NOTE: using shared bulkDeleteJobs util instead of local runner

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

  // pagination (page-scoped) with URL
  const ITEMS_PER_PAGE = 15;
  const [currentPage, setCurrentPage] = React.useState(() => {
    const p = Number(searchParams.get('page') || '1');
    return Number.isNaN(p) || p < 1 ? 1 : p;
  });
  const totalPages = Math.max(1, Math.ceil(jobIds.filter(id => !removedIds[id]).length / ITEMS_PER_PAGE));
  const paginated = React.useMemo(() => {
    const ids = jobIds.filter(id => !removedIds[id]);
    const start = (currentPage - 1) * ITEMS_PER_PAGE;
    return ids.slice(start, start + ITEMS_PER_PAGE);
  }, [jobIds, removedIds, currentPage]);

  React.useEffect(() => { setSelected({}); }, [currentPage]);
  React.useEffect(() => {
    setSearchParams(prev => {
      const next = new URLSearchParams(prev);
      if (currentPage <= 1) next.delete('page'); else next.set('page', String(currentPage));
      return next;
    });
  }, [currentPage, setSearchParams]);

  return (
    <section className={timelineStyles.timeline}>
      <div className={timelineStyles.header}>
        <h2>Bucket evaluations</h2>
        <div className={styles.toolbar}>
          <button className={`${timelineStyles.deleteButton} ${shared.deleteButton}`} disabled={selectedIds.filter(id => !removedIds[id]).length === 0 || deletingRef.current || Object.keys(deletingIds).length > 0} onClick={bulkDelete}>{deletingRef.current ? 'Deleting...' : `Delete (${selectedIds.filter(id => !removedIds[id]).length})`}</button>
        </div>
      </div>

      {jobIds.length === 0 ? (
        <div className={timelineStyles.emptyState}>
          <h4 className={timelineStyles.emptyCopy}>No bucket evaluations yet</h4>
          <p className={timelineStyles.emptyCopy}>Evaluate a bucket from the Buckets page to see allocation recommendations.</p>
        </div>
      ) : (
        <>
  <table className={`${timelineStyles.jobTable} ${shared.jobTable}`}>
          <thead>
            <tr>
              <th style={{width: 40}} className={styles.th}><input ref={headerCheckboxRef} type="checkbox" aria-label="select all" onClick={e => { e.stopPropagation(); }} onChange={e => selectAll(e.target.checked, paginated)} checked={paginated.length > 0 && selectedIds.filter(id => !removedIds[id]).length === paginated.length} /></th>
              <th className={styles.th}>Job</th>
              <th className={styles.th}>Bucket</th>
              <th className={styles.th}>Symbols</th>
              <th className={styles.th}>Top N</th>
              <th className={styles.th}>Best Symbol</th>
              <th className={styles.th}>Best Net Profit</th>
              <th className={styles.th}>Avg Net Profit</th>
              <th className={styles.th}>CAGR</th>
              <th className={styles.th}>Allocation</th>
              <th className={styles.th}>Total Trades</th>
              <th className={styles.th}>Duration</th>
              <th className={styles.th}>Status</th>
            </tr>
          </thead>
          <tbody>
            {paginated.map(id => (
              <BucketEvaluationJobRow key={id} jobId={id} cache={details.get(id)} loading={loading.has(id)} selected={!!selected[id]} onToggle={() => toggle(id)} className={`${timelineStyles.jobRow} ${shared.jobRow}`} />
            ))}
            {/* render rows for failed deletes so user can see error state (restored) */}
            {Object.keys(failedDeletes).map(id => (
              <tr key={`failed-${id}`} className={`${timelineStyles.jobRow} ${shared.jobRow}`}>
                <td colSpan={13} style={{color: 'var(--danger-strong, #ff6b6b)'}}>Failed to delete job {id}: {failedDeletes[id]}</td>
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

export default BucketEvaluationJobsTable;
