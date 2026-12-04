import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { api } from '../../api';
import { useAuth } from '../../auth';
import { Card, Empty, ErrorBox, fmtDateTime, initials } from '../../components/ui';
import type { TaskDetail } from '../../types';

export function CommentsSection({ task }: { task: TaskDetail }) {
  const qc = useQueryClient();
  const { user } = useAuth();
  const [body, setBody] = useState('');

  const add = useMutation({
    mutationFn: () => api(`/tasks/${task.id}/comments`, { method: 'POST', body: { body } }),
    onSuccess: () => {
      setBody('');
      qc.invalidateQueries({ queryKey: ['task', task.id] });
    },
  });
  const remove = useMutation({
    mutationFn: (commentId: string) => api(`/tasks/${task.id}/comments/${commentId}`, { method: 'DELETE' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['task', task.id] }),
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (body.trim()) add.mutate();
  };

  return (
    <Card title={`Discussion (${task.comments.length})`}>
      <ErrorBox error={add.error || remove.error} />
      <div className="comments">
        {task.comments.length === 0 && <Empty>No comments yet.</Empty>}
        {task.comments.map((c) => (
          <div className="comment" key={c.id}>
            <span className="avatar">{initials(c.author.name)}</span>
            <div className="comment-body">
              <div className="comment-meta">
                <strong>{c.author.name}</strong> · {fmtDateTime(c.createdAt)}
                {(c.author.id === user?.id || user?.role === 'ADMIN') && (
                  <button className="btn btn-ghost btn-sm" onClick={() => remove.mutate(c.id)}>
                    delete
                  </button>
                )}
              </div>
              {/* Rendered as text – React escapes it, so comments cannot inject HTML. */}
              <div className="prose">{c.body}</div>
            </div>
          </div>
        ))}
      </div>
      <form className="form" onSubmit={submit} style={{ marginTop: 16 }}>
        <textarea placeholder="Write a comment…" value={body} maxLength={5000} onChange={(e) => setBody(e.target.value)} />
        <div className="form-actions">
          <button className="btn btn-primary" disabled={add.isPending || !body.trim()}>
            Comment
          </button>
        </div>
      </form>
    </Card>
  );
}
