import { TaskStatus } from '@prisma/client';
import type { FastifyPluginAsync } from 'fastify';
import { prisma } from '../../lib/prisma.js';
import { authenticated, currentUser } from '../../plugins/auth.js';
import { taskVisibilityWhere } from '../tasks/access.js';
import { taskListSelect } from '../tasks/routes.js';
import { OPEN_STATUSES } from '../tasks/status.js';

const dashboardRoutes: FastifyPluginAsync = async (app) => {
  app.addHook('preHandler', authenticated);

  app.get('/', async (req) => {
    const user = currentUser(req);
    const scope = taskVisibilityWhere(user);
    const now = new Date();
    const soon = new Date(now.getTime() + 7 * 24 * 3600 * 1000);

    const [byStatus, overdue, upcoming] = await Promise.all([
      prisma.task.groupBy({ by: ['status'], where: scope, _count: { _all: true } }),
      prisma.task.count({ where: { AND: [scope, { status: { in: OPEN_STATUSES }, dueAt: { lt: now } }] } }),
      prisma.task.findMany({
        where: { AND: [scope, { status: { in: OPEN_STATUSES }, dueAt: { lte: soon } }] },
        orderBy: { dueAt: 'asc' },
        take: 8,
        select: taskListSelect,
      }),
    ]);

    const counts = Object.fromEntries(Object.values(TaskStatus).map((s) => [s, 0])) as Record<TaskStatus, number>;
    for (const row of byStatus) counts[row.status] = row._count._all;

    return {
      counts,
      overdue,
      upcoming: upcoming.map((t) => ({ ...t, assignees: t.assignees.map((a) => a.user) })),
    };
  });
};

export default dashboardRoutes;
