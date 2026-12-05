import { z } from 'zod';

export const MAX_FILES_PER_WORKSPACE = 100;
export const MAX_FILE_CHARS = 500_000;

const LANGUAGES: Record<string, string> = {
  js: 'javascript', mjs: 'javascript', cjs: 'javascript', jsx: 'jsx',
  ts: 'typescript', tsx: 'tsx',
  py: 'python',
  java: 'java', kt: 'java',
  c: 'cpp', h: 'cpp', cpp: 'cpp', hpp: 'cpp', cc: 'cpp',
  cs: 'cpp', go: 'cpp', rs: 'rust',
  sql: 'sql',
  html: 'html', htm: 'html',
  css: 'css',
  json: 'json',
  md: 'markdown',
  yml: 'yaml', yaml: 'yaml',
};

export const languageFor = (path: string) => {
  const ext = path.includes('.') ? path.split('.').pop()!.toLowerCase() : '';
  return LANGUAGES[ext] ?? 'plaintext';
};

/**
 * Workspace paths are virtual (never touch the filesystem) but are still
 * normalised strictly so they are safe in exports, zips and UIs.
 */
export const filePath = z
  .string()
  .trim()
  .min(1)
  .max(160)
  .regex(/^[A-Za-z0-9_\-. /]+$/, 'Use letters, digits, spaces, "-", "_", "." and "/" only')
  .refine((p) => !p.startsWith('/') && !p.endsWith('/'), 'Path must not start or end with "/"')
  .refine((p) => !p.split('/').some((seg) => seg === '' || seg === '.' || seg === '..' || seg.trim() !== seg), 'Invalid path segment')
  .refine((p) => p.split('/').length <= 8, 'Folders can be at most 8 levels deep');
