import http from 'node:http';
import { WebSocketServer } from 'ws';
import { Hub } from './hub.js';
import type { Store } from './store.js';

const first = (value: string | string[] | undefined) =>
  (Array.isArray(value) ? value[0] : value)?.split(',')[0]?.trim();

/** Only accept connections from pages on our own address. */
function sameOrigin(request: http.IncomingMessage): boolean {
  const host = first(request.headers['x-forwarded-host']) ?? request.headers.host;
  try {
    return new URL(request.headers.origin ?? '').host === host;
  } catch {
    return false;
  }
}

export function createGameServer(store: Store | null): http.Server {
  const server = http.createServer((_request, response) => {
    response.writeHead(426, { 'content-type': 'text/plain' });
    response.end('This address only accepts WebSocket connections.');
  });
  const sockets = new WebSocketServer({ server, maxPayload: 2048 });
  const hub = store && new Hub(store);

  sockets.on('connection', (socket, request) => {
    if (!sameOrigin(request)) return socket.close(1008, 'Wrong origin');
    if (!hub) {
      socket.send(JSON.stringify({ type: 'error', code: 'not_configured' }));
      return socket.close(4000, 'not_configured');
    }
    const ip = first(request.headers['x-forwarded-for']) ?? request.socket.remoteAddress ?? 'unknown';
    hub.connect(socket, ip);
  });
  return server;
}
