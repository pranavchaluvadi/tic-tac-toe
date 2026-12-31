/** Messages between browser and server, and validation of everything a browser sends. */
import type { Cell, Result, Seat } from './game.js';

export const NAME_MAX = 16;
/** No 0/O, 1/I/L, so codes can be read out loud. */
export const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const CODE_LENGTH = 6;

export type ClientMessage =
  /** First message on every connection. No code means "create a room". */
  | { type: 'hello'; playerId: string; name: string; code: string | null }
  | { type: 'move'; round: number; cell: number }
  | { type: 'rematch'; round: number }
  /** A spectator takes the seat of a player who has gone. */
  | { type: 'sit' }
  | { type: 'ping' };

export type RoomView = {
  code: string;
  round: number;
  board: Cell[];
  turn: Seat;
  result: Result | null;
  players: [PlayerView | null, PlayerView | null];
  scores: [number, number];
  draws: number;
  watching: number;
};
export type PlayerView = { name: string; online: boolean };

export type ErrorCode = 'room_not_found' | 'too_many_requests' | 'bad_message' | 'not_configured' | 'server_error';

export type ServerMessage =
  | { type: 'state'; room: RoomView; you: Seat | null }
  | { type: 'error'; code: ErrorCode }
  | { type: 'pong' };

export function cleanName(value: string): string {
  // Drop control and invisible characters, except the joiners that emoji and Indian scripts need.
  const text = value.replace(/(?![\u200c\u200d])[\p{Cc}\p{Cf}]/gu, '').replace(/\s+/g, ' ').trim();
  const name = [...text].slice(0, NAME_MAX).join('').trim();
  return /[^\s\u200c\u200d]/.test(name) ? name : '';
}

export function cleanCode(value: string): string | null {
  const code = value.trim().toUpperCase();
  const valid = code.length === CODE_LENGTH && [...code].every((c) => CODE_ALPHABET.includes(c));
  return valid ? code : null;
}

const isInt = (v: unknown, min: number, max: number): v is number =>
  typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max;

export function parseClientMessage(raw: string): ClientMessage | null {
  let m: Record<string, unknown>;
  try {
    const value: unknown = JSON.parse(raw);
    if (typeof value !== 'object' || value === null) return null;
    m = value as Record<string, unknown>;
  } catch {
    return null;
  }
  switch (m.type) {
    case 'ping':
    case 'sit':
      return { type: m.type };
    case 'move':
      if (!isInt(m.round, 1, 1e9) || !isInt(m.cell, 0, 8)) return null;
      return { type: 'move', round: m.round, cell: m.cell };
    case 'rematch':
      return isInt(m.round, 1, 1e9) ? { type: 'rematch', round: m.round } : null;
    case 'hello': {
      if (typeof m.playerId !== 'string' || !/^[\w-]{20,64}$/.test(m.playerId)) return null;
      if (typeof m.name !== 'string') return null;
      const name = cleanName(m.name);
      if (!name) return null;
      if (m.code === null) return { type: 'hello', playerId: m.playerId, name, code: null };
      if (typeof m.code !== 'string') return null;
      // A badly formed code passes through and is reported as "room not found".
      return { type: 'hello', playerId: m.playerId, name, code: cleanCode(m.code) ?? 'INVALID' };
    }
    default:
      return null;
  }
}
