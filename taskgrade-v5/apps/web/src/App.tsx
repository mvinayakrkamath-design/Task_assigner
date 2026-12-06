import type { ReactNode } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { useAuth } from './auth';
import { Layout } from './components/Layout';
import { Spinner } from './components/ui';
import { TeamsPage } from './pages/admin/TeamsPage';
import { UsersPage } from './pages/admin/UsersPage';
import { ChangePasswordPage } from './pages/ChangePasswordPage';
import { DashboardPage } from './pages/DashboardPage';
import { GradeHistoryPage } from './pages/GradeHistoryPage';
import { LoginPage } from './pages/LoginPage';
import { TaskDetailPage } from './pages/tasks/TaskDetailPage';
import { TasksPage } from './pages/tasks/TasksPage';
import { SnapshotPage } from './pages/workspace/SnapshotPage';
import { WorkspacePage } from './pages/workspace/WorkspacePage';
import type { Role } from './types';

function Protected({ roles, children }: { roles?: Role[]; children: ReactNode }) {
  const { user, loading } = useAuth();
  if (loading) return <Spinner />;
  if (!user) return <Navigate to="/login" replace />;
  if (user.mustChangePassword) return <Navigate to="/change-password" replace />;
  if (roles && !roles.includes(user.role)) return <Navigate to="/" replace />;
  return <>{children}</>;
}

export function App() {
  const { user, loading } = useAuth();
  if (loading) return <Spinner />;

  return (
    <Routes>
      <Route path="/login" element={user && !user.mustChangePassword ? <Navigate to="/" replace /> : <LoginPage />} />
      <Route path="/change-password" element={user ? <ChangePasswordPage /> : <Navigate to="/login" replace />} />
      <Route
        element={
          <Protected>
            <Layout />
          </Protected>
        }
      >
        <Route index element={<DashboardPage />} />
        <Route path="tasks" element={<TasksPage />} />
        <Route path="grade-history" element={<Protected roles={["EMPLOYEE"]}><GradeHistoryPage /></Protected>} />
        <Route path="tasks/:id" element={<TaskDetailPage />} />
        <Route path="tasks/:id/code" element={<WorkspacePage />} />
        <Route path="tasks/:id/snapshots/:snapshotId" element={<SnapshotPage />} />
        <Route path="teams" element={<TeamsPage />} />
        <Route
          path="admin/users"
          element={
            <Protected roles={['ADMIN']}>
              <UsersPage />
            </Protected>
          }
        />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
