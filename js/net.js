/*
  NETWORK CLIENT
  --------------
  Talks to server/server.js over a WebSocket. It only does networking: it keeps the latest
  snapshot data and calls the handlers game.js registers with Net.on(...). No fake players:
  every car you see in an online match belongs to a real connected player.
*/
(function () {
  const cfg = window.RIMFALL_CONFIG || {};
  const Net = {
    url: cfg.SERVER_URL || '', ws: null, ready: false, id: null, name: '', cfg: null,
    room: null,                 // latest room info from the server (code, players, state, ...)
    players: new Map(),         // id -> {id,name,i}
    snap: new Map(),            // id -> latest car state from the server
    crates: [], R: 400, tl: 0, q: 0,
    h: {}, _conn: null, _st: 0, _pend: new Map(),

    configured() { return !!this.url && !/YOUR-SERVER/i.test(this.url); },
    on(type, fn) { this.h[type] = fn; },
    emit(type, a) { try { this.h[type] && this.h[type](a); } catch (e) { console.error('[Net] handler', type, e); } },

    /* Wakes a sleeping free server (Render free plans sleep after 15 min). Safe to call any time. */
    wake() {
      try { if (typeof fetch === 'function' && this.configured()) fetch(this.url.replace(/^wss:/, 'https:').replace(/^ws:/, 'http:') + '/health', { mode: 'no-cors', cache: 'no-store' }).catch(() => {}); } catch (e) {}
    },
    /* Connects, retrying for up to ~80 s so a sleeping server has time to wake up.
       onWait(seconds) lets the game show "waking up the server..." */
    connect(onWait) {
      if (this.ready) return Promise.resolve();
      if (this._conn) return this._conn;
      this.wake();
      this._conn = (async () => {
        const t0 = Date.now(); let err;
        while (Date.now() - t0 < 80000) {
          try { await this._try(10000); return; } catch (e) { err = e; if (onWait) onWait(Math.round((Date.now() - t0) / 1000)); await new Promise(r => setTimeout(r, 2500)); }
        }
        this._conn = null; throw err || new Error('timeout');
      })();
      return this._conn;
    },
    _try(ms) {
      return new Promise((resolve, reject) => {
        let ws; try { ws = new WebSocket(this.url); } catch (e) { return reject(e); }
        const timer = setTimeout(() => { try { ws.close(); } catch (e) {} }, ms);
        ws.onopen = () => { this.ws = ws; ws.send(JSON.stringify({ t: 'hello', name: this.name })); };
        ws.onmessage = ev => {
          let m; try { m = JSON.parse(ev.data); } catch (e) { return; }
          if (m.t === 'welcome') { clearTimeout(timer); this.id = m.id; this.cfg = m.cfg; this.ready = true; resolve(); return; }
          this._msg(m);
        };
        ws.onclose = () => {
          clearTimeout(timer);
          const was = this.ready;
          if (was) { this.ready = false; this._conn = null; this.ws = null; this.room = null; this.snap.clear(); this.crates = []; this.emit('close'); }
          else reject(new Error('connection failed'));
        };
        ws.onerror = () => {};
      });
    },
    _msg(m) {
      switch (m.t) {
        case 'room':
          this.room = m; this.players = new Map(m.players.map(p => [p.id, p]));
          this.emit('room', m); break;
        case 'snap': {
          this.R = m.R; this.tl = m.tl; const now = performance.now(), seen = new Set();
          this.crates = m.c.map(c => ({ id: c[0], x: c[1], y: c[2], ty: c[3], n: c[4] }));
          for (const a of m.p) {
            seen.add(a[0]);
            this.snap.set(a[0], { id: a[0], x: a[1], y: a[2], a: a[3], vx: a[4], vy: a[5], ta: a[6], on: a[7], hp: a[8], ammo: a[9], pw: a[10], inv: a[11], dead: a[12], k: a[13], d: a[14], rt: now });
          }
          for (const id of [...this.snap.keys()]) if (!seen.has(id)) this.snap.delete(id);
          this.emit('snap'); break;
        }
        case 'ev': if (m.e === 'spawn') this.q = m.q; this.emit('ev', m); break;
        case 'err': this.emit('err', m.m); break;
        case 'left': this.room = null; this.snap.clear(); this.crates = []; break;
      }
    },
    send(o) { if (this.ws && this.ws.readyState === 1) this.ws.send(JSON.stringify(o)); },

    quick() { this.send({ t: 'quick' }); },
    create() { this.send({ t: 'create' }); },
    join(code) { this.send({ t: 'join', code }); },
    start() { this.send({ t: 'start' }); },
    leave() { this.send({ t: 'leave' }); this.room = null; this.snap.clear(); this.crates = []; },
    fire(a) { this.send({ t: 'fire', a: +a.toFixed(3) }); },
    pick(id) { const n = performance.now(); if ((this._pend.get(id) || 0) > n) return; this._pend.set(id, n + 600); this.send({ t: 'pick', id }); },
    /* my car's state, 20 times per second */
    sendState(p, dt) {
      this._st -= dt; if (this._st > 0 || p.dead) return; this._st = .05;
      this.send({ t: 's', q: this.q, x: +p.x.toFixed(1), y: +p.y.toFixed(1), a: +p.a.toFixed(3), vx: Math.round(p.vx), vy: Math.round(p.vy), ta: +p.ta.toFixed(2), on: p.on ? 1 : 0 });
    },
    clock() { const s = Math.max(0, this.tl | 0); return ((s / 60) | 0) + ':' + String(s % 60).padStart(2, '0'); },
  };
  window.Net = Net;
})();
