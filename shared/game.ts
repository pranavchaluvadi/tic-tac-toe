/** The rules of tic-tac-toe. No network, no storage. Used by server and browser. */

/** Seat 0 always plays X, seat 1 always plays O. */
export type Seat = 0 | 1;
export type Cell = Seat | null;
export type Result = { winner: Seat; line: number[] } | { winner: null; line: null };

export const LINES = [
  [0, 1, 2], [3, 4, 5], [6, 7, 8],
  [0, 3, 6], [1, 4, 7], [2, 5, 8],
  [0, 4, 8], [2, 4, 6],
] as const;

export const emptyBoard = (): Cell[] => Array<Cell>(9).fill(null);
export const other = (seat: Seat): Seat => (seat === 0 ? 1 : 0);

export function getResult(board: Cell[]): Result | null {
  for (const line of LINES) {
    const [a, b, c] = line;
    const mark = board[a];
    if (mark != null && mark === board[b] && mark === board[c]) {
      return { winner: mark, line: [...line] };
    }
  }
  return board.every((cell) => cell !== null) ? { winner: null, line: null } : null;
}
