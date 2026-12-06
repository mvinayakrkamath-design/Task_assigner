import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../../api';
import { DueDate, PriorityBadge, StatusBadge } from '../../components/taskBits';
import { Card, ErrorBox, fmtDateTime, Spinner } from '../../components/ui';
import type { TaskDetail, TaskStatus } from '../../types';
import { AttachmentsSection } from './AttachmentsSection';
import { CommentsSection } from './CommentsSection';
import { SubmissionsSection } from './SubmissionsSection';
import { GradingSection } from './GradingSection';
import { CodeReviewSection } from './CodeReviewSection';
import { SubmitModal } from './SubmitModal';
import { TaskFormModal } from './TaskFormModal';

export function TaskDetailPage() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [editing, setEditing] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const task = useQuery({ queryKey: ['task', id], queryFn: () => api<TaskDetail>(`/tasks/${id}`) });

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ['task', id] });
    qc.invalidateQueries({ queryKey: ['tasks'] });
    qc.invalidateQueries({ queryKey: ['dashboard'] });
  };

  const transition = useMutation({
    mutationFn: (body: { to: TaskStatus; comment?: string }) => api(`/tasks/${id}/status`, { method: 'POST', body }),
    onSuccess: invalidate,
  });
  const remove = useMutation({
    mutationFn: () => api(`/tasks/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['tasks'] });
      navigate('/tasks');
    },
  });

  if (task.isLoading) return <Spinner />;
  if (task.error || !task.data) return <ErrorBox error={task.error ?? new Error('Task not found')} />;
  const t = task.data;
  const { canManage, isAssignee } = t.permissions;

  return (
    <>
      <div className="page-head">
        <div>
          <h1 style={{ marginBottom: 6 }}>{t.title}</h1>
          <StatusBadge status={t.status} /> <PriorityBadge priority={t.priority} />
        </div>
        <div className="card-actions">
          <Link className="btn" to={`/tasks/${t.id}/code`}>
            {'</>'} Code workspace
          </Link>
          {isAssignee && t.status === 'ASSIGNED' && (
            <button className="btn btn-primary" onClick={() => transition.mutate({ to: 'IN_PROGRESS' })}>
              Start working
            </button>
          )}
          {isAssignee && t.status === 'IN_PROGRESS' && (
            <button className="btn btn-primary" onClick={() => setSubmitting(true)}>
              Submit for review
            </button>
          )}
          {canManage && t.status === 'SUBMITTED' && (
            <button
              className="btn"
              onClick={() => {
                const comment = window.prompt('What needs to change?') ?? undefined;
                if (comment !== undefined) transition.mutate({ to: 'IN_PROGRESS', comment: comment || undefined });
              }}
            >
              Request changes
            </button>
          )}
          {canManage && t.status !== 'GRADED' && (
            <button className="btn" onClick={() => setEditing(true)}>
              Edit
            </button>
          )}
          {canManage && t.status === 'ASSIGNED' && (
            <button className="btn btn-danger" onClick={() => window.confirm('Delete this task permanently?') && remove.mutate()}>
              Delete
            </button>
          )}
        </div>
      </div>
      <ErrorBox error={transition.error || remove.error} />

      <div className="grid grid-3">
        <div>
          <Card title="Description">
            <div className="prose">{t.description}</div>
          </Card>
          <SubmissionsSection task={t} />
          <CodeReviewSection task={t} />
          <GradingSection task={t} />
          <CommentsSection task={t} />
        </div>
        <div>
          <Card title="Details">
            <dl className="kv">
              <dt>Deadline</dt>
              <dd>
                <DueDate task={t} />
              </dd>
              <dt>Manager</dt>
              <dd>{t.createdBy.name}</dd>
              <dt>Assigned to</dt>
              <dd>
                {t.team && <div>Team: {t.team.name}</div>}
                {t.assignees.map((a) => (
                  <div key={a.id}>{a.name}</div>
                ))}
              </dd>
              <dt>Created</dt>
              <dd>{fmtDateTime(t.createdAt)}</dd>
              <dt>Started</dt>
              <dd>{fmtDateTime(t.startedAt)}</dd>
              <dt>Submitted</dt>
              <dd>{fmtDateTime(t.submittedAt)}</dd>
              <dt>Graded</dt>
              <dd>{fmtDateTime(t.gradedAt)}</dd>
            </dl>
          </Card>
          <AttachmentsSection task={t} />
        </div>
      </div>
      {editing && <TaskFormModal task={t} onClose={() => setEditing(false)} />}
      {submitting && <SubmitModal task={t} onClose={() => setSubmitting(false)} />}
    </>
  );
}
