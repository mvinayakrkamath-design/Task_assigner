import { useQuery } from '@tanstack/react-query';
import { api } from '../api';
import { Card, Empty, ErrorBox, fmtDateTime, Spinner } from '../components/ui';
import type { Paged, TaskSummary } from '../types';

type Grade = {
  totalScore: number;
  feedback: string | null;
  createdAt: string;
  gradedBy: { name: string };
  rubric: { name: string };
  scores: {
    criterionId: string;
    score: number;
    criterion: { name: string; weight: number };
  }[];
};

function GradeItem({ task }: { task: TaskSummary }) {
  const grade = useQuery({
    queryKey: ['grade', task.id],
    queryFn: () => api<Grade | null>(`/tasks/${task.id}/grade`),
  });

  return (
    <Card title={task.title}>
      {grade.isLoading && <Spinner />}
      <ErrorBox error={grade.error} />
      {grade.data && (
        <>
          <h2>{grade.data.totalScore.toFixed(2)} / 100</h2>
          <p><strong>Rubric:</strong> {grade.data.rubric.name}</p>
          <p><strong>Graded by:</strong> {grade.data.gradedBy.name}</p>
          <p><strong>Date:</strong> {fmtDateTime(grade.data.createdAt)}</p>
          <h3>Marks breakdown</h3>
          {grade.data.scores.map((s) => (
            <div className="comment-body" key={s.criterionId}>
              <strong>{s.criterion.name}</strong>
              <span> — {s.score}/100 ({s.criterion.weight}%)</span>
            </div>
          ))}
          <h3>Manager feedback</h3>
          <div className="prose">
            {grade.data.feedback || 'No feedback provided.'}
          </div>
        </>
      )}
    </Card>
  );
}

export function GradeHistoryPage() {
  const tasks = useQuery({
    queryKey: ['grade-history'],
    queryFn: () => api<Paged<TaskSummary>>('/tasks', {
      query: { status: 'GRADED', sort: 'createdAt', page: 1, pageSize: 100 },
    }),
  });

  return (
    <>
      <div className="page-head">
        <h1>Grade History</h1>
      </div>
      <ErrorBox error={tasks.error} />
      {tasks.isLoading ? (
        <Spinner />
      ) : tasks.data?.items.length === 0 ? (
        <Card><Empty>No graded tasks yet.</Empty></Card>
      ) : (
        tasks.data?.items.map((task) => (
          <GradeItem key={task.id} task={task} />
        ))
      )}
    </>
  );
}
