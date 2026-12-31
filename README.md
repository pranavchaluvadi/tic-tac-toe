# Tic tac toe with friends

Create a game, send the link, play. No sign-up.

## Put it online (free)

You need [Node.js](https://nodejs.org) 24 and a [Vercel](https://vercel.com) account.

1. In this folder, run `npx vercel`. Sign in and accept the suggested answers.
2. On vercel.com, open the new project, then **Storage**, and add **Upstash for Redis**.
   Choose the free plan and the Mumbai region, and connect it to this project.
   This adds the `REDIS_URL` setting for you.
3. Run `npx vercel --prod`, so the site picks up the database.

Share the project's main address (`<project>.vercel.app`, under **Domains**). Links with extra
random letters belong to a single deployment and may ask your friends to sign in to Vercel.

If the game says "The database isn't connected yet", repeat steps 2 and 3.

Not in India? Change `bom1` in `vercel.json` to a [region](https://vercel.com/docs/regions) near you,
and create the database in the same place.

## Run it on your computer

    npm install
    npm run dev

Open http://localhost:5173. To play against yourself, use a second browser or a private window:
two normal tabs count as the same player.

## Tests

- `npm test` checks the rules and the server. Add `TEST_REDIS_URL=redis://localhost:6379` to also test
  with Redis.
- `npm run test:ui` checks the interface: real browsers play each other, at phone and computer size.
  Run `npx playwright install chromium` once first. The cases are in `e2e/`, and
  `npx playwright show-report` opens the results.

## How it works

- `shared/` has the rules and message formats, used by both sides.
- `server/` checks every move. `room.ts` is what can happen in a room, `hub.ts` handles connections,
  and `store.ts` saves rooms.
- `api/ws.ts` is the endpoint Vercel runs.
- `src/` is the website.
- `test/` and `e2e/` are the tests.

Players may be connected to different copies of the server, so the room is stored in Redis, which also
tells every copy when it changes. Vercel ends connections after five minutes at most; the browser
reconnects by itself and gets the current game back. Rooms are deleted 24 hours after the last change.
