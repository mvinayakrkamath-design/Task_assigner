import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../../api';
import { useAuth } from '../../auth';
import { DueDate, PRIORITIES, PriorityBadge, STATUSES, statusLabel, StatusBadge } from '../../components/taskBits';
import { Card, Empty, ErrorBox, Spinner } from '../../components/ui';
import type { Paged, Priority, TaskStatus, TaskSummary } from '../../types';
import { TaskFormModal } from './TaskFormModal';

export function TasksPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [filters, setFilters] = useState({ search: '', status: '' as TaskStatus | '', priority: '' as Priority | '', overdue: false });
  const [sort, setSort] = useState<'dueAt' | 'createdAt' | 'priority'>('dueAt');
  const [page, setPage] = useState(1);
  const [creating, setCreating] = useState(false);
  const canCreate = user?.role === 'MANAGER' || user?.role === 'ADMIN';

  const tasks = useQuery({
    queryKey: ['tasks', filters, sort, page],
    queryFn: () =>
      api<Paged<TaskSummary>>('/tasks', {
        query: { ...filters, overdue: filters.overdue ? 'true' : undefined, sort, page, pageSize: 20 },
      }),
  });
  const totalPages = tasks.data ? Math.max(1, Math.ceil(tasks.data.total / tasks.data.pageSize)) : 1;
  const set = (patch: Partial<typeof filters>) => {
    setFilters({ ...filters, ...patch });
    setPage(1);
  };

  return (
    <>
      <div className="page-head">
        <h1>{user?.role === 'EMPLOYEE' ? 'My tasks' : 'Tasks'}</h1>
        {canCreate && (
          <button className="btn btn-primary" onClick={() => setCreating(true)}>
            + New task
          </button>
        )}
      </div>
      <Card>
        <div className="toolbar">
          <input placeholder="Search title…" value={filters.search} onChange={(e) => set({ search: e.target.value })} />
          <select value={filters.status} onChange={(e) => set({ status: e.target.value as TaskStatus | '' })}>
            <option value="">All statuses</option>
            {STATUSES.map((s) => (
              <option key={s} value={s}>
                {statusLabel(s)}
              </option>
            ))}
          </select>
          <select value={filters.priority} onChange={(e) => set({ priority: e.target.value as Priority | '' })}>
            <option value="">All priorities</option>
            {PRIORITIES.map((p) => (
              <option key={p}>{p}</option>
            ))}
          </select>
          <select value={sort} onChange={(e) => setSort(e.target.value as typeof sort)}>
            <option value="dueAt">Sort: deadline</option>
            <option value="priority">Sort: priority</option>
            <option value="createdAt">Sort: newest</option>
          </select>
          <label className="checkbox">
            <input type="checkbox" checked={filters.overdue} onChange={(e) => set({ overdue: e.target.checked })} /> Overdue only
          </label>
        </div>
        <ErrorBox error={tasks.error} />
        {tasks.isLoading ? (
          <Spinner />
        ) : tasks.data?.items.length === 0 ? (
          <Empty>No tasks match these filters.</Empty>
        ) : (
          <table className="table">
            <thead>
              <tr>
                <th>Title</th>
                <th>Status</th>
                <th>Priority</th>
                <th>Assigned to</th>
                <th>Deadline</th>
                <th>Manager</th>
              </tr>
            </thead>
            <tbody>
              {tasks.data?.items.map((t) => (
                <tr key={t.id} className="clickable" onClick={() => navigate(`/tasks/${t.id}`)}>
                  <td>
                    <strong>{t.title}</strong>
                    {t._count.comments > 0 && <small className="muted"> · {t._count.comments} comments</small>}
                  </td>
                  <td>
                    <StatusBadge status={t.status} />
                  </td>
                  <td>
                    <PriorityBadge priority={t.priority} />
                  </td>
                  <td>{t.team ? `${t.team.name} (team)` : t.assignees.map((a) => a.name).join(', ')}</td>
                  <td>
                    <DueDate task={t} />
                  </td>
                  <td>{t.createdBy.name}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <div className="pager">
          <button className="btn btn-sm" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
            ‹ Prev
          </button>
          <span>
            Page {page} of {totalPages}
          </span>
          <button className="btn btn-sm" disabled={page >= totalPages} onClick={() => setPage((p) => p + 1)}>
            Next ›
          </button>
        </div>
      </Card>
      {creating && <TaskFormModal onClose={() => setCreating(false)} onSaved={(id) => navigate(`/tasks/${id}`)} />}
    </>
  );
}
