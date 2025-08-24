import { useJobsView } from './hooks/useJobsView';
import styles from './ViewTypeTabs.module.css';

export function ViewTypeTabs() {
  const [view, setView] = useJobsView();

  return (
    <div className={styles.viewTabs}>
      <button
        className={view === 'timeline' ? styles.tabActive : styles.tab}
        onClick={() => setView('timeline')}
      >
        Timeline
      </button>
      <button
        className={view === 'backtest' ? styles.tabActive : styles.tab}
        onClick={() => setView('backtest')}
      >
        Backtests
      </button>
      <button
        className={view === 'bucket-evaluation' ? styles.tabActive : styles.tab}
        onClick={() => setView('bucket-evaluation')}
      >
        Bucket Evaluations
      </button>
    </div>
  );
}