import { z } from 'zod';

export const uuid = z.string().uuid();
export const idParams = z.object({ id: uuid });

export const email = z
  .string()
  .trim()
  .toLowerCase()
  .email()
  .max(254);

export const pagination = z.object({
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

/** Strips ASCII control characters (except tab/newline) from free text. */
export const safeText = (max: number) =>
  z
    .string()
    .max(max)
    .transform((s) => s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim());
