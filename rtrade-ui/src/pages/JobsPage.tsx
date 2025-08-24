import styles from "./JobsPage.module.css";
import { JobsViewContainer } from '../features/jobs/JobsViewContainer';

export default function JobsPage() {
  return (
    <div className={styles.root}>
      <main className={styles.main}>
        <JobsViewContainer />
      </main>
    </div>
  );
}
