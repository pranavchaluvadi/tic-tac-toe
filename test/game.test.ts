import { describe, expect, it } from 'vitest';
import { emptyBoard, getResult, LINES, type Cell } from '../shared/game.js';
import { cleanCode, cleanName, parseClientMessage } from '../shared/protocol.js';
import { join, move, newRoom, rematch, sit, viewRoom, type Room } from '../server/room.js';

const A = { id: 'player-a', name: 'Asha' };
const B = { id: 'player-b', name: 'Ben' };
const C = { id: 'player-c', name: 'Chen' };
const fullRoom = () => join(newRoom('ABC234', A), B)!;
/** Play cells in turn, starting with whoever's turn it is. */
const play = (room: Room, cells: number[]) =>
  cells.reduce((r, cell) => {
    const next = move(r, r.players[r.turn]!.id, r.round, cell);
    if (!next) throw new Error(`Move ${cell} refused`);
    return next;
  }, room);

describe('rules', () => {
  for (const seat of [0, 1] as const) {
    it.each(LINES)(`seat ${seat} wins on %i %i %i`, (...line) => {
      const board = emptyBoard();
      for (const cell of line) board[cell] = seat;
      expect(getResult(board)).toEqual({ winner: seat, line });
    });
  }
  it('has no result while squares are left', () => {
    expect(getResult(emptyBoard())).toBeNull();
  });
  it('is a draw when full without a line', () => {
    const board: Cell[] = [0, 1, 0, 0, 1, 1, 1, 0, 0];
    expect(getResult(board)).toEqual({ winner: null, line: null });
  });
  it('counts a line made with the ninth mark as a win', () => {
    expect(getResult([0, 1, 0, 1, 0, 1, 1, 0, 0])).toEqual({ winner: 0, line: [0, 4, 8] });
  });
});

describe('room', () => {
  it('refuses a move before the opponent arrives', () => {
    expect(move(newRoom('ABC234', A), A.id, 1, 0)).toBeNull();
  });
  it('refuses moves out of turn, on a taken square, from a spectator, or from an old round', () => {
    const room = fullRoom();
    expect(move(room, B.id, 1, 0)).toBeNull();
    expect(move(room, C.id, 1, 0)).toBeNull();
    expect(move(room, A.id, 2, 0)).toBeNull();
    expect(move(play(room, [0]), B.id, 1, 0)).toBeNull();
  });
  it('scores a win, stops play, and swaps who starts', () => {
    const won = play(fullRoom(), [0, 3, 1, 4, 2]);
    expect(won.result).toEqual({ winner: 0, line: [0, 1, 2] });
    expect(won.scores).toEqual([1, 0]);
    expect(move(won, B.id, 1, 5)).toBeNull();
    const next = rematch(won, B.id, 1)!;
    expect(next).toMatchObject({ round: 2, turn: 1, result: null, scores: [1, 0] });
    expect(rematch(next, A.id, 1)).toBeNull();
  });
  it('counts draws', () => {
    expect(play(fullRoom(), [0, 1, 2, 4, 3, 5, 7, 6, 8])).toMatchObject({ draws: 1, scores: [0, 0] });
  });
  it('refuses a rematch mid-game or from a spectator', () => {
    expect(rematch(fullRoom(), A.id, 1)).toBeNull();
    expect(rematch(play(fullRoom(), [0, 3, 1, 4, 2]), C.id, 1)).toBeNull();
  });
  it('gives a spectator only the seat of someone who left', () => {
    expect(join(fullRoom(), C)).toBeNull();
    expect(sit(fullRoom(), C, new Set([A.id, B.id, C.id]))).toBeNull();
    expect(sit(fullRoom(), C, new Set([A.id, C.id]))!.players).toEqual([A, C]);
  });
  it('never sends player ids', () => {
    expect(JSON.stringify(viewRoom(fullRoom(), new Set([A.id, C.id])))).not.toContain('player-');
  });
});

describe('messages', () => {
  const id = 'x'.repeat(36);
  it('cleans names and codes', () => {
    expect(cleanName('  a\u202e \n b  ')).toBe('a b');
    expect([...cleanName('😀'.repeat(30))]).toHaveLength(16);
    expect(cleanName('👨‍👩‍👧')).toBe('👨‍👩‍👧');
    expect(cleanName('\u200d \u200c')).toBe('');
    expect(cleanCode(' abc234 ')).toBe('ABC234');
    expect(cleanCode('ABC10O')).toBeNull();
  });
  it('rejects anything malformed', () => {
    for (const bad of [
      '', 'null', '[]', '{}', '{"type":"move","round":1,"cell":9}', '{"type":"move","round":1,"cell":"1"}',
      '{"type":"move","round":1,"cell":0.5}', '{"type":"hello","playerId":"short","name":"A","code":null}',
      JSON.stringify({ type: 'hello', playerId: id, name: '  ', code: null }),
      JSON.stringify({ type: 'hello', playerId: id + ':x', name: 'A', code: null }),
    ]) expect(parseClientMessage(bad), bad).toBeNull();
  });
});
