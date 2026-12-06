/**
 * Seeds the first administrator (always) and demo accounts (SEED_DEMO=true).
 * Idempotent: running it twice does not duplicate data.
 */
import { PrismaClient, Role } from '@prisma/client';
import argon2 from 'argon2';

const prisma = new PrismaClient();

const hash = (pw: string) =>
  argon2.hash(pw, { type: argon2.argon2id, memoryCost: 19456, timeCost: 2, parallelism: 1 });

async function upsertUser(email: string, name: string, role: Role, password: string, mustChange = true) {
  return prisma.user.upsert({
    where: { email },
    update: {},
    create: { email, name, role, passwordHash: await hash(password), mustChangePassword: mustChange },
  });
}

async function main() {
  const adminEmail = (process.env.SEED_ADMIN_EMAIL ?? '').trim().toLowerCase();
  const adminPassword = process.env.SEED_ADMIN_PASSWORD ?? '';
  if (!adminEmail || adminPassword.length < 12) {
    throw new Error('SEED_ADMIN_EMAIL and SEED_ADMIN_PASSWORD (min 12 chars) must be set');
  }
  await upsertUser(adminEmail, 'System Administrator', Role.ADMIN, adminPassword, true);
  console.log(`✔ admin: ${adminEmail}`);

  if (process.env.SEED_DEMO === 'true' && process.env.NODE_ENV !== 'production') {
    const demoPw = 'Demo!Password2026';
    const manager = await upsertUser('manager@taskgrade.local', 'Maya Manager', Role.MANAGER, demoPw, false);
    const e1 = await upsertUser('dev1@taskgrade.local', 'Arjun Developer', Role.EMPLOYEE, demoPw, false);
    const e2 = await upsertUser('dev2@taskgrade.local', 'Priya Developer', Role.EMPLOYEE, demoPw, false);
    console.log(`✔ demo users (password: ${demoPw}):`, [manager.email, e1.email, e2.email].join(', '));

    const team = await prisma.team.upsert({
      where: { name: 'Platform Engineering' },
      update: {},
      create: {
        name: 'Platform Engineering',
        description: 'Demo software team',
        managerId: manager.id,
        members: { create: [{ userId: e1.id }, { userId: e2.id }] },
      },
    });
    console.log(`✔ demo team: ${team.name}`);
  }
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
