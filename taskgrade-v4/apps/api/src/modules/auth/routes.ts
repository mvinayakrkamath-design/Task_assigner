import type { FastifyPluginAsync, FastifyReply } from 'fastify';
import { z } from 'zod';
import { config } from '../../config.js';
import { audit } from '../../lib/audit.js';
import { toPublicUser } from '../../lib/dto.js';
import { badRequest, HttpError, unauthorized } from '../../lib/errors.js';
import {
  assertPasswordNotPersonal,
  burnPasswordCheck,
  hashPassword,
  needsRehash,
  passwordSchema,
  verifyPassword,
} from '../../lib/password.js';
import { prisma } from '../../lib/prisma.js';
import { createSession, destroySession, destroyUserSessions, updateSession } from '../../lib/session.js';
import { email } from '../../lib/validation.js';
import { authenticated } from '../../plugins/auth.js';

const LoginBody = z.object({ email, password: z.string().min(1).max(128) });
const ChangePasswordBody = z.object({ currentPassword: z.string().min(1).max(128), newPassword: passwordSchema });

const INVALID = () => new HttpError(401, 'INVALID_CREDENTIALS', 'Invalid email or password');

export function setSessionCookie(reply: FastifyReply, token: string) {
  reply.setCookie(config.sessionCookieName, token, {
    httpOnly: true,
    secure: config.COOKIE_SECURE,
    sameSite: 'strict',
    path: '/',
    maxAge: config.sessionAbsoluteSeconds,
  });
}

export function clearSessionCookie(reply: FastifyReply) {
  reply.clearCookie(config.sessionCookieName, { path: '/', secure: config.COOKIE_SECURE, sameSite: 'strict' });
}

const authRoutes: FastifyPluginAsync = async (app) => {
  app.post(
    '/login',
    { config: { csrfExempt: true, rateLimit: { max: 10, timeWindow: '15 minutes', keyGenerator: (r) => r.ip } } },
    async (req, reply) => {
      const body = LoginBody.parse(req.body);
      const user = await prisma.user.findUnique({ where: { email: body.email } });
      const now = new Date();

      if (!user || !user.isActive || (user.lockedUntil && user.lockedUntil > now)) {
        await burnPasswordCheck(body.password); // equalise timing
        audit(req, 'auth.login_failed', 'User', user?.id, { email: body.email, reason: user ? 'inactive_or_locked' : 'unknown' }, user?.id);
        throw INVALID();
      }

      const ok = await verifyPassword(user.passwordHash, body.password);
      if (!ok) {
        const failed = user.failedLoginCount + 1;
        const lock = failed >= config.maxFailedLogins;
        await prisma.user.update({
          where: { id: user.id },
          data: lock
            ? { failedLoginCount: 0, lockedUntil: new Date(now.getTime() + config.lockoutMinutes * 60_000) }
            : { failedLoginCount: failed },
        });
        audit(req, lock ? 'auth.account_locked' : 'auth.login_failed', 'User', user.id, { failed }, user.id);
        throw INVALID();
      }

      const updated = await prisma.user.update({
        where: { id: user.id },
        data: {
          failedLoginCount: 0,
          lockedUntil: null,
          lastLoginAt: now,
          ...(needsRehash(user.passwordHash) ? { passwordHash: await hashPassword(body.password) } : {}),
        },
      });

      // Session fixation defence: always issue a brand-new session id.
      const prior = req.cookies[config.sessionCookieName];
      if (prior) await destroySession(prior);

      const { token, session } = await createSession({
        userId: updated.id,
        role: updated.role,
        mustChangePassword: updated.mustChangePassword,
        ip: req.ip,
      });
      setSessionCookie(reply, token);
      audit(req, 'auth.login', 'User', updated.id, undefined, updated.id);
      return { user: toPublicUser(updated), csrfToken: session.csrf };
    },
  );

  app.post('/logout', async (req, reply) => {
    const token = req.cookies[config.sessionCookieName];
    if (token) await destroySession(token);
    clearSessionCookie(reply);
    if (req.auth) audit(req, 'auth.logout', 'User', req.auth.user.id);
    return { ok: true };
  });

  app.get('/me', { config: { allowPendingPasswordChange: true }, preHandler: authenticated }, async (req) => {
    const user = await prisma.user.findUnique({ where: { id: req.auth!.user.id } });
    if (!user || !user.isActive) throw unauthorized();
    return { user: toPublicUser(user), csrfToken: req.auth!.session.csrf };
  });

  app.post(
    '/change-password',
    {
      config: { allowPendingPasswordChange: true, rateLimit: { max: 5, timeWindow: '15 minutes' } },
      preHandler: authenticated,
    },
    async (req) => {
      const body = ChangePasswordBody.parse(req.body);
      const auth = req.auth!;
      const user = await prisma.user.findUniqueOrThrow({ where: { id: auth.user.id } });

      if (!(await verifyPassword(user.passwordHash, body.currentPassword))) {
        audit(req, 'auth.password_change_failed', 'User', user.id);
        throw badRequest('Current password is incorrect');
      }
      if (body.currentPassword === body.newPassword) throw badRequest('New password must differ from the current one');
      if (!assertPasswordNotPersonal(body.newPassword, user.email, user.name)) {
        throw badRequest('Password must not contain your name or email');
      }

      await prisma.user.update({
        where: { id: user.id },
        data: { passwordHash: await hashPassword(body.newPassword), mustChangePassword: false, passwordChangedAt: new Date() },
      });
      // Kill every other session; keep (and unlock) the current one.
      await destroyUserSessions(user.id, auth.sessionHash);
      await updateSession(auth.sessionHash, { ...auth.session, mustChangePassword: false });
      audit(req, 'auth.password_changed', 'User', user.id);
      return { ok: true };
    },
  );
};

export default authRoutes;
