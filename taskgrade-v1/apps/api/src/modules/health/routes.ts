import type { FastifyPluginAsync } from 'fastify';
import { prisma } from '../../lib/prisma.js';
import { redis } from '../../lib/redis.js';

const healthRoutes: FastifyPluginAsync = async (app) => {
  app.get('/live', { config: { rateLimit: false } }, async () => ({ ok: true }));

  app.get('/ready', { config: { rateLimit: false } }, async (_req, reply) => {
    try {
      await Promise.all([prisma.$queryRaw`SELECT 1`, redis.ping()]);
      return { ok: true };
    } catch {
      return reply.code(503).send({ ok: false });
    }
  });
};

export default healthRoutes;
