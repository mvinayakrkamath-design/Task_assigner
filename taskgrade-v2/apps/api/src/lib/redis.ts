import { Redis } from 'ioredis';
import { config } from '../config.js';

/** Shared command connection. Pub/sub subscribers must use `createRedis()`. */
export const redis = new Redis(config.REDIS_URL, {
  maxRetriesPerRequest: 3,
  enableReadyCheck: true,
});

export const createRedis = () => new Redis(config.REDIS_URL, { maxRetriesPerRequest: null });
