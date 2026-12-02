'use strict';

const path = require('path');
const http = require('http');
const express = require('express');
const { Server } = require('socket.io');

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: true, methods: ['GET', 'POST'] },
  maxHttpBufferSize: 1e5,
});

const PORT = Number(process.env.PORT) || 3000;
const MAX_PLAYERS = 10;
const rooms = new Map();
const socketRooms = new Map();
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const WEAPONS = {
  pistol: { damage: 24, rate: 240, pellets: 1 },
  smg: { damage: 9, rate: 75, pellets: 1 },
  shotgun: { damage: 11, rate: 620, pellets: 7 },
  rocket: { damage: 68, rate: 780, pellets: 1 },
};

app.use(express.static(path.join(__dirname, 'public')));
app.get('/health', (_req, res) => res.json({ ok: true, rooms: rooms.size, maxPlayers: MAX_PLAYERS }));

function cleanName(value) {
  const name = String(value || 'Player').replace(/[<>\u0000-\u001f]/g, '').trim().slice(0, 16);
  return name || 'Player';
}
function makeCode() {
  let code;
  do {
    code = Array.from({ length: 6 }, () => CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)]).join('');
  } while (rooms.has(code));
  return code;
}
function spawnPoint(idx, total) {
  const angle = (idx / Math.max(1, total)) * Math.PI * 2;
  return { x: Math.cos(angle) * 25, y: 0, z: Math.sin(angle) * 25 };
}
function publicPlayer(p) {
  return {
    id: p.id,
    name: p.name,
    kills: p.kills,
    deaths: p.deaths,
    health: p.health,
    spawnIndex: p.spawnIndex,
    ...(p.state || {}),
  };
}
function roomView(room) {
  return {
    code: room.code,
    hostId: room.hostId,
    phase: room.phase,
    players: [...room.players.values()].map(publicPlayer),
  };
}
function emitRoom(room) {
  io.to(room.code).emit('roomState', roomView(room));
}
function leaveCurrentRoom(socket, reason = 'A player left the room.') {
  const code = socketRooms.get(socket.id);
  if (!code) return;
  socketRooms.delete(socket.id);
  const room = rooms.get(code);
  socket.leave(code);
  if (!room) return;
  room.players.delete(socket.id);
  if (room.players.size === 0) {
    rooms.delete(code);
    return;
  }
  if (room.hostId === socket.id) room.hostId = room.players.keys().next().value;
  io.to(code).emit('playerLeft', { id: socket.id, message: reason });
  emitRoom(room);
}
function emitScoreboard(room) {
  io.to(room.code).emit('scoreboard', {
    players: [...room.players.values()].map(p => ({ id: p.id, name: p.name, kills: p.kills, deaths: p.deaths })),
  });
}

io.on('connection', socket => {
  socket.on('createRoom', (payload = {}, callback = () => {}) => {
    leaveCurrentRoom(socket, 'A player moved to another room.');
    const code = makeCode();
    const player = {
      id: socket.id,
      name: cleanName(payload.name),
      kills: 0,
      deaths: 0,
      health: 100,
      spawnIndex: 0,
      lastShotAt: 0,
      state: { x: 0, y: 0, z: 25, yaw: Math.PI, pitch: 0 },
    };
    const room = { code, hostId: socket.id, phase: 'lobby', players: new Map([[socket.id, player]]) };
    rooms.set(code, room);
    socketRooms.set(socket.id, code);
    socket.join(code);
    callback({ ok: true, ...roomView(room) });
    emitRoom(room);
  });

  socket.on('joinRoom', (payload = {}, callback = () => {}) => {
    const code = String(payload.code || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
    const room = rooms.get(code);
    if (!room) return callback({ ok: false, error: 'Room code not found.' });
    if (room.phase !== 'lobby') return callback({ ok: false, error: 'This match has already started.' });
    if (room.players.size >= MAX_PLAYERS) return callback({ ok: false, error: 'Lobby is full (10/10 players).' });
    leaveCurrentRoom(socket, 'A player moved to another room.');
    const player = {
      id: socket.id,
      name: cleanName(payload.name),
      kills: 0,
      deaths: 0,
      health: 100,
      spawnIndex: room.players.size,
      lastShotAt: 0,
      state: { x: 0, y: 0, z: 25, yaw: Math.PI, pitch: 0 },
    };
    room.players.set(socket.id, player);
    socketRooms.set(socket.id, code);
    socket.join(code);
    callback({ ok: true, ...roomView(room) });
    emitRoom(room);
  });

  socket.on('startMatch', (callback = () => {}) => {
    const code = socketRooms.get(socket.id);
    const room = rooms.get(code);
    if (!room) return callback({ ok: false, error: 'You are not in a lobby.' });
    if (room.hostId !== socket.id) return callback({ ok: false, error: 'Only the host can start the match.' });
    if (room.phase !== 'lobby') return callback({ ok: false, error: 'The match is already running.' });
    if (room.players.size < 2) return callback({ ok: false, error: 'Invite at least one friend before starting.' });
    room.phase = 'playing';
    const total = room.players.size;
    [...room.players.values()].forEach((p, index) => {
      p.health = 100;
      p.kills = 0;
      p.deaths = 0;
      p.spawnIndex = index;
      p.lastShotAt = 0;
      const pos = spawnPoint(index, total);
      p.state = { ...pos, yaw: Math.atan2(-pos.x, -pos.z), pitch: 0 };
    });
    const players = [...room.players.values()].map(publicPlayer);
    io.to(code).emit('matchStarted', { code, players });
    emitScoreboard(room);
    emitRoom(room);
    callback({ ok: true });
  });

  socket.on('playerState', (state = {}) => {
    const room = rooms.get(socketRooms.get(socket.id));
    const p = room?.players.get(socket.id);
    if (!room || room.phase !== 'playing' || !p || p.health <= 0) return;
    const finite = value => Number.isFinite(Number(value)) ? Number(value) : 0;
    p.state = {
      x: Math.max(-38, Math.min(38, finite(state.x))),
      y: Math.max(0, Math.min(8, finite(state.y))),
      z: Math.max(-38, Math.min(38, finite(state.z))),
      yaw: finite(state.yaw),
      pitch: Math.max(-0.7, Math.min(0.7, finite(state.pitch))),
    };
    socket.to(room.code).emit('playerState', { id: p.id, name: p.name, health: p.health, spawnIndex: p.spawnIndex, ...p.state });
  });

  socket.on('resolveShot', (payload = {}) => {
    const room = rooms.get(socketRooms.get(socket.id));
    const shooter = room?.players.get(socket.id);
    if (!room || room.phase !== 'playing' || !shooter || shooter.health <= 0) return;
    const weapon = WEAPONS[payload.weapon];
    if (!weapon) return;
    const now = Date.now();
    if (now - shooter.lastShotAt < weapon.rate * 0.72) return;
    shooter.lastShotAt = now;
    const hits = Array.isArray(payload.hits) ? payload.hits.slice(0, MAX_PLAYERS - 1) : [];
    for (const hit of hits) {
      const target = room.players.get(String(hit.targetId || ''));
      if (!target || target.id === shooter.id || target.health <= 0 || !target.state || !shooter.state) continue;
      const dx = target.state.x - shooter.state.x;
      const dy = (target.state.y || 0) - (shooter.state.y || 0);
      const dz = target.state.z - shooter.state.z;
      if (Math.hypot(dx, dy, dz) > 90) continue;
      const bodyHits = Math.max(0, Math.min(weapon.pellets, Math.floor(Number(hit.bodyHits) || 0)));
      const headHits = Math.max(0, Math.min(weapon.pellets - bodyHits, Math.floor(Number(hit.headHits) || 0)));
      if (bodyHits + headHits === 0) continue;
      const damage = Math.min(weapon.damage * weapon.pellets * 2, weapon.damage * (bodyHits + headHits * 2));
      target.health = Math.max(0, target.health - damage);
      const eliminated = target.health <= 0;
      io.to(room.code).emit('playerDamaged', {
        shooterId: shooter.id,
        targetId: target.id,
        damage,
        health: target.health,
        eliminated,
      });
      if (eliminated) {
        shooter.kills += 1;
        target.deaths += 1;
        emitScoreboard(room);
        const deadId = target.id;
        const deadCode = room.code;
        setTimeout(() => {
          const liveRoom = rooms.get(deadCode);
          const liveTarget = liveRoom?.players.get(deadId);
          if (!liveRoom || liveRoom.phase !== 'playing' || !liveTarget) return;
          liveTarget.health = 100;
          const playersNow = [...liveRoom.players.values()];
          liveTarget.spawnIndex = Math.max(0, playersNow.findIndex(x => x.id === deadId));
          const pos = spawnPoint(liveTarget.spawnIndex, playersNow.length);
          liveTarget.state = { ...pos, yaw: Math.atan2(-pos.x, -pos.z), pitch: 0 };
          io.to(deadCode).emit('playerRespawned', {
            id: deadId,
            spawnIndex: liveTarget.spawnIndex,
            playerCount: playersNow.length,
          });
          io.to(deadCode).emit('playerState', {
            id: liveTarget.id,
            name: liveTarget.name,
            health: 100,
            spawnIndex: liveTarget.spawnIndex,
            ...liveTarget.state,
          });
        }, 2200);
      }
    }
  });

  socket.on('leaveRoom', () => leaveCurrentRoom(socket));
  socket.on('disconnect', () => leaveCurrentRoom(socket));
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`ONE MORE RUN server listening on http://localhost:${PORT}`);
});