/** What can happen in a room. Each function returns the new room, or null if not allowed. */
import { emptyBoard, getResult, other, type Cell, type Result, type Seat } from '../shared/game.js';
import type { RoomView } from '../shared/protocol.js';

export type Player = { id: string; name: string };
export type Room = {
  code: string;
  round: number;
  board: Cell[];
  turn: Seat;
  starter: Seat;
  result: Result | null;
  players: [Player | null, Player | null];
  scores: [number, number];
  draws: number;
};

export const newRoom = (code: string, host: Player): Room => ({
  code,
  round: 1,
  board: emptyBoard(),
  turn: 0,
  starter: 0,
  result: null,
  players: [host, null],
  scores: [0, 0],
  draws: 0,
});

export function seatOf(room: Room, playerId: string): Seat | null {
  if (room.players[0]?.id === playerId) return 0;
  if (room.players[1]?.id === playerId) return 1;
  return null;
}

function withPlayer(room: Room, seat: Seat, player: Player): Room {
  const players: Room['players'] = [...room.players];
  players[seat] = player;
  return { ...room, players };
}

/** Take the free seat, or update the name of someone coming back. Null: nothing to change. */
export function join(room: Room, player: Player): Room | null {
  const seat = seatOf(room, player.id);
  if (seat !== null) {
    return room.players[seat]?.name === player.name ? null : withPlayer(room, seat, player);
  }
  return room.players[1] === null ? withPlayer(room, 1, player) : null;
}

export function move(room: Room, playerId: string, round: number, cell: number): Room | null {
  const seat = seatOf(room, playerId);
  if (seat === null || seat !== room.turn || round !== room.round) return null;
  if (room.result || !room.players[0] || !room.players[1]) return null;
  if (room.board[cell] !== null) return null;

  const board = [...room.board];
  board[cell] = seat;
  const result = getResult(board);
  const scores: Room['scores'] = [...room.scores];
  if (result && result.winner !== null) scores[result.winner] += 1;
  return {
    ...room,
    board,
    result,
    scores,
    draws: room.draws + (result && result.winner === null ? 1 : 0),
    turn: other(seat),
  };
}

/** `round` is the finished round, so two players pressing the button together start one game. */
export function rematch(room: Room, playerId: string, round: number): Room | null {
  if (seatOf(room, playerId) === null || !room.result || round !== room.round) return null;
  const starter = other(room.starter);
  return { ...room, round: room.round + 1, board: emptyBoard(), result: null, starter, turn: starter };
}

/** A spectator replaces the first player who is not online. */
export function sit(room: Room, player: Player, online: Set<string>): Room | null {
  if (seatOf(room, player.id) !== null) return null;
  for (const seat of [0, 1] as const) {
    const current = room.players[seat];
    if (current && online.has(current.id)) continue;
    const next = withPlayer(room, seat, player);
    // The same name is most likely the same person in another browser, so they keep their score.
    return current?.name === player.name ? next : { ...next, scores: [0, 0], draws: 0 };
  }
  return null;
}

/** The public version of a room. Player ids are secret: they are what proves who you are. */
export function viewRoom(room: Room, online: Set<string>): RoomView {
  const view = (p: Player | null) => (p ? { name: p.name, online: online.has(p.id) } : null);
  return {
    code: room.code,
    round: room.round,
    board: room.board,
    turn: room.turn,
    result: room.result,
    players: [view(room.players[0]), view(room.players[1])],
    scores: room.scores,
    draws: room.draws,
    watching: [...online].filter((id) => seatOf(room, id) === null).length,
  };
}
