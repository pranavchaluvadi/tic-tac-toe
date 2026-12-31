import { useEffect, useState } from 'react';
import { Game } from './Game.js';
import { Home } from './Home.js';
import { getName, saveName } from './player.js';

/** `code` null means a new room, whose code is not known yet. */
type Screen = { at: 'home' } | { at: 'join'; code: string } | { at: 'room'; code: string | null };

function fromAddress(): Screen {
  const code = /^\/room\/([^/]+)/.exec(location.pathname)?.[1];
  if (!code) return { at: 'home' };
  return getName() ? { at: 'room', code } : { at: 'join', code };
}

export function App() {
  const [screen, setScreen] = useState(fromAddress);

  useEffect(() => {
    const update = () => setScreen(fromAddress());
    window.addEventListener('popstate', update);
    return () => window.removeEventListener('popstate', update);
  }, []);

  const goHome = () => {
    history.pushState(null, '', '/');
    setScreen({ at: 'home' });
  };
  const enter = (name: string, code: string | null) => {
    saveName(name);
    if (code && !location.pathname.startsWith('/room/')) history.pushState(null, '', `/room/${code}`);
    setScreen({ at: 'room', code });
  };

  if (screen.at === 'room') {
    return <Game key={screen.code} code={screen.code} name={getName()} onLeave={goHome} />;
  }
  return <Home key={screen.at} invite={screen.at === 'join' ? screen.code : null} onEnter={enter} />;
}
