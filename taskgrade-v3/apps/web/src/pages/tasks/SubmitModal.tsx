import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { api } from '../../api';
import { ACCEPT, fmtBytes, MAX_FILES, MAX_MB, validateFiles } from '../../components/files';
import { ErrorBox, Modal } from '../../components/ui';
import type { TaskDetail } from '../../types';

export function SubmitModal({ task, onClose }: { task: TaskDetail; onClose: () => void }) {
  const qc = useQueryClient();
  const [notes, setNotes] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [localError, setLocalError] = useState<string | null>(null);

  const submit = useMutation({
    mutationFn: () => {
      const fd = new FormData();
      fd.append('notes', notes); // fields first, then files
      files.forEach((f) => fd.append('files', f, f.name));
      return api(`/tasks/${task.id}/submissions`, { method: 'POST', body: fd });
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['task', task.id] });
      qc.invalidateQueries({ queryKey: ['submissions', task.id] });
      qc.invalidateQueries({ queryKey: ['tasks'] });
      qc.invalidateQueries({ queryKey: ['dashboard'] });
      onClose();
    },
  });

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    const problem = validateFiles(files);
    setLocalError(problem);
    if (!problem) submit.mutate();
  };

  return (
    <Modal title={`Submit “${task.title}”`} onClose={onClose}>
      <form className="form" onSubmit={onSubmit}>
        {localError && <div className="alert alert-error">{localError}</div>}
        <ErrorBox error={submit.error} />
        <label>
          Notes for the reviewer
          <textarea rows={5} value={notes} maxLength={10000} onChange={(e) => setNotes(e.target.value)} placeholder="What did you do? Anything the reviewer should know?" />
        </label>
        <label>
          Deliverables <small className="muted">(up to {MAX_FILES} files, {MAX_MB} MB each)</small>
          <input type="file" multiple accept={ACCEPT} onChange={(e) => setFiles(Array.from(e.target.files ?? []))} />
        </label>
        {files.length > 0 && (
          <ul className="file-list">
            {files.map((f) => (
              <li key={f.name}>
                {f.name} <small className="muted">{fmtBytes(f.size)}</small>
              </li>
            ))}
          </ul>
        )}
        <div className="alert alert-info">After submitting, the task is locked for review until your manager grades it or requests changes.</div>
        <div className="form-actions">
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button className="btn btn-primary" disabled={submit.isPending}>
            {submit.isPending ? 'Submitting…' : 'Submit for review'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
