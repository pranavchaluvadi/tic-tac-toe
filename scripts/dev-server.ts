/** Runs the same server as Vercel does, on your own computer. */
import server from '../api/ws.js';

const port = Number(process.env.PORT ?? 3001);
server.listen(port, () => console.log(`Game server on port ${port}`));
