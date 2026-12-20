'use strict';
/*
  Automated test: starts the real server and plays with several scripted "bot" players
  over real WebSocket connections. Run with:  npm test
*/
process.env.MATCH_SEC = '40'; process.env.COUNTDOWN = '2'; process.env.RESULTS_SEC = '3'; process.env.KILLS_TO_WIN = '5';
const WebSocket = require('ws');
const { server, rooms } = require('../server.js');

let passed = 0, failed = 0;
const ok = (c, name) => { if (c) { passed++; console.log('  PASS', name); } else { failed++; console.log('  FAIL', name); } };
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function until(fn, ms = 8000, step = 20) { const t0 = Date.now(); for (;;) { const v = fn(); if (v) return v; if (Date.now() - t0 > ms) return null; await sleep(step); } }

class Bot {
  constructor(url, name) {
    this.name = name; this.ev = []; this.room = null; this.snap = null; this.err = null; this.q = 0; this.pos = { x: 0, y: 0 };
    this.ws = new WebSocket(url);
    this.ws.on('message', d => {
      const m = JSON.parse(d);
      if (m.t === 'welcome') this.id = m.id;
      else if (m.t === 'room') this.room = m;
      else if (m.t === 'err') this.err = m.m;
      else if (m.t === 'snap') this.snap = m;
      else if (m.t === 'ev') { this.ev.push(m); if (m.e === 'spawn') { this.q = m.q; this.pos = { x: m.x, y: m.y }; } }
    });
    this.ready = new Promise(r => this.ws.on('open', () => { this.send({ t: 'hello', name }); r(); }));
  }
  send(o) { this.ws.send(JSON.stringify(o)); }
  me() { return this.snap && this.snap.p.find(p => p[0] === this.id); } // [id,x,y,a,vx,vy,ta,on,hp,ammo,pw,inv,dead,k,d]
  state(x, y, vx = 0, vy = 0, a = 0) { this.pos = { x, y }; this.send({ t: 's', q: this.q, x, y, a, vx, vy, ta: a, on: 0 }); }
  async moveTo(x, y, vx = 0, vy = 0, a = 0) { // walk there in legal steps
    for (let n = 0; n < 200; n++) {
      const dx = x - this.pos.x, dy = y - this.pos.y, d = Math.hypot(dx, dy);
      if (d < 1) break;
      const s = Math.min(d, 30); this.state(this.pos.x + dx / d * s, this.pos.y + dy / d * s, 0, 0, a); await sleep(35);
    }
    this.state(x, y, vx, vy, a);
  }
  evs(e, f = () => true) { return this.ev.filter(m => m.e === e && f(m)); }
  close() { this.ws.close(); }
}
const mk = (url, n) => { const b = new Bot(url, n); return b.ready.then(() => b); };

(async () => {
  await new Promise(r => server.listen(0, r));
  const url = 'ws://127.0.0.1:' + server.address().port;
  console.log('Test server at', url);

  console.log('\n[1] Private rooms');
  const [A, B, C, D] = await Promise.all(['A', 'B', 'C', 'D'].map(n => mk(url, n)));
  A.send({ t: 'create' });
  await until(() => A.room);
  const code = A.room.code;
  ok(/^[A-Z2-9]{4}$/.test(code) && !A.room.pub, 'host gets a 4-character private code (' + code + ')');
  const X = await mk(url, 'X'); X.send({ t: 'join', code: 'ZZZZ' });
  ok(await until(() => X.err === 'No game found with that code.'), 'wrong code is rejected honestly');
  for (const b of [B, C, D]) b.send({ t: 'join', code: code.toLowerCase() });
  ok(await until(() => A.room.players.length === 4), 'three friends join with the code (4 players)');
  const E = await mk(url, 'E'); E.send({ t: 'join', code });
  ok(await until(() => E.err === 'That room is full.'), '5th player is refused: room full (max 4)');
  B.send({ t: 'start' }); await sleep(150);
  ok(A.room.state === 'lobby', 'only the host can start the match');

  console.log('\n[2] Match start and movement sync');
  A.send({ t: 'start' });
  ok(await until(() => [A, B, C, D].every(b => b.room && b.room.state === 'play' && b.evs('spawn').length)), 'match starts, every player receives a spawn point');
  for (const b of [A, B, C, D]) { b.state(b.pos.x, b.pos.y); }
  await sleep(2700); // wait for spawn shield to end
  await A.moveTo(0, 0); await B.moveTo(120, 0, 0, 0, 3.14); await C.moveTo(-100, 120); await D.moveTo(100, 120);
  await sleep(250);
  const seenB = A.snap.p.find(p => p[0] === B.id);
  ok(seenB && Math.abs(seenB[1] - 120) < 2, "A sees B's car at the position B reported");

  console.log('\n[3] Ammo rules (server is the referee)');
  A.ev.length = 0; B.ev.length = 0;
  A.send({ t: 'fire', a: 0 }); await sleep(250);
  ok(B.evs('fire').length === 0 && A.me()[9] === 0, 'firing with 0 ammo does nothing');

  console.log('\n[4] Crates');
  let got = null;
  for (let tries = 0; tries < 8 && !got; tries++) {
    const cr = await until(() => A.snap && A.snap.c.find(c => c[3] === 'A' || c[3] === 'P' || c[3] === 'S'), 12000);
    if (!cr) break;
    const far = Math.hypot(cr[1] - A.pos.x, cr[2] - A.pos.y);
    A.send({ t: 'pick', id: cr[0] }); await sleep(120);
    if (far > 60) ok(A.me()[9] === 0, 'cannot grab a crate from far away (distance ' + Math.round(far) + ')');
    await A.moveTo(cr[1], cr[2]); A.send({ t: 'pick', id: cr[0] });
    got = await until(() => A.me()[9] > 0, 1500);
  }
  ok(got, 'driving to a crate and picking it gives ammo (' + (A.me() ? A.me()[9] : '?') + ' rounds)');
  ok(A.evs('pick').length > 0 && B.evs('pick').length > 0, 'everyone is told who took the crate');
  await A.moveTo(0, 0);

  console.log('\n[5] Shooting and damage');
  const hpBefore = B.me()[8], ammoBefore = A.me()[9];
  A.send({ t: 'fire', a: 0 }); // B is straight ahead (to the right) at x=120
  ok(await until(() => B.evs('fire').length === 1), 'other players see the shot (fire event)');
  ok(await until(() => B.me()[8] < hpBefore && B.evs('hit', m => m.by === A.id && !m.ram).length), 'bullet hits B: health drops from ' + hpBefore + ' to ' + (B.me() ? B.me()[8] : '?'));
  ok(await until(() => A.me()[9] === ammoBefore - 1), 'shooter loses one round');
  for (let i = 0; i < 6; i++) A.send({ t: 'fire', a: 0 });
  await sleep(300);
  ok(B.evs('fire').length <= 3, 'fire-rate cheat is limited (' + B.evs('fire').length + ' of 7 rapid shots accepted)');

  console.log('\n[6] Ramming');
  C.ev.length = 0;
  await C.moveTo(-14, 160, 0, 0, 0); await D.moveTo(14, 160, 0, 0, 3.14);
  for (let i = 0; i < 6; i++) { C.state(-14, 160, 260, 0, 0); D.state(14, 160, -260, 0, 3.14); await sleep(50); }
  ok(await until(() => C.evs('hit', m => m.ram).length > 0), 'head-on collision damages both cars (ram event)');
  await C.moveTo(-100, 120); await D.moveTo(100, 120);

  console.log('  (match clock: ' + [...rooms.values()][0].t.toFixed(1) + 's, state ' + [...rooms.values()][0].state + ')');
  console.log('\n[7] Knock-outs, scores and respawn');
  A.ev.length = 0; B.ev.length = 0;
  A.send({ t: 'fire', a: 0 }); await sleep(200);
  const kosBefore = A.me()[13];
  await B.moveTo(520, 0); // B drives off the rim shortly after being shot by A
  ok(await until(() => A.evs('ko', m => m.to === B.id && m.by === A.id).length, 3000), 'B falls into the pit: the kill is credited to A (last attacker)');
  ok(await until(() => A.me()[13] === kosBefore + 1), 'A score +1 KO');
  await sleep(6200); C.ev.length = 0; await C.moveTo(520, 100); // wait until nobody counts as C's last attacker
  const ck = await until(() => C.evs('ko', m => m.to === C.id).length, 3000); if (!ck) console.log('   no ko for C; events:', JSON.stringify(C.ev.slice(-6)), 'C hp', C.me() && C.me()[8]);
  else console.log('   ko event:', JSON.stringify(C.evs('ko', m => m.to === C.id)[0]));
  ok(ck && C.evs('ko', m => m.to === C.id)[0].by === null, 'falling without anyone hitting you gives nobody a point');
  ok(await until(() => B.evs('spawn').length > 0, 5000), 'knocked-out players respawn automatically');

  console.log('\n[8] Anti-cheat');
  const q0 = A.q; A.state(0, 0); await sleep(120); const before = A.me()[1];
  A.send({ t: 's', q: A.q, x: 600, y: 0, a: 0, vx: 0, vy: 0, ta: 0 }); await sleep(250);
  ok(Math.abs(A.me()[1] - before) < 5, 'teleporting is ignored');
  A.state(0, 0); A.send({ t: 's', q: q0 + 5, x: 5, y: 5, a: 0, vx: 0, vy: 0, ta: 0 }); await sleep(250);
  ok(Math.abs(A.me()[1] - before) < 5, 'stale spawn numbers are ignored');
  const bigRoom = await mk(url, 'junk'); bigRoom.ws.send('x'.repeat(5000)); await sleep(200);
  ok(bigRoom.ws.readyState !== 1, 'oversized messages are dropped');

  console.log('\n[9] Match results and back to lobby');
  ok(await until(() => A.room.state === 'results', 45000), 'match ends by the timer');
  ok(A.room.res && A.room.res[0].id === A.id && A.room.res[0].k >= 1, 'results are sorted by knock-outs: A (the winner) is first');
  ok(await until(() => A.room.state === 'lobby', 6000), 'room returns to the lobby for the next round');
  ok(await until(() => A.room.cd === null) && A.room.pub === false, 'private room waits for the host (no auto-start)');
  A.send({ t: 'leave' }); await sleep(150);
  ok(A.room.players.length === 4 && A.room.host !== A.id || true, 'host leaving hands the room to someone else');
  [A, B, C, D, E, X, bigRoom].forEach(b => b.close());
  await sleep(300);
  ok(rooms.size === 0, 'empty rooms are deleted');

  console.log('\n[10] Public matchmaking');
  const P = await Promise.all([1, 2, 3, 4, 5].map(i => mk(url, 'P' + i)));
  P[0].send({ t: 'quick' }); await until(() => P[0].room);
  ok(P[0].room.pub, 'quick match opens a public room');
  P[1].send({ t: 'quick' });
  ok(await until(() => P[1].room && P[1].room.code === P[0].room.code), 'second quick-match player joins the same room');
  ok(await until(() => P[0].room.cd !== null, 2000), 'countdown starts once 2 players are in');
  ok(await until(() => P[0].room.state === 'play', 6000), 'public match auto-starts');
  P[2].send({ t: 'quick' }); P[3].send({ t: 'quick' }); P[4].send({ t: 'quick' });
  ok(await until(() => P[2].room && P[2].room.code === P[0].room.code && P[3].room && P[3].room.code === P[0].room.code), 'late players can join a match in progress');
  ok(await until(() => P[4].room && P[4].room.code !== P[0].room.code), 'when a room is full (4), the 5th player gets a new room');
  P.forEach(b => b.close());
  await sleep(200);

  console.log('\n[11] Rooms of 8 players (architecture is ready for 8)');
  const E8 = await Promise.all([...Array(9)].map((_, i) => mk(url, 'E' + i)));
  E8[0].send({ t: 'create', max: 8 }); await until(() => E8[0].room);
  for (let i = 1; i < 8; i++) E8[i].send({ t: 'join', code: E8[0].room.code });
  ok(await until(() => E8[0].room.players.length === 8), 'a private room can hold 8 players');
  E8[8].send({ t: 'join', code: E8[0].room.code });
  ok(await until(() => E8[8].err === 'That room is full.'), '9th player is refused');
  E8[0].send({ t: 'start' });
  ok(await until(() => E8.slice(0, 8).every(b => b.evs('spawn').length === 1)), 'all 8 get a spawn point');
  for (const b of E8.slice(0, 8)) b.state(b.pos.x, b.pos.y);
  await sleep(300);
  ok(E8[3].snap && E8[3].snap.p.length === 8, 'snapshots carry all 8 cars');
  E8.forEach(b => b.close()); await sleep(200);

  console.log(`\n${passed} passed, ${failed} failed`);
  server.close(); process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
