import { Outlet } from "react-router-dom";
import styles from "./AppShellLayout.module.css";
import LeftNav from "./LeftNav";
import TopBar from "./TopBar";

export default function AppShellLayout() {
  return (
    <div className={styles.root}>
      <aside className={styles.nav}>
        <LeftNav />
      </aside>
      <div className={styles.main}>
        <TopBar />
        <div className={styles.contentWrapper}>
          <div className={styles.content}>
            <Outlet />
          </div>
        </div>
      </div>
    </div>
  );
}
