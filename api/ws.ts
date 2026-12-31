/** The one server endpoint: wss://<your site>/api/ws. Vercel runs the exported server. */
import { createGameServer } from '../server/app.js';
import { createStore } from '../server/store.js';

export default createGameServer(createStore());
