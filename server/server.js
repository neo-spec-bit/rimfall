'use strict';
/*
  RIMFALL MULTIPLAYER SERVER
  --------------------------
  A small Node.js WebSocket server. It does three jobs:
    1. Matchmaking: public quick-match rooms and private rooms with a 4-letter code.
    2. Game rules (the server is the referee): ammo, shooting, bullet hits, ramming damage,
       the shrinking rim, crates, deaths, respawns, kills, scores and match results.
    3. Relay: each driver's car position is sent to everyone else 15 times per second.

  Cars are driven on each player's own device (so the controls feel instant), but the server
  decides everything that matters for fairness (health, ammo, who got hit, who won).

  Run:  npm install && npm start      (see README.md for hosting instructions)
*/
const http = require('http');
const { WebSocketServer } = require('ws');

// ---------- Settings (all can be changed with environment variables) ----------
const env = (k, d) => (process.env[k] !== undefined ? +process.env[k] : d);
const CFG = {
  port: env('PORT', 8080),
  hardMax: 8,                                   // absolute limit per room (architecture supports 8)
  maxPlayers: Math.min(8, env('MAX_PLAYERS', 4)), // default room size: 4
  minPlayers: 2,
  matchSec: env('MATCH_SEC', 120),
  killsToWin: env('KILLS_TO_WIN', 8),
  resultsSec: env('RESULTS_SEC', 10),
  countdownSec: env('COUNTDOWN', 10),           // public rooms: seconds before start once 2+ players are in
  respawnSec: 2.8,
  spawnInv: 2.5,
  maxConnections: env('MAX_CONNECTIONS', 2000),
  maxPerIp: env('MAX_PER_IP', 20),
};
const ALLOWED = (process.env.ALLOWED_ORIGINS || '*').split(',').map(s => s.trim()).filter(Boolean);
const TICK_HZ = 30, SNAP_EVERY = 2; // simulate at 30 Hz, send snapshots at 15 Hz

// ---------- Small helpers ----------
const rnd = (a, b) => a + Math.random() * (b - a);
const cl = (v, a, b) => Math.max(a, Math.min(b, v));
const num = v => (Number.isFinite(v) ? v : null);
const r1 = v => Math.round(v * 10) / 10;
const rimRadius = t => Math.max(216, 400 - 2.2 * t); // the arena shrinks during the match
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

const rooms = new Map();      // code -> Room
let nextId = 1;

function makeCode() {
  for (let n = 0; n < 50; n++) {
    let c = '';
    for (let i = 0; i < 4; i++) c += CODE_CHARS[(Math.random() * CODE_CHARS.length) | 0];
    if (!rooms.has(c)) return c;
  }
  return null;
}
function send(p, o) { if (p.ws.readyState === 1) p.ws.send(JSON.stringify(o)); }
function broadcast(r, o, except) {
  const s = JSON.stringify(o);
  for (const p of r.players.values()) if (p !== except && p.ws.readyState === 1) p.ws.send(s);
}

// ---------- Rooms ----------
function createRoom(pub, max) {
  const code = makeCode();
  if (!code) return null;
  const r = {
    code, pub, max, players: new Map(), hostId: null, state: 'lobby',
    t: 0, cd: null, resT: 0, res: null, bul: [], crates: [], cid: 1, cT: 1, ramCd: new Map(), tick: 0,
  };
  rooms.set(code, r);
  return r;
}
function roomInfo(r) {
  return {
    t: 'room', code: r.code, pub: r.pub, max: r.max, host: r.hostId, state: r.state,
    cd: r.cd == null ? null : Math.ceil(r.cd), res: r.state === 'results' ? r.res : null,
    players: [...r.players.values()].map(p => ({ id: p.id, name: p.name, i: p.i })),
  };
}
const pushRoom = r => broadcast(r, roomInfo(r));

function joinRoom(p, r) {
  const used = new Set([...r.players.values()].map(q => q.i));
  let i = 0; while (used.has(i)) i++;
  p.i = i; p.room = r; r.players.set(p.id, p);
  if (!r.hostId) r.hostId = p.id;
  resetPlayer(p);
  pushRoom(r);
  if (r.state === 'play') spawnPlayer(r, p); // joining a match in progress: drop straight in
}
function leaveRoom(p) {
  const r = p.room; if (!r) return;
  r.players.delete(p.id); p.room = null;
  if (!r.players.size) { rooms.delete(r.code); return; }
  if (r.hostId === p.id) r.hostId = r.players.keys().next().value;
  if (r.state === 'play' && r.players.size < CFG.minPlayers) endMatch(r);
  else pushRoom(r);
}
function resetPlayer(p) {
  Object.assign(p, {
    x: 0, y: 0, a: 0, vx: 0, vy: 0, ta: 0, on: 0, hp: 100, ammo: 0, pw: 0, inv: 0, dead: true,
    respT: 0, k: 0, d: 0, lastHit: null, lastHitT: -99, fcd: 0, lastState: 0, q: 0, vh: [], fell: false,
  });
}
function spawnPlayer(r, p) {
  const R = rimRadius(r.t);
  let best = null, bd = -1;
  for (let n = 0; n < 8; n++) { // pick the spawn spot farthest from other cars
    const a = rnd(0, 6.283), d = rnd(.15, .55) * R, x = Math.cos(a) * d, y = Math.sin(a) * d;
    let md = 1e9;
    for (const o of r.players.values()) if (o !== p && !o.dead) md = Math.min(md, Math.hypot(o.x - x, o.y - y));
    if (md > bd) { bd = md; best = { x, y, a: Math.atan2(-y, -x) }; }
  }
  Object.assign(p, { x: best.x, y: best.y, a: best.a, ta: best.a, vx: 0, vy: 0, hp: 100, ammo: 0, pw: 0, inv: CFG.spawnInv, dead: false, fell: false, vh: [], lastState: Date.now() });
  p.q++;
  send(p, { t: 'ev', e: 'spawn', x: r1(p.x), y: r1(p.y), a: +best.a.toFixed(2), inv: CFG.spawnInv, q: p.q });
}
function startMatch(r) {
  r.state = 'play'; r.t = 0; r.cd = null; r.bul = []; r.crates = []; r.cT = 1; r.ramCd.clear();
  for (const p of r.players.values()) resetPlayer(p);
  pushRoom(r);                                              // 1) tell everyone the match started...
  for (const p of r.players.values()) spawnPlayer(r, p);    // 2) ...then send each player's spawn point
}
function endMatch(r) {
  r.state = 'results'; r.resT = CFG.resultsSec; r.bul = [];
  r.res = [...r.players.values()].sort((a, b) => b.k - a.k || a.d - b.d).map(p => ({ id: p.id, name: p.name, k: p.k, d: p.d }));
  pushRoom(r);
}

// ---------- Rules ----------
function damage(r, p, amount, byId, x, y, extra) {
  if (p.dead || p.inv > 0 || amount <= 0) return;
  p.hp -= amount;
  if (byId) { p.lastHit = byId; p.lastHitT = r.t; }
  if (!(extra && extra.rim)) broadcast(r, Object.assign({ t: 'ev', e: 'hit', to: p.id, by: byId || null, d: r1(amount), x: r1(x), y: r1(y) }, extra));
}
function die(r, p) {
  p.dead = true; p.d++; p.respT = CFG.respawnSec; p.hp = 0;
  const killer = p.lastHit && r.t - p.lastHitT < 6 ? r.players.get(p.lastHit) : null;
  if (killer && killer !== p) killer.k++;
  broadcast(r, { t: 'ev', e: 'ko', to: p.id, by: killer && killer !== p ? killer.id : null, x: r1(p.x), y: r1(p.y), fell: p.fell ? 1 : 0 });
}
function recentVel(p, now) {
  const h = p.vh.filter(e => now - e.t < 400);
  return h.length ? h : [{ vx: 0, vy: 0 }];
}
function segDist(px, py, ax, ay, bx, by) { // distance from point to a line segment
  const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy || 1;
  const t = cl(((px - ax) * dx + (py - ay) * dy) / l2, 0, 1);
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

function stepRoom(r, dt) {
  if (r.state === 'lobby') {
    if (r.pub && r.players.size >= CFG.minPlayers) {
      if (r.cd == null) r.cd = CFG.countdownSec;
      r.cd -= dt;
      if (r.players.size >= r.max && r.cd > 3) r.cd = 3;
      if (r.cd <= 0) startMatch(r);
      else if (Math.ceil(r.cd) !== r._lastCd) { r._lastCd = Math.ceil(r.cd); pushRoom(r); }
    } else if (r.cd != null) { r.cd = null; pushRoom(r); }
    return;
  }
  if (r.state === 'results') {
    r.resT -= dt;
    if (r.resT <= 0) { r.state = 'lobby'; r.cd = null; r.res = null; pushRoom(r); }
    return;
  }
  // ----- state === 'play' -----
  r.t += dt;
  const R = rimRadius(r.t), list = [...r.players.values()];
  for (const p of list) {
    p.fcd -= dt; p.inv = Math.max(0, p.inv - dt); p.pw = Math.max(0, p.pw - dt);
    if (p.dead) { p.respT -= dt; if (p.respT <= 0) spawnPlayer(r, p); continue; }
    const d = Math.hypot(p.x, p.y);
    if (d > R) damage(r, p, 45 * dt, null, p.x, p.y, { rim: 1 }); // standing on the crumbling rim hurts
    if (d > R + 55) { p.fell = true; p.hp = 0; }
  }
  // bullets: move, then test against every other living car
  for (const b of r.bul) {
    const ox = b.x, oy = b.y;
    b.x += b.vx * dt; b.y += b.vy * dt; b.l -= dt;
    for (const p of list) {
      if (p.dead || p.id === b.o || p.inv > 0) continue;
      if (segDist(p.x, p.y, ox, oy, b.x, b.y) < 19) { damage(r, p, b.d, b.o, b.x, b.y); b.l = 0; break; }
    }
  }
  r.bul = r.bul.filter(b => b.l > 0);
  // ramming: use the strongest closing speed from the last ~0.4 s (so lag does not hide a hit)
  for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
    const A = list[i], B = list[j]; if (A.dead || B.dead) continue;
    const dx = B.x - A.x, dy = B.y - A.y, d = Math.hypot(dx, dy);
    const key = A.id + '|' + B.id; const cd = (r.ramCd.get(key) || 0) - dt; r.ramCd.set(key, cd);
    if (d >= 36 || d === 0 || cd > 0) continue;
    const nx = dx / d, ny = dy / d; let c = 0;
    const now = Date.now(), ha = recentVel(A, now), hb = recentVel(B, now); // only the last ~0.4 s; an idle car counts as stopped
    for (let h = 0; h < Math.max(ha.length, hb.length); h++) {
      const a = ha[Math.max(0, ha.length - 1 - h)], b = hb[Math.max(0, hb.length - 1 - h)];
      c = Math.max(c, -((b.vx - a.vx) * nx + (b.vy - a.vy) * ny));
    }
    c = Math.min(c, 700);
    if (c < 70) continue;
    r.ramCd.set(key, .25);
    const fa = Math.max(0, Math.cos(A.a) * nx + Math.sin(A.a) * ny), fb = Math.max(0, -(Math.cos(B.a) * nx + Math.sin(B.a) * ny));
    const mx = (A.x + B.x) / 2, my = (A.y + B.y) / 2;
    damage(r, B, c * .045 * (.35 + .65 * fa) * (1 - .5 * fb), A.id, mx, my, { ram: 1, c: Math.round(c) });
    damage(r, A, c * .045 * (.35 + .65 * fb) * (1 - .5 * fa), B.id, mx, my, { ram: 1, c: Math.round(c) });
  }
  for (const p of list) if (!p.dead && p.hp <= 0) die(r, p);
  // crates: a new one every 5 s (80% chance), max 6, they expire after 25 s
  r.cT -= dt;
  if (r.cT <= 0) {
    r.cT = 5;
    if (Math.random() < .8 && r.crates.length < 6) {
      const u = Math.random(), a = rnd(0, 6.283), d = Math.sqrt(Math.random()) * 190;
      const ty = u < .6 ? 'A' : u < .7 ? 'H' : u < .85 ? 'P' : 'S';
      r.crates.push({ id: r.cid++, x: Math.cos(a) * d, y: Math.sin(a) * d, ty, n: ty === 'H' ? 35 : 12 + ((Math.random() * 25) | 0), exp: r.t + 25 });
    }
  }
  r.crates = r.crates.filter(c => c.exp > r.t);
  if (r.t >= CFG.matchSec || list.some(p => p.k >= CFG.killsToWin)) endMatch(r);
}

function snapshot(r) {
  const msg = {
    t: 'snap', T: Date.now(), R: r1(rimRadius(r.t)), tl: Math.max(0, Math.round(CFG.matchSec - r.t)),
    c: r.crates.map(c => [c.id, r1(c.x), r1(c.y), c.ty, c.n]),
    p: [...r.players.values()].map(p => [p.id, r1(p.x), r1(p.y), +p.a.toFixed(2), Math.round(p.vx), Math.round(p.vy), +p.ta.toFixed(2), p.on ? 1 : 0, Math.round(p.hp), p.ammo, +p.pw.toFixed(1), +p.inv.toFixed(1), p.dead ? 1 : 0, p.k, p.d]),
  };
  broadcast(r, msg);
}

// ---------- Messages from players ----------
function handle(p, m) {
  const r = p.room;
  switch (m.t) {
    case 'hello': {
      const name = String(m.name || '').replace(/[^\w .\-]/g, '').trim().slice(0, 14);
      p.name = name || 'Driver ' + (10 + ((Math.random() * 90) | 0));
      send(p, { t: 'welcome', id: p.id, cfg: { max: CFG.maxPlayers, matchSec: CFG.matchSec, killsToWin: CFG.killsToWin } });
      break;
    }
    case 'ping': send(p, { t: 'pong', c: m.c }); break;
    case 'quick': { // public matchmaking: fill the fullest open room, otherwise open a new one
      if (r) return;
      let best = null;
      for (const q of rooms.values()) {
        if (!q.pub || q.players.size >= q.max) continue;
        if (q.state === 'results') continue;
        if (q.state === 'play' && q.t > CFG.matchSec - 20) continue;
        if (!best || q.players.size > best.players.size) best = q;
      }
      best = best || createRoom(true, CFG.maxPlayers);
      if (!best) return send(p, { t: 'err', m: 'Server is busy. Try again.' });
      joinRoom(p, best); break;
    }
    case 'create': {
      if (r) return;
      const room = createRoom(false, cl((m.max | 0) || CFG.maxPlayers, 2, CFG.hardMax));
      if (!room) return send(p, { t: 'err', m: 'Could not create a room. Try again.' });
      joinRoom(p, room); break;
    }
    case 'join': {
      if (r) return;
      const code = String(m.code || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
      const room = rooms.get(code);
      if (!room) return send(p, { t: 'err', m: 'No game found with that code.' });
      if (room.players.size >= room.max) return send(p, { t: 'err', m: 'That room is full.' });
      joinRoom(p, room); break;
    }
    case 'start':
      if (!r || r.hostId !== p.id || r.state !== 'lobby') return;
      if (r.players.size < CFG.minPlayers) return send(p, { t: 'err', m: 'You need at least 2 players to start.' });
      startMatch(r); break;
    case 'leave': leaveRoom(p); send(p, { t: 'left' }); break;
    case 's': { // my car's state (the car is simulated on my device)
      if (!r || r.state !== 'play' || p.dead || m.q !== p.q) return;
      const x = num(m.x), y = num(m.y), a = num(m.a), vx = num(m.vx), vy = num(m.vy), ta = num(m.ta);
      if ([x, y, a, vx, vy, ta].includes(null)) return;
      const now = Date.now(), dt = Math.min(1, (now - p.lastState) / 1000);
      if (Math.hypot(x - p.x, y - p.y) > 900 * dt + 40) return; // impossible jump: ignore (anti-teleport)
      if (Math.hypot(x, y) > 700) return;
      p.lastState = now; p.x = x; p.y = y; p.a = a; p.ta = ta; p.on = m.on ? 1 : 0;
      const sp = Math.hypot(vx, vy), k = sp > 800 ? 800 / sp : 1; p.vx = vx * k; p.vy = vy * k;
      p.vh.push({ vx: p.vx, vy: p.vy, t: now }); if (p.vh.length > 10) p.vh.shift();
      break;
    }
    case 'fire': {
      if (!r || r.state !== 'play' || p.dead || p.ammo <= 0 || p.fcd > 0) return;
      const a = num(m.a); if (a === null) return;
      p.fcd = .085; p.ammo--;
      const sp = 720, d = p.pw > 0 ? 7.5 : 3;
      const b = { o: p.id, x: p.x + Math.cos(a) * 18, y: p.y + Math.sin(a) * 18, vx: Math.cos(a) * sp + p.vx * .5, vy: Math.sin(a) * sp + p.vy * .5, l: .7, d };
      r.bul.push(b);
      broadcast(r, { t: 'ev', e: 'fire', id: p.id, x: r1(b.x), y: r1(b.y), a: +a.toFixed(3), vx: Math.round(b.vx), vy: Math.round(b.vy), pw: p.pw > 0 ? 1 : 0 }, p);
      break;
    }
    case 'pick': {
      if (!r || r.state !== 'play' || p.dead) return;
      const c = r.crates.find(c => c.id === m.id);
      if (!c || Math.hypot(c.x - p.x, c.y - p.y) > 56) return; // must really be next to it (with some lag allowance)
      r.crates = r.crates.filter(q => q !== c);
      if (c.ty === 'H') p.hp = Math.min(100, p.hp + c.n);
      else { p.ammo = Math.min(100, p.ammo + c.n); if (c.ty === 'P') p.pw = 8; if (c.ty === 'S') p.inv = 4; }
      broadcast(r, { t: 'ev', e: 'pick', id: c.id, by: p.id, ty: c.ty, n: c.n });
      break;
    }
  }
}

// ---------- HTTP + WebSocket plumbing ----------
const server = http.createServer((req, res) => {
  if (req.url === '/health') {
    res.writeHead(200, { 'content-type': 'application/json', 'access-control-allow-origin': '*' });
    let n = 0; for (const r of rooms.values()) n += r.players.size;
    return res.end(JSON.stringify({ ok: true, rooms: rooms.size, players: n }));
  }
  res.writeHead(200, { 'content-type': 'text/plain' });
  res.end('Rimfall multiplayer server is running.\n');
});
function originOk(origin) {
  if (ALLOWED.includes('*')) return true;
  if (!origin) return false;
  let host; try { host = new URL(origin).hostname; } catch { return false; }
  return ALLOWED.some(a => a.startsWith('*.') ? host === a.slice(2) || host.endsWith(a.slice(1)) : host === a);
}
const wss = new WebSocketServer({ server, maxPayload: 1024, verifyClient: info => { const good = originOk(info.origin); if (!good) console.log('Rejected connection from origin:', info.origin); return good; } });
const perIp = new Map();
wss.on('connection', (ws, req) => {
  const ip = (req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
  if (wss.clients.size > CFG.maxConnections || (perIp.get(ip) || 0) >= CFG.maxPerIp) return ws.close(1013, 'busy');
  perIp.set(ip, (perIp.get(ip) || 0) + 1);
  const p = { id: 'p' + nextId++, ws, name: 'Driver', room: null, alive: true, tokens: 120, tT: Date.now() };
  resetPlayer(p);
  ws.isAlive = true; ws.on('pong', () => { ws.isAlive = true; });
  ws.on('message', (data, isBinary) => {
    if (isBinary) return;
    const now = Date.now(); p.tokens = Math.min(120, p.tokens + (now - p.tT) / 1000 * 100); p.tT = now; // allow ~100 msgs/s
    if (--p.tokens < 0) return ws.close(1008, 'rate limit');
    let m; try { m = JSON.parse(data); } catch { return; }
    if (m && typeof m.t === 'string') { try { handle(p, m); } catch (e) { console.error('handler error', e); } }
  });
  ws.on('close', () => { leaveRoom(p); perIp.set(ip, Math.max(0, (perIp.get(ip) || 1) - 1)); });
  ws.on('error', () => {});
});
setInterval(() => { // heartbeat: drop connections that stopped answering
  wss.clients.forEach(ws => { if (ws.isAlive === false) return ws.terminate(); ws.isAlive = false; ws.ping(); });
}, 20000);

setInterval(() => {
  for (const r of rooms.values()) {
    stepRoom(r, 1 / TICK_HZ);
    if (r.state === 'play' && ++r.tick % SNAP_EVERY === 0) snapshot(r);
  }
}, 1000 / TICK_HZ);

if (require.main === module) {
  server.listen(CFG.port, () => console.log(`Rimfall server listening on port ${CFG.port} (rooms up to ${CFG.maxPlayers} players)`));
}
module.exports = { server, CFG, rooms };
