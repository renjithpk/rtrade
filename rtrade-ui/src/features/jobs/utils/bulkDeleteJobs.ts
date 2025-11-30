export interface BulkDeleteResult {
  id: string;
  ok: boolean;
  err?: string;
}

/**
 * Delete multiple job ids with concurrency limit.
 * Returns an array of results in the same order as ids.
 */
export async function bulkDeleteJobs(ids: string[], concurrency = 4): Promise<BulkDeleteResult[]> {
  const results: BulkDeleteResult[] = [];
  let idx = 0;

  const worker = async () => {
    while (idx < ids.length) {
      const i = idx++;
      const id = ids[i];
      try {
        const res = await fetch(`/api/v1/jobs/${id}`, { method: 'DELETE' });
        if (!res.ok) throw new Error(`status ${res.status}`);
        results.push({ id, ok: true });
      } catch (err: any) {
        results.push({ id, ok: false, err: String(err?.message ?? err) });
      }
    }
  };

  const workers = Array.from({ length: Math.min(concurrency, ids.length) }).map(() => worker());
  await Promise.all(workers);
  return results;
}
