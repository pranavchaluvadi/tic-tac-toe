/** Connects sockets to rooms: reads messages, applies them, and sends everyone the new state. */
import { randomInt, randomUUID } from 'node:crypto';
import type { WebSocket } from 'ws';
import {
  CODE_ALPHABET, CODE_LENGTH, parseClientMessage,
  type ClientMessage, type ErrorCode, type ServerMessage,
} from '../shared/protocol.js';
import { join, move, rematch, seatOf, sit, viewRoom, type Player } from './room.js';
import type { Store } from './store.js';

/** How often we check that connections are alive and refresh who is online. */
const TICK_MS = 15_000;
/** Longer than two ticks, so one lost beat does not show someone as offline. */
const ONLINE_MS = 40_000;
/** After a socket closes, wait this long before showing it: most closes are quick reconnects. */
const LEAVE_GRACE_MS = 5_000;
/** Per address. The interface tests raise it, because every player comes from one computer. */
const HELLOS_PER_MINUTE = Number(process.env.HELLOS_PER_MINUTE ?? 60);
const MESSAGES_PER_10_SECONDS = 40;

type Client = { socket: WebSocket; connection: string; player: Player; alive: boolean };
type LocalRoom = {
  clients: Set<Client>;
  ready: Promise<void>;
  tick: NodeJS.Timeout;
  recheck?: NodeJS.Timeout;
  sending: boolean;
  sendAgain: boolean;
};

const newCode = () =>
  Array.from({ length: CODE_LENGTH }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join('');

const send = (socket: WebSocket, message: ServerMessage) => {
  if (socket.readyState === socket.OPEN) socket.send(JSON.stringify(message));
};

export class Hub {
  private rooms = new Map<string, LocalRoom>();

  constructor(private store: Store) {}

  connect(socket: WebSocket, ip: string) {
    let session: { code: string; client: Client } | null = null;
    let greeted = false;
    let closed = false;
    let recent = 0;
    const resetRecent = setInterval(() => (recent = 0), 10_000);
    const helloTimeout = setTimeout(() => !greeted && socket.close(4000, 'No hello'), 10_000);
    // Handle one message at a time, in the order they arrived.
    let queue = Promise.resolve();

    const fail = (code: ErrorCode, close = false) => {
      send(socket, { type: 'error', code });
      if (close) socket.close(4000, code);
    };

    const handle = async (message: ClientMessage) => {
      if (closed) return;
      if (message.type === 'hello') {
        if (greeted) return fail('bad_message');
        greeted = true;
        if ((await this.store.hit(ip)) > HELLOS_PER_MINUTE) return fail('too_many_requests', true);
        const player = { id: message.playerId, name: message.name };
        const code = await this.enter(player, message.code);
        if (!code) return fail('room_not_found', true);
        const client = { socket, player, connection: `${player.id}:${randomUUID()}`, alive: true };
        if (closed) return;
        session = { code, client };
        await this.add(code, client);
        return;
      }
      if (!session) return fail('bad_message', true);
      await this.act(session.code, session.client, message);
    };

    socket.on('message', (data) => {
      const message = parseClientMessage(data.toString());
      if (message?.type === 'ping') return send(socket, { type: 'pong' });
      if (++recent > MESSAGES_PER_10_SECONDS) return fail('too_many_requests', true);
      if (!message) return fail('bad_message');
      queue = queue.then(() => handle(message)).catch((error: unknown) => {
        console.error('Message failed:', error);
        fail('server_error', true);
      });
    });
    socket.on('pong', () => {
      if (session) session.client.alive = true;
    });
    socket.on('error', () => socket.terminate());
    socket.on('close', () => {
      closed = true;
      clearInterval(resetRecent);
      clearTimeout(helloTimeout);
      queue = queue
        .then(() => (session ? this.remove(session.code, session.client) : undefined))
        .catch((error: unknown) => console.error('Leaving failed:', error));
    });
  }

  /** Create or join. Returns the room code, or null if there is no such room. */
  private async enter(player: Player, code: string | null): Promise<string | null> {
    if (code === null) {
      for (let attempt = 0; attempt < 5; attempt++) {
        const fresh = newCode();
        if (await this.store.create(fresh, player)) return fresh;
      }
      throw new Error('Could not find a free room code');
    }
    if (await this.store.update(code, (room) => join(room, player))) return code;
    return (await this.store.load(code)) ? code : null;
  }

  private async act(code: string, client: Client, message: ClientMessage) {
    const { player } = client;
    let changed = null;
    if (message.type === 'move') {
      changed = await this.store.update(code, (r) => move(r, player.id, message.round, message.cell));
    } else if (message.type === 'rematch') {
      changed = await this.store.update(code, (r) => rematch(r, player.id, message.round));
    } else if (message.type === 'sit') {
      const { online } = await this.store.presence(code);
      changed = await this.store.update(code, (r) => sit(r, player, online));
    }
    if (changed) await this.store.publish(code);
    // Not allowed: send the real state, so a browser that guessed wrong corrects itself.
    else await this.broadcast(code);
  }

  private async add(code: string, client: Client) {
    let room = this.rooms.get(code);
    if (!room) {
      room = {
        clients: new Set(),
        ready: this.store.subscribe(code, () => this.refresh(code)),
        tick: setInterval(() => void this.tick(code).catch(logTick), TICK_MS),
        sending: false,
        sendAgain: false,
      };
      this.rooms.set(code, room);
    }
    room.clients.add(client);
    await room.ready;
    await this.store.touch(code, [client.connection], Date.now() + ONLINE_MS);
    await this.store.publish(code);
    await this.broadcast(code);
  }

  private async remove(code: string, client: Client) {
    const room = this.rooms.get(code);
    if (!room?.clients.delete(client)) return;
    if (room.clients.size === 0) {
      clearInterval(room.tick);
      clearTimeout(room.recheck);
      this.rooms.delete(code);
      await this.store.unsubscribe(code);
      // Someone may have joined while we were unsubscribing.
      if (this.rooms.has(code)) await this.store.subscribe(code, () => this.refresh(code));
    }
    await this.store.touch(code, [client.connection], Date.now() + LEAVE_GRACE_MS);
    await this.store.publish(code);
  }

  private async tick(code: string) {
    const room = this.rooms.get(code);
    if (!room) return;
    for (const client of room.clients) {
      if (!client.alive) {
        client.socket.terminate();
        continue;
      }
      client.alive = false;
      client.socket.ping();
    }
    const live = [...room.clients].filter((c) => c.socket.readyState === c.socket.OPEN);
    await this.store.touch(code, live.map((c) => c.connection), Date.now() + ONLINE_MS);
    await this.broadcast(code);
  }

  private refresh(code: string) {
    this.broadcast(code).catch((error: unknown) => console.error('Broadcast failed:', error));
  }

  /** Send the latest state to this server's sockets. Overlapping calls are merged into one more. */
  private async broadcast(code: string) {
    const room = this.rooms.get(code);
    if (!room) return;
    if (room.sending) {
      room.sendAgain = true;
      return;
    }
    room.sending = true;
    try {
      do {
        room.sendAgain = false;
        const [state, presence] = await Promise.all([this.store.load(code), this.store.presence(code)]);
        if (!state) {
          for (const { socket } of room.clients) {
            send(socket, { type: 'error', code: 'room_not_found' });
            socket.close(4000, 'Room expired');
          }
          return;
        }
        const view = viewRoom(state, presence.online);
        for (const { socket, player } of room.clients) {
          send(socket, { type: 'state', room: view, you: seatOf(state, player.id) });
        }
        // Look again as soon as someone's time runs out, to show that they left.
        clearTimeout(room.recheck);
        if (presence.nextExpiry && this.rooms.get(code) === room) {
          const wait = Math.max(presence.nextExpiry - Date.now() + 50, 50);
          if (wait < TICK_MS) room.recheck = setTimeout(() => this.refresh(code), wait);
        }
      } while (room.sendAgain);
    } finally {
      room.sending = false;
    }
  }
}

const logTick = (error: unknown) => console.error('Tick failed:', error);
