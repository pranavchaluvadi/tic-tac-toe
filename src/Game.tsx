import { useEffect, useRef, useState } from 'react';
import { emptyBoard, type Seat } from '../shared/game.js';
import type { RoomView } from '../shared/protocol.js';
import { Board, Mark } from './Board.js';
import { Connection, type GameState, type Status } from './connection.js';
import { getPlayerId } from './player.js';

const PROBLEMS: Partial<Record<Status, { title: string; text: string }>> = {
  room_not_found: {
    title: 'This room doesn’t exist',
    text: 'Rooms close 24 hours after the last move. Check the link, or start a new game.',
  },
  too_many_requests: {
    title: 'Too many tries',
    text: 'Wait a minute, then reload the page.',
  },
  not_configured: {
    title: 'The database isn’t connected yet',
    text: 'In Vercel, open this project’s Storage tab, connect Upstash for Redis, then redeploy.',
  },
};

type Props = { code: string | null; name: string; onLeave: () => void };

export function Game({ code, name, onLeave }: Props) {
  const [state, setState] = useState<GameState | null>(null);
  const [status, setStatus] = useState<Status>('connecting');
  /** A move shown straight away, before the server confirms it. */
  const [pending, setPending] = useState<{ round: number; cell: number } | null>(null);
  const connection = useRef<Connection | null>(null);

  useEffect(() => {
    const current = new Connection({
      playerId: getPlayerId(),
      name,
      code,
      onStatus: setStatus,
      onState: (next) => {
        const address = `/room/${next.room.code}`;
        if (location.pathname === '/') history.pushState(null, '', address);
        else if (location.pathname !== address) history.replaceState(null, '', address);
        setState(next);
      },
    });
    connection.current = current;
    return () => current.close();
  }, [code, name]);

  useEffect(() => {
    if (!pending) return;
    const timer = setTimeout(() => setPending(null), 4000);
    return () => clearTimeout(timer);
  }, [pending]);

  const room = state?.room;
  const you = state?.you ?? null;
  const full = Boolean(room?.players[0] && room.players[1]);
  const yourTurn = Boolean(room && full && !room.result && you === room.turn);
  // Only a guess until the server's board has the mark. After that, a fast reply makes it your turn again.
  const guess =
    pending && yourTurn && pending.round === room?.round && room.board[pending.cell] === null ? pending.cell : null;

  useEffect(() => {
    document.title = yourTurn ? 'Your turn! Tic tac toe' : 'Tic tac toe with a friend';
    if (yourTurn && document.hidden === false) navigator.vibrate?.(30);
    return () => {
      document.title = 'Tic tac toe with a friend';
    };
  }, [yourTurn]);

  const problem = PROBLEMS[status];
  if (problem) {
    return (
      <main className="page message" data-field="none">
        <h1>{problem.title}</h1>
        <p>{problem.text}</p>
        <button className="primary" onClick={onLeave}>Go to the start page</button>
      </main>
    );
  }
  if (!room) {
    return (
      <main className="page message" data-field="none">
        <p role="status">
          {status === 'reconnecting'
            ? 'Can’t reach the game server. Check your internet connection. Still trying…'
            : 'Connecting…'}
        </p>
        {status === 'reconnecting' && <button onClick={onLeave}>Go to the start page</button>}
      </main>
    );
  }

  const board = [...room.board];
  if (guess !== null && you !== null) board[guess] = you;
  const shownTurn: Seat = guess !== null ? (you === 0 ? 1 : 0) : room.turn;
  const field = !full ? 'none' : room.result ? markName(room.result.winner) : markName(shownTurn);
  const live = status === 'live';
  const title = headline(room, you, shownTurn);
  /** Other people watching, not counting yourself. */
  const watching = you === null ? room.watching - 1 : room.watching;

  const play = (cell: number) => {
    if (connection.current?.send({ type: 'move', round: room.round, cell })) {
      setPending({ round: room.round, cell });
    }
  };

  return (
    <main className="page game" data-field={field}>
      <header>
        <span>Room {room.code}</span>
        <button className="quiet" onClick={onLeave}>Leave</button>
      </header>

      <div className="players">
        <PlayerCard room={room} seat={0} you={you} active={full && !room.result && shownTurn === 0} />
        <PlayerCard room={room} seat={1} you={you} active={full && !room.result && shownTurn === 1} />
      </div>

      <div role="status">
        <h1 className={title.length > 14 ? 'headline long' : 'headline'}>{title}</h1>
      </div>

      <Board
        board={full ? board : emptyBoard()}
        line={room.result?.line ?? null}
        canPlay={live && yourTurn && guess === null}
        you={you}
        onPlay={play}
      />

      <footer>
        {status === 'paused' ? (
          <>
            <p>Paused, because nothing happened for a while.</p>
            <button className="primary" onClick={() => connection.current?.resume()}>Reconnect</button>
          </>
        ) : status === 'reconnecting' ? (
          <p role="status">Connection lost. Reconnecting…</p>
        ) : !full ? (
          <Invite code={room.code} />
        ) : you === null ? (
          <Spectator room={room} onSit={() => connection.current?.send({ type: 'sit' })} />
        ) : room.result ? (
          <button className="primary" onClick={() => connection.current?.send({ type: 'rematch', round: room.round })}>
            Play again
          </button>
        ) : !room.players[you === 0 ? 1 : 0]?.online ? (
          <p>{room.players[you === 0 ? 1 : 0]?.name} is offline. Their seat is saved, and they can come back with the same link.</p>
        ) : null}
        {(room.draws > 0 || watching > 0) && (
          <p className="extra">
            {[
              room.draws > 0 && `${room.draws} ${room.draws === 1 ? 'draw' : 'draws'}`,
              watching > 0 && `${watching} ${you === null ? 'more ' : ''}watching`,
            ].filter(Boolean).join(', ')}
          </p>
        )}
      </footer>
    </main>
  );
}

const markName = (seat: Seat | null) => (seat === null ? 'none' : seat === 0 ? 'x' : 'o');

function headline(room: RoomView, you: Seat | null, turn: Seat): string {
  if (!room.players[0] || !room.players[1]) return 'Invite a friend';
  if (room.result) {
    if (room.result.winner === null) return 'It’s a draw';
    return room.result.winner === you ? 'You win!' : `${room.players[room.result.winner]?.name} wins`;
  }
  return turn === you ? 'Your turn' : `${room.players[turn]?.name}’s turn`;
}

function PlayerCard({ room, seat, you, active }: { room: RoomView; seat: Seat; you: Seat | null; active: boolean }) {
  const player = room.players[seat];
  return (
    <div className="player" data-active={active}>
      <Mark seat={seat} />
      <div className="who">
        <span className="name">{player?.name ?? 'Waiting…'}</span>
        {player && (!player.online ? <small>Offline</small> : seat === you ? <small>You</small> : null)}
      </div>
      <span className="score" role="img" aria-label={`${room.scores[seat]} wins`}>{room.scores[seat]}</span>
    </div>
  );
}

function Invite({ code }: { code: string }) {
  const [copied, setCopied] = useState(false);
  const link = `${location.origin}/room/${code}`;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      document.querySelector<HTMLInputElement>('#link')?.select();
    }
  };
  const share = () => navigator.share({ title: 'Tic tac toe', text: 'Play tic tac toe with me', url: link }).catch(() => {});
  return (
    <div className="invite">
      <label htmlFor="link">Send this link. The game starts when they open it.</label>
      <input id="link" readOnly value={link} onFocus={(e) => e.target.select()} />
      <div className="row">
        <button className="primary" onClick={() => void copy()}>{copied ? 'Link copied' : 'Copy link'}</button>
        {'share' in navigator && <button onClick={() => void share()}>Share…</button>}
      </div>
    </div>
  );
}

function Spectator({ room, onSit }: { room: RoomView; onSit: () => void }) {
  const gone = room.players.find((p) => p && !p.online);
  if (!gone) return <p>Both seats are taken, so you’re watching.</p>;
  return (
    <>
      <p>{gone.name} has left.</p>
      <button className="primary" onClick={onSit}>Take {gone.name}’s seat</button>
    </>
  );
}
