import type { FastifyPluginAsync, FastifyRequest } from 'fastify';
import { FileKind, Prisma, TaskStatus } from '@prisma/client';
import { z } from 'zod';
import { audit } from '../../lib/audit.js';
import { userSummarySelect } from '../../lib/dto.js';
import { badRequest, conflict, notFound } from '../../lib/errors.js';
import { prisma } from '../../lib/prisma.js';
import { contentDisposition, deleteStored, openStored, storeUpload, type StoredFileMeta } from '../../lib/storage.js';
import { idParams, uuid } from '../../lib/validation.js';
import { authenticated, currentUser } from '../../plugins/auth.js';
import { assertTaskManager, findVisibleTask } from '../tasks/access.js';

export const fileSelect = {
  id: true,
  originalName: true,
  mimeType: true,
  sizeBytes: true,
  sha256: true,
  createdAt: true,
  uploadedBy: { select: userSummarySelect },
} satisfies Prisma.StoredFileSelect;

/**
 * Consumes a multipart request: stores every file part, collects text fields.
 * On any failure all files written so far are removed again.
 */
export async function receiveMultipart(req: FastifyRequest) {
  const stored: StoredFileMeta[] = [];
  const fields: Record<string, string> = {};
  try {
    for await (const part of req.parts()) {
      if (part.type === 'file') {
        stored.push(await storeUpload(part.file, part.filename));
      } else if (typeof part.value === 'string') {
        fields[part.fieldname] = part.value;
      }
    }
    return { stored, fields };
  } catch (err) {
    await Promise.all(stored.map((f) => deleteStored(f.storageKey)));
    throw err;
  }
}

const fileRoutes: FastifyPluginAsync = async (app) => {
  app.addHook('preHandler', authenticated);

  /** Manager attaches reference material to a task. */
  app.post('/tasks/:id/attachments', { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } }, async (req, reply) => {
    const user = currentUser(req);
    const { id } = idParams.parse(req.params);
    const task = await findVisibleTask(id, user); // authorise BEFORE reading the body
    assertTaskManager(user, task);
    if (task.status === TaskStatus.GRADED) throw conflict('Task is already graded');
    if (!req.isMultipart()) throw badRequest('Expected multipart/form-data');

    const { stored } = await receiveMultipart(req);
    if (stored.length === 0) throw badRequest('No files received');
    try {
      await prisma.storedFile.createMany({
        data: stored.map((f) => ({ ...f, kind: FileKind.TASK_ATTACHMENT, taskId: id, uploadedById: user.id })),
      });
    } catch (err) {
      await Promise.all(stored.map((f) => deleteStored(f.storageKey)));
      throw err;
    }
    audit(req, 'file.uploaded', 'Task', id, { files: stored.map((f) => ({ name: f.originalName, sha256: f.sha256 })) });
    const files = await prisma.storedFile.findMany({
      where: { taskId: id, kind: FileKind.TASK_ATTACHMENT },
      select: fileSelect,
      orderBy: { createdAt: 'asc' },
    });
    return reply.code(201).send(files);
  });

  app.delete('/tasks/:id/attachments/:fileId', async (req, reply) => {
    const user = currentUser(req);
    const { id, fileId } = z.object({ id: uuid, fileId: uuid }).parse(req.params);
    const task = await findVisibleTask(id, user);
    assertTaskManager(user, task);
    const file = await prisma.storedFile.findFirst({ where: { id: fileId, taskId: id, kind: FileKind.TASK_ATTACHMENT } });
    if (!file) throw notFound();
    await prisma.storedFile.delete({ where: { id: fileId } });
    await deleteStored(file.storageKey);
    audit(req, 'file.deleted', 'StoredFile', fileId, { name: file.originalName });
    return reply.code(204).send();
  });

  /** Authorised download. Access is derived from the owning task on every request. */
  app.get('/files/:id/download', async (req, reply) => {
    const user = currentUser(req);
    const { id } = idParams.parse(req.params);
    const file = await prisma.storedFile.findUnique({ where: { id } });
    if (!file) throw notFound();
    await findVisibleTask(file.taskId, user); // throws 404 if the caller cannot see the task

    audit(req, 'file.downloaded', 'StoredFile', id);
    return reply
      .header('content-type', file.mimeType)
      .header('content-length', file.sizeBytes)
      .header('content-disposition', contentDisposition(file.originalName))
      .header('x-content-type-options', 'nosniff')
      .header('content-security-policy', "default-src 'none'; sandbox")
      .header('cache-control', 'private, no-store')
      .send(openStored(file.storageKey));
  });
};

export default fileRoutes;
