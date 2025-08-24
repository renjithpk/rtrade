import { NavLink } from "react-router-dom";
import styles from "./LeftNav.module.css";

const NAV_GROUPS = [
  {
    title: "Research",
    items: [
      { to: "/backtests", label: "Backtests" },
      { to: "/sweeps", label: "Sweeps" },
      { to: "/research/bucket-evaluation", label: "Bucket Testing" },
    ]
  },
  {
    title: "Portfolio",
    items: [
      { to: "/portfolio/buckets", label: "Buckets" },
    ]
  },
  {
    title: "System", 
    items: [
      { to: "/jobs", label: "Jobs" },
      { to: "/settings", label: "Settings" },
      { to: "/system/sse", label: "SSE Events" },
    ]
  }
];

export default function LeftNav() {
  return (
    <nav className={styles.root}>
      {NAV_GROUPS.map((group) => (
        <div key={group.title} className={styles.section}>
          <div className={styles.heading}>{group.title}</div>
          <ul className={styles.list}>
            {group.items.map((link) => (
              <li key={link.to}>
                <NavLink
                  to={link.to}
                  className={({ isActive }) =>
                    isActive ? `${styles.link} ${styles.active}` : styles.link
                  }
                >
                  {link.label}
                </NavLink>
              </li>
            ))}
          </ul>
        </div>
      ))}
      <div className={styles.footer}>
        <div className={styles.footerTitle}>Roadmap</div>
        <p className={styles.note}>Trading, analytics, and layout presets are coming soon.</p>
      </div>
    </nav>
  );
}
