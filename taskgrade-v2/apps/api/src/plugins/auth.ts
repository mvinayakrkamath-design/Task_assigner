/**
 * Authentication, CSRF and authorization primitives.
 *
 * onRequest:
 *   1. Resolve the session cookie into `req.auth`.
 *   2. For state-changing methods: reject foreign Origins, then require the
 *      per-session synchronizer CSRF token in `x-csrf-token`.
 * preHandlers exported for routes: `authenticated`, `requireRole(...)`.
 */
import type { Role } from '@prisma/client';
import type { FastifyReply, FastifyRequest } from 'fastify';
import fp from 'fastify-plugin';
import { config } from '../config.js';
import { safeEqual } from '../lib/crypto.js';
import { forbidden, HttpError, unauthorized } from '../lib/errors.js';
import { getSession, type SessionData } from '../lib/session.js';

export interface AuthUser {
  id: string;
  role: Role;
}

export interface AuthContext {
  sessionHash: string;
  session: SessionData;
  user: AuthUser;
}

declare module 'fastify' {
  interface FastifyRequest {
    auth: AuthContext | null;
  }
  interface FastifyContextConfig {
    /** Skip CSRF token check (login only – Origin is still verified). */
    csrfExempt?: boolean;
    /** Route usable while the user must still change a temporary password. */
    allowPendingPasswordChange?: boolean;
  }
}

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

export default fp(async (app) => {
  app.decorateRequest('auth', null);

  app.addHook('onRequest', async (req) => {
    const token = req.cookies[config.sessionCookieName];
    if (token) {
      const found = await getSession(token);
      if (found) {
        req.auth = {
          sessionHash: found.hash,
          session: found.session,
          user: { id: found.session.userId, role: found.session.role },
        };
      }
    }

    if (SAFE_METHODS.has(req.method)) return;

    // Layer 1: Origin check (blocks cross-site form posts and fetches).
    const origin = req.headers.origin;
    if (origin && origin !== config.APP_ORIGIN) {
      throw new HttpError(403, 'BAD_ORIGIN', 'Cross-origin request rejected');
    }
    // Layer 2: synchronizer token bound to the session.
    if (req.auth && !req.routeOptions.config?.csrfExempt) {
      const header = req.headers['x-csrf-token'];
      if (typeof header !== 'string' || !safeEqual(header, req.auth.session.csrf)) {
        throw new HttpError(403, 'CSRF_FAILED', 'Invalid or missing CSRF token');
      }
    }
  });
});

/** preHandler: caller must be fully authenticated. */
export async function authenticated(req: FastifyRequest, _reply: FastifyReply) {
  const auth = req.auth;
  if (!auth || auth.session.mfaPending) throw unauthorized();
  if (auth.session.mustChangePassword && !req.routeOptions.config?.allowPendingPasswordChange) {
    throw new HttpError(403, 'PASSWORD_CHANGE_REQUIRED', 'You must change your temporary password first');
  }
}

/** preHandler factory: caller must have one of the given roles. */
export function requireRole(...roles: Role[]) {
  return async (req: FastifyRequest, reply: FastifyReply) => {
    await authenticated(req, reply);
    if (!roles.includes(req.auth!.user.role)) throw forbidden();
  };
}

/** Returns the authenticated user or throws 401. Use inside handlers. */
export function currentUser(req: FastifyRequest): AuthUser {
  if (!req.auth || req.auth.session.mfaPending) throw unauthorized();
  return req.auth.user;
}
