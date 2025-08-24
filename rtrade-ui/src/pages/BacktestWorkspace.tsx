import { useCallback, useRef } from "react";
import BacktestPage, { type BacktestPageSnapshot, type BacktestPageHandle } from "./BacktestPage";
import styles from "./BacktestWorkspace.module.css";

export default function BacktestWorkspace() {
  const backtestRef = useRef<BacktestPageHandle | null>(null);

  const handleSnapshot = useCallback((_snapshot: BacktestPageSnapshot) => {
    // No-op since we removed the symbol tabs and summaries
  }, []);

  return (
    <div className={styles.root}>
      <section className={styles.primaryPane}>
        <div className={styles.workspaceCanvas}>
          <BacktestPage ref={backtestRef} onSnapshot={handleSnapshot} />
        </div>
      </section>
    </div>
  );
}
