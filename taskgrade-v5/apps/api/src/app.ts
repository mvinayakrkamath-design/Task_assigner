import cookie from '@fastify/cookie';
import multipart from '@fastify/multipart';
import { Prisma } from '@prisma/client';
import Fastify, { type FastifyError } from 'fastify';
import { randomUUID } from 'node:crypto';
import { ZodError } from 'zod';
import { config } from './config.js';
import { HttpError } from './lib/errors.js';
import authRoutes from './modules/auth/routes.js';
import dashboardRoutes from './modules/dashboard/routes.js';
import fileRoutes from './modules/files/routes.js';
import gradingRoutes from './modules/grading/routes.js';
import healthRoutes from './modules/health/routes.js';
import submissionRoutes from './modules/submissions/routes.js';
import taskRoutes from './modules/tasks/routes.js';
import teamRoutes from './modules/teams/routes.js';
import userRoutes from './modules/users/routes.js';
import workspaceRoutes from './modules/workspaces/routes.js';
import authPlugin from './plugins/auth.js';
import securityPlugin from './plugins/security.js';

export async function buildApp() {
  const app = Fastify({
    trustProxy: config.TRUST_PROXY,
    bodyLimit: 1_048_576, // 1 MiB for JSON
    genReqId: () => randomUUID(),
    requestIdHeader: false, // never trust client-supplied request ids
    logger: {
      level: config.LOG_LEVEL,
      redact: {
        paths: ['req.headers.cookie', 'req.headers["x-csrf-token"]', 'req.headers.authorization', '*.password', '*.passwordHash'],
        censor: '[redacted]',
      },
      ...(config.isProd ? {} : { transport: { target: 'pino-pretty', options: { translateTime: 'HH:MM:ss', ignore: 'pid,hostname' } } }),
    },
  });

  await app.register(cookie);
  await app.register(authPlugin);
  await app.register(securityPlugin);
  await app.register(multipart, {
    limits: {
      fileSize: config.maxUploadBytes,
      files: config.maxFilesPerRequest,
      fields: 10,
      fieldSize: 64 * 1024,
      parts: 20,
      headerPairs: 200,
    },
  });

  app.setErrorHandler((err: FastifyError | Error, req, reply) => {
    if (err instanceof ZodError) {
      return reply.code(400).send({
        error: 'VALIDATION_FAILED',
        message: 'Request validation failed',
        issues: err.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
      });
    }
    if (err instanceof HttpError) {
      return reply.code(err.statusCode).send({ error: err.code, message: err.message, details: err.details });
    }
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2025') {
      return reply.code(404).send({ error: 'NOT_FOUND', message: 'Not found' });
    }
    const status = (err as FastifyError).statusCode ?? 500;
    if (status < 500) {
      // Fastify-generated client errors (rate limit, bad JSON, payload too large …)
      return reply.code(status).send({ error: (err as FastifyError).code ?? 'BAD_REQUEST', message: err.message });
    }
    req.log.error({ err }, 'unhandled error');
    // Never leak internals (stack, SQL, paths) to the client.
    return reply.code(500).send({ error: 'INTERNAL', message: 'Something went wrong', requestId: req.id });
  });

  app.setNotFoundHandler((_req, reply) => reply.code(404).send({ error: 'NOT_FOUND', message: 'Route not found' }));

  await app.register(
    async (api) => {
      await api.register(healthRoutes, { prefix: '/health' });
      await api.register(authRoutes, { prefix: '/auth' });
      await api.register(userRoutes, { prefix: '/users' });
      await api.register(teamRoutes, { prefix: '/teams' });
      await api.register(taskRoutes, { prefix: '/tasks' });
      await api.register(submissionRoutes, { prefix: '/tasks' });
      await api.register(gradingRoutes, { prefix: '/tasks' });
      await api.register(workspaceRoutes, { prefix: '/tasks' });
      await api.register(fileRoutes);
      await api.register(dashboardRoutes, { prefix: '/dashboard' });
    },
    { prefix: '/api' },
  );

  return app;
}
