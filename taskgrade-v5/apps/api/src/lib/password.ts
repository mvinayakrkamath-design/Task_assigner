import argon2 from 'argon2';
import { z } from 'zod';

// OWASP Password Storage Cheat Sheet: Argon2id, m=19 MiB, t=2, p=1 (minimum).
const ARGON_OPTS = { type: argon2.argon2id, memoryCost: 19456, timeCost: 2, parallelism: 1 } as const;

export const hashPassword = (plain: string) => argon2.hash(plain, ARGON_OPTS);

export async function verifyPassword(hash: string, plain: string): Promise<boolean> {
  try {
    return await argon2.verify(hash, plain);
  } catch {
    return false;
  }
}

export const needsRehash = (hash: string) => argon2.needsRehash(hash, ARGON_OPTS);

// Pre-computed hash used when the user does not exist, so response time
// does not reveal whether an email is registered.
let dummyHash: Promise<string> | null = null;
export async function burnPasswordCheck(plain: string) {
  dummyHash ??= hashPassword('dummy-password-for-timing-equalisation');
  await verifyPassword(await dummyHash, plain);
}

const COMMON = new Set([
  'password1234', 'password12345', 'qwertyuiop12', '123456789012', 'iloveyou1234',
  'welcome12345', 'admin1234567', 'changeme1234', 'letmein12345', 'passw0rd1234',
]);

/** NIST SP 800-63B style: length over composition rules, block known-bad values. */
export const passwordSchema = z
  .string()
  .min(12, 'Password must be at least 12 characters')
  .max(128, 'Password must be at most 128 characters')
  .refine((p) => !COMMON.has(p.toLowerCase()), 'This password is too common')
  .refine((p) => new Set(p).size >= 5, 'Password is too repetitive');

export function assertPasswordNotPersonal(password: string, email: string, name: string) {
  const lower = password.toLowerCase();
  const local = email.split('@')[0]?.toLowerCase() ?? '';
  const parts = [local, ...name.toLowerCase().split(/\s+/)].filter((p) => p.length >= 4);
  return !parts.some((p) => lower.includes(p));
}
