/**
 * Subscribes to the API's control channel (see apps/api/src/lib/collab.ts).
 *  - reauth:      close every connection of a workspace; clients reconnect and are
 *                 re-authorised (e.g. become read-only after submission).
 *  - delete-file: close connections of a deleted file.
 *  - flush:       persist in-memory documents of a workspace now, then ACK.
 */
import type { Hocuspocus } from '@hocuspocus/server';
import type { Redis } from 'ioredis';
import type * as Y from 'yjs';
import { z } from 'zod';

const Message = z.discriminatedUnion('type', [
  z.object({ type: z.literal('reauth'), workspaceId: z.string().uuid() }),
  z.object({ type: z.literal('delete-file'), workspaceId: z.string().uuid(), fileId: z.string().uuid() }),
  z.object({ type: z.literal('flush'), workspaceId: z.string().uuid(), requestId: z.string().uuid() }),
]);

export function startControlChannel(
  server: Hocuspocus,
  createSubscriber: () => Redis,
  publisher: Redis,
  persist: (name: string, doc: Y.Doc) => Promise<void>,
) {
  const sub = createSubscriber();
  void sub.subscribe('collab:control');

  const docsOf = (workspaceId: string) =>
    [...server.documents.entries()].filter(([name]) => name.startsWith(`ws.${workspaceId}.`));

  sub.on('message', async (_channel, raw) => {
    let msg: z.infer<typeof Message>;
    try {
      msg = Message.parse(JSON.parse(raw));
    } catch {
      return;
    }
    try {
      switch (msg.type) {
        case 'reauth':
          for (const [name] of docsOf(msg.workspaceId)) server.closeConnections(name);
          break;
        case 'delete-file':
          server.closeConnections(`ws.${msg.workspaceId}.${msg.fileId}`);
          break;
        case 'flush': {
          const docs = docsOf(msg.workspaceId);
          await Promise.all(docs.map(([name, doc]) => persist(name, doc)));
          await publisher.publish(`collab:ack:${msg.requestId}`, String(docs.length));
          break;
        }
      }
    } catch (err) {
      console.error('[collab] control message failed', err);
    }
  });
}
