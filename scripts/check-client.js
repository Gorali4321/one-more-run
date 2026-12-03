'use strict';
const fs = require('node:fs');
const vm = require('node:vm');
const html = fs.readFileSync('public/index.html', 'utf8');
const server = fs.readFileSync('server.js', 'utf8');
const scripts = [...html.matchAll(/<script>\s*([\s\S]*?)<\/script>/g)];
if (!scripts.length) throw new Error('No inline client script found in public/index.html');
new vm.Script(scripts[scripts.length - 1][1], { filename: 'public/index.html inline script' });
const required = [
  'touchStick','touchLookZone','touchFire','touchJump','touchReload','touchSwap','touchLoot',
  'function setupTouchControls','function startBattleRoyale','function spawnBattleRoyale',
  'function createLootChest','function updateStorm','function togglePause','function leaveCurrentGame',
  'function shootBattleRoyale'
];
for (const token of required) if (!html.includes(token)) throw new Error('Missing gameplay feature: '+token);
const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map(m=>m[1]);
const seen = new Set();
for (const id of ids) { if (seen.has(id)) throw new Error('Duplicate HTML id: '+id); seen.add(id); }
if (!server.includes('const MAX_PLAYERS = 10')) throw new Error('Server room cap is not 10.');
const requiredClientNet = ['MULTIPLAYER_SESSION_KEY','resumeMultiplayerSession(saved)','socket.io.on(\'reconnect_attempt\'','socket.timeout(10000).emit(\'startMatch\',(timeoutError,res)=>'];
for (const token of requiredClientNet) if (!html.includes(token)) throw new Error('Missing multiplayer client feature: '+token);
const requiredServerNet = ['ROOM_RECONNECT_GRACE_MS','socket.on(\'resumeRoom\'','holdRoomForReconnect(socket)','resumeToken: crypto.randomBytes(32).toString(\'hex\')','connected: p.connected !== false'];
for (const token of requiredServerNet) if (!server.includes(token)) throw new Error('Missing multiplayer server feature: '+token);
new vm.Script(server, { filename: 'server.js' });
console.log('Client/server syntax, touch layout, BR, chests, 10-player lobby and reconnect checks: OK');
