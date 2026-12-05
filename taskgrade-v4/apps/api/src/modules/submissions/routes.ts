import { FileKind, Prisma, TaskStatus } from '@prisma/client';
import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { audit } from '../../lib/audit.js';
import { publishControl } from '../../lib/collab.js';
import { userSummarySelect } from '../../lib/dto.js';
import { badRequest, conflict } from '../../lib/errors.js';
import { events } from '../../lib/events.js';
import { prisma } from '../../lib/prisma.js';
import { deleteStored } from '../../lib/storage.js';
import { idParams, safeText } from '../../lib/validation.js';
import { authenticated, currentUser } from '../../plugins/auth.js';
import { fileSelect, receiveMultipart } from '../files/routes.js';
import { assertAssignee, findVisibleTask } from '../tasks/access.js';
import { assertTransition, transitionTimestamps } from '../tasks/status.js';
import { createSnapshot } from '../workspaces/service.js';

export const submissionSelect = {
  id: true,
  version: true,
  notes: true,
  createdAt: true,
  submittedBy: { select: userSummarySelect },
  files: { select: fileSelect, orderBy: { createdAt: 'asc' } },
  snapshot: { select: { id: true, label: true, createdAt: true } },
} satisfies Prisma.SubmissionSelect;

const Fields = z.object({ notes: safeText(10_000).default('') });

const submissionRoutes: FastifyPluginAsync = async (app) => {
  app.addHook('preHandler', authenticated);

  app.get('/:id/submissions', async (req) => {
    const user = currentUser(req);
    const { id } = idParams.parse(req.params);
    await findVisibleTask(id, user);
    return prisma.submission.findMany({ where: { taskId: id }, orderBy: { version: 'desc' }, select: submissionSelect });
  });

  /**
   * Assignee submits deliverables (multipart: `notes` + up to 5 files).
   * Creating the submission and moving the task to SUBMITTED happen in one transaction.
   */
  app.post('/:id/submissions', { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (req, reply) => {
    const user = currentUser(req);
    const { id } = idParams.parse(req.params);
    const task = await findVisibleTask(id, user);
    assertAssignee(user, task);
    assertTransition(task.status, TaskStatus.SUBMITTED, 'assignee');
    if (!req.isMultipart()) throw badRequest('Expected multipart/form-data');

    const { stored, fields } = await receiveMultipart(req);
    const cleanup = () => Promise.all(stored.map((f) => deleteStored(f.storageKey)));

    try {
      const parsed = Fields.parse(fields);

      // Freeze the collaborative code workspace (if any) into an immutable snapshot.
      const ws = await prisma.workspace.findUnique({
        where: { taskId: id },
        select: { id: true, _count: { select: { files: true } } },
      });
      const snapshot = ws && ws._count.files > 0 ? await createSnapshot(ws.id, 'Submitted for review', user.id) : null;
      if (stored.length === 0 && !parsed.notes && !snapshot) throw badRequest('Add at least one file, some notes or code');

      const submission = await prisma.$transaction(async (tx) => {
        const moved = await tx.task.updateMany({
          where: { id, status: task.status },
          data: { status: TaskStatus.SUBMITTED, ...transitionTimestamps(TaskStatus.SUBMITTED) },
        });
        if (moved.count === 0) throw conflict('Task status changed in the meantime – reload and try again');

        const last = await tx.submission.aggregate({ where: { taskId: id }, _max: { version: true } });
        const created = await tx.submission.create({
          data: {
            taskId: id,
            submittedById: user.id,
            version: (last._max.version ?? 0) + 1,
            notes: parsed.notes,
            snapshotId: snapshot?.id ?? null,
          },
        });
        if (stored.length) {
          await tx.storedFile.createMany({
            data: stored.map((f) => ({ ...f, kind: FileKind.SUBMISSION, taskId: id, submissionId: created.id, uploadedById: user.id })),
          });
        }
        return tx.submission.findUniqueOrThrow({ where: { id: created.id }, select: submissionSelect });
      });

      audit(req, 'submission.created', 'Submission', submission.id, {
        taskId: id,
        version: submission.version,
        files: stored.map((f) => ({ name: f.originalName, sha256: f.sha256 })),
      });
      // Lock the live editor: connected clients are dropped and reconnect read-only.
      if (ws) await publishControl({ type: 'reauth', workspaceId: ws.id });
      events.emit('task.status_changed', { taskId: id, from: task.status, to: TaskStatus.SUBMITTED, actorId: user.id });
      events.emit('submission.created', { taskId: id, submissionId: submission.id, actorId: user.id });
      return reply.code(201).send(submission);
    } catch (err) {
      await cleanup();
      throw err;
    }
  });
};

export default submissionRoutes;
