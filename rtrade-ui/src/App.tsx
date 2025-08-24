// src/App.tsx
import { Navigate, Route, Routes } from "react-router-dom";
import BacktestWorkspace from "./pages/BacktestWorkspace";
import JobsPage from "./pages/JobsPage";
import SettingsPage from "./pages/SettingsPage";
import SweepsPage from "./pages/SweepsPage";
import SseTestPage from "./pages/SseTestPage";
import AppShellLayout from "./components/shell/AppShellLayout";
import { BucketsPage } from "./features/buckets/BucketsPage";
import { BucketEvaluationPage } from "./features/buckets/BucketEvaluationPage";

export default function App() {
  return (
    <Routes>
      <Route element={<AppShellLayout />}>
        <Route path="/" element={<Navigate to="/backtests" replace />} />
        <Route path="/backtests" element={<BacktestWorkspace />} />
        <Route path="/sweeps" element={<SweepsPage />} />
        
        {/* Portfolio Management Routes */}
        <Route path="/portfolio/buckets" element={<BucketsPage />} />
        
        {/* Research Routes */}
        <Route path="/research/bucket-evaluation" element={<BucketEvaluationPage />} />
        
        {/* System Routes */}
        <Route path="/jobs" element={<JobsPage />} />
        <Route path="/settings" element={<SettingsPage />} />
        <Route path="/system/sse" element={<SseTestPage />} />
        
        {/* Legacy redirect for old buckets route */}
        <Route path="/buckets" element={<Navigate to="/portfolio/buckets" replace />} />
        
        <Route path="*" element={<Navigate to="/backtests" replace />} />
      </Route>
    </Routes>
  );
}