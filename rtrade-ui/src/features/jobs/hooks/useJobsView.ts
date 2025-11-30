import { useSearchParams } from 'react-router-dom';

export type JobsViewType = 'timeline' | 'backtest' | 'bucket-evaluation';

/**
 * Hook for managing jobs view state via URL query parameters
 * Supports three view types: timeline, backtest, bucket-evaluation
 */
export function useJobsView(): [JobsViewType, (view: JobsViewType) => void] {
  const [searchParams, setSearchParams] = useSearchParams();

  const view = (searchParams.get('view') as JobsViewType) || 'timeline';

  const setView = (newView: JobsViewType) => {
    setSearchParams(prev => {
      const next = new URLSearchParams(prev);
      if (newView === 'timeline') {
        // Remove view param for default timeline view
        next.delete('view');
      } else {
        next.set('view', newView);
      }
      return next;
    });
  };

  return [view, setView];
}