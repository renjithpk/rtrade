import { ViewTypeTabs } from './ViewTypeTabs';
import { useJobsView } from './hooks/useJobsView';
import JobHubTimeline from './JobHubTimeline';
import BacktestJobsTable from './backtest/BacktestJobsTable';
import BucketEvaluationJobsTable from './backtest/BucketEvaluationJobsTable';
import { useJobsFilter } from './hooks/useJobsFilter';
import styles from './JobsViewContainer.module.css';

export function JobsViewContainer() {
  const [currentView] = useJobsView();
  const jobsFilter = useJobsFilter();

  return (
    <div className={styles.container}>
      <ViewTypeTabs />
      <div className={styles.viewContent}>
        {currentView === 'timeline' && <JobHubTimeline />}
        {currentView === 'backtest' && (
          <div>
            <h3>Backtest Jobs</h3>
            {/* derive backtest job ids from filtered jobs */}
            <BacktestJobsTable jobIds={jobsFilter.jobs.filter(job => String(job.kind).includes('backtest')).map(j => j.id)} />
          </div>
        )}
        {currentView === 'bucket-evaluation' && (
          <div>
            <h3>Bucket Evaluation Jobs</h3>
            <BucketEvaluationJobsTable jobIds={jobsFilter.jobs.filter(job => String(job.kind).toLowerCase().includes('bucket')).map(j => j.id)} />
          </div>
        )}
      </div>
    </div>
  );
}