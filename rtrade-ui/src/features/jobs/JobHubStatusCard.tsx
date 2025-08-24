import { useJobHub } from "./JobHubProvider";
import styles from "./JobHubStatusCard.module.css";

export default function JobHubStatusCard() {
  const { status } = useJobHub();
  return (
    <div className={styles.header}>
      <span style={{fontSize: '0.9rem', color: 'var(--text-secondary)', marginRight: 8}}>Stream:</span>
      <span className={`${styles.pill} ${styles[status]}`}>{status}</span>
    </div>
  );
}
