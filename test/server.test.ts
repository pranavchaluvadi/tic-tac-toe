import type { AddressInfo } from 'node:net';
import type http from 'node:http';
import { afterEach, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { createGameServer } from '../server/app.js';
import { createStore, MemoryStore, RedisStore } from '../server/store.js';
import type { ClientMessage, ServerMessage } from '../shared/protocol.js';

type State = Extract<ServerMessage, { type: 'state' }>;
const id = (letter: string) => letter.repeat(36);
const cleanups: (() => void)[] = [];
afterEach(() => cleanups.splice(0).forEach((run) => run()));

async function start(server: http.Server) {
  await new Promise<void>((done) => server.listen(0, done));
  cleanups.push(() => server.close());
  return (server.address() as AddressInfo).port;
}

class TestClient {
  messages: ServerMessage[] = [];
  closed = false;
  socket: WebSocket;
  constructor(port: number, origin = `http://localhost:${port}`) {
    this.socket = new WebSocket(`ws://localhost:${port}/api/ws`, { origin });
    this.socket.on('message', (d) => this.messages.push(JSON.parse(d.toString()) as ServerMessage));
    this.socket.on('close', () => (this.closed = true));
    cleanups.push(() => this.socket.terminate());
  }
  async hello(letter: string, code: string | null = null) {
    await until(() => this.socket.readyState === WebSocket.OPEN);
    this.send({ type: 'hello', playerId: id(letter), name: letter, code });
    return this;
  }
  send(message: ClientMessage) {
    this.socket.send(JSON.stringify(message));
  }
  get state() {
    return this.messages.findLast((m): m is State => m.type === 'state');
  }
  get error() {
    return this.messages.find((m) => m.type === 'error')?.code;
  }
}

async function until(check: () => unknown, ms = 3000) {
  const end = Date.now() + ms;
  while (!check()) {
    if (Date.now() > end) throw new Error(`Timed out: ${check}`);
    await new Promise((r) => setTimeout(r, 10));
  }
}

const redisUrl = process.env.TEST_REDIS_URL;
const setups: [string, () => Promise<[number, number]>][] = [
  ['one server, in memory', async () => {
    const port = await start(createGameServer(new MemoryStore()));
    return [port, port];
  }],
];
if (redisUrl) {
  setups.push(['two servers sharing Redis', async () => [
    await start(createGameServer(new RedisStore(redisUrl))),
    await start(createGameServer(new RedisStore(redisUrl))),
  ]]);
}

describe.each(setups)('%s', (_name, setup) => {
  async function twoPlayers() {
    const [p1, p2] = await setup();
    const a = await new TestClient(p1).hello('a');
    await until(() => a.state);
    const code = a.state!.room.code;
    const b = await new TestClient(p2).hello('b', code.toLowerCase());
    await until(() => a.state!.room.players[1]?.online && b.state);
    return { a, b, code, p1, p2 };
  }

  it('plays a game and a rematch', async () => {
    const { a, b } = await twoPlayers();
    expect([a.state!.you, b.state!.you]).toEqual([0, 1]);
    const order = [[a, 0], [b, 3], [a, 1], [b, 4], [a, 2]] as const;
    for (const [client, cell] of order) {
      client.send({ type: 'move', round: 1, cell });
      await until(() => [a, b].every((c) => c.state!.room.board[cell] !== null));
    }
    expect(b.state!.room.result).toEqual({ winner: 0, line: [0, 1, 2] });
    a.send({ type: 'rematch', round: 1 });
    b.send({ type: 'rematch', round: 1 });
    await until(() => a.state!.room.round === 2 && b.state!.room.round === 2);
    expect(a.state!.room).toMatchObject({ turn: 1, scores: [1, 0] });
  });

  it('accepts only one of several moves sent at once', async () => {
    const { a, b } = await twoPlayers();
    for (const cell of [0, 1, 2]) a.send({ type: 'move', round: 1, cell });
    b.send({ type: 'move', round: 1, cell: 0 });
    await until(() => b.state!.room.board[0] !== null);
    await new Promise((r) => setTimeout(r, 200));
    const marks = b.state!.room.board.filter((c) => c !== null);
    expect(marks.filter((c) => c === 0)).toHaveLength(1);
  });

  it('gives a returning player their seat back', async () => {
    const { a, b, code, p1 } = await twoPlayers();
    b.socket.terminate();
    a.send({ type: 'move', round: 1, cell: 4 });
    const back = await new TestClient(p1).hello('b', code);
    await until(() => back.state?.room.board[4] === 0);
    expect(back.state!.you).toBe(1);
  });

  it('shows when a player leaves, and lets a spectator take over', async () => {
    const { a, b, code, p2 } = await twoPlayers();
    const c = await new TestClient(p2).hello('c', code);
    await until(() => c.state && a.state!.room.watching === 1);
    expect(c.state!.you).toBeNull();
    c.send({ type: 'sit' });
    b.socket.close();
    await until(() => a.state!.room.players[1]?.online === false, 9000);
    expect(c.state!.you).toBeNull();
    c.send({ type: 'sit' });
    await until(() => c.state!.you === 1 && a.state!.room.players[1]?.name === 'c');
  }, 15000);

  it('reports an unknown room', async () => {
    const [port] = await setup();
    const a = await new TestClient(port).hello('a', 'ZZZZZZ');
    await until(() => a.closed);
    expect(a.error).toBe('room_not_found');
  });
});

describe('protection', () => {
  it('refuses other websites', async () => {
    const port = await start(createGameServer(new MemoryStore()));
    const a = new TestClient(port, 'https://evil.example');
    await until(() => a.closed);
    expect(a.messages).toEqual([]);
  });
  it('disconnects a client that floods', async () => {
    const port = await start(createGameServer(new MemoryStore()));
    const a = await new TestClient(port).hello('a');
    for (let i = 0; i < 60; i++) a.send({ type: 'sit' });
    await until(() => a.closed);
    expect(a.error).toBe('too_many_requests');
  });
  it('limits how fast one address can open rooms', async () => {
    const port = await start(createGameServer(new MemoryStore()));
    const clients = Array.from({ length: 65 }, () => new TestClient(port));
    await Promise.all(clients.map((c) => c.hello('a')));
    await until(() => clients.every((c) => c.state || c.closed));
    // At least five refused, unless the minute rolled over in the middle.
    expect(clients.some((c) => c.error === 'too_many_requests')).toBe(true);
  });
  it('says so when deployed without a database', async () => {
    const port = await start(createGameServer(createStore({ VERCEL: '1' })));
    const a = new TestClient(port);
    await until(() => a.closed);
    expect(a.error).toBe('not_configured');
  });
});
