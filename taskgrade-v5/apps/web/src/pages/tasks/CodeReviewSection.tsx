import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '../../api';
import { Card, Empty, ErrorBox, Spinner } from '../../components/ui';
import type { Submission, SnapshotDetail, TaskDetail } from '../../types';
import { CodeLines } from '../workspace/CodeLines';

type ReviewComment = {
  id: string;
  submissionId: string;
  filePath: string;
  lineNumber: number;
  body: string;
  createdAt: string;
  author: { name: string };
};

export function CodeReviewSection({ task }: { task: TaskDetail }) {
  const qc = useQueryClient();
  const [submissionId, setSubmissionId] = useState('');
  const [filePath, setFilePath] = useState('');
  const [lineNumber, setLineNumber] = useState<number | null>(null);
  const [body, setBody] = useState('');

  const submissions = useQuery({
    queryKey: ['submissions', task.id],
    queryFn: () => api<Submission[]>(`/tasks/${task.id}/submissions`),
  });

  const comments = useQuery({
    queryKey: ['review-comments', task.id],
    queryFn: () => api<ReviewComment[]>(`/tasks/${task.id}/review-comments`),
  });

  const selected = submissions.data?.find((s) => s.id === submissionId)
    ?? submissions.data?.[0];

  const snapshot = useQuery({
    queryKey: ['snapshot', selected?.snapshot?.id],
    queryFn: () => api<SnapshotDetail>(
      `/tasks/${task.id}/workspace/snapshots/${selected!.snapshot!.id}`
    ),
    enabled: Boolean(selected?.snapshot?.id),
    staleTime: Infinity,
  });

  const file = snapshot.data?.files.find((f) => f.path === filePath)
    ?? snapshot.data?.files[0];

  const addComment = useMutation({
    mutationFn: () => api(`/tasks/${task.id}/review-comments`, {
      method: 'POST',
      body: {
        submissionId: selected!.id,
        filePath: file!.path,
        lineNumber: lineNumber!,
        body,
      },
    }),
    onSuccess: () => {
      setBody('');
      setLineNumber(null);
      qc.invalidateQueries({ queryKey: ['review-comments', task.id] });
    },
  });

  return (
    <Card title="Code Review">
      <ErrorBox error={submissions.error || comments.error || snapshot.error || addComment.error} />

      {submissions.isLoading && <Spinner />}

      {!submissions.isLoading && submissions.data?.length === 0 && (
        <Empty>No submissions available for review.</Empty>
      )}

      {selected && (
        <>
          <label>Submission</label>
          <select
            className="input"
            value={selected.id}
            onChange={(e) => {
              setSubmissionId(e.target.value);
              setFilePath('');
              setLineNumber(null);
            }}
          >
            {submissions.data?.map((s) => (
              <option key={s.id} value={s.id}>
                Version {s.version} — {s.submittedBy.name}
              </option>
            ))}
          </select>

          {!selected.snapshot && (
            <p className="muted">This submission has no code snapshot. It may contain uploaded files or notes only.</p>
          )}

          {selected.snapshot && snapshot.isLoading && <Spinner />}

          {snapshot.data && (
            <>
              <label>Code file</label>
              <select
                className="input"
                value={file?.path ?? ''}
                onChange={(e) => {
                  setFilePath(e.target.value);
                  setLineNumber(null);
                }}
              >
                {snapshot.data.files.map((f) => (
                  <option key={f.path} value={f.path}>{f.path}</option>
                ))}
              </select>

              {file && (
                <>
                  <p className="muted">Click a line number to add a review comment.</p>
                  <CodeLines
                    content={file.content}
                    onLineClick={task.permissions.canManage ? setLineNumber : undefined}
                    lineClassName={(line) => line === lineNumber ? 'selected' : ''}
                    renderAfterLine={(line) => (
                      <>
                        {comments.data?.filter(
                          (c) => c.submissionId === selected.id &&
                            c.filePath === file.path &&
                            c.lineNumber === line
                        ).map((c) => (
                          <div className="comment-body" key={c.id}>
                            <strong>{c.author.name}</strong>: {c.body}
                          </div>
                        ))}
                      </>
                    )}
                  />

                  {task.permissions.canManage && lineNumber !== null && (
                    <div style={{ marginTop: 14 }}>
                      <label>Comment on line {lineNumber}</label>
                      <textarea
                        className="input"
                        rows={3}
                        value={body}
                        onChange={(e) => setBody(e.target.value)}
                        placeholder="Write your code review comment..."
                      />
                      <button
                        className="btn btn-primary"
                        style={{ marginTop: 10 }}
                        disabled={!body.trim() || addComment.isPending}
                        onClick={() => addComment.mutate()}
                      >
                        {addComment.isPending ? 'Posting...' : 'Post review comment'}
                      </button>
                    </div>
                  )}
                </>
              )}
            </>
          )}
        </>
      )}
    </Card>
  );
}
