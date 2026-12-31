import { useState, type FormEvent } from 'react';
import { cleanCode, cleanName, CODE_LENGTH, NAME_MAX } from '../shared/protocol.js';
import { getName } from './player.js';

type Props = { invite: string | null; onEnter: (name: string, code: string | null) => void };

/** People paste codes with spaces around them, or the whole link. */
function readCode(text: string): string {
  const code = /\/room\/([^/?#\s]+)/i.exec(text)?.[1] ?? text.trim();
  return code.slice(0, CODE_LENGTH).toUpperCase();
}

export function Home({ invite, onEnter }: Props) {
  const [name, setName] = useState(getName);
  const [code, setCode] = useState('');
  const [problem, setProblem] = useState<{ field: 'name' | 'code'; text: string } | null>(null);

  const go = (withCode: boolean) => (event: FormEvent) => {
    event.preventDefault();
    const player = cleanName(name);
    const room = cleanCode(code);
    if (!player) {
      setProblem({ field: 'name', text: 'Type a name so your friend knows it’s you.' });
      document.getElementById('name')?.focus();
    } else if (withCode && !room) {
      setProblem({ field: 'code', text: `Room codes are ${CODE_LENGTH} letters and numbers, like K7P2XQ.` });
      document.getElementById('code')?.focus();
    } else {
      onEnter(player, invite ?? (withCode ? room : null));
    }
  };
  const describe = (field: 'name' | 'code') =>
    problem?.field === field ? { 'aria-invalid': true, 'aria-describedby': `${field}-problem` } : {};

  return (
    <main className="page home" data-field="x">
      <h1 className="title" aria-label="Tic tac toe">
        {[...'tictactoe'].map((letter, i) => (
          <span key={i} aria-hidden="true" className={letter === 'o' ? 'tile o' : 'tile'}>{letter}</span>
        ))}
      </h1>
      <div className="panel">
        <form onSubmit={go(false)} noValidate>
          <h2>{invite ? 'Your friend is waiting' : 'Play with a friend'}</h2>
          <label htmlFor="name">Your name</label>
          <input
            id="name" value={name} autoComplete="nickname" autoFocus={invite !== null}
            onChange={(e) => { setName([...e.target.value].slice(0, NAME_MAX).join('')); setProblem(null); }} {...describe('name')}
          />
          {problem?.field === 'name' && <p className="problem" id="name-problem" role="alert">{problem.text}</p>}
          <button className="primary" type="submit">{invite ? 'Join game' : 'Create game'}</button>
        </form>
        {!invite && (
          <form className="join" onSubmit={go(true)} noValidate>
            <label htmlFor="code">Got a room code?</label>
            <div className="row">
              <input
                id="code" value={code} autoComplete="off" autoCapitalize="characters"
                spellCheck={false}
                onChange={(e) => { setCode(readCode(e.target.value)); setProblem(null); }} {...describe('code')}
              />
              <button type="submit">Join game</button>
            </div>
            {problem?.field === 'code' && <p className="problem" id="code-problem" role="alert">{problem.text}</p>}
          </form>
        )}
      </div>
    </main>
  );
}
