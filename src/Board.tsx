import type { Cell, Seat } from '../shared/game.js';

export function Mark({ seat }: { seat: Seat }) {
  return (
    <svg className={`mark ${seat === 0 ? 'x' : 'o'}`} viewBox="0 0 100 100" aria-hidden="true">
      {seat === 0 ? (
        <>
          <path pathLength={1} d="M22 22 78 78" />
          <path pathLength={1} d="M78 22 22 78" />
        </>
      ) : (
        <circle pathLength={1} cx="50" cy="50" r="28" />
      )}
    </svg>
  );
}

type Props = { board: Cell[]; line: number[] | null; canPlay: boolean; you: Seat | null; onPlay: (cell: number) => void };

export function Board({ board, line, canPlay, you, onPlay }: Props) {
  return (
    <div className="board" role="group" aria-label="Board">
      {board.map((cell, i) => {
        const open = canPlay && cell === null;
        const content = cell === null ? 'empty' : cell === 0 ? 'X' : 'O';
        return (
          <button
            key={i}
            type="button"
            className={`tile ${line?.includes(i) ? 'won' : ''}`}
            data-mark={cell === null ? undefined : cell === 0 ? 'x' : 'o'}
            aria-label={`Row ${Math.floor(i / 3) + 1}, column ${(i % 3) + 1}, ${content}`}
            aria-disabled={!open}
            onClick={() => open && onPlay(i)}
          >
            {cell !== null ? <Mark seat={cell} /> : open && you !== null && <span className="ghost"><Mark seat={you} /></span>}
          </button>
        );
      })}
    </div>
  );
}
