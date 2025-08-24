import BacktestPage from "./pages/BacktestPage";
import styles from "./App.module.css";

export default function App() {
  return (
    <div className={styles.root}>
      <div className={styles.container}>
        <BacktestPage />
      </div>
    </div>
  );
}
