import type { StoredFile } from '../types';

export const fmtBytes = (n: number) =>
  n < 1024 ? `${n} B` : n < 1024 ** 2 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1024 ** 2).toFixed(1)} MB`;

export const ACCEPT =
  '.pdf,.png,.jpg,.jpeg,.docx,.xlsx,.pptx,.zip,.txt,.md,.csv,.json,.log,.yaml,.yml,.xml,.sql,.js,.jsx,.ts,.tsx,.py,.java,.kt,.c,.h,.cpp,.hpp,.cs,.go,.rs,.rb,.php,.swift,.sh,.css,.html';

export const MAX_FILES = 5;
export const MAX_MB = 10;

export function FileList({ files, onDelete }: { files: StoredFile[]; onDelete?: (f: StoredFile) => void }) {
  if (files.length === 0) return <p className="muted">No files.</p>;
  return (
    <ul className="file-list">
      {files.map((f) => (
        <li key={f.id}>
          <span>
            {/* Same-origin GET; the server authorises and forces a download. */}
            <a href={`/api/files/${f.id}/download`} download>
              {f.originalName}
            </a>{' '}
            <small className="muted">
              {fmtBytes(f.sizeBytes)} · {f.uploadedBy.name}
            </small>
          </span>
          {onDelete && (
            <button className="btn btn-ghost btn-sm" onClick={() => onDelete(f)}>
              remove
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}

/** Client-side pre-checks (the server re-validates everything). */
export function validateFiles(files: File[]): string | null {
  if (files.length > MAX_FILES) return `You can upload at most ${MAX_FILES} files at once`;
  const big = files.find((f) => f.size > MAX_MB * 1024 * 1024);
  if (big) return `${big.name} is larger than ${MAX_MB} MB`;
  return null;
}
