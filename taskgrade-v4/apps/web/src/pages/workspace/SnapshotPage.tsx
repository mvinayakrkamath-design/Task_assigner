import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../../api';
import { Card, ErrorBox, fmtDateTime, Spinner } from '../../components/ui';
import type { SnapshotDetail } from '../../types';
import { CodeLines } from './CodeLines';

/** Read-only view of an immutable code snapshot. */
export function SnapshotPage() {
  const { id: taskId = '', snapshotId = '' } = useParams();
  const [path, setPath] = useState<string | null>(null);
  const snap = useQuery({
    queryKey: ['snapshot', snapshotId],
    queryFn: () => api<SnapshotDetail>(`/tasks/${taskId}/workspace/snapshots/${snapshotId}`),
    staleTime: Infinity, // snapshots never change
  });

  if (snap.isLoading) return <Spinner />;
  if (snap.error || !snap.data) return <ErrorBox error={snap.error} />;
  const file = snap.data.files.find((f) => f.path === path) ?? snap.data.files[0];

  return (
    <>
      <div className="page-head">
        <div>
          <Link to={`/tasks/${taskId}`}>← Back to task</Link>
          <h1 style={{ margin: '4px 0 0' }}>{snap.data.label}</h1>
          <small className="muted">
            Snapshot by {snap.data.createdBy.name} · {fmtDateTime(snap.data.createdAt)}
          </small>
        </div>
        <Link className="btn" to={`/tasks/${taskId}/code`}>
          Open live workspace
        </Link>
      </div>
      <Card
        title={
          <select value={file?.path ?? ''} onChange={(e) => setPath(e.target.value)}>
            {snap.data.files.map((f) => (
              <option key={f.path}>{f.path}</option>
            ))}
          </select>
        }
      >
        {file ? <CodeLines content={file.content} /> : <p className="empty">This snapshot has no files.</p>}
      </Card>
    </>
  );
}
