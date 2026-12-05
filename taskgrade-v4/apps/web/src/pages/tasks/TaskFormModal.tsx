import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { api } from '../../api';
import { PRIORITIES } from '../../components/taskBits';
import { ErrorBox, Modal, Spinner } from '../../components/ui';
import type { Assignable, Priority, TaskDetail, TaskSummary } from '../../types';

/** Converts an ISO date to the value format of <input type="datetime-local">. */
const toLocalInput = (iso: string) => {
  const d = new Date(iso);
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 16);
};

export function TaskFormModal({
  task,
  onClose,
  onSaved,
}: {
  task?: TaskDetail;
  onClose: () => void;
  onSaved?: (id: string) => void;
}) {
  const qc = useQueryClient();
  const editing = Boolean(task);
  const assignable = useQuery({ queryKey: ['assignable'], queryFn: () => api<Assignable>('/teams/assignable') });

  const defaultDue = new Date(Date.now() + 7 * 24 * 3600 * 1000).toISOString();
  const [form, setForm] = useState({
    title: task?.title ?? '',
    description: task?.description ?? '',
    priority: (task?.priority ?? 'MEDIUM') as Priority,
    dueAt: toLocalInput(task?.dueAt ?? defaultDue),
    mode: task?.team ? 'team' : ('people' as 'team' | 'people'),
    teamId: task?.team?.id ?? '',
    assigneeIds: task?.assignees.map((a) => a.id) ?? ([] as string[]),
  });

  const save = useMutation({
    mutationFn: () => {
      const base = {
        title: form.title,
        description: form.description,
        priority: form.priority,
        dueAt: new Date(form.dueAt).toISOString(),
      };
      if (editing) {
        const canReassign = task!.status === 'ASSIGNED' || task!.status === 'IN_PROGRESS';
        const changedPeople =
          form.mode === 'people' &&
          JSON.stringify([...form.assigneeIds].sort()) !== JSON.stringify(task!.assignees.map((a) => a.id).sort());
        return api<TaskSummary>(`/tasks/${task!.id}`, {
          method: 'PATCH',
          body: { ...base, ...(canReassign && changedPeople ? { assigneeIds: form.assigneeIds } : {}) },
        });
      }
      return api<TaskSummary>('/tasks', {
        method: 'POST',
        body: { ...base, ...(form.mode === 'team' ? { teamId: form.teamId } : { assigneeIds: form.assigneeIds }) },
      });
    },
    onSuccess: (t) => {
      qc.invalidateQueries({ queryKey: ['tasks'] });
      qc.invalidateQueries({ queryKey: ['task', t.id] });
      qc.invalidateQueries({ queryKey: ['dashboard'] });
      onSaved?.(t.id);
      onClose();
    },
  });

  const toggle = (id: string) =>
    setForm((f) => ({ ...f, assigneeIds: f.assigneeIds.includes(id) ? f.assigneeIds.filter((x) => x !== id) : [...f.assigneeIds, id] }));

  const submit = (e: FormEvent) => {
    e.preventDefault();
    save.mutate();
  };

  return (
    <Modal title={editing ? 'Edit task' : 'New task'} onClose={onClose}>
      <form className="form" onSubmit={submit}>
        <ErrorBox error={save.error || assignable.error} />
        <label>
          Title
          <input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} required minLength={3} maxLength={200} />
        </label>
        <label>
          Description &amp; acceptance criteria
          <textarea rows={6} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} required />
        </label>
        <div className="form-row">
          <label>
            Priority
            <select value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value as Priority })}>
              {PRIORITIES.map((p) => (
                <option key={p}>{p}</option>
              ))}
            </select>
          </label>
          <label>
            Deadline
            <input type="datetime-local" value={form.dueAt} onChange={(e) => setForm({ ...form, dueAt: e.target.value })} required />
          </label>
        </div>

        {assignable.isLoading ? (
          <Spinner />
        ) : (
          <>
            {!editing && (
              <div className="toolbar">
                <label className="checkbox">
                  <input type="radio" checked={form.mode === 'people'} onChange={() => setForm({ ...form, mode: 'people' })} /> Assign to people
                </label>
                <label className="checkbox">
                  <input type="radio" checked={form.mode === 'team'} onChange={() => setForm({ ...form, mode: 'team' })} /> Assign to a whole team
                </label>
              </div>
            )}
            {form.mode === 'team' && !editing ? (
              <label>
                Team
                <select value={form.teamId} onChange={(e) => setForm({ ...form, teamId: e.target.value })} required>
                  <option value="">Select a team…</option>
                  {assignable.data?.teams.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name} ({t.memberCount} members)
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              <fieldset className="card-body" style={{ border: '1px solid var(--border)', borderRadius: 6 }}>
                <legend>Assignees</legend>
                {assignable.data?.employees.length === 0 && <p className="muted">No employees in your teams yet.</p>}
                {assignable.data?.employees.map((u) => (
                  <label key={u.id} className="checkbox">
                    <input type="checkbox" checked={form.assigneeIds.includes(u.id)} onChange={() => toggle(u.id)} /> {u.name}{' '}
                    <small className="muted">{u.email}</small>
                  </label>
                ))}
              </fieldset>
            )}
          </>
        )}
        <div className="form-actions">
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button className="btn btn-primary" disabled={save.isPending}>
            {editing ? 'Save changes' : 'Create & assign'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
