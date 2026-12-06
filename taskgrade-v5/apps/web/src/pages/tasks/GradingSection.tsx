import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '../../api';
import { Card, ErrorBox, Spinner } from '../../components/ui';
import type { TaskDetail } from '../../types';

type Criterion = {
  id: string;
  name: string;
  description: string | null;
  weight: number;
};

type Rubric = {
  id: string;
  name: string;
  description: string | null;
  criteria: Criterion[];
};

type Grade = {
  totalScore: number;
  feedback: string | null;
  rubric: Rubric;
  scores: { criterionId: string; score: number; comment: string | null; criterion: Criterion }[];
  gradedBy: { name: string };
  createdAt: string;
};

export function GradingSection({ task }: { task: TaskDetail }) {
  const qc = useQueryClient();
  const [rubricId, setRubricId] = useState('');
  const [scores, setScores] = useState<Record<string, number>>({});
  const [feedback, setFeedback] = useState('');

  const rubrics = useQuery({
    queryKey: ['rubrics'],
    queryFn: () => api<Rubric[]>('/tasks/rubrics'),
    enabled: task.permissions.canManage && task.status === 'SUBMITTED',
  });

  const grade = useQuery({
    queryKey: ['grade', task.id],
    queryFn: () => api<Grade | null>(`/tasks/${task.id}/grade`),
    enabled: task.status === 'GRADED',
  });

  const createRubric = useMutation({
    mutationFn: () => api<Rubric>('/tasks/rubrics', {
      method: 'POST',
      body: {
        name: 'Default Task Evaluation',
        description: 'Standard evaluation rubric',
        criteria: [
          { name: 'Functionality', weight: 30 },
          { name: 'Completeness', weight: 30 },
          { name: 'Code Quality', weight: 25 },
          { name: 'Documentation', weight: 15 },
        ],
      },
    }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['rubrics'] }),
  });

  const submitGrade = useMutation({
    mutationFn: () => api<Grade>(`/tasks/${task.id}/grade`, {
      method: 'POST',
      body: {
        rubricId: selectedRubric!.id,
        feedback,
        scores: selectedRubric!.criteria.map((c) => ({
          criterionId: c.id,
          score: scores[c.id] ?? 0,
        })),
      },
    }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['task', task.id] });
      qc.invalidateQueries({ queryKey: ['tasks'] });
      qc.invalidateQueries({ queryKey: ['dashboard'] });
      qc.invalidateQueries({ queryKey: ['grade', task.id] });
    },
  });

  const selectedRubric = rubrics.data?.find((r) => r.id === rubricId) ?? rubrics.data?.[0];

  if (task.status !== 'SUBMITTED' && task.status !== 'GRADED') return null;

  return (
    <Card title="Grading">
      <ErrorBox error={grade.error || rubrics.error || createRubric.error || submitGrade.error} />

      {task.status === 'GRADED' && (
        <>
          {grade.isLoading && <Spinner />}
          {grade.data && (
            <>
              <h2 style={{ marginTop: 0 }}>{grade.data.totalScore.toFixed(2)} / 100</h2>
              <p>Graded by {grade.data.gradedBy.name}</p>
              <strong>{grade.data.rubric.name}</strong>
              {grade.data.scores.map((s) => (
                <div key={s.criterionId} className="comment-body">
                  {s.criterion.name}: <strong>{s.score} / 100</strong> ({s.criterion.weight}% weight)
                </div>
              ))}
              {grade.data.feedback && (
                <div className="prose" style={{ marginTop: 12 }}>{grade.data.feedback}</div>
              )}
            </>
          )}
        </>
      )}

      {task.status === 'SUBMITTED' && task.permissions.canManage && (
        <>
          {rubrics.isLoading && <Spinner />}
          {!rubrics.isLoading && rubrics.data?.length === 0 && (
            <>
              <p>No grading rubric exists yet.</p>
              <button className="btn btn-primary" onClick={() => createRubric.mutate()} disabled={createRubric.isPending}>
                {createRubric.isPending ? 'Creating...' : 'Create default rubric'}
              </button>
            </>
          )}
          {selectedRubric && (
            <>
              <label>Grading rubric</label>
              <select
                className="input"
                value={selectedRubric.id}
                onChange={(e) => {
                  setRubricId(e.target.value);
                  setScores({});
                }}
              >
                {rubrics.data?.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
              </select>

              {selectedRubric.criteria.map((c) => (
                <div key={c.id} style={{ marginTop: 14 }}>
                  <label>{c.name} — {c.weight}%</label>
                  <input
                    className="input"
                    type="number"
                    min="0"
                    max="100"
                    value={scores[c.id] ?? 0}
                    onChange={(e) => setScores({ ...scores, [c.id]: Math.max(0, Math.min(100, Number(e.target.value))) })}
                  />
                </div>
              ))}

              <div style={{ marginTop: 14 }}>
                <label>Overall feedback</label>
                <textarea
                  className="input"
                  rows={4}
                  value={feedback}
                  onChange={(e) => setFeedback(e.target.value)}
                  placeholder="Enter feedback for the employee..."
                />
              </div>

              <button
                className="btn btn-primary"
                style={{ marginTop: 14 }}
                disabled={submitGrade.isPending}
                onClick={() => submitGrade.mutate()}
              >
                {submitGrade.isPending ? 'Submitting...' : 'Submit grade'}
              </button>
            </>
          )}
        </>
      )}
    </Card>
  );
}
