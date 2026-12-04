import { Prisma, Role } from '@prisma/client';
import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { audit } from '../../lib/audit.js';
import { toPublicUser } from '../../lib/dto.js';
import { badRequest, conflict, notFound } from '../../lib/errors.js';
import { hashPassword, passwordSchema } from '../../lib/password.js';
import { prisma } from '../../lib/prisma.js';
import { destroyUserSessions } from '../../lib/session.js';
import { email, idParams, pagination, safeText } from '../../lib/validation.js';
import { requireRole } from '../../plugins/auth.js';

const ListQuery = pagination.extend({
  search: z.string().trim().max(100).optional(),
  role: z.nativeEnum(Role).optional(),
  active: z.enum(['true', 'false']).optional(),
});

const CreateBody = z.object({
  email,
  name: safeText(120).pipe(z.string().min(2)),
  role: z.nativeEnum(Role),
  temporaryPassword: passwordSchema,
});

const UpdateBody = z
  .object({
    name: safeText(120).pipe(z.string().min(2)).optional(),
    role: z.nativeEnum(Role).optional(),
    isActive: z.boolean().optional(),
  })
  .refine((b) => Object.keys(b).length > 0, 'Nothing to update');

const ResetBody = z.object({ temporaryPassword: passwordSchema });

/** User administration – ADMIN only. */
const userRoutes: FastifyPluginAsync = async (app) => {
  app.addHook('preHandler', requireRole(Role.ADMIN));

  app.get('/', async (req) => {
    const q = ListQuery.parse(req.query);
    const where: Prisma.UserWhereInput = {
      ...(q.role ? { role: q.role } : {}),
      ...(q.active ? { isActive: q.active === 'true' } : {}),
      ...(q.search
        ? { OR: [{ name: { contains: q.search, mode: 'insensitive' } }, { email: { contains: q.search, mode: 'insensitive' } }] }
        : {}),
    };
    const [total, users] = await prisma.$transaction([
      prisma.user.count({ where }),
      prisma.user.findMany({ where, orderBy: { name: 'asc' }, skip: (q.page - 1) * q.pageSize, take: q.pageSize }),
    ]);
    return { total, page: q.page, pageSize: q.pageSize, items: users.map(toPublicUser) };
  });

  app.post('/', async (req, reply) => {
    const body = CreateBody.parse(req.body);
    try {
      const user = await prisma.user.create({
        data: {
          email: body.email,
          name: body.name,
          role: body.role,
          passwordHash: await hashPassword(body.temporaryPassword),
          mustChangePassword: true,
        },
      });
      audit(req, 'user.created', 'User', user.id, { role: user.role });
      return reply.code(201).send(toPublicUser(user));
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        throw conflict('A user with that email already exists');
      }
      throw err;
    }
  });

  app.patch('/:id', async (req) => {
    const { id } = idParams.parse(req.params);
    const body = UpdateBody.parse(req.body);
    const target = await prisma.user.findUnique({ where: { id } });
    if (!target) throw notFound();

    const selfId = req.auth!.user.id;
    if (id === selfId && (body.isActive === false || (body.role && body.role !== Role.ADMIN))) {
      throw badRequest('You cannot deactivate or demote your own account');
    }
    if (target.role === Role.ADMIN && (body.isActive === false || (body.role && body.role !== Role.ADMIN))) {
      const admins = await prisma.user.count({ where: { role: Role.ADMIN, isActive: true } });
      if (admins <= 1) throw badRequest('At least one active administrator is required');
    }

    const user = await prisma.user.update({ where: { id }, data: body });
    // Privilege or status change => existing sessions carry stale authority.
    if (body.role !== undefined || body.isActive === false) await destroyUserSessions(id);
    audit(req, 'user.updated', 'User', id, body);
    return toPublicUser(user);
  });

  app.post('/:id/reset-password', async (req) => {
    const { id } = idParams.parse(req.params);
    const body = ResetBody.parse(req.body);
    const exists = await prisma.user.findUnique({ where: { id }, select: { id: true } });
    if (!exists) throw notFound();
    await prisma.user.update({
      where: { id },
      data: {
        passwordHash: await hashPassword(body.temporaryPassword),
        mustChangePassword: true,
        failedLoginCount: 0,
        lockedUntil: null,
        passwordChangedAt: new Date(),
      },
    });
    await destroyUserSessions(id);
    audit(req, 'user.password_reset', 'User', id);
    return { ok: true };
  });
};

export default userRoutes;
