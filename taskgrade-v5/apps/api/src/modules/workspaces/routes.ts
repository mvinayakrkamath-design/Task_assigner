import { Prisma } from '@prisma/client';
import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { audit } from '../../lib/audit.js';
import { docName, issueTicket, publishControl, TICKET_TTL_SECONDS, userColor } from '../../lib/collab.js';
import { userSummarySelect } from '../../lib/dto.js';
import { badRequest, conflict, forbidden, notFound } from '../../lib/errors.js';
import { prisma } from '../../lib/prisma.js';
import { idParams, safeText, uuid } from '../../lib/validation.js';
import { authenticated, currentUser } from '../../plugins/auth.js';
import { findVisibleTask } from '../tasks/access.js';
import { filePath, languageFor, MAX_FILES_PER_WORKSPACE } from './paths.js';
import { createSnapshot, getOrCreateWorkspace, workspaceAccess } from './service.js';

const fileSelect = { id: true, path: true, language: true, lastEditedAt: true, updatedAt: true } satisfies Prisma.CodeFileSelect;
const snapshotListSelect = {
  id: true,
  label: true,
  createdAt: true,
  createdBy: { select: userSummarySelect },
} satisfies Prisma.CodeSnapshotSelect;

const FileParams = z.object({ id: uuid, fileId: uuid });
const SnapshotParams = z.object({ id: uuid, snapshotId: uuid });

const workspaceRoutes: FastifyPluginAsync = async (app) => {
  app.addHook('preHandler', authenticated);

  /** Loads (or lazily creates) the task's workspace and the caller's access mode. */
  async function load(req: Parameters<typeof currentUser>[0], taskId: string) {
    const user = currentUser(req);
    const task = await findVisibleTask(taskId, user);
    const workspace = await getOrCreateWorkspace(task);
    return { user, task, workspace, access: workspaceAccess(user, task) };
  }

  app.get('/:id/workspace', async (req) => {
    const { id } = idParams.parse(req.params);
    const { workspace, access, task, user } = await load(req, id);
    const [files, snapshots] = await Promise.all([
      prisma.codeFile.findMany({ where: { workspaceId: workspace.id }, select: fileSelect, orderBy: { path: 'asc' } }),
      prisma.codeSnapshot.findMany({ where: { workspaceId: workspace.id }, select: snapshotListSelect, orderBy: { createdAt: 'desc' }, take: 50 }),
    ]);
    return {
      id: workspace.id,
      task: { id: task.id, title: task.title, status: task.status },
      access,
      me: { id: user.id, color: userColor(user.id) },
      files,
      snapshots,
    };
  });

  /** Single-use ticket for the WebSocket handshake (valid 60 s). */
  app.post('/:id/workspace/ticket', { config: { rateLimit: { max: 60, timeWindow: '1 minute' } } }, async (req) => {
    const { id } = idParams.parse(req.params);
    const { workspace, access, user } = await load(req, id);
    const me = await prisma.user.findUniqueOrThrow({ where: { id: user.id }, select: { name: true } });
    const ticket = await issueTicket({ userId: user.id, workspaceId: workspace.id, access, name: me.name });
    return { ticket, access, expiresIn: TICKET_TTL_SECONDS, user: { name: me.name, color: userColor(user.id) } };
  });

  // ---- files -------------------------------------------------------------
  app.post('/:id/workspace/files', async (req, reply) => {
    const { id } = idParams.parse(req.params);
    const body = z.object({ path: filePath }).parse(req.body);
    const { workspace, access } = await load(req, id);
    if (access !== 'write') throw forbidden('This workspace is read-only for you');
    const count = await prisma.codeFile.count({ where: { workspaceId: workspace.id } });
    if (count >= MAX_FILES_PER_WORKSPACE) throw badRequest(`A workspace can hold at most ${MAX_FILES_PER_WORKSPACE} files`);
    try {
      const file = await prisma.codeFile.create({
        data: { workspaceId: workspace.id, path: body.path, language: languageFor(body.path) },
        select: fileSelect,
      });
      audit(req, 'workspace.file_created', 'CodeFile', file.id, { path: file.path });
      return reply.code(201).send(file);
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') throw conflict('A file with that path exists');
      throw err;
    }
  });

  app.patch('/:id/workspace/files/:fileId', async (req) => {
    const { id, fileId } = FileParams.parse(req.params);
    const body = z.object({ path: filePath }).parse(req.body);
    const { workspace, access } = await load(req, id);
    if (access !== 'write') throw forbidden('This workspace is read-only for you');
    try {
      const res = await prisma.codeFile.updateMany({
        where: { id: fileId, workspaceId: workspace.id },
        data: { path: body.path, language: languageFor(body.path) },
      });
      if (res.count === 0) throw notFound();
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') throw conflict('A file with that path exists');
      throw err;
    }
    audit(req, 'workspace.file_renamed', 'CodeFile', fileId, { path: body.path });
    return prisma.codeFile.findUniqueOrThrow({ where: { id: fileId }, select: fileSelect });
  });

  app.delete('/:id/workspace/files/:fileId', async (req, reply) => {
    const { id, fileId } = FileParams.parse(req.params);
    const { workspace, access } = await load(req, id);
    if (access !== 'write') throw forbidden('This workspace is read-only for you');
    const res = await prisma.codeFile.deleteMany({ where: { id: fileId, workspaceId: workspace.id } });
    if (res.count === 0) throw notFound();
    await publishControl({ type: 'delete-file', workspaceId: workspace.id, fileId });
    audit(req, 'workspace.file_deleted', 'CodeFile', fileId, { doc: docName(workspace.id, fileId) });
    return reply.code(204).send();
  });

  // ---- snapshots ---------------------------------------------------------
  app.post('/:id/workspace/snapshots', { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } }, async (req, reply) => {
    const { id } = idParams.parse(req.params);
    const body = z.object({ label: safeText(120).pipe(z.string().min(1)) }).parse(req.body);
    const { workspace, access, user } = await load(req, id);
    if (access !== 'write') throw forbidden('This workspace is read-only for you');
    const snap = await createSnapshot(workspace.id, body.label, user.id);
    audit(req, 'workspace.snapshot_created', 'CodeSnapshot', snap.id, { label: body.label });
    return reply.code(201).send(snap);
  });

  app.get('/:id/workspace/snapshots/:snapshotId', async (req) => {
    const { id, snapshotId } = SnapshotParams.parse(req.params);
    const { workspace } = await load(req, id);
    const snap = await prisma.codeSnapshot.findFirst({
      where: { id: snapshotId, workspaceId: workspace.id },
      select: { ...snapshotListSelect, files: true },
    });
    if (!snap) throw notFound();
    return snap;
  });
};

export default workspaceRoutes;
