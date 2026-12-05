import type { Priority, TaskStatus, TaskSummary } from '../types';
import { Badge } from './ui';

const STATUS_TONE: Record<TaskStatus, string> = {
  ASSIGNED: 'neutral',
  IN_PROGRESS: 'blue',
  SUBMITTED: 'violet',
  GRADED: 'green',
};

const STATUS_LABEL: Record<TaskStatus, string> = {
  ASSIGNED: 'Assigned',
  IN_PROGRESS: 'In progress',
  SUBMITTED: 'Submitted',
  GRADED: 'Graded',
};

const PRIORITY_TONE: Record<Priority, string> = { LOW: 'neutral', MEDIUM: 'blue', HIGH: 'amber', CRITICAL: 'red' };

export const StatusBadge = ({ status }: { status: TaskStatus }) => <Badge tone={STATUS_TONE[status]}>{STATUS_LABEL[status]}</Badge>;

export const PriorityBadge = ({ priority }: { priority: Priority }) => <Badge tone={PRIORITY_TONE[priority]}>{priority.toLowerCase()}</Badge>;

export const isOverdue = (t: Pick<TaskSummary, 'status' | 'dueAt'>) =>
  (t.status === 'ASSIGNED' || t.status === 'IN_PROGRESS') && new Date(t.dueAt).getTime() < Date.now();

export function DueDate({ task }: { task: Pick<TaskSummary, 'status' | 'dueAt'> }) {
  const d = new Date(task.dueAt);
  const label = d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
  return isOverdue(task) ? (
    <span style={{ color: 'var(--red)', fontWeight: 600 }}>{label} · overdue</span>
  ) : (
    <span>{label}</span>
  );
}

export const STATUSES: TaskStatus[] = ['ASSIGNED', 'IN_PROGRESS', 'SUBMITTED', 'GRADED'];
export const PRIORITIES: Priority[] = ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'];
export const statusLabel = (s: TaskStatus) => STATUS_LABEL[s];
