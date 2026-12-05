/**
 * TaskGrade collaboration server.
 *
 * Each workspace file is one Yjs document named `ws.<workspaceId>.<fileId>`.
 * Clients (CodeMirror 6 + y-codemirror.next) exchange CRDT updates over a
 * WebSocket; Hocuspocus merges them conflict-free, broadcasts them and
 * debounces persistence into PostgreSQL.
 *
 * Security
 *  - Origin allow-list on the WebSocket upgrade (blocks cross-site WebSocket hijacking).
 *  - Single-use 60 s tickets from the authenticated API, re-validated against the DB.
 *  - Server-enforced read-only connections (writes from read-only clients are discarded).
 *  - Connection-attempt throttling per IP; per-file size cap.
 *  - Redis control channel lets the API drop/reauthorise live sessions instantly.
 */
import { Database } from '@hocuspocus/extension-database';
import { Logger } from '@hocuspocus/extension-logger';
import { Redis as RedisExtension } from '@hocuspocus/extension-redis';
import { Throttle } from '@hocuspocus/extension-throttle';
import { Hocuspocus } from '@hocuspocus/server';
import { PrismaClient } from '@prisma/client';
import { Redis } from 'ioredis';
import * as Y from 'yjs';
import { authenticate, parseDocName, type CollabContext } from './auth.js';
import { config } from './config.js';
import { startControlChannel } from './control.js';

const prisma = new PrismaClient({ log: ['error'] });
const redis = new Redis(config.REDIS_URL, { maxRetriesPerRequest: 3 });

const TEXT_FIELD = 'content';

async function persist(documentName: string, document: Y.Doc) {
  const doc = parseDocName(documentName);
  if (!doc) return;
  const content = document.getText(TEXT_FIELD).toString();
  if (content.length > config.COLLAB_MAX_FILE_CHARS) {
    console.warn(`[collab] ${documentName} exceeds ${config.COLLAB_MAX_FILE_CHARS} chars – not persisted`);
    return;
  }
  // updateMany: silently no-op if the file was deleted meanwhile.
  await prisma.codeFile.updateMany({
    where: { id: doc.fileId, workspaceId: doc.workspaceId },
    data: { yState: Buffer.from(Y.encodeStateAsUpdate(document)), content, lastEditedAt: new Date() },
  });
}

export const server = new Hocuspocus({
  name: `collab-${process.pid}`,
  address: config.COLLAB_HOST,
  port: config.COLLAB_PORT,
  timeout: 30_000,
  debounce: 1_500,
  maxDebounce: 8_000,
  quiet: true,

  extensions: [
    new Throttle({ throttle: 30, banTime: 5 }), // >30 connection attempts/min from one IP => 5 min ban
    new RedisExtension({ createClient: () => new Redis(config.REDIS_URL) }), // multi-replica sync
    new Database({
      fetch: async ({ documentName }) => {
        const doc = parseDocName(documentName);
        if (!doc) return null;
        const file = await prisma.codeFile.findFirst({
          where: { id: doc.fileId, workspaceId: doc.workspaceId },
          select: { yState: true, content: true },
        });
        if (!file) return null;
        if (file.yState) return new Uint8Array(file.yState);
        if (file.content) {
          // First open of a seeded file: build the CRDT from its plain-text content.
          const seed = new Y.Doc();
          seed.getText(TEXT_FIELD).insert(0, file.content);
          return Y.encodeStateAsUpdate(seed);
        }
        return null;
      },
      store: async ({ documentName, document }) => persist(documentName, document),
    }),
    ...(config.NODE_ENV === 'production' ? [] : [new Logger({ onChange: false, onLoadDocument: false })]),
  ],

  async onAuthenticate({ token, documentName, connection, requestHeaders }) {
    if (requestHeaders.origin !== config.APP_ORIGIN) throw new Error('origin not allowed');
    const ctx: CollabContext = await authenticate(prisma, redis, token, documentName);
    connection.readOnly = ctx.access !== 'write';
    return ctx; // becomes `context` in later hooks
  },
});

startControlChannel(server, () => new Redis(config.REDIS_URL), redis, persist);

await server.listen();
console.log(`[collab] listening on ws://${config.COLLAB_HOST}:${config.COLLAB_PORT}`);

const shutdown = async () => {
  await server.destroy(); // stores all documents before exit
  await prisma.$disconnect();
  redis.disconnect();
  process.exit(0);
};
process.on('SIGINT', () => void shutdown());
process.on('SIGTERM', () => void shutdown());
