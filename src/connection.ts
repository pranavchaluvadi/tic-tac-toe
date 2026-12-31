/** Keeps one live connection to a room, and quietly reconnects whenever it drops. */
import type { ClientMessage, ErrorCode, RoomView, ServerMessage } from '../shared/protocol.js';
import type { Seat } from '../shared/game.js';

export type GameState = { room: RoomView; you: Seat | null };
export type Status = 'connecting' | 'live' | 'reconnecting' | 'paused' | ErrorCode;

type Options = {
  playerId: string;
  name: string;
  code: string | null;
  onState: (state: GameState) => void;
  onStatus: (status: Status) => void;
};

/** Errors that trying again will not fix. */
const FINAL: ErrorCode[] = ['room_not_found', 'too_many_requests', 'not_configured'];
const PING_MS = 20_000;
const SILENCE_MS = 28_000;
/** Vercel ends connections every few minutes. Do not mention gaps shorter than this. */
const QUIET_MS = 1500;
/** Before the first connection, allow a little longer before saying something is wrong. */
const FIRST_TRY_MS = 4000;
/** An open connection uses server time, so stop after this long without anything happening. */
const IDLE_MS = 15 * 60_000;

export class Connection {
  private socket: WebSocket | null = null;
  private code: string | null;
  private attempts = 0;
  private stopped = false;
  private hadState = false;
  /** A move made during a short gap. Sent once we are back; the server refuses it if it is out of date. */
  private queued: ClientMessage | null = null;
  private lastHeard = 0;
  private lastActive = Date.now();
  private lastBoard = '';
  private retry?: ReturnType<typeof setTimeout>;
  private notice?: ReturnType<typeof setTimeout>;
  private timer: ReturnType<typeof setInterval>;

  constructor(private options: Options) {
    this.code = options.code;
    this.timer = setInterval(this.check, 2000);
    document.addEventListener('visibilitychange', this.wake);
    window.addEventListener('online', this.wake);
    window.addEventListener('pointerdown', this.active);
    window.addEventListener('keydown', this.active);
    // Wait a moment, so a connection that is closed straight away never opens.
    this.retry = setTimeout(this.open, 0);
    options.onStatus('connecting');
  }

  send(message: ClientMessage): boolean {
    if (this.stopped) return false;
    if (this.socket?.readyState !== WebSocket.OPEN) {
      if (message.type !== 'ping') this.queued = message;
      return true;
    }
    this.socket.send(JSON.stringify(message));
    return true;
  }

  resume = () => {
    this.lastActive = Date.now();
    this.stopped = false;
    this.attempts = 0;
    this.options.onStatus('connecting');
    this.open();
  };

  close() {
    this.stop();
    clearInterval(this.timer);
    document.removeEventListener('visibilitychange', this.wake);
    window.removeEventListener('online', this.wake);
    window.removeEventListener('pointerdown', this.active);
    window.removeEventListener('keydown', this.active);
  }

  private open = () => {
    this.drop();
    const url = new URL('/api/ws', location.href);
    url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
    const socket = new WebSocket(url);
    this.socket = socket;
    this.lastHeard = Date.now();
    socket.onopen = () => {
      const { playerId, name } = this.options;
      this.send({ type: 'hello', playerId, name, code: this.code });
    };
    socket.onmessage = (event) => this.receive(JSON.parse(event.data as string) as ServerMessage);
    socket.onclose = () => this.lost();
  };

  private receive(message: ServerMessage) {
    this.lastHeard = Date.now();
    if (message.type === 'state') {
      this.code = message.room.code;
      this.attempts = 0;
      this.hadState = true;
      clearTimeout(this.notice);
      this.notice = undefined;
      const board = JSON.stringify([message.room.round, message.room.board, message.room.players]);
      if (board !== this.lastBoard) this.lastActive = Date.now();
      this.lastBoard = board;
      this.options.onStatus('live');
      this.options.onState({ room: message.room, you: message.you });
      if (this.queued) {
        const queued = this.queued;
        this.queued = null;
        this.send(queued);
      }
    } else if (message.type === 'error' && FINAL.includes(message.code)) {
      this.stop();
      this.options.onStatus(message.code);
    }
  }

  private lost() {
    this.drop();
    if (this.stopped) return;
    this.notice ??= setTimeout(() => {
      this.queued = null;
      this.options.onStatus('reconnecting');
    }, this.hadState ? QUIET_MS : FIRST_TRY_MS);
    const wait = Math.min(300 * 2 ** this.attempts++, 8000) * (0.75 + Math.random() / 2);
    this.retry = setTimeout(this.open, wait);
  }

  /** Forget the current socket without waiting for the network to agree. */
  private drop() {
    clearTimeout(this.retry);
    const socket = this.socket;
    this.socket = null;
    if (!socket) return;
    socket.onopen = socket.onmessage = socket.onclose = null;
    socket.close();
  }

  private stop() {
    this.stopped = true;
    this.queued = null;
    clearTimeout(this.notice);
    this.notice = undefined;
    this.drop();
  }

  private lastPing = 0;
  private check = () => {
    if (this.stopped) return;
    const now = Date.now();
    if (now - this.lastActive > IDLE_MS) {
      this.stop();
      this.options.onStatus('paused');
      return;
    }
    if (!this.socket || document.hidden) return;
    if (now - this.lastHeard > SILENCE_MS) return this.lost();
    if (now - this.lastHeard > PING_MS && now - this.lastPing > PING_MS / 2) {
      this.lastPing = now;
      this.send({ type: 'ping' });
    }
  };

  /** The page is visible or online again: phones often kill sockets in the background. */
  private wake = () => {
    if (this.stopped || document.hidden) return;
    this.attempts = 0;
    if (this.socket?.readyState === WebSocket.OPEN) {
      // Ask for proof of life; without an answer, check() reconnects in about five seconds.
      this.lastHeard = Math.min(this.lastHeard, Date.now());
      this.lastHeard = Math.max(this.lastHeard, Date.now() - SILENCE_MS + 5000);
      this.lastPing = Date.now();
      this.send({ type: 'ping' });
    } else {
      this.open();
    }
  };

  private active = () => {
    this.lastActive = Date.now();
  };
}
