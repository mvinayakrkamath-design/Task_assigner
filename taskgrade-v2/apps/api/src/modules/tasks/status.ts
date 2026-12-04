import { TaskStatus } from '@prisma/client';
import { HttpError } from '../../lib/errors.js';

export type Actor = 'assignee' | 'manager';

/**
 * Allowed transitions and who may perform them.
 *   ASSIGNED ──start──▶ IN_PROGRESS ──submit──▶ SUBMITTED ──grade──▶ GRADED
 *                            ▲                        │
 *                            └──── request changes ───┘
 */
export const TRANSITIONS: Record<TaskStatus, Partial<Record<TaskStatus, Actor>>> = {
  ASSIGNED: { IN_PROGRESS: 'assignee' },
  IN_PROGRESS: { SUBMITTED: 'assignee' },
  SUBMITTED: { IN_PROGRESS: 'manager', GRADED: 'manager' },
  GRADED: {},
};

export function canTransition(from: TaskStatus, to: TaskStatus, actor: Actor): boolean {
  return TRANSITIONS[from][to] === actor;
}

export function assertTransition(from: TaskStatus, to: TaskStatus, actor: Actor) {
  if (!canTransition(from, to, actor)) {
    throw new HttpError(409, 'INVALID_TRANSITION', `Cannot move a task from ${from} to ${to} as ${actor}`);
  }
}

/** Timestamp columns updated alongside a transition. */
export function transitionTimestamps(to: TaskStatus, now = new Date()) {
  switch (to) {
    case TaskStatus.IN_PROGRESS:
      return { startedAt: now };
    case TaskStatus.SUBMITTED:
      return { submittedAt: now };
    case TaskStatus.GRADED:
      return { gradedAt: now };
    default:
      return {};
  }
}

export const OPEN_STATUSES: TaskStatus[] = [TaskStatus.ASSIGNED, TaskStatus.IN_PROGRESS];
