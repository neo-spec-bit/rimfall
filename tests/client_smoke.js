'use strict';
/*
  CLIENT SMOKE TEST (no real browser needed)
  Loads the real index.html + js/cg.js + js/net.js + js/game.js inside a simulated browser (jsdom),
  with a MOCK CrazyGames SDK and a stubbed 3D engine, and plays against the real multiplayer server.
  It checks the SDK lifecycle, ads, pause/mute, saving and the multiplayer menus/flow.
  Run from the project root:  node tests/client_smoke.js   (needs: npm install jsdom --no-save)
*/
const path = require('path'), fs = require('fs'), vm = require('vm');
const ROOT = path.resolve(__dirname, '..');
const { JSDOM, VirtualConsole } = require(path.join(ROOT, 'tests/node_modules/jsdom'));
process.env.MATCH_SEC = '40'; process.env.RESULTS_SEC = '6'; process.env.COUNTDOWN = '2';
const { server } = require(path.join(ROOT, 'server/server.js'));

let passed = 0, failed = 0;
const ok = (c, n) => { c ? passed++ : failed++; console.log(c ? '  PASS' : '  FAIL', n); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function until(fn, ms = 6000) { const t0 = Date.now(); for (;;) { let v; try { v = fn(); } catch (e) {} if (v) return v; if (Date.now() - t0 > ms) return null; await sleep(25); } }

function mkProxy() { // stands in for three.js / canvas / audio objects: accepts any call
  const t = function () {};
  return new Proxy(t, {
    get(t, k) { if (k === Symbol.toPrimitive) return () => 0; if (typeof k === 'symbol' || k === 'then') return undefined; if (!(k in t)) t[k] = mkProxy(); return t[k]; },
    set(t, k, v) { t[k] = v; return true; }, apply() { return mkProxy(); }, construct() { return mkProxy(); },
  });
}
function mockSDK(o = {}) {
  const log = [], store = new Map(o.store || []); let muteCb = null;
  const sdk = {
    environment: 'local', init: async () => { log.push('init'); },
    game: {
      settings: { muteAudio: false }, addSettingsChangeListener: cb => { muteCb = cb; },
      loadingStart: () => log.push('loadingStart'), loadingStop: () => log.push('loadingStop'),
      gameplayStart: () => log.push('gameplayStart'), gameplayStop: () => log.push('gameplayStop'), happytime: () => log.push('happytime'),
      updateRoom: r => log.push(['updateRoom', r]), leftRoom: () => log.push('leftRoom'),
      inviteLink: p => 'https://crazygames.test/?roomName=' + p.roomName, getInviteParam: k => (o.invite && k === 'roomName' ? o.invite : null),
      isInstantMultiplayer: false, addJoinRoomListener: cb => { sdk._join = cb; },
    },
    ad: { hasAdblock: async () => !!o.adblock, requestAd: (type, cb) => { log.push(['ad', type]); sdk._ad = { type, cb }; } },
    data: { getItem: k => (store.has(k) ? store.get(k) : null), setItem: (k, v) => { store.set(k, v); }, removeItem: k => store.delete(k) },
    user: { isUserAccountAvailable: false },
  };
  return { sdk, log, store, mute: m => muteCb && muteCb({ muteAudio: m }) };
}
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8').replace(/<script[\s\S]*?<\/script>/g, '');
const errors = [];
async function client(name, o = {}) {
  const vc = new VirtualConsole(); vc.on('jsdomError', e => errors.push(name + ': ' + e.message + ' ' + ((e.detail && e.detail.stack) || '').split('\n').slice(0, 3).join(' | ')));
  const dom = new JSDOM(html, { url: 'http://localhost/', pretendToBeVisual: true, runScripts: 'outside-only', virtualConsole: vc });
  const w = dom.window;
  w.HTMLCanvasElement.prototype.getContext = () => mkProxy();
  w.matchMedia = () => ({ matches: false }); w.AudioContext = function () { return mkProxy(); }; w.THREE = mkProxy();
  const mock = mockSDK(o); if (o.sdk !== false) w.CrazyGames = { SDK: mock.sdk };
  w.RIMFALL_CONFIG = { SERVER_URL: o.url || 'ws://127.0.0.1:' + server.address().port, MIDGAME_MIN_SECONDS: 0 };
  const ctx = dom.getInternalVMContext();
  for (const f of ['js/cg.js', 'js/net.js', 'js/game.js']) new vm.Script(fs.readFileSync(path.join(ROOT, f), 'utf8'), { filename: f }).runInContext(ctx);
  const c = { w, mock, name, ev: code => vm.runInContext(code, ctx), $: id => w.document.getElementById(id) };
  c.click = id => c.$(id).click();
  await sleep(150); return c;
}
const text = (c, id) => c.$(id).textContent;

(async () => {
  await new Promise(r => server.listen(0, r));

  console.log('\n[A] CrazyGames SDK: lifecycle, saving, pause, mute');
  const S = await client('solo');
  ok(S.mock.log.includes('init') && S.mock.log.includes('loadingStart') && S.mock.log.includes('loadingStop'), 'SDK initialised, loadingStart/loadingStop sent');
  ok(S.mock.log.indexOf('loadingStart') < S.mock.log.indexOf('loadingStop'), 'loadingStart comes before loadingStop');
  S.click('go'); await sleep(400);
  ok(S.ev("game.state==='play'&&mode==='solo'"), 'first solo game starts immediately (no ad before the first game)');
  ok(!S.mock.log.some(l => l[0] === 'ad'), 'no advertisement was requested at the start');
  ok(S.mock.log.includes('gameplayStart'), 'gameplayStart sent when play begins');
  const t1 = S.ev('game.time'); S.ev("Pause.set('ad',true)"); await sleep(120); const t2 = S.ev('game.time'); await sleep(300); const t3 = S.ev('game.time');
  ok(t3 === t2 && S.mock.log.includes('gameplayStop'), 'an ad pauses the simulation and sends gameplayStop');
  ok(!S.$('shield').hidden, 'input is blocked behind the ad shield');
  S.ev("Pause.set('ad',false)"); await sleep(300);
  ok(S.ev('game.time') > t3 && S.mock.log.lastIndexOf('gameplayStart') > S.mock.log.lastIndexOf('gameplayStop'), 'after the ad the game resumes and sends gameplayStart');
  Object.defineProperty(S.w.document, 'hidden', { get: () => true, configurable: true }); S.w.document.dispatchEvent(new S.w.Event('visibilitychange'));
  const t4 = S.ev('game.time'); await sleep(250);
  ok(S.ev('game.time') === t4, 'switching tabs pauses a solo game');
  Object.defineProperty(S.w.document, 'hidden', { get: () => false, configurable: true }); S.w.document.dispatchEvent(new S.w.Event('visibilitychange')); await sleep(200);
  ok(S.ev('game.time') > t4, 'coming back resumes it');
  S.mock.mute(true); ok(S.ev('muted') === true, 'CrazyGames muteAudio=true mutes the game'); S.mock.mute(false); ok(S.ev('muted') === false, 'and un-mutes it');
  S.ev('keys.up=1'); S.w.dispatchEvent(new S.w.Event('blur')); ok(S.ev('keys.up') === 0, 'keys are released when the window loses focus');

  console.log('\n[B] Game over, rewarded and midgame ads, saving');
  S.ev('game.score=500;kill(player)'); await until(() => S.ev("game.state==='over'"), 3000);
  ok(S.ev("game.state==='over'") && !S.$('ov').hidden, 'dying shows the game-over screen');
  ok(S.mock.log.lastIndexOf('gameplayStop') > S.mock.log.lastIndexOf('gameplayStart'), 'gameplayStop is sent on death');
  const saved = JSON.parse(S.mock.store.get('rimfall.save.v1') || '{}');
  await sleep(600);
  const saved2 = JSON.parse(S.mock.store.get('rimfall.save.v1') || '{}');
  ok(saved2.best === 500 && saved2.runs === 1, 'progress saved through the CrazyGames Data API (best 500, 1 run)');
  ok(JSON.parse(S.w.localStorage.getItem('rimfall.save.v1')).best === 500, 'and mirrored to localStorage as a fallback');
  ok(!S.$('rv').hidden, 'revive (rewarded ad) is offered');
  S.click('rv'); await sleep(50);
  ok(S.mock.sdk._ad && S.mock.sdk._ad.type === 'rewarded', 'revive requests a REWARDED ad');
  ok(S.ev("game.state==='over'"), 'no reward before the ad finishes');
  S.mock.sdk._ad.cb.adError(); await sleep(100);
  ok(S.ev("game.state==='over'&&player.dead"), 'ad error / no fill: the reward is NOT granted');
  S.click('rv'); await sleep(50); S.mock.sdk._ad.cb.adStarted(); await sleep(50);
  ok(S.ev("Pause.r.has('ad')") && !S.$('shield').hidden, 'game paused and blocked while the ad plays');
  ok(S.ev("game.state==='over'"), 'still no reward while the ad is playing');
  S.mock.sdk._ad.cb.adFinished(); await sleep(200);
  ok(S.ev("game.state==='play'&&!player.dead&&player.hp===player.max&&game.revived"), 'ad watched to the end: reward granted (revived, full armor)');
  ok(!S.ev("Pause.any()"), 'game un-paused after the ad');
  S.ev('kill(player)'); await until(() => S.ev("game.state==='over'"), 3000);
  ok(S.$('rv').hidden, 'revive can only be used once per run');
  S.mock.log.length = 0; S.click('go'); await sleep(50);
  ok(S.mock.sdk._ad && S.mock.sdk._ad.type === 'midgame' && S.ev("game.state==='over'"), 'next run: a MIDGAME ad is requested at the natural break (game not started yet)');
  S.mock.sdk._ad.cb.adStarted(); await sleep(30); S.mock.sdk._ad.cb.adFinished(); await sleep(250);
  ok(S.ev("game.state==='play'&&mode==='solo'"), 'after the midgame ad the new run starts');
  S.mock.sdk._ad = null; S.ev('kill(player)'); await until(() => S.ev("game.state==='over'"), 3000); S.click('go'); await sleep(50);
  S.mock.sdk._ad.cb.adError(); await sleep(250);
  ok(S.ev("game.state==='play'"), 'if no ad is available the game just continues (never stuck)');
  S.click('cb'); await sleep(700);
  const again = await client('solo2', { store: [...S.mock.store] });
  ok(again.ev('best') === 500 && again.ev('camMode') === 0, 'a new session restores best score and camera setting');
  const ab = await client('adblock', { adblock: true }); ab.click('go'); await sleep(200); ab.ev('kill(player)'); await until(() => ab.ev("game.state==='over'"), 3000);
  ok(ab.$('rw').hidden && ab.$('rv').hidden, 'with an ad blocker, reward buttons are hidden and the game still works');
  ab.click('go'); await sleep(200);
  ok(ab.ev("game.state==='play'") && !ab.mock.log.some(l => l[0] === 'ad'), 'no ad request is made when an ad blocker is detected');
  const sa = await client('standalone', { sdk: false }); sa.click('go'); await sleep(300);
  ok(sa.ev("game.state==='play'") && sa.$('rw').hidden, 'runs without the CrazyGames SDK (standalone / localhost)');
  const nc = await client('noserver', { url: 'wss://YOUR-SERVER.example.com' });
  ok(nc.$('gl').disabled && /not available/.test(text(nc, 'on')), 'online button is disabled and says so when no server address is configured');

  console.log('\n[C] Online multiplayer: rooms, lobby, match');
  const P1 = await client('P1'), P2 = await client('P2');
  P1.click('gl'); P1.click('hb');
  await until(() => /^Code [A-Z2-9]{4}$/.test(text(P1, 'hc')));
  const code = text(P1, 'hc').slice(5);
  ok(!P1.$('rl').hidden && /at least 2 players/.test(text(P1, 'rs')) && P1.$('hs').disabled, 'host sees the room code and cannot start alone (' + code + ')');
  ok(P1.mock.log.some(l => l[0] === 'updateRoom' && l[1].roomId === code && l[1].isJoinable === true), 'room is announced to CrazyGames (updateRoom, joinable)');
  P2.click('gl'); P2.click('jb'); P2.$('ci').value = 'zzzz'; P2.click('jg');
  ok(await until(() => /No game found/.test(text(P2, 'om-msg'))), 'wrong code shows an honest error');
  P2.$('ci').value = code.toLowerCase(); P2.click('jg');
  ok(await until(() => P2.$('pl').children.length === 2 && P1.$('pl').children.length === 2), 'friend joins with the code; both lobbies list 2 players');
  ok(await until(() => !P1.$('hs').hidden && !P1.$('hs').disabled), 'host can now start; the joiner cannot');
  ok(P2.$('hs').hidden && /Waiting for the host/.test(text(P2, 'rs')), 'joiner is told to wait for the host');
  P1.click('iv'); await sleep(100);
  ok(/crazygames\.test\/\?roomName=/.test(text(P1, 'rs')), 'invite link comes from the CrazyGames SDK (inviteLink)');
  P1.click('hs');
  ok(await until(() => [P1, P2].every(c => c.ev("mode==='online'&&game.state==='play'&&!player.dead"))), 'match starts for both; server spawn points received');
  ok(P1.mock.log.lastIndexOf('gameplayStart') > P1.mock.log.lastIndexOf('gameplayStop'), 'gameplayStart sent at match start');
  await sleep(1500);
  const seen = P1.ev('rem.length') === 1 && Math.hypot(P1.ev('rem[0].x') - P2.ev('player.x'), P1.ev('rem[0].y') - P2.ev('player.y')) < 40;
  ok(seen, "each player sees the other's real car at the position it reported");
  ok(P1.ev('rem[0].nick').length > 0 && P1.ev('player.ammo') === 0, 'remote car has a name; you start with no ammo');

  // drive P1 to an ammo crate (moving in legal steps, like a real car would)
  const drive = async (c, x, y) => { for (let i = 0; i < 200; i++) { const dx = x - c.ev('player.x'), dy = y - c.ev('player.y'), d = Math.hypot(dx, dy); if (d < 6) break; const s = Math.min(d, 22); c.ev(`player.x+=${dx / d * s};player.y+=${dy / d * s}`); await sleep(30); } };
  let gotAmmo = false;
  for (let tries = 0; tries < 6 && !gotAmmo; tries++) {
    const cr = await until(() => P1.ev('Net.crates').find(c => c.ty !== 'H'), 12000); if (!cr) break;
    await drive(P1, cr.x, cr.y); gotAmmo = await until(() => P1.ev('player.ammo') > 0, 1500);
  }
  ok(gotAmmo, 'driving over a crate gives ammo, confirmed by the server (' + P1.ev('player.ammo') + ' rounds)');
  await sleep(2600); // spawn shields end
  await drive(P2, P1.ev('player.x') + 110, P1.ev('player.y'));
  const hp0 = P2.ev('player.hp'), am0 = P1.ev('player.ammo');
  P1.ev('keys.fire=1'); await sleep(900); P1.ev('keys.fire=0');
  ok(P1.ev('player.ammo') < am0, 'shooting uses ammo');
  ok(P2.ev('player.hp') < hp0, 'P2 is hit by P1 bullets: armor ' + hp0 + ' -> ' + P2.ev('player.hp') + ' (damage decided by the server)');
  ok(P2.ev('bul.length') >= 0 && P2.ev('rem[0].mf') !== undefined, "P2 sees P1's shots");

  console.log('\n[D] Match results and leaving');
  ok(await until(() => /Match over/.test(text(P1, 'ot')) && !P1.$('ov').hidden, 40000), 'match ends: results screen appears');
  ok(/1\./.test(text(P1, 'pl')) && P1.$('pl').children.length === 2, 'results list both players');
  ok(P1.ev('Save.d.matches') === 1, 'the finished match is saved to progress');
  await sleep(150);
  ok(P1.mock.log.lastIndexOf('gameplayStop') > P1.mock.log.lastIndexOf('gameplayStart'), 'gameplayStop sent when the match ends');
  ok(await until(() => /Everyone ready/.test(text(P1, 'rs')), 6000), 'room goes back to the lobby for the next round');
  const P3 = await client('P3', { invite: code });
  ok(await until(() => P3.$('pl').children.length === 3 && !P3.$('rl').hidden, 4000), 'opening the game from a friend invite joins the room automatically');
  P2.click('ob'); await sleep(200);
  ok(P2.mock.log.includes('leftRoom') && !P2.$('om').hidden === false, 'leaving tells CrazyGames (leftRoom) and returns to the main menu');
  ok(await until(() => P1.$('pl').children.length === 2), 'the room list updates for everyone left');
  P3.ev('Net.ws.close()');
  ok(await until(() => /Lost connection/.test(text(P3, 'on')), 3000), 'connection loss is reported and the player is returned to the menu');

  console.log('\n[E] Runtime errors');
  ok(errors.length === 0, 'no JavaScript errors in any client' + (errors.length ? ': ' + errors.slice(0, 3).join(' // ') : ''));
  console.log(`\n${passed} passed, ${failed} failed`);
  server.close(); process.exit(failed ? 1 : 0);
})().catch(e => { console.error('TEST CRASH', e); process.exit(1); });
