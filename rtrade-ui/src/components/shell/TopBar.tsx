import { useMemo } from "react";
import { useLocation } from "react-router-dom";
import styles from "./TopBar.module.css";
import JobHubStatusCard from "../../features/jobs/JobHubStatusCard";

const ROUTE_TITLES: Record<string, string> = {
  "/backtests": "Backtests",
  "/sweeps": "Parameter sweeps",
  "/jobs": "Job activity",
  "/settings": "Settings",
};

export default function TopBar() {
  const location = useLocation();

  const routeTitle = useMemo(() => {
    const entries = Object.entries(ROUTE_TITLES);
    for (const [path, title] of entries) {
      if (location.pathname.startsWith(path)) {
        return title;
      }
    }
    return "Workspace";
  }, [location.pathname]);

  return (
    <header className={styles.root}>
      <div className={styles.left}>
        <div className={styles.brand}>rtrade</div>
        <div className={styles.route}>{routeTitle}</div>
      </div>
      <div className={styles.right}>
        <span className={styles.statusPill}>Beta workspace</span>
        <JobHubStatusCard />
      </div>
    </header>
  );
}
