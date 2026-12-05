import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';
import { DueDate, PriorityBadge, StatusBadge } from '../components/taskBits';
import { Card, Empty, ErrorBox, Spinner } from '../components/ui';
import type { TaskStatus, TaskSummary } from '../types';

interface DashboardData {
  counts: Record<TaskStatus, number>;
  overdue: number;
  upcoming: TaskSummary[];
}

export function DashboardPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const dash = useQuery({ queryKey: ['dashboard'], queryFn: () => api<DashboardData>('/dashboard') });

  if (dash.isLoading) return <Spinner />;
  if (dash.error || !dash.data) return <ErrorBox error={dash.error} />;
  const { counts, overdue, upcoming } = dash.data;
  const open = counts.ASSIGNED + counts.IN_PROGRESS;

  return (
    <>
      <h1>Welcome back, {user?.name.split(' ')[0]}</h1>
      <div className="stats">
        <div className="stat">
          <div className="label">Open tasks</div>
          <div className="value">{open}</div>
          <div className="hint">
            {counts.ASSIGNED} not started · {counts.IN_PROGRESS} in progress
          </div>
        </div>
        <div className="stat">
          <div className="label">Awaiting review</div>
          <div className="value">{counts.SUBMITTED}</div>
        </div>
        <div className="stat">
          <div className="label">Graded</div>
          <div className="value">{counts.GRADED}</div>
        </div>
        <div className="stat">
          <div className="label">Overdue</div>
          <div className="value" style={{ color: overdue ? 'var(--red)' : undefined }}>
            {overdue}
          </div>
        </div>
      </div>

      <Card title="Due in the next 7 days" actions={<Link to="/tasks">All tasks →</Link>}>
        {upcoming.length === 0 ? (
          <Empty>Nothing due this week.</Empty>
        ) : (
          <table className="table">
            <tbody>
              {upcoming.map((t) => (
                <tr key={t.id} className="clickable" onClick={() => navigate(`/tasks/${t.id}`)}>
                  <td>
                    <strong>{t.title}</strong>
                  </td>
                  <td>
                    <StatusBadge status={t.status} />
                  </td>
                  <td>
                    <PriorityBadge priority={t.priority} />
                  </td>
                  <td>{t.assignees.map((a) => a.name).join(', ')}</td>
                  <td>
                    <DueDate task={t} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
    </>
  );
}
