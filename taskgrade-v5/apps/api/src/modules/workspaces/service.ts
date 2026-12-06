import { Prisma, Role, TaskStatus } from '@prisma/client';
import { flushWorkspace, publishControl, type CollabAccess } from '../../lib/collab.js';
import { prisma } from '../../lib/prisma.js';
import type { AuthUser } from '../../plugins/auth.js';
import { isAssignee, isTaskManager, type TaskWithAccess } from '../tasks/access.js';
import { MAX_FILE_CHARS } from './paths.js';

/**
 * Who may edit code:
 *  - assignees, while the task is ASSIGNED or IN_PROGRESS
 *  - the task's manager (pair programming / mentoring), same window
 * Everyone else who can see the task (admins, managers after submission) is read-only.
 */
export function workspaceAccess(user: AuthUser, task: TaskWithAccess): CollabAccess {
  const open = task.status === TaskStatus.ASSIGNED || task.status === TaskStatus.IN_PROGRESS;
  if (!open) return 'read';
  if (isAssignee(user, task)) return 'write';
  if (user.role === Role.MANAGER && isTaskManager(user, task)) return 'write';
  return 'read';
}

export async function getOrCreateWorkspace(task: Pick<TaskWithAccess, 'id' | 'title'>) {
  const existing = await prisma.workspace.findUnique({ where: { taskId: task.id } });
  if (existing) return existing;
  try {
    return await prisma.workspace.create({
      data: {
        taskId: task.id,
        files: {
          create: {
            path: 'README.md',
            language: 'markdown',
            content: `# ${task.title}\n\nShared workspace for this task. Everyone with access edits in real time.\n`,
          },
        },
      },
    });
  } catch (err) {
    // Two users opened the workspace at the same moment – return the winner.
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
      return prisma.workspace.findUniqueOrThrow({ where: { taskId: task.id } });
    }
    throw err;
  }
}

export interface SnapshotFile {
  path: string;
  language: string;
  content: string;
}

/** Persists live edits, then freezes every file into an immutable snapshot. */
export async function createSnapshot(workspaceId: string, label: string, userId: string, tx: Prisma.TransactionClient = prisma) {
  await flushWorkspace(workspaceId);
  const files = await tx.codeFile.findMany({
    where: { workspaceId },
    orderBy: { path: 'asc' },
    select: { path: true, language: true, content: true },
  });
  const payload: SnapshotFile[] = files.map((f) => ({ ...f, content: f.content.slice(0, MAX_FILE_CHARS) }));
  return tx.codeSnapshot.create({
    data: { workspaceId, label, createdById: userId, files: payload as unknown as Prisma.InputJsonValue },
    select: { id: true, label: true, createdAt: true },
  });
}

/** Re-evaluates live editor permissions after a status/assignee change. */
export async function reauthWorkspace(taskId: string) {
  const ws = await prisma.workspace.findUnique({ where: { taskId }, select: { id: true } });
  if (ws) await publishControl({ type: 'reauth', workspaceId: ws.id });
}
