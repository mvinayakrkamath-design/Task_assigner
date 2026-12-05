/**
 * Object-level authorization for tasks. Every task read goes through
 * `findVisibleTask`, so a user can never load a task outside their scope;
 * invisible tasks are reported as 404 to prevent ID enumeration.
 */
import { Prisma, Role } from '@prisma/client';
import { badRequest, forbidden, notFound } from '../../lib/errors.js';
import { prisma } from '../../lib/prisma.js';
import type { AuthUser } from '../../plugins/auth.js';

export function taskVisibilityWhere(user: AuthUser): Prisma.TaskWhereInput {
  switch (user.role) {
    case Role.ADMIN:
      return {};
    case Role.MANAGER:
      return { OR: [{ createdById: user.id }, { team: { managerId: user.id } }] };
    default:
      return { assignees: { some: { userId: user.id } } };
  }
}

export const taskAccessInclude = {
  assignees: { select: { userId: true } },
  team: { select: { id: true, name: true, managerId: true } },
} satisfies Prisma.TaskInclude;

export type TaskWithAccess = Prisma.TaskGetPayload<{ include: typeof taskAccessInclude }>;

export async function findVisibleTask(taskId: string, user: AuthUser): Promise<TaskWithAccess> {
  const task = await prisma.task.findFirst({
    where: { AND: [{ id: taskId }, taskVisibilityWhere(user)] },
    include: taskAccessInclude,
  });
  if (!task) throw notFound('Task not found');
  return task;
}

export const isAssignee = (user: AuthUser, task: TaskWithAccess) => task.assignees.some((a) => a.userId === user.id);

export const isTaskManager = (user: AuthUser, task: TaskWithAccess) =>
  user.role === Role.ADMIN ||
  (user.role === Role.MANAGER && (task.createdById === user.id || task.team?.managerId === user.id));

export function assertTaskManager(user: AuthUser, task: TaskWithAccess) {
  if (!isTaskManager(user, task)) throw forbidden('Only the task manager can do that');
}

export function assertAssignee(user: AuthUser, task: TaskWithAccess) {
  if (!isAssignee(user, task)) throw forbidden('Only an assignee can do that');
}

/**
 * Validates that `actor` may assign work to `userIds`:
 * all must be active employees; managers are restricted to members of teams they manage.
 */
export async function assertAssignable(actor: AuthUser, userIds: string[]) {
  const unique = [...new Set(userIds)];
  if (unique.length === 0) throw badRequest('At least one assignee is required');
  if (unique.length > 50) throw badRequest('Too many assignees');

  const users = await prisma.user.findMany({
    where: {
      id: { in: unique },
      isActive: true,
      role: Role.EMPLOYEE,
      ...(actor.role === Role.MANAGER ? { memberships: { some: { team: { managerId: actor.id } } } } : {}),
    },
    select: { id: true },
  });
  if (users.length !== unique.length) {
    throw badRequest('One or more assignees are invalid or not in a team you manage');
  }
  return unique;
}

/** Resolves a team assignment into its current active employee members. */
export async function resolveTeamAssignees(actor: AuthUser, teamId: string) {
  const team = await prisma.team.findUnique({
    where: { id: teamId },
    include: { members: { where: { user: { isActive: true, role: Role.EMPLOYEE } }, select: { userId: true } } },
  });
  if (!team) throw badRequest('Team not found');
  if (actor.role === Role.MANAGER && team.managerId !== actor.id) throw forbidden('You do not manage that team');
  if (team.members.length === 0) throw badRequest('That team has no active members');
  return team.members.map((m) => m.userId);
}
