import type { Prisma } from '@prisma/client';
import type { FastifyRequest } from 'fastify';
import { prisma } from './prisma.js';

/**
 * Writes an audit record. Failures are logged but never break the request:
 * the audit trail must not become a denial-of-service vector.
 */
export function audit(
  req: FastifyRequest,
  action: string,
  entityType: string,
  entityId?: string | null,
  metadata?: Prisma.InputJsonValue,
  actorIdOverride?: string,
) {
  const actorId = actorIdOverride ?? req.auth?.user.id ?? null;
  prisma.auditLog
    .create({
      data: {
        actorId,
        action,
        entityType,
        entityId: entityId ?? null,
        ip: req.ip,
        userAgent: req.headers['user-agent']?.slice(0, 300) ?? null,
        metadata: metadata ?? undefined,
      },
    })
    .catch((err) => req.log.error({ err, action }, 'audit write failed'));
}
