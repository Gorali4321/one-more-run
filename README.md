# ONE MORE RUN — Keyboard Arena

Browser game with solo bot mode and private online rooms for up to 10 players.

## Controls

- WASD: move
- Arrow keys: aim
- **F**: hold to fire (Z/J also work as fallback)
- Space: jump
- Shift: dash
- E: EMP in solo mode
- X: reload
- 1–4: switch weapons

## Private online lobby

1. Open the public website URL in Safari, Chrome or Edge.
2. Enter a player name and press **CREATE LOBBY**.
3. Share the six-character room code or press **COPY INVITE LINK** / **SHARE**.
4. Friends open the same website URL. Invite links fill the room code automatically; otherwise they enter it and press **JOIN**.
5. The host presses **START MATCH**. A room requires at least two players and allows at most **10**.

The server synchronizes player positions, handles PvP damage, kill/death scores and respawns. Solo vs bot remains available from the home screen.

## Deploy

This is a Node.js web service with Socket.IO (WebSockets):

- Build command: `npm install`
- Start command: `npm start`
- Health check: `/health`
- Node.js: 18+

The included `render.yaml` describes the service. When deployed, send your friends the same `https://...` website URL; they do not need to install anything. They join each other with the in-game code.

Three.js is loaded from jsDelivr, so the browser needs internet access. This project is intended for casual private matches; the client currently reports its locally calculated hit targets to the server, so it is not an anti-cheat competitive backend.