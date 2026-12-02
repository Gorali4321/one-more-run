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
new vm.Script(server, { filename: 'server.js' });
console.log('Client/server syntax, mobile controls, BR, chests and lobby checks: OK');
