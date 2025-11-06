# ChessNuts (revamp)

A full-stack multiplayer chess application (Node.js + Express API, EJS client, Socket.IO real-time gameplay) used for the Honours project deliverable.

## Quick overview
- API server: `server/` (Express, Socket.IO, Knex + MySQL)
- Client: `client/` (Express with EJS views, static assets in `client/public`)
- DB: MySQL via Knex migrations in `server/src/db/migrations`
- Auth: JWT with token revocation via `revoked_tokens` table
- Realtime: Socket.IO handles matchmaking and server-authoritative game state

## Development quick start (Windows)
1. Create a database and update `server/src/db/knexfile.js` with your connection settings.
2. Install dependencies and run migrations:

```bash
# from project root
cd server
npm install
# run migrations (uses NODE_ENV=development by default)
npx knex migrate:latest --knexfile src/db/knexfile.js

cd ../client
npm install
```

3. Start servers (open two terminals):

```bash
# Terminal 1: API server
cd server
npm start

# Terminal 2: Client server
cd client
npm start
```

Notes:
- The API server contains a resilient startup that will try a few ports if the configured port is busy. If that happens, restart the client so its injected API_URL matches.
- Use the `/play` page to start a match and verify the new pieces and layout.

## Environment variables
- Copy `.env.example` (if present) to `.env` and set:
  - `PORT` (optional),
  - `DB_HOST`, `DB_USER`, `DB_PASSWORD`, `DB_NAME` for the MySQL connection,
  - `JWT_SECRET` for signing tokens.

## Assets
- Piece SVGs are in `client/public/img/pieces/`. The project includes a modern flat set; replace them if you prefer another artwork.

## Committing and branches
- This repository now groups related changes into small commits. Use `git log --oneline` to inspect recent commits.

## Troubleshooting
- If server start fails with EADDRINUSE, either kill the process using that port or let the API pick another port and then restart the client.
- If you accidentally committed secrets, do **not** push. Contact project maintainer for safe removal from history.

## Next steps & TODO
- Replace piece artwork if you'd like alternate styles.
- Add additional tests and CI.

---
Generated/updated during project cleanup.
# chess-nuts-revamp

Multiplayer Online Chess (ELO)

## To-do list & Developer Documentation
Target repo: KingHendrie/chess-nuts  
Tech stack: Node.js (Express optional), Socket.IO, MySQL (Knex for migrations/queries), vanilla HTML/CSS/JS (use repo styling), chess.js for move validation, optional Stockfish for AI/analysis
