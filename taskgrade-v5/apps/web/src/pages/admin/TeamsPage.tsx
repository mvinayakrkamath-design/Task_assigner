import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { api } from '../../api';
import { useAuth } from '../../auth';
import { Card, Empty, ErrorBox, Modal, Spinner } from '../../components/ui';
import type { Paged, Team, User } from '../../types';

export function TeamsPage() {
  const { user } = useAuth();
  const qc = useQueryClient();
  const isAdmin = user?.role === 'ADMIN';
  const [editing, setEditing] = useState<Team | 'new' | null>(null);
  const teams = useQuery({ queryKey: ['teams'], queryFn: () => api<Team[]>('/teams') });
  const remove = useMutation({
    mutationFn: (id: string) => api(`/teams/${id}`, { method: 'DELETE' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['teams'] }),
  });

  return (
    <>
      <div className="page-head">
        <h1>Teams</h1>
        {isAdmin && (
          <button className="btn btn-primary" onClick={() => setEditing('new')}>
            + New team
          </button>
        )}
      </div>
      <ErrorBox error={teams.error || remove.error} />
      {teams.isLoading && <Spinner />}
      {teams.data?.length === 0 && (
        <Card>
          <Empty>No teams yet.</Empty>
        </Card>
      )}
      <div className="grid grid-2">
        {teams.data?.map((t) => (
          <Card
            key={t.id}
            title={t.name}
            actions={
              isAdmin && (
                <>
                  <button className="btn btn-sm" onClick={() => setEditing(t)}>
                    Edit
                  </button>
                  <button className="btn btn-sm" onClick={() => window.confirm(`Delete team ${t.name}?`) && remove.mutate(t.id)}>
                    Delete
                  </button>
                </>
              )
            }
          >
            {t.description && <p className="muted">{t.description}</p>}
            <p>
              <strong>Manager:</strong> {t.manager.name}
            </p>
            <strong>Members ({t.members.length})</strong>
            <ul>
              {t.members.map((m) => (
                <li key={m.id}>
                  {m.name} <small className="muted">{m.email}</small>
                </li>
              ))}
            </ul>
          </Card>
        ))}
      </div>
      {editing && <TeamModal team={editing === 'new' ? undefined : editing} onClose={() => setEditing(null)} />}
    </>
  );
}

function TeamModal({ team, onClose }: { team?: Team; onClose: () => void }) {
  const qc = useQueryClient();
  const managers = useQuery({
    queryKey: ['users', 'MANAGER'],
    queryFn: () => api<Paged<User>>('/users', { query: { role: 'MANAGER', active: 'true', pageSize: 100 } }),
  });
  const employees = useQuery({
    queryKey: ['users', 'EMPLOYEE'],
    queryFn: () => api<Paged<User>>('/users', { query: { role: 'EMPLOYEE', active: 'true', pageSize: 100 } }),
  });
  const [form, setForm] = useState({
    name: team?.name ?? '',
    description: team?.description ?? '',
    managerId: team?.manager.id ?? '',
    memberIds: team?.members.map((m) => m.id) ?? ([] as string[]),
  });
  const save = useMutation({
    mutationFn: () => (team ? api(`/teams/${team.id}`, { method: 'PATCH', body: form }) : api('/teams', { method: 'POST', body: form })),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['teams'] });
      qc.invalidateQueries({ queryKey: ['assignable'] });
      onClose();
    },
  });
  const toggle = (id: string) =>
    setForm((f) => ({ ...f, memberIds: f.memberIds.includes(id) ? f.memberIds.filter((x) => x !== id) : [...f.memberIds, id] }));

  return (
    <Modal title={team ? `Edit ${team.name}` : 'New team'} onClose={onClose}>
      <form
        className="form"
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          save.mutate();
        }}
      >
        <ErrorBox error={save.error} />
        <label>
          Name
          <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required minLength={2} />
        </label>
        <label>
          Description
          <input value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
        </label>
        <label>
          Manager
          <select value={form.managerId} onChange={(e) => setForm({ ...form, managerId: e.target.value })} required>
            <option value="">Select…</option>
            {managers.data?.items.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>
        </label>
        <fieldset className="card-body" style={{ border: '1px solid var(--border)', borderRadius: 6, maxHeight: 260, overflowY: 'auto' }}>
          <legend>Members</legend>
          {employees.data?.items.map((u) => (
            <label key={u.id} className="checkbox">
              <input type="checkbox" checked={form.memberIds.includes(u.id)} onChange={() => toggle(u.id)} /> {u.name}
            </label>
          ))}
        </fieldset>
        <div className="form-actions">
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button className="btn btn-primary" disabled={save.isPending}>
            Save team
          </button>
        </div>
      </form>
    </Modal>
  );
}
