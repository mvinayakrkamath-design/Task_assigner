import type { User } from '@prisma/client';

/** The only user shape that ever leaves the API (no hashes, counters or secrets). */
export const toPublicUser = (u: User) => ({
  id: u.id,
  email: u.email,
  name: u.name,
  role: u.role,
  isActive: u.isActive,
  mustChangePassword: u.mustChangePassword,
  lastLoginAt: u.lastLoginAt,
  createdAt: u.createdAt,
});

/** Minimal shape for embedding users in other resources. */
export const userSummarySelect = { id: true, name: true, email: true, role: true } as const;

export type PublicUser = ReturnType<typeof toPublicUser>;
