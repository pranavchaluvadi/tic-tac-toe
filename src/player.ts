/** Who you are, remembered in this browser. The id is what gives you your seat back. */
const memory = new Map<string, string>();

function read(key: string): string | null {
  try {
    return localStorage.getItem(key) ?? memory.get(key) ?? null;
  } catch {
    return memory.get(key) ?? null;
  }
}
function write(key: string, value: string) {
  memory.set(key, value);
  try {
    localStorage.setItem(key, value);
  } catch {
    // Storage is blocked: it still works until the page is closed.
  }
}

export function getPlayerId(): string {
  const saved = read('ttt-player');
  if (saved) return saved;
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  const id = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  write('ttt-player', id);
  return id;
}
export const getName = () => read('ttt-name') ?? '';
export const saveName = (name: string) => write('ttt-name', name);
