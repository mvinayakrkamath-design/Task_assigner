import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../../api';
import { useAuth } from '../../auth';
import { CollabEditor, type ConnectionStatus, type Peer } from '../../components/editor/CollabEditor';
import { StatusBadge } from '../../components/taskBits';
import { Badge, ErrorBox, fmtDateTime, Spinner } from '../../components/ui';
import type { CodeFile, WorkspaceData } from '../../types';

const STATUS_TEXT: Record<ConnectionStatus, string> = {
  connecting: 'Connecting…',
  connected: 'Live',
  disconnected: 'Offline – edits will sync on reconnect',
  denied: 'Access denied',
};

export function WorkspacePage() {
  const { id: taskId = '' } = useParams();
  const { user } = useAuth();
  const qc = useQueryClient();
  const [activeId, setActiveId] = useState<string | null>(null);
  const [status, setStatus] = useState<ConnectionStatus>('connecting');
  const [peers, setPeers] = useState<Peer[]>([]);

  const ws = useQuery({
    queryKey: ['workspace', taskId],
    queryFn: () => api<WorkspaceData>(`/tasks/${taskId}/workspace`),
    refetchInterval: 15_000, // pick up files created/renamed by collaborators
  });

  const files = ws.data?.files ?? [];
  const active: CodeFile | undefined = files.find((f) => f.id === activeId) ?? files[0];
  const readOnly = ws.data?.access !== 'write';

  useEffect(() => {
    if (status === 'denied') void ws.refetch(); // permissions/file list probably changed
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status]);

  const refresh = () => qc.invalidateQueries({ queryKey: ['workspace', taskId] });
  const createFile = useMutation({
    mutationFn: (path: string) => api<CodeFile>(`/tasks/${taskId}/workspace/files`, { method: 'POST', body: { path } }),
    onSuccess: (f) => {
      refresh();
      setActiveId(f.id);
    },
  });
  const renameFile = useMutation({
    mutationFn: ({ fileId, path }: { fileId: string; path: string }) =>
      api(`/tasks/${taskId}/workspace/files/${fileId}`, { method: 'PATCH', body: { path } }),
    onSuccess: refresh,
  });
  const deleteFile = useMutation({
    mutationFn: (fileId: string) => api(`/tasks/${taskId}/workspace/files/${fileId}`, { method: 'DELETE' }),
    onSuccess: () => {
      setActiveId(null);
      refresh();
    },
  });
  const snapshot = useMutation({
    mutationFn: (label: string) => api(`/tasks/${taskId}/workspace/snapshots`, { method: 'POST', body: { label } }),
    onSuccess: refresh,
  });

  const me = useMemo(() => ({ name: user?.name ?? 'Me', color: ws.data?.me.color ?? '#2b59c3' }), [user?.name, ws.data?.me.color]);
  const uniquePeers = useMemo(() => {
    const seen = new Map<string, Peer>();
    for (const p of peers) if (!seen.has(p.name) || p.self) seen.set(p.name, p);
    return [...seen.values()];
  }, [peers]);

  if (ws.isLoading) return <Spinner />;
  if (ws.error || !ws.data) return <ErrorBox error={ws.error} />;

  return (
    <>
      <div className="page-head">
        <div>
          <Link to={`/tasks/${taskId}`}>← {ws.data.task.title}</Link>
          <h1 style={{ margin: '4px 0 0' }}>
            Code workspace <StatusBadge status={ws.data.task.status} />{' '}
            {readOnly ? <Badge tone="amber">read-only</Badge> : <Badge tone="green">editing</Badge>}
          </h1>
        </div>
      </div>
      <ErrorBox error={createFile.error || renameFile.error || deleteFile.error || snapshot.error} />

      <div className="ide">
        {/* ---- file tree ---- */}
        <aside className="ide-files">
          <div className="card-header" style={{ padding: 0, border: 0 }}>
            <h3 style={{ margin: 0 }}>Files</h3>
            {!readOnly && (
              <button
                className="btn btn-sm"
                onClick={() => {
                  const path = window.prompt('New file path (e.g. src/main.py)');
                  if (path) createFile.mutate(path.trim());
                }}
              >
                + New
              </button>
            )}
          </div>
          <ul>
            {files.map((f) => (
              <li key={f.id} className={f.id === active?.id ? 'active' : ''} onClick={() => setActiveId(f.id)} title={f.path}>
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{f.path}</span>
              </li>
            ))}
          </ul>
          {active && !readOnly && (
            <div className="toolbar">
              <button
                className="btn btn-sm"
                onClick={() => {
                  const path = window.prompt('Rename to', active.path);
                  if (path && path !== active.path) renameFile.mutate({ fileId: active.id, path: path.trim() });
                }}
              >
                Rename
              </button>
              <button className="btn btn-sm" onClick={() => window.confirm(`Delete ${active.path}?`) && deleteFile.mutate(active.id)}>
                Delete
              </button>
            </div>
          )}
        </aside>

        {/* ---- editor ---- */}
        <section className="ide-main">
          <div className="ide-tabbar">
            <strong className="mono">{active?.path ?? 'No file'}</strong>
            <span className="muted">{active?.language}</span>
            <span className="spacer" />
            <span className={`status-dot ${status === 'connected' ? 'connected' : status === 'connecting' ? 'connecting' : ''}`} />
            <span className="muted">{STATUS_TEXT[status]}</span>
          </div>
          {active ? (
            <CollabEditor
              key={`${active.id}:${readOnly}`}
              taskId={taskId}
              workspaceId={ws.data.id}
              file={active}
              readOnly={readOnly}
              me={me}
              onStatus={setStatus}
              onPeers={setPeers}
            />
          ) : (
            <p className="empty">Create a file to start coding.</p>
          )}
        </section>

        {/* ---- presence & versions ---- */}
        <aside className="ide-side">
          <h3>In this file ({uniquePeers.length})</h3>
          <div className="presence">
            {uniquePeers.map((p) => (
              <div key={p.clientId} className="presence-item">
                <span className="presence-swatch" style={{ background: p.color }} />
                {p.name} {p.self && <small className="muted">(you)</small>}
              </div>
            ))}
          </div>

          <div className="card-header" style={{ padding: '12px 0 0', border: 0 }}>
            <h3 style={{ margin: 0 }}>Snapshots</h3>
            {!readOnly && (
              <button
                className="btn btn-sm"
                disabled={snapshot.isPending}
                onClick={() => {
                  const label = window.prompt('Snapshot name', `Checkpoint ${new Date().toLocaleTimeString()}`);
                  if (label) snapshot.mutate(label);
                }}
              >
                {snapshot.isPending ? 'Saving…' : 'Save'}
              </button>
            )}
          </div>
          <div className="snapshot-list">
            {ws.data.snapshots.length === 0 && <small className="muted">No snapshots yet. Submitting the task saves one automatically.</small>}
            {ws.data.snapshots.map((s) => (
              <Link key={s.id} to={`/tasks/${taskId}/snapshots/${s.id}`} className="snapshot-item">
                <strong>{s.label}</strong>
                <br />
                <small className="muted">
                  {s.createdBy.name} · {fmtDateTime(s.createdAt)}
                </small>
              </Link>
            ))}
          </div>
          <small className="muted" style={{ marginTop: 'auto' }}>
            Tip: Ctrl/Cmd+Z undoes only your own changes. Everyone's edits merge automatically.
          </small>
        </aside>
      </div>
    </>
  );
}
