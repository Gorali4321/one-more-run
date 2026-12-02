# ONE MORE RUN — Keyboard Arena

A bright third-person arena shooter with keyboard-only controls, private rooms for up to 10 players, a larger multi-district map, a skin armory and credits.

## Controls

- WASD: move
- Arrow keys: aim
- F: hold to fire (Z/J also work as fallback)
- Space: jump
- Shift: dash
- E: EMP in solo mode
- X: reload
- 1–4: switch weapons

## Map and skins

The expanded map includes Neon Market, Skyline, Garden Hub, Sunset Depot, a central plaza, crystal landmarks, street lights, cover routes and collision-aware buildings.

Seven starter skins are included in the armory. Guest credits, unlocked skins and the equipped skin are saved in this browser using local storage. Send custom skin artwork in the ChatGPT conversation; new designs can be added to the catalog as new skins.

## Private online lobbies

1. Open the public website in Safari, Chrome or Edge.
2. Enter a player name and press **CREATE LOBBY**.
3. Share the six-character room code or the invite link.
4. Friends open the same website and enter the code (invite links prefill it).
5. The host starts the match. Rooms allow 2–10 players.

## Cloud accounts and cross-device progress

Cloud accounts use PostgreSQL. Set these environment variables on the Node service:

- `DATABASE_URL`: Render Postgres internal connection string
- `SESSION_SECRET`: a long random secret used to sign login cookies
- `NODE_ENV=production`

The server creates the account and skin-inventory tables at startup. Passwords are bcrypt-hashed, login cookies are HttpOnly, and skin purchases are checked and charged server-side. Account endpoints are available under `/api/account/*`.

Until a persistent database is connected, account sign-up/login is intentionally unavailable and the armory remains in guest mode. Guest progress is device/browser-local and does not sync to another device.

## Deploy

Node.js 18+ web service:

- Build: `npm install`
- Start: `npm start`
- Health check: `/health`

Three.js is loaded from jsDelivr. Socket.IO provides the private rooms and live player sync.
