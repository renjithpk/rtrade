import SweepWizard from "../features/sweeps/SweepWizard";
import styles from "./SweepsPage.module.css";

export default function SweepsPage() {
  return (
    <div className={styles.root}>
      <SweepWizard />
    </div>
  );
}
