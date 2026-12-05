import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { api } from '../../api';
import { ACCEPT, FileList, validateFiles } from '../../components/files';
import { Card, ErrorBox } from '../../components/ui';
import type { TaskDetail } from '../../types';

export function AttachmentsSection({ task }: { task: TaskDetail }) {
  const qc = useQueryClient();
  const input = useRef<HTMLInputElement>(null);
  const [localError, setLocalError] = useState<string | null>(null);
  const canEdit = task.permissions.canManage && task.status !== 'GRADED';

  const upload = useMutation({
    mutationFn: (files: File[]) => {
      const fd = new FormData();
      files.forEach((f) => fd.append('files', f, f.name));
      return api(`/tasks/${task.id}/attachments`, { method: 'POST', body: fd });
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['task', task.id] }),
  });
  const remove = useMutation({
    mutationFn: (fileId: string) => api(`/tasks/${task.id}/attachments/${fileId}`, { method: 'DELETE' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['task', task.id] }),
  });

  return (
    <Card
      title="Reference files"
      actions={
        canEdit && (
          <>
            <input
              ref={input}
              type="file"
              multiple
              accept={ACCEPT}
              hidden
              onChange={(e) => {
                const files = Array.from(e.target.files ?? []);
                e.target.value = '';
                const problem = validateFiles(files);
                setLocalError(problem);
                if (!problem && files.length) upload.mutate(files);
              }}
            />
            <button className="btn btn-sm" disabled={upload.isPending} onClick={() => input.current?.click()}>
              {upload.isPending ? 'Uploading…' : 'Upload'}
            </button>
          </>
        )
      }
    >
      {localError && <div className="alert alert-error">{localError}</div>}
      <ErrorBox error={upload.error || remove.error} />
      <FileList files={task.files} onDelete={canEdit ? (f) => window.confirm(`Remove ${f.originalName}?`) && remove.mutate(f.id) : undefined} />
    </Card>
  );
}
