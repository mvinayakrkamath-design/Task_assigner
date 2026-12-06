import { Prisma, Priority, Role, TaskStatus } from '@prisma/client';
import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { audit } from '../../lib/audit.js';
import { userSummarySelect } from '../../lib/dto.js';
import { badRequest, conflict } from '../../lib/errors.js';
import { events } from '../../lib/events.js';
import { prisma } from '../../lib/prisma.js';
import { deleteStored } from '../../lib/storage.js';
import { idParams, pagination, safeText, uuid } from '../../lib/validation.js';
import { authenticated, currentUser, requireRole } from '../../plugins/auth.js';
import { fileSelect } from '../files/routes.js';
import { reauthWorkspace } from '../workspaces/service.js';
import {
  assertAssignable,
  assertAssignee,
  assertTaskManager,
  findVisibleTask,
  isAssignee,
  isTaskManager,
  resolveTeamAssignees,
  taskVisibilityWhere,
} from './access.js';
import { assertTransition, OPEN_STATUSES, transitionTimestamps, type Actor } from './status.js';

export const taskListSelect = {
  id: true,
  title: true,
  priority: true,
  status: true,
  dueAt: true,
  createdAt: true,
  startedAt: true,
  submittedAt: true,
  gradedAt: true,
  createdBy: { select: userSummarySelect },
  team: { select: { id: true, name: true } },
  assignees: { select: { user: { select: userSummarySelect } } },
  _count: { select: { comments: true } },
} satisfies Prisma.TaskSelect;

const flatten = <T extends { assignees: { user: unknown }[] }>(t: T) => ({ ...t, assignees: t.assignees.map((a) => a.user) });

const futureDate = z.coerce.date().refine((d) => d.getTime() > Date.now() - 60_000, 'Deadline must be in the future');

const CreateBody = z
  .object({
    title: safeText(200).pipe(z.string().min(3)),
    description: safeText(20_000).pipe(z.string().min(1)),
    priority: z.nativeEnum(Priority).default(Priority.MEDIUM),
    dueAt: futureDate,
    assigneeIds: z.array(uuid).max(50).optional(),
    teamId: uuid.optional(),
  })
  .refine((b) => Boolean(b.teamId) !== Boolean(b.assigneeIds?.length), {
    message: 'Assign the task to either a team or one or more employees',
  });

const UpdateBody = z
  .object({
    title: safeText(200).pipe(z.string().min(3)).optional(),
    description: safeText(20_000).pipe(z.string().min(1)).optional(),
    priority: z.nativeEnum(Priority).optional(),
    dueAt: futureDate.optional(),
    assigneeIds: z.array(uuid).min(1).max(50).optional(),
  })
  .refine((b) => Object.keys(b).length > 0, 'Nothing to update');

const ListQuery = pagination.extend({
  status: z.nativeEnum(TaskStatus).optional(),
  priority: z.nativeEnum(Priority).optional(),
  assigneeId: uuid.optional(),
  teamId: uuid.optional(),
  search: z.string().trim().max(100).optional(),
  overdue: z.enum(['true', 'false']).optional(),
  sort: z.enum(['dueAt', 'createdAt', 'priority']).default('dueAt'),
});

// SUBMITTED is reached only through POST /tasks/:id/submissions (deliverables required),
// GRADED only through grading (V5).
const TransitionBody = z.object({
  to: z.enum([TaskStatus.IN_PROGRESS]),
  comment: safeText(5000).optional(),
});

const CommentBody = z.object({ body: safeText(5000).pipe(z.string().min(1)) });

const taskRoutes: FastifyPluginAsync = async (app) => {
  app.addHook('preHandler', authenticated);

  // ---- list --------------------------------------------------------------
  app.get('/', async (req) => {
    const user = currentUser(req);
    const q = ListQuery.parse(req.query);
    const filters: Prisma.TaskWhereInput[] = [taskVisibilityWhere(user)];
    if (q.status) filters.push({ status: q.status });
    if (q.priority) filters.push({ priority: q.priority });
    if (q.assigneeId) filters.push({ assignees: { some: { userId: q.assigneeId } } });
    if (q.teamId) filters.push({ teamId: q.teamId });
    if (q.search) filters.push({ title: { contains: q.search, mode: 'insensitive' } });
    if (q.overdue === 'true') filters.push({ status: { in: OPEN_STATUSES }, dueAt: { lt: new Date() } });
    const where: Prisma.TaskWhereInput = { AND: filters };

    const orderBy: Prisma.TaskOrderByWithRelationInput[] =
      q.sort === 'priority' ? [{ priority: 'desc' }, { dueAt: 'asc' }] : q.sort === 'createdAt' ? [{ createdAt: 'desc' }] : [{ dueAt: 'asc' }];

    const [total, items] = await prisma.$transaction([
      prisma.task.count({ where }),
      prisma.task.findMany({ where, orderBy, select: taskListSelect, skip: (q.page - 1) * q.pageSize, take: q.pageSize }),
    ]);
    return { total, page: q.page, pageSize: q.pageSize, items: items.map(flatten) };
  });

  // ---- create ------------------------------------------------------------
  app.post('/', { preHandler: requireRole(Role.MANAGER, Role.ADMIN) }, async (req, reply) => {
    const user = currentUser(req);
    const body = CreateBody.parse(req.body);
    const assigneeIds = body.teamId ? await resolveTeamAssignees(user, body.teamId) : await assertAssignable(user, body.assigneeIds!);

    const task = await prisma.task.create({
      data: {
        title: body.title,
        description: body.description,
        priority: body.priority,
        dueAt: body.dueAt,
        createdById: user.id,
        teamId: body.teamId ?? null,
        assignees: { create: assigneeIds.map((userId) => ({ userId })) },
      },
      select: taskListSelect,
    });
    audit(req, 'task.created', 'Task', task.id, { assigneeIds, teamId: body.teamId ?? null });
    events.emit('task.assigned', { taskId: task.id, userIds: assigneeIds, actorId: user.id });
    return reply.code(201).send(flatten(task));
  });

  // ---- detail ------------------------------------------------------------
  app.get('/:id', async (req) => {
    const user = currentUser(req);
    const { id } = idParams.parse(req.params);
    const access = await findVisibleTask(id, user);
    const task = await prisma.task.findUniqueOrThrow({
      where: { id },
      select: {
        ...taskListSelect,
        description: true,
        files: { where: { kind: 'TASK_ATTACHMENT' }, select: fileSelect, orderBy: { createdAt: 'asc' } },
        comments: { orderBy: { createdAt: 'asc' }, select: { id: true, body: true, createdAt: true, author: { select: userSummarySelect } } },
      },
    });
    return {
      ...flatten(task),
      permissions: { canManage: isTaskManager(user, access), isAssignee: isAssignee(user, access) },
    };
  });

  // ---- update (manager) --------------------------------------------------
  app.patch('/:id', async (req) => {
    const user = currentUser(req);
    const { id } = idParams.parse(req.params);
    const body = UpdateBody.parse(req.body);
    const task = await findVisibleTask(id, user);
    assertTaskManager(user, task);
    if (task.status === TaskStatus.GRADED) throw conflict('Graded tasks cannot be edited');

    let newAssignees: string[] | undefined;
    if (body.assigneeIds) {
      if (task.status !== TaskStatus.ASSIGNED && task.status !== TaskStatus.IN_PROGRESS) {
        throw conflict('Assignees can only change before submission');
      }
      newAssignees = await assertAssignable(user, body.assigneeIds);
    }
    const { assigneeIds: _ignored, ...fields } = body;

    const updated = await prisma.$transaction(async (tx) => {
      if (newAssignees) {
        await tx.taskAssignee.deleteMany({ where: { taskId: id } });
        await tx.taskAssignee.createMany({ data: newAssignees.map((userId) => ({ taskId: id, userId })) });
      }
      return tx.task.update({
        where: { id },
        data: { ...fields, ...(newAssignees ? { teamId: null } : {}) },
        select: taskListSelect,
      });
    });

    audit(req, 'task.updated', 'Task', id, { ...fields, assigneeIds: newAssignees } as Prisma.InputJsonValue);
    if (newAssignees) {
      await reauthWorkspace(id);
      const previous = new Set(task.assignees.map((a) => a.userId));
      const added = newAssignees.filter((u) => !previous.has(u));
      if (added.length) events.emit('task.assigned', { taskId: id, userIds: added, actorId: user.id });
    }
    return flatten(updated);
  });

  // ---- delete (manager, only before work starts) -------------------------
  app.delete('/:id', async (req, reply) => {
    const user = currentUser(req);
    const { id } = idParams.parse(req.params);
    const task = await findVisibleTask(id, user);
    assertTaskManager(user, task);
    if (task.status !== TaskStatus.ASSIGNED) throw conflict('Only tasks that have not been started can be deleted');
    const files = await prisma.storedFile.findMany({ where: { taskId: id }, select: { storageKey: true } });
    await prisma.task.delete({ where: { id } });
    await Promise.all(files.map((f) => deleteStored(f.storageKey)));
    audit(req, 'task.deleted', 'Task', id, { title: task.title });
    return reply.code(204).send();
  });

  // ---- status transitions ------------------------------------------------
  app.post('/:id/status', async (req) => {
    const user = currentUser(req);
    const { id } = idParams.parse(req.params);
    const body = TransitionBody.parse(req.body);
    const task = await findVisibleTask(id, user);

    // Moving SUBMITTED -> IN_PROGRESS is the manager "request changes" action.
    const actor: Actor = task.status === TaskStatus.SUBMITTED ? 'manager' : 'assignee';
    if (actor === 'manager') assertTaskManager(user, task);
    else assertAssignee(user, task);
    assertTransition(task.status, body.to, actor);

    // Optimistic concurrency: only update if nobody changed the status meanwhile.
    const result = await prisma.task.updateMany({
      where: { id, status: task.status },
      data: { status: body.to, ...transitionTimestamps(body.to) },
    });
    if (result.count === 0) throw conflict('Task status changed in the meantime – reload and try again');

    if (body.comment) {
      const c = await prisma.taskComment.create({ data: { taskId: id, authorId: user.id, body: body.comment } });
      events.emit('task.commented', { taskId: id, commentId: c.id, actorId: user.id });
    }
    await reauthWorkspace(id); // editor permissions depend on status
    audit(req, 'task.status_changed', 'Task', id, { from: task.status, to: body.to });
    events.emit('task.status_changed', { taskId: id, from: task.status, to: body.to, actorId: user.id });
    return { id, status: body.to };
  });

  // ---- comments ----------------------------------------------------------
  app.post('/:id/comments', { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } }, async (req, reply) => {
    const user = currentUser(req);
    const { id } = idParams.parse(req.params);
    const body = CommentBody.parse(req.body);
    await findVisibleTask(id, user);
    const comment = await prisma.taskComment.create({
      data: { taskId: id, authorId: user.id, body: body.body },
      select: { id: true, body: true, createdAt: true, author: { select: userSummarySelect } },
    });
    events.emit('task.commented', { taskId: id, commentId: comment.id, actorId: user.id });
    return reply.code(201).send(comment);
  });

  app.delete('/:id/comments/:commentId', async (req, reply) => {
    const user = currentUser(req);
    const { id, commentId } = z.object({ id: uuid, commentId: uuid }).parse(req.params);
    await findVisibleTask(id, user);
    const comment = await prisma.taskComment.findFirst({ where: { id: commentId, taskId: id } });
    if (!comment) throw badRequest('Comment not found');
    if (comment.authorId !== user.id && user.role !== Role.ADMIN) throw badRequest('You can only delete your own comments');
    await prisma.taskComment.delete({ where: { id: commentId } });
    audit(req, 'comment.deleted', 'TaskComment', commentId);
    return reply.code(204).send();
  });
};

export default taskRoutes;
