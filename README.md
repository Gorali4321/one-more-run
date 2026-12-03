# ONE MORE RUN — Keyboard & Touch Arena

A browser-based third-person arena shooter with keyboard and iPad touchscreen controls.

## Controls

### iPad / touchscreen
- Left virtual joystick: move
- Drag the right side of the screen: aim / turn camera
- Hold **FIRE**: shoot continuously
- **JUMP**, **DASH**, **RELOAD**, **WEAPON**, **OPEN**: touch buttons
- Top-left **EXIT**: pause, resume or leave the match
- **LAYOUT**: open the touchscreen editor; drag FIRE / RELOAD / JUMP / DASH / WEAPON / OPEN and the movement stick, then change the selected control size with the slider. The layout is saved in this browser on this device.

### Keyboard
- WASD: move
- Arrow keys: aim
- F: hold to fire (Z/J also work)
- Space: jump
- Shift: dash
- E: open a nearby supply chest in Battle Royale, EMP in the duel
- X: reload
- 1–4: switch weapons
- Escape: pause / exit

## Game modes

- Solo duel against the original rival bot.
- Battle Royale against 8 AI rivals: loot crates, upgrade weapons, collect health and credits, and survive the shrinking storm circle. Last survivor wins.
- Private online rooms for 2–10 players with room codes, invite links and PvP scoreboards. Brief disconnects reserve your player for 2 minutes and automatically rejoin the room when the same browser reconnects. A server restart or expired room still requires a new room.

## Map and loot

The expanded island is approximately 176×176 game units. It includes four themed districts, outposts, additional buildings, cover routes, trees, streetlights, crystals and 12 supply chests in Battle Royale. Chests can contain ammunition, healing, shield, a better weapon or guest credits.

## Skins and progress

The Armory has seven selectable skins and a guest credit system. Guest credits, unlocked skins and the equipped skin are saved in this browser on this device. No paid database is required for guest progress. Cloud account login requires a persistent PostgreSQL database and is intentionally not enabled by default.

## Run locally

Node.js 18+:

- `npm install`
- `npm start`
- Open `http://localhost:3000`

Three.js is loaded from jsDelivr and Socket.IO is served by the Node app.
