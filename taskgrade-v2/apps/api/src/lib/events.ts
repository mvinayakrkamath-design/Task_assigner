/**
 * In-process domain event bus. Feature modules emit facts ("task.assigned");
 * cross-cutting concerns (notifications in V7) subscribe without the emitting
 * code knowing about them.
 */
import { EventEmitter } from 'node:events';
import type { TaskStatus } from '@prisma/client';

export interface DomainEvents {
  'task.assigned': { taskId: string; userIds: string[]; actorId: string };
  'task.status_changed': { taskId: string; from: TaskStatus; to: TaskStatus; actorId: string };
  'task.commented': { taskId: string; commentId: string; actorId: string };
  'submission.created': { taskId: string; submissionId: string; actorId: string };
  'task.changes_requested': { taskId: string; actorId: string; feedback: string };
  'task.graded': { taskId: string; gradeId: string; actorId: string; totalScore: number };
}

type Listener<K extends keyof DomainEvents> = (payload: DomainEvents[K]) => void | Promise<void>;

class DomainEventBus {
  private emitter = new EventEmitter({ captureRejections: true });

  constructor() {
    this.emitter.setMaxListeners(50);
    this.emitter.on('error', (err) => console.error('[events] listener failed', err));
  }

  emit<K extends keyof DomainEvents>(event: K, payload: DomainEvents[K]) {
    this.emitter.emit(event, payload);
  }

  on<K extends keyof DomainEvents>(event: K, listener: Listener<K>) {
    this.emitter.on(event, listener as (p: unknown) => void);
  }
}

export const events = new DomainEventBus();
