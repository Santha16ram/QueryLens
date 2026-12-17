import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import AppLayout from './components/layout/AppLayout.jsx';
import AuthLayout from './components/layout/AuthLayout.jsx';
import GuestRoute from './components/layout/GuestRoute.jsx';
import ProtectedRoute from './components/layout/ProtectedRoute.jsx';
import DashboardPage from './pages/DashboardPage.jsx';
import ConnectionsPage from './pages/ConnectionsPage.jsx';
import HistoryPage from './pages/HistoryPage.jsx';
import AnalysisReportPage from './pages/AnalysisReportPage.jsx';
import LoginPage from './pages/LoginPage.jsx';
import NotFoundPage from './pages/NotFoundPage.jsx';
import RegisterPage from './pages/RegisterPage.jsx';
import WorkbenchPage from './pages/WorkbenchPage.jsx';

function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route element={<GuestRoute />}>
          <Route element={<AuthLayout />}>
            <Route path="/login" element={<LoginPage />} />
            <Route path="/register" element={<RegisterPage />} />
          </Route>
        </Route>
        <Route element={<ProtectedRoute />}>
          <Route element={<AppLayout />}>
            <Route index element={<Navigate replace to="/dashboard" />} />
            <Route path="/dashboard" element={<DashboardPage />} />
            <Route path="/connections" element={<ConnectionsPage />} />
            <Route path="/workbench" element={<WorkbenchPage />} />
            <Route path="/history" element={<HistoryPage />} />
            <Route path="/history/:id" element={<AnalysisReportPage />} />
            <Route path="*" element={<NotFoundPage />} />
          </Route>
        </Route>
        <Route path="*" element={<Navigate replace to="/dashboard" />} />
      </Routes>
    </BrowserRouter>
  );
}

export default App;
