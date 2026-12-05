/**
 * Secure file storage.
 *
 *  - Extension allow-list AND magic-byte verification (a renamed .exe is rejected).
 *  - Text files must be valid UTF-8 without NUL bytes.
 *  - Bytes are streamed to disk (constant memory) while hashing (SHA-256).
 *  - Stored under a random key outside any web root; the user-supplied name is
 *    metadata only and never touches the filesystem path.
 *  - Written as `.part` then atomically renamed, so half-written files are never served.
 */
import { createHash, randomUUID } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, rename, rm } from 'node:fs/promises';
import { dirname, resolve, sep } from 'node:path';
import { Transform, type Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { fileTypeFromBuffer } from 'file-type';
import { config } from '../config.js';
import { badRequest, HttpError } from './errors.js';

type Rule = { kind: 'binary'; mimes: string[]; declared: string } | { kind: 'text' };

const OOXML = (sub: string) => `application/vnd.openxmlformats-officedocument.${sub}`;

const BINARY: Record<string, Rule> = {
  pdf: { kind: 'binary', mimes: ['application/pdf'], declared: 'application/pdf' },
  png: { kind: 'binary', mimes: ['image/png'], declared: 'image/png' },
  jpg: { kind: 'binary', mimes: ['image/jpeg'], declared: 'image/jpeg' },
  jpeg: { kind: 'binary', mimes: ['image/jpeg'], declared: 'image/jpeg' },
  docx: { kind: 'binary', mimes: [OOXML('wordprocessingml.document'), 'application/zip'], declared: OOXML('wordprocessingml.document') },
  xlsx: { kind: 'binary', mimes: [OOXML('spreadsheetml.sheet'), 'application/zip'], declared: OOXML('spreadsheetml.sheet') },
  pptx: { kind: 'binary', mimes: [OOXML('presentationml.presentation'), 'application/zip'], declared: OOXML('presentationml.presentation') },
  zip: { kind: 'binary', mimes: ['application/zip'], declared: 'application/zip' },
};

const TEXT_EXTENSIONS = [
  'txt', 'md', 'csv', 'json', 'log', 'yaml', 'yml', 'xml', 'sql',
  'js', 'jsx', 'ts', 'tsx', 'py', 'java', 'kt', 'c', 'h', 'cpp', 'hpp', 'cs', 'go', 'rs', 'rb', 'php', 'swift', 'sh', 'css', 'html',
];

export const ALLOWED: Record<string, Rule> = {
  ...BINARY,
  ...Object.fromEntries(TEXT_EXTENSIONS.map((e) => [e, { kind: 'text' } as Rule])),
};

export const ALLOWED_EXTENSIONS = Object.keys(ALLOWED);

export interface StoredFileMeta {
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  sha256: string;
  storageKey: string;
}

/** Removes path components, control and reserved characters; caps the length. */
export function sanitizeFilename(raw: string): string {
  const base = raw.replace(/\\/g, '/').split('/').pop() ?? '';
  const cleaned = base
    .normalize('NFC')
    .replace(/[\u0000-\u001f\u007f<>:"|?*]/g, '')
    .replace(/^[.\s]+|[.\s]+$/g, '')
    .slice(-180);
  return cleaned || 'file';
}

export const extensionOf = (name: string) => {
  const i = name.lastIndexOf('.');
  return i > 0 ? name.slice(i + 1).toLowerCase() : '';
};

function isLikelyUtf8(buf: Buffer) {
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(buf, { stream: true });
    return true;
  } catch {
    return false;
  }
}

function pathForKey(key: string) {
  const full = resolve(config.storageRoot, key);
  if (!full.startsWith(config.storageRoot + sep)) throw new HttpError(500, 'STORAGE_PATH', 'Invalid storage key');
  return full;
}

export async function storeUpload(stream: Readable & { truncated?: boolean }, rawName: string): Promise<StoredFileMeta> {
  const originalName = sanitizeFilename(rawName);
  const ext = extensionOf(originalName);
  const rule = ALLOWED[ext];
  if (!rule) {
    stream.resume(); // drain so the request can finish
    throw badRequest(`Files of type ".${ext || 'unknown'}" are not allowed`);
  }

  const now = new Date();
  const storageKey = `${now.getUTCFullYear()}/${String(now.getUTCMonth() + 1).padStart(2, '0')}/${randomUUID()}`;
  const finalPath = pathForKey(storageKey);
  const tmpPath = `${finalPath}.part`;
  await mkdir(dirname(finalPath), { recursive: true, mode: 0o750 });

  const hash = createHash('sha256');
  const head: Buffer[] = [];
  let headLen = 0;
  let size = 0;
  let hasNul = false;

  const inspector = new Transform({
    transform(chunk: Buffer, _enc, cb) {
      hash.update(chunk);
      size += chunk.length;
      if (headLen < 4100) {
        head.push(chunk);
        headLen += chunk.length;
      }
      if (rule.kind === 'text' && chunk.includes(0)) hasNul = true;
      cb(null, chunk);
    },
  });

  try {
    await pipeline(stream, inspector, createWriteStream(tmpPath, { flags: 'wx', mode: 0o640 }));
    if (stream.truncated) throw new HttpError(413, 'FILE_TOO_LARGE', `${originalName} exceeds the size limit`);
    if (size === 0) throw badRequest(`${originalName} is empty`);

    const headBuf = Buffer.concat(head).subarray(0, 4100);
    let mimeType: string;
    if (rule.kind === 'binary') {
      const detected = await fileTypeFromBuffer(headBuf);
      if (!detected || !rule.mimes.includes(detected.mime)) {
        throw badRequest(`The contents of ${originalName} do not match its extension`);
      }
      mimeType = rule.declared;
    } else {
      if (hasNul || !isLikelyUtf8(headBuf)) throw badRequest(`${originalName} is not a UTF-8 text file`);
      mimeType = 'text/plain; charset=utf-8';
    }

    await rename(tmpPath, finalPath);
    return { originalName, mimeType, sizeBytes: size, sha256: hash.digest('hex'), storageKey };
  } catch (err) {
    await rm(tmpPath, { force: true });
    throw err;
  }
}

export async function deleteStored(storageKey: string) {
  await rm(pathForKey(storageKey), { force: true });
}

export const openStored = (storageKey: string) => createReadStream(pathForKey(storageKey));

/** RFC 6266 / 5987 Content-Disposition that is safe for any filename. */
export function contentDisposition(name: string) {
  const ascii = name.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`;
}
