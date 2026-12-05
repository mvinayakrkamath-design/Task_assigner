import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { api } from '../../api';
import { FileList } from '../../components/files';
import { Card, Empty, ErrorBox, fmtDateTime, Spinner } from '../../components/ui';
import type { Submission, TaskDetail } from '../../types';

export function useSubmissions(taskId: string) {
  return useQuery({ queryKey: ['submissions', taskId], queryFn: () => api<Submission[]>(`/tasks/${taskId}/submissions`) });
}

export function SubmissionsSection({ task }: { task: TaskDetail }) {
  const subs = useSubmissions(task.id);
  return (
    <Card title="Submissions">
      <ErrorBox error={subs.error} />
      {subs.isLoading && <Spinner />}
      {subs.data?.length === 0 && <Empty>Nothing submitted yet.</Empty>}
      <div className="comments">
        {subs.data?.map((s, i) => (
          <div key={s.id} className="comment-body">
            <div className="comment-meta">
              <strong>Version {s.version}</strong> {i === 0 && '(latest)'} · {s.submittedBy.name} · {fmtDateTime(s.createdAt)}
            </div>
            {s.notes && <div className="prose" style={{ marginBottom: 8 }}>{s.notes}</div>}
            {s.snapshot && (
              <p style={{ margin: '0 0 8px' }}>
                Code: <Link to={`/tasks/${task.id}/snapshots/${s.snapshot.id}`}>{s.snapshot.label}</Link>
              </p>
            )}
            <FileList files={s.files} />
          </div>
        ))}
      </div>
    </Card>
  );
}
