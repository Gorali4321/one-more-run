'use strict';

const path = require('path');
const http = require('http');
const express = require('express');
const { Server } = require('socket.io');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { Pool } = require('pg');
const { rateLimit } = require('express-rate-limit');
const helmet = require('helmet');

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: true, methods: ['GET', 'POST'] },
  maxHttpBufferSize: 1e5,
  pingInterval: 25000,
  pingTimeout: 60000,
  connectTimeout: 60000,
});

const PORT = Number(process.env.PORT) || 3000;
const DATABASE_URL = process.env.DATABASE_URL || '';
const pool = DATABASE_URL ? new Pool({ connectionString: DATABASE_URL, max: 5 }) : null;
const JWT_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');
if (pool && !process.env.SESSION_SECRET) console.warn('SESSION_SECRET is not set; account sessions will reset on restart.');
const SESSION_COOKIE = 'omr_session';
const SKIN_CATALOG = { rookie:{price:0}, neon:{price:250}, sunset:{price:350}, arctic:{price:400}, toxic:{price:500}, royal:{price:750}, galaxy:{price:1000} };
const authLimiter = rateLimit({ windowMs: 15*60*1000, limit: 15, standardHeaders: true, legacyHeaders: false });
const MAX_PLAYERS = 10;
const ROOM_RECONNECT_GRACE_MS = 2 * 60 * 1000;
const rooms = new Map();
const socketRooms = new Map();
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const WEAPONS = {
  pistol: { damage: 24, rate: 240, pellets: 1 },
  smg: { damage: 9, rate: 75, pellets: 1 },
  shotgun: { damage: 11, rate: 620, pellets: 7 },
  rocket: { damage: 68, rate: 780, pellets: 1 },
};


app.use(helmet({ contentSecurityPolicy: false, crossOriginEmbedderPolicy: false }));
app.use(express.json({ limit: '24kb' }));
app.use(express.static(path.join(__dirname, 'public')));
app.get('/health', (_req,res)=>res.json({ok:true,rooms:rooms.size,maxPlayers:MAX_PLAYERS,databaseReady:!!pool}));
app.get('/api/account/status', (_req,res)=>res.json({databaseReady:!!pool}));
function parseCookies(header=''){const out={};for(const part of String(header).split(';')){const i=part.indexOf('=');if(i>0)out[part.slice(0,i).trim()]=decodeURIComponent(part.slice(i+1).trim());}return out;}
function tokenFromRequest(req){return parseCookies(req.headers.cookie||'')[SESSION_COOKIE]||'';}
function setSessionCookie(res,userId){const token=jwt.sign({sub:String(userId)},JWT_SECRET,{expiresIn:'30d'});const secure=process.env.NODE_ENV==='production'||!!process.env.RENDER;res.setHeader('Set-Cookie',SESSION_COOKIE+'='+encodeURIComponent(token)+'; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000'+(secure?'; Secure':''));}
function clearSessionCookie(res){const secure=process.env.NODE_ENV==='production'||!!process.env.RENDER;res.setHeader('Set-Cookie',SESSION_COOKIE+'=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0'+(secure?'; Secure':''));}
function requireDatabase(_req,res,next){if(!pool)return res.status(503).json({error:'Cloud accounts need persistent database setup. Guest progress is saved on this browser.'});next();}
function requireAccount(req,res,next){if(!pool)return res.status(503).json({error:'Cloud accounts need persistent database setup.'});try{const payload=jwt.verify(tokenFromRequest(req),JWT_SECRET);req.accountId=Number(payload.sub);if(!Number.isSafeInteger(req.accountId)||req.accountId<=0)throw new Error('Invalid account');next();}catch{return res.status(401).json({error:'Please log in first.'});}}
async function accountProfile(userId){
 const result=await pool.query('SELECT id,username,coins,equipped_skin FROM omr_users WHERE id=$1',[userId]);if(!result.rows.length)return null;
 const row=result.rows[0],owned=await pool.query('SELECT skin_id FROM omr_user_skins WHERE user_id=$1 ORDER BY skin_id',[userId]);
 return {authenticated:true,id:row.id,username:row.username,coins:row.coins,equippedSkin:row.equipped_skin,ownedSkins:owned.rows.map(x=>x.skin_id)};
}
app.post('/api/account/register',authLimiter,requireDatabase,async(req,res)=>{
 try{
  const username=String(req.body?.username||'').trim(),email=String(req.body?.email||'').trim().toLowerCase(),password=String(req.body?.password||'');
  if(!/^[a-zA-Z0-9_]{3,16}$/.test(username))return res.status(400).json({error:'Username must be 3–16 letters, numbers or underscores.'});
  if(!/^\S+@\S+\.\S+$/.test(email)||email.length>254)return res.status(400).json({error:'Enter a valid email address.'});
  if(password.length<8||password.length>72)return res.status(400).json({error:'Password must be 8–72 characters.'});
  const hash=await bcrypt.hash(password,12),created=await pool.query('INSERT INTO omr_users(username,email,password_hash,coins,equipped_skin) VALUES($1,$2,$3,200,$4) RETURNING id',[username,email,hash,'rookie']);
  const id=created.rows[0].id;await pool.query('INSERT INTO omr_user_skins(user_id,skin_id) VALUES($1,$2) ON CONFLICT DO NOTHING',[id,'rookie']);setSessionCookie(res,id);res.json({ok:true,profile:await accountProfile(id)});
 }catch(error){if(error.code==='23505')return res.status(409).json({error:'That username or email is already in use.'});console.error('Account registration failed',error);res.status(500).json({error:'Could not create account. Please try again.'});}
});
app.post('/api/account/login',authLimiter,requireDatabase,async(req,res)=>{
 try{const login=String(req.body?.email||req.body?.username||'').trim().toLowerCase(),password=String(req.body?.password||'');
  const found=await pool.query('SELECT id,password_hash FROM omr_users WHERE lower(email)=$1 OR lower(username)=$1 LIMIT 1',[login]);
  if(!found.rows.length||!(await bcrypt.compare(password,found.rows[0].password_hash)))return res.status(401).json({error:'Wrong username/email or password.'});
  setSessionCookie(res,found.rows[0].id);res.json({ok:true,profile:await accountProfile(found.rows[0].id)});
 }catch(error){console.error('Account login failed',error);res.status(500).json({error:'Could not log in. Please try again.'});}
});
app.post('/api/account/logout',(_req,res)=>{clearSessionCookie(res);res.json({ok:true});});
app.get('/api/account/me',requireDatabase,async(req,res)=>{
 try{const token=tokenFromRequest(req);if(!token)return res.json({authenticated:false});const payload=jwt.verify(token,JWT_SECRET),profile=await accountProfile(Number(payload.sub));if(!profile){clearSessionCookie(res);return res.json({authenticated:false});}res.json(profile);}
 catch{clearSessionCookie(res);res.json({authenticated:false});}
});
app.post('/api/account/skins/buy',requireAccount,async(req,res)=>{
 const skinId=String(req.body?.skinId||''),skin=SKIN_CATALOG[skinId];if(!skin||skinId==='rookie')return res.status(400).json({error:'Unknown skin.'});
 const client=await pool.connect();try{await client.query('BEGIN');const owned=await client.query('SELECT 1 FROM omr_user_skins WHERE user_id=$1 AND skin_id=$2',[req.accountId,skinId]);
  if(!owned.rows.length){const acct=await client.query('SELECT coins FROM omr_users WHERE id=$1 FOR UPDATE',[req.accountId]);if(!acct.rows.length||acct.rows[0].coins<skin.price){await client.query('ROLLBACK');return res.status(400).json({error:'Not enough credits.'});}
   await client.query('UPDATE omr_users SET coins=coins-$1 WHERE id=$2',[skin.price,req.accountId]);await client.query('INSERT INTO omr_user_skins(user_id,skin_id) VALUES($1,$2) ON CONFLICT DO NOTHING',[req.accountId,skinId]);}
  await client.query('COMMIT');res.json({ok:true,profile:await accountProfile(req.accountId)});
 }catch(error){await client.query('ROLLBACK').catch(()=>{});console.error('Skin purchase failed',error);res.status(500).json({error:'Could not unlock this skin.'});}finally{client.release();}
});
app.post('/api/account/skins/equip',requireAccount,async(req,res)=>{
 const skinId=String(req.body?.skinId||'');if(!SKIN_CATALOG[skinId])return res.status(400).json({error:'Unknown skin.'});
 const owned=await pool.query('SELECT 1 FROM omr_user_skins WHERE user_id=$1 AND skin_id=$2',[req.accountId,skinId]);if(!owned.rows.length)return res.status(403).json({error:'Unlock this skin first.'});
 await pool.query('UPDATE omr_users SET equipped_skin=$1 WHERE id=$2',[skinId,req.accountId]);res.json({ok:true,profile:await accountProfile(req.accountId)});
});
app.post('/api/account/reward-solo',requireAccount,async(req,res)=>{
 const result=await pool.query("UPDATE omr_users SET coins=coins+25,last_solo_reward_at=NOW() WHERE id=$1 AND (last_solo_reward_at IS NULL OR last_solo_reward_at < NOW()-INTERVAL '25 seconds') RETURNING coins",[req.accountId]);
 if(!result.rows.length){const current=await pool.query('SELECT coins FROM omr_users WHERE id=$1',[req.accountId]);return res.json({ok:true,coins:current.rows[0]?.coins||0,cooldown:true});}
 res.json({ok:true,coins:result.rows[0].coins});
});



async function initDatabase(){
 if(!pool)return;
 await pool.query("CREATE TABLE IF NOT EXISTS omr_users (id BIGSERIAL PRIMARY KEY, username VARCHAR(16) NOT NULL, email VARCHAR(254) NOT NULL, password_hash TEXT NOT NULL, coins INTEGER NOT NULL DEFAULT 200 CHECK(coins>=0), equipped_skin TEXT NOT NULL DEFAULT 'rookie', total_kills INTEGER NOT NULL DEFAULT 0, last_solo_reward_at TIMESTAMPTZ, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW())");
 await pool.query('CREATE UNIQUE INDEX IF NOT EXISTS omr_users_username_lower_idx ON omr_users (lower(username))');
 await pool.query('CREATE UNIQUE INDEX IF NOT EXISTS omr_users_email_lower_idx ON omr_users (lower(email))');
 await pool.query('CREATE TABLE IF NOT EXISTS omr_user_skins (user_id BIGINT NOT NULL REFERENCES omr_users(id) ON DELETE CASCADE, skin_id TEXT NOT NULL, unlocked_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), PRIMARY KEY(user_id,skin_id))');
}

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
    skin: p.skin || 'rookie',
    kills: p.kills,
    deaths: p.deaths,
    health: p.health,
    spawnIndex: p.spawnIndex,
    connected: p.connected !== false,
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
function chooseConnectedHost(room) {
  const next = [...room.players.entries()].find(([, player]) => player.connected !== false);
  if (next) room.hostId = next[0];
  else if (room.players.size) room.hostId = room.players.keys().next().value;
}
function removeRoomPlayer(room, playerId, reason = 'A player left the room.') {
  const player = room.players.get(playerId);
  if (!player) return;
  if (player.disconnectTimer) clearTimeout(player.disconnectTimer);
  room.players.delete(playerId);
  if (room.players.size === 0) {
    rooms.delete(room.code);
    return;
  }
  if (room.hostId === playerId) chooseConnectedHost(room);
  io.to(room.code).emit('playerLeft', { id: playerId, message: reason });
  emitRoom(room);
}
function leaveCurrentRoom(socket, reason = 'A player left the room.') {
  const code = socketRooms.get(socket.id);
  if (!code) return;
  socketRooms.delete(socket.id);
  const room = rooms.get(code);
  socket.leave(code);
  if (!room) return;
  removeRoomPlayer(room, socket.id, reason);
}
function holdRoomForReconnect(socket) {
  const code = socketRooms.get(socket.id);
  if (!code) return;
  socketRooms.delete(socket.id);
  const room = rooms.get(code);
  if (!room) return;
  const player = room.players.get(socket.id);
  if (!player) return;
  player.connected = false;
  player.disconnectTimer = setTimeout(() => {
    const currentRoom = rooms.get(code);
    const currentPlayer = currentRoom?.players.get(socket.id);
    if (!currentPlayer || currentPlayer.resumeToken !== player.resumeToken || currentPlayer.connected !== false) return;
    removeRoomPlayer(currentRoom, socket.id, player.name + ' did not reconnect.');
  }, ROOM_RECONNECT_GRACE_MS);
  player.disconnectTimer.unref?.();
  if (room.hostId === socket.id) chooseConnectedHost(room);
  emitRoom(room);
}
function emitScoreboard(room) {
  io.to(room.code).emit('scoreboard', {
    players: [...room.players.values()].map(p => ({ id: p.id, name: p.name, kills: p.kills, deaths: p.deaths })),
  });
}

io.use((socket,next)=>{
 if(!pool)return next();
 try{const cookies=String(socket.handshake.headers.cookie||'').split(';').map(x=>x.trim());const raw=cookies.find(x=>x.startsWith(SESSION_COOKIE+'='));if(raw){const token=decodeURIComponent(raw.slice(SESSION_COOKIE.length+1));const payload=jwt.verify(token,JWT_SECRET);socket.data.accountId=Number(payload.sub);}}catch{}
 next();
});
io.on('connection', socket => {
  socket.on('createRoom', (payload = {}, callback = () => {}) => {
    leaveCurrentRoom(socket, 'A player moved to another room.');
    const code = makeCode();
    const player = {
      id: socket.id,
      resumeToken: crypto.randomBytes(32).toString('hex'),
      connected: true,
      disconnectTimer: null,
      accountId: socket.data.accountId || null,
      skin: socket.data.skinId || 'rookie',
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
    callback({ ok: true, resumeToken: player.resumeToken, ...roomView(room) });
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
      resumeToken: crypto.randomBytes(32).toString('hex'),
      connected: true,
      disconnectTimer: null,
      accountId: socket.data.accountId || null,
      skin: socket.data.skinId || 'rookie',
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
    if (!room.players.has(room.hostId) || room.players.get(room.hostId)?.connected === false) room.hostId = socket.id;
    callback({ ok: true, resumeToken: player.resumeToken, ...roomView(room) });
    emitRoom(room);
  });

  socket.on('resumeRoom', (payload = {}, callback = () => {}) => {
    const code = String(payload.code || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
    const resumeToken = String(payload.resumeToken || '');
    const room = rooms.get(code);
    if (!room || !resumeToken) return callback({ ok: false, error: 'This room expired. Create a new lobby.' });
    const entry = [...room.players.entries()].find(([, player]) => player.resumeToken === resumeToken);
    if (!entry) return callback({ ok: false, error: 'This room session expired. Create a new lobby.' });
    const [oldSocketId, player] = entry;
    if (player.connected !== false && oldSocketId !== socket.id) {
      return callback({ ok: false, error: 'This player session is already connected on another tab.' });
    }
    if (player.disconnectTimer) clearTimeout(player.disconnectTimer);
    room.players.delete(oldSocketId);
    player.id = socket.id;
    player.connected = true;
    player.disconnectTimer = null;
    room.players.set(socket.id, player);
    if (room.hostId === oldSocketId) room.hostId = socket.id;
    socketRooms.set(socket.id, code);
    socket.join(code);
    if (room.phase === 'playing' && player.health <= 0) player.health = 100;
    callback({ ok: true, resumeToken: player.resumeToken, ...roomView(room) });
    emitRoom(room);
    if (room.phase === 'playing') emitScoreboard(room);
  });

  socket.on('startMatch', (callback = () => {}) => {
    const code = socketRooms.get(socket.id);
    const room = rooms.get(code);
    if (!room) return callback({ ok: false, error: 'You are not in a lobby.' });
    if (room.hostId !== socket.id) return callback({ ok: false, error: 'Only the host can start the match.' });
    if (room.phase !== 'lobby') return callback({ ok: false, error: 'The match is already running.' });
    for (const [id, player] of [...room.players.entries()]) {
      if (player.connected === false) {
        if (player.disconnectTimer) clearTimeout(player.disconnectTimer);
        room.players.delete(id);
        io.to(room.code).emit('playerLeft', { id, message: player.name + ' was removed before the match started.' });
      }
    }
    if (room.players.size < 2) return callback({ ok: false, error: 'At least two players must be connected. Ask your friend to rejoin.' });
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

  socket.on('setCosmetics', async (payload = {}) => {
    const skinId=String(payload.skin||'');if(!SKIN_CATALOG[skinId])return;
    const code=socketRooms.get(socket.id),room=rooms.get(code),player=room?.players.get(socket.id);
    if(!player){socket.data.skinId=skinId;return;}
    if(player.accountId&&pool){const owned=await pool.query('SELECT 1 FROM omr_user_skins WHERE user_id=$1 AND skin_id=$2',[player.accountId,skinId]);if(!owned.rows.length)return;}
    player.skin=skinId;socket.to(code).emit('playerState',{id:player.id,name:player.name,skin:skinId,...player.state});emitRoom(room);
  });
  socket.on('playerState', (state = {}) => {
    const room = rooms.get(socketRooms.get(socket.id));
    const p = room?.players.get(socket.id);
    if (!room || room.phase !== 'playing' || !p || p.health <= 0) return;
    const finite = value => Number.isFinite(Number(value)) ? Number(value) : 0;
    p.state = {
      x: Math.max(-82, Math.min(82, finite(state.x))),
      y: Math.max(0, Math.min(8, finite(state.y))),
      z: Math.max(-82, Math.min(82, finite(state.z))),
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
        if(shooter.accountId&&pool){pool.query('UPDATE omr_users SET coins=coins+60,total_kills=total_kills+1 WHERE id=$1 RETURNING coins',[shooter.accountId]).then(r=>io.to(shooter.id).emit('accountWallet',{coins:r.rows[0]?.coins??0,reward:60})).catch(error=>console.error('Could not save player reward',error));}
        emitScoreboard(room);
        const deadToken = target.resumeToken;
        const deadCode = room.code;
        setTimeout(() => {
          const liveRoom = rooms.get(deadCode);
          if (!liveRoom || liveRoom.phase !== 'playing') return;
          const entry = [...liveRoom.players.entries()].find(([, candidate]) => candidate.resumeToken === deadToken);
          if (!entry) return;
          const [currentId, liveTarget] = entry;
          liveTarget.health = 100;
          const playersNow = [...liveRoom.players.values()];
          liveTarget.spawnIndex = Math.max(0, playersNow.findIndex(x => x.resumeToken === deadToken));
          const pos = spawnPoint(liveTarget.spawnIndex, playersNow.length);
          liveTarget.state = { ...pos, yaw: Math.atan2(-pos.x, -pos.z), pitch: 0 };
          io.to(deadCode).emit('playerRespawned', {
            id: currentId,
            spawnIndex: liveTarget.spawnIndex,
            playerCount: playersNow.length,
          });
          io.to(deadCode).emit('playerState', {
            id: currentId,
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
  socket.on('disconnect', () => holdRoomForReconnect(socket));
});

async function boot(){
 await initDatabase();
 server.listen(PORT,'0.0.0.0',()=>console.log('ONE MORE RUN server listening on port '+PORT+' (max '+MAX_PLAYERS+'; accounts '+(pool?'enabled':'waiting for DATABASE_URL')+')'));
}
boot().catch(error=>{console.error('Startup failed',error);process.exit(1);});