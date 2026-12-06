/**
 * Control plane between the API and the collaboration (WebSocket) servers,
 * over Redis pub/sub. Channel names and message shapes are mirrored in
 * apps/collab/src/control.ts.
 */
import { randomUUID } from 'node:crypto';
import { createRedis, redis } from './redis.js';
import { randomToken, sha256 } from './crypto.js';

export const CONTROL_CHANNEL = 'collab:control';
export const TICKET_TTL_SECONDS = 60;

export type CollabAccess = 'write' | 'read';

export type ControlMessage =
  | { type: 'reauth'; workspaceId: string } // drop live connections; clients reconnect with fresh permissions
  | { type: 'delete-file'; workspaceId: string; fileId: string }
  | { type: 'flush'; workspaceId: string; requestId: string };

export const docName = (workspaceId: string, fileId: string) => `ws.${workspaceId}.${fileId}`;

export const publishControl = (msg: ControlMessage) => redis.publish(CONTROL_CHANNEL, JSON.stringify(msg));

/** Forces every collab replica to persist in-memory documents of a workspace now. */
export async function flushWorkspace(workspaceId: string, timeoutMs = 3000) {
  const requestId = randomUUID();
  const sub = createRedis();
  try {
    await sub.subscribe(`collab:ack:${requestId}`);
    let expected = Number.POSITIVE_INFINITY;
    let acks = 0;
    const done = new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, timeoutMs);
      sub.on('message', () => {
        acks += 1;
        if (acks >= expected) {
          clearTimeout(timer);
          resolve();
        }
      });
    });
    // PUBLISH returns how many subscribers (collab replicas) received the message.
    expected = await publishControl({ type: 'flush', workspaceId, requestId });
    if (expected === 0 || acks >= expected) return;
    await done;
  } finally {
    sub.disconnect();
  }
}

export interface TicketPayload {
  userId: string;
  workspaceId: string;
  access: CollabAccess;
  name: string;
}

/** Single-use, short-lived WebSocket ticket. Only its hash is stored. */
export async function issueTicket(payload: TicketPayload) {
  const ticket = randomToken(32);
  await redis.set(`collab:ticket:${sha256(ticket)}`, JSON.stringify(payload), 'EX', TICKET_TTL_SECONDS);
  return ticket;
}

const PALETTE = ['#2b59c3', '#c2410c', '#15803d', '#7c3aed', '#be185d', '#0e7490', '#a16207', '#4d7c0f'];
export const userColor = (userId: string) => PALETTE[parseInt(sha256(userId).slice(0, 8), 16) % PALETTE.length]!;
