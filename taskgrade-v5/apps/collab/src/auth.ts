import { createHash } from 'node:crypto';
import type { PrismaClient } from '@prisma/client';
import type { Redis } from 'ioredis';
import { z } from 'zod';

/** Document names are `ws.<workspaceId>.<fileId>` (both UUIDs). */
const DOC_NAME = /^ws\.([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/;

export function parseDocName(name: string) {
  const m = DOC_NAME.exec(name);
  if (!m) return null;
  return { workspaceId: m[1]!, fileId: m[2]! };
}

const Ticket = z.object({
  userId: z.string().uuid(),
  workspaceId: z.string().uuid(),
  access: z.enum(['write', 'read']),
  name: z.string(),
});

export type CollabContext = { userId: string; name: string; access: 'write' | 'read' };

/**
 * Validates a single-use ticket (GETDEL makes replay impossible), then
 * re-checks the database: the file must belong to the ticket's workspace,
 * the user must still be active, and write access is only honoured while
 * the task is open. Throws on any failure (Hocuspocus closes the socket).
 */
export async function authenticate(
  prisma: PrismaClient,
  redis: Redis,
  token: string,
  documentName: string,
): Promise<CollabContext> {
  const doc = parseDocName(documentName);
  if (!doc || !token || token.length > 100) throw new Error('forbidden');

  const raw = await redis.getdel(`collab:ticket:${createHash('sha256').update(token).digest('hex')}`);
  if (!raw) throw new Error('invalid or expired ticket');
  const ticket = Ticket.parse(JSON.parse(raw));
  if (ticket.workspaceId !== doc.workspaceId) throw new Error('forbidden');

  const [file, user] = await Promise.all([
    prisma.codeFile.findFirst({
      where: { id: doc.fileId, workspaceId: doc.workspaceId },
      select: { workspace: { select: { task: { select: { status: true } } } } },
    }),
    prisma.user.findUnique({ where: { id: ticket.userId }, select: { isActive: true } }),
  ]);
  if (!file || !user?.isActive) throw new Error('forbidden');

  const open = file.workspace.task.status === 'ASSIGNED' || file.workspace.task.status === 'IN_PROGRESS';
  const access = ticket.access === 'write' && open ? 'write' : 'read';
  return { userId: ticket.userId, name: ticket.name, access };
}
