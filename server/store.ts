/**
 * Where rooms live. Two players can land on different copies of the server, so on Vercel
 * the room is in Redis and Redis tells every copy when it changes.
 */
import { Redis } from 'ioredis';
import { newRoom, type Player, type Room } from './room.js';

const ROOM_TTL_SECONDS = 24 * 60 * 60;

export interface Presence {
  /** Player ids with at least one live connection. */
  online: Set<string>;
  /** When the first of those runs out, as a timestamp. */
  nextExpiry: number | null;
}

export interface Store {
  create(code: string, host: Player): Promise<boolean>;
  load(code: string): Promise<Room | null>;
  /** Apply a change atomically. The change may run again if someone else wrote first. */
  update(code: string, change: (room: Room) => Room | null): Promise<Room | null>;
  /** Mark connections as alive until `expiresAt`. */
  touch(code: string, connections: string[], expiresAt: number): Promise<void>;
  presence(code: string): Promise<Presence>;
  /** Count a hit on a key. Returns how many there were in the current minute. */
  hit(key: string): Promise<number>;
  publish(code: string): Promise<void>;
  subscribe(code: string, onChange: () => void): Promise<void>;
  unsubscribe(code: string): Promise<void>;
}

const toPresence = (entries: [string, number][]): Presence => ({
  // A connection is stored as "playerId:connectionId".
  online: new Set(entries.map(([connection]) => connection.split(':')[0]!)),
  nextExpiry: entries.length ? Math.min(...entries.map(([, at]) => at)) : null,
});

/** For running on your own computer without Redis. */
export class MemoryStore implements Store {
  private rooms = new Map<string, Room>();
  private live = new Map<string, Map<string, number>>();
  private hits = new Map<string, number>();
  private listeners = new Map<string, () => void>();

  async create(code: string, host: Player) {
    if (this.rooms.has(code)) return false;
    this.rooms.set(code, newRoom(code, host));
    return true;
  }
  async load(code: string) {
    return this.rooms.get(code) ?? null;
  }
  async update(code: string, change: (room: Room) => Room | null) {
    const room = this.rooms.get(code);
    const next = room ? change(room) : null;
    if (next) this.rooms.set(code, next);
    return next;
  }
  async touch(code: string, connections: string[], expiresAt: number) {
    const live = this.live.get(code) ?? new Map<string, number>();
    for (const c of connections) live.set(c, expiresAt);
    this.live.set(code, live);
  }
  async presence(code: string) {
    const live = this.live.get(code) ?? new Map<string, number>();
    for (const [c, at] of live) if (at <= Date.now()) live.delete(c);
    return toPresence([...live]);
  }
  async hit(key: string) {
    const minute = Math.floor(Date.now() / 60_000);
    for (const k of this.hits.keys()) if (!k.endsWith(`:${minute}`)) this.hits.delete(k);
    const count = (this.hits.get(`${key}:${minute}`) ?? 0) + 1;
    this.hits.set(`${key}:${minute}`, count);
    return count;
  }
  async publish(code: string) {
    this.listeners.get(code)?.();
  }
  async subscribe(code: string, onChange: () => void) {
    this.listeners.set(code, onChange);
  }
  async unsubscribe(code: string) {
    this.listeners.delete(code);
  }
}

/** Write only if nobody changed the room since we read it. */
const COMPARE_AND_SET = `
if redis.call('GET', KEYS[1]) ~= ARGV[1] then return 0 end
redis.call('SET', KEYS[1], ARGV[2], 'EX', ARGV[3])
return 1`;

const roomKey = (code: string) => `ttt:room:${code}`;
const liveKey = (code: string) => `ttt:live:${code}`;

export class RedisStore implements Store {
  private redis: Redis;
  private subscriber: Redis;
  private listeners = new Map<string, () => void>();

  constructor(url: string) {
    this.redis = new Redis(url, { maxRetriesPerRequest: 3 });
    // A subscribed connection cannot run other commands, so it needs its own.
    this.subscriber = new Redis(url, { maxRetriesPerRequest: 3 });
    for (const client of [this.redis, this.subscriber]) {
      client.on('error', (error: Error) => console.error('Redis:', error.message));
    }
    this.subscriber.on('message', (channel: string) => this.listeners.get(channel)?.());
  }

  async create(code: string, host: Player) {
    const value = JSON.stringify(newRoom(code, host));
    return (await this.redis.set(roomKey(code), value, 'EX', ROOM_TTL_SECONDS, 'NX')) === 'OK';
  }
  async load(code: string) {
    const raw = await this.redis.get(roomKey(code));
    return raw ? (JSON.parse(raw) as Room) : null;
  }
  async update(code: string, change: (room: Room) => Room | null) {
    for (let attempt = 0; attempt < 5; attempt++) {
      const raw = await this.redis.get(roomKey(code));
      const next = raw ? change(JSON.parse(raw) as Room) : null;
      if (!raw || !next) return null;
      const saved = await this.redis.eval(
        COMPARE_AND_SET, 1, roomKey(code), raw, JSON.stringify(next), ROOM_TTL_SECONDS,
      );
      if (saved === 1) return next;
    }
    throw new Error('Room is too busy');
  }
  async touch(code: string, connections: string[], expiresAt: number) {
    if (!connections.length) return;
    await this.redis
      .multi()
      .zadd(liveKey(code), ...connections.flatMap((c) => [expiresAt, c]))
      .expire(liveKey(code), 300)
      .exec();
  }
  async presence(code: string) {
    const flat = await this.redis.zrangebyscore(liveKey(code), `(${Date.now()}`, '+inf', 'WITHSCORES');
    const entries: [string, number][] = [];
    for (let i = 0; i < flat.length; i += 2) entries.push([flat[i]!, Number(flat[i + 1])]);
    return toPresence(entries);
  }
  async hit(key: string) {
    const full = `ttt:hits:${key}:${Math.floor(Date.now() / 60_000)}`;
    const results = await this.redis.multi().incr(full).expire(full, 120).exec();
    return Number(results?.[0]?.[1] ?? 0);
  }
  async publish(code: string) {
    await this.redis.publish(roomKey(code), '1');
  }
  async subscribe(code: string, onChange: () => void) {
    this.listeners.set(roomKey(code), onChange);
    await this.subscriber.subscribe(roomKey(code));
  }
  async unsubscribe(code: string) {
    this.listeners.delete(roomKey(code));
    await this.subscriber.unsubscribe(roomKey(code));
  }
}

/** Null means: deployed without a database, so rooms could not be shared between servers. */
export function createStore(env: NodeJS.ProcessEnv = process.env): Store | null {
  const url = env.REDIS_URL || env.KV_URL;
  if (url) return new RedisStore(url);
  return env.VERCEL ? null : new MemoryStore();
}
