/**
 * Server-side sessions stored in Redis.
 *
 * - The browser only holds an opaque 256-bit random token (HttpOnly cookie).
 * - Redis keys use the SHA-256 of the token, so a Redis dump cannot be replayed.
 * - Idle timeout slides on every request; absolute lifetime is fixed at login.
 * - A per-user index allows revoking every session (password change, role change, deactivation).
 */
import type { Role } from '@prisma/client';
import { config } from '../config.js';
import { randomToken, sha256 } from './crypto.js';
import { redis } from './redis.js';

export interface SessionData {
  userId: string;
  role: Role;
  csrf: string;
  createdAt: number; // epoch ms
  mustChangePassword: boolean;
  /** true between password check and TOTP verification (V7) */
  mfaPending?: boolean;
  ip?: string;
}

const sessKey = (hash: string) => `sess:${hash}`;
const userIndexKey = (userId: string) => `usess:${userId}`;

export async function createSession(data: Omit<SessionData, 'csrf' | 'createdAt'>) {
  const token = randomToken(32);
  const hash = sha256(token);
  const session: SessionData = { ...data, csrf: randomToken(32), createdAt: Date.now() };
  await redis
    .multi()
    .set(sessKey(hash), JSON.stringify(session), 'EX', config.sessionIdleSeconds)
    .sadd(userIndexKey(data.userId), hash)
    .expire(userIndexKey(data.userId), config.sessionAbsoluteSeconds)
    .exec();
  return { token, hash, session };
}

export async function getSession(token: string): Promise<{ hash: string; session: SessionData } | null> {
  if (token.length > 100) return null;
  const hash = sha256(token);
  const raw = await redis.get(sessKey(hash));
  if (!raw) return null;
  const session = JSON.parse(raw) as SessionData;
  if (Date.now() - session.createdAt > config.sessionAbsoluteSeconds * 1000) {
    await destroySessionByHash(hash, session.userId);
    return null;
  }
  // Sliding idle expiry.
  await redis.expire(sessKey(hash), config.sessionIdleSeconds);
  return { hash, session };
}

export async function updateSession(hash: string, session: SessionData) {
  await redis.set(sessKey(hash), JSON.stringify(session), 'EX', config.sessionIdleSeconds);
}

export async function destroySessionByHash(hash: string, userId?: string) {
  const multi = redis.multi().del(sessKey(hash));
  if (userId) multi.srem(userIndexKey(userId), hash);
  await multi.exec();
}

export async function destroySession(token: string) {
  const hash = sha256(token);
  const raw = await redis.get(sessKey(hash));
  const userId = raw ? (JSON.parse(raw) as SessionData).userId : undefined;
  await destroySessionByHash(hash, userId);
}

/** Revoke all sessions for a user, optionally keeping one (the current one). */
export async function destroyUserSessions(userId: string, exceptHash?: string) {
  const hashes = await redis.smembers(userIndexKey(userId));
  const victims = hashes.filter((h) => h !== exceptHash);
  if (victims.length === 0) return;
  await redis
    .multi()
    .del(...victims.map(sessKey))
    .srem(userIndexKey(userId), ...victims)
    .exec();
}
