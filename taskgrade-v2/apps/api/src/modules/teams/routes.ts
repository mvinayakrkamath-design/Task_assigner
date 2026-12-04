import { Prisma, Role } from '@prisma/client';
import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { audit } from '../../lib/audit.js';
import { userSummarySelect } from '../../lib/dto.js';
import { badRequest, conflict, notFound } from '../../lib/errors.js';
import { prisma } from '../../lib/prisma.js';
import { idParams, safeText, uuid } from '../../lib/validation.js';
import { authenticated, currentUser, requireRole } from '../../plugins/auth.js';

const teamSelect = {
  id: true,
  name: true,
  description: true,
  createdAt: true,
  manager: { select: userSummarySelect },
  members: { select: { user: { select: userSummarySelect } }, orderBy: { user: { name: 'asc' } } },
} satisfies Prisma.TeamSelect;

const shape = (t: Prisma.TeamGetPayload<{ select: typeof teamSelect }>) => ({ ...t, members: t.members.map((m) => m.user) });

const TeamBody = z.object({
  name: safeText(100).pipe(z.string().min(2)),
  description: safeText(500).optional(),
  managerId: uuid,
  memberIds: z.array(uuid).max(200).default([]),
});

const TeamUpdate = TeamBody.partial().refine((b) => Object.keys(b).length > 0, 'Nothing to update');

async function assertManager(id: string) {
  const m = await prisma.user.findFirst({ where: { id, role: Role.MANAGER, isActive: true } });
  if (!m) throw badRequest('Team manager must be an active MANAGER');
}

async function assertEmployees(ids: string[]) {
  const unique = [...new Set(ids)];
  const count = await prisma.user.count({ where: { id: { in: unique }, role: Role.EMPLOYEE } });
  if (count !== unique.length) throw badRequest('Team members must be EMPLOYEE accounts');
  return unique;
}

const teamRoutes: FastifyPluginAsync = async (app) => {
  app.addHook('preHandler', authenticated);

  /** Teams visible to the caller: admin all, manager their own, employee their memberships. */
  app.get('/', async (req) => {
    const user = currentUser(req);
    const where: Prisma.TeamWhereInput =
      user.role === Role.ADMIN ? {} : user.role === Role.MANAGER ? { managerId: user.id } : { members: { some: { userId: user.id } } };
    const teams = await prisma.team.findMany({ where, select: teamSelect, orderBy: { name: 'asc' } });
    return teams.map(shape);
  });

  /** People and teams the caller can assign tasks to. */
  app.get('/assignable', { preHandler: requireRole(Role.MANAGER, Role.ADMIN) }, async (req) => {
    const user = currentUser(req);
    const teamWhere: Prisma.TeamWhereInput = user.role === Role.ADMIN ? {} : { managerId: user.id };
    const [teams, employees] = await Promise.all([
      prisma.team.findMany({ where: teamWhere, select: { id: true, name: true, _count: { select: { members: true } } }, orderBy: { name: 'asc' } }),
      prisma.user.findMany({
        where: {
          role: Role.EMPLOYEE,
          isActive: true,
          ...(user.role === Role.ADMIN ? {} : { memberships: { some: { team: { managerId: user.id } } } }),
        },
        select: userSummarySelect,
        orderBy: { name: 'asc' },
      }),
    ]);
    return { teams: teams.map((t) => ({ id: t.id, name: t.name, memberCount: t._count.members })), employees };
  });

  app.post('/', { preHandler: requireRole(Role.ADMIN) }, async (req, reply) => {
    const body = TeamBody.parse(req.body);
    await assertManager(body.managerId);
    const memberIds = await assertEmployees(body.memberIds);
    try {
      const team = await prisma.team.create({
        data: {
          name: body.name,
          description: body.description,
          managerId: body.managerId,
          members: { create: memberIds.map((userId) => ({ userId })) },
        },
        select: teamSelect,
      });
      audit(req, 'team.created', 'Team', team.id, { memberIds });
      return reply.code(201).send(shape(team));
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') throw conflict('A team with that name exists');
      throw err;
    }
  });

  app.patch('/:id', { preHandler: requireRole(Role.ADMIN) }, async (req) => {
    const { id } = idParams.parse(req.params);
    const body = TeamUpdate.parse(req.body);
    const exists = await prisma.team.findUnique({ where: { id }, select: { id: true } });
    if (!exists) throw notFound();
    if (body.managerId) await assertManager(body.managerId);
    const memberIds = body.memberIds ? await assertEmployees(body.memberIds) : undefined;

    const team = await prisma.$transaction(async (tx) => {
      if (memberIds) {
        await tx.teamMember.deleteMany({ where: { teamId: id, userId: { notIn: memberIds } } });
        await tx.teamMember.createMany({ data: memberIds.map((userId) => ({ teamId: id, userId })), skipDuplicates: true });
      }
      return tx.team.update({
        where: { id },
        data: { name: body.name, description: body.description, managerId: body.managerId },
        select: teamSelect,
      });
    });
    audit(req, 'team.updated', 'Team', id, body as Prisma.InputJsonValue);
    return shape(team);
  });

  app.delete('/:id', { preHandler: requireRole(Role.ADMIN) }, async (req, reply) => {
    const { id } = idParams.parse(req.params);
    await prisma.team.delete({ where: { id } });
    audit(req, 'team.deleted', 'Team', id);
    return reply.code(204).send();
  });
};

export default teamRoutes;
