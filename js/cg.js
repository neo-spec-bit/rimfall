/*
  CRAZYGAMES SDK WRAPPER
  ----------------------
  Everything the game needs from the CrazyGames HTML5 SDK (v3) lives here, so game.js stays clean.
  Every call is wrapped so the game also runs normally outside CrazyGames (on localhost, itch.io,
  your own site...): without the SDK, ads are skipped and saving uses localStorage only.

  Docs: https://docs.crazygames.com/sdk/html5-v3/
*/
(function () {
  const cfg = window.RIMFALL_CONFIG || {};
  const CG = {
    sdk: null,            // the real SDK object once it initialised (null = standalone mode)
    env: 'none',          // 'crazygames' | 'local' | 'disabled' | 'none'
    muted: false,         // CrazyGames asked us to mute (game.settings.muteAudio)
    adblock: false,
    busy: false,          // true while an ad is being requested / is playing
    lastAd: 0,
    hooks: { adStart() {}, adEnd() {} },
    onMute: null,
    _playing: false,

    /* Call once at start. Resolves even if the SDK is missing or blocked. */
    async init() {
      const g = window.CrazyGames;
      if (!g || !g.SDK) return;
      try {
        await Promise.race([g.SDK.init(), new Promise((_, rej) => setTimeout(() => rej(new Error('SDK init timeout')), 9000))]);
        this.env = g.SDK.environment || 'none';
        if (this.env !== 'crazygames' && this.env !== 'local') return; // 'disabled' = not on CrazyGames/localhost
        this.sdk = g.SDK;
        try { this.muted = !!this.sdk.game.settings.muteAudio; this.sdk.game.addSettingsChangeListener(s => { this.muted = !!s.muteAudio; this.onMute && this.onMute(this.muted); }); } catch (e) {}
        try { this.adblock = !!(await this.sdk.ad.hasAdblock()); } catch (e) {}
      } catch (e) { console.warn('[CG] SDK not available, running standalone:', e.message); this.sdk = null; }
    },

    /* Loading + gameplay events (CrazyGames uses these to measure load time and play time) */
    loading(on) { try { this.sdk && (on ? this.sdk.game.loadingStart() : this.sdk.game.loadingStop()); } catch (e) {} },
    /* Idempotent: safe to call every frame. true = the player is actively playing right now. */
    playing(on) {
      if (on === this._playing) return;
      this._playing = on;
      try { this.sdk && (on ? this.sdk.game.gameplayStart() : this.sdk.game.gameplayStop()); } catch (e) {}
    },
    happy() { try { this.sdk && this.sdk.game.happytime(); } catch (e) {} },

    /* ---------- Ads ---------- */
    adsOK() { return !!this.sdk && !this.adblock; },
    _show(type) {
      if (!this.adsOK() || this.busy) return Promise.resolve(false);
      this.busy = true;
      return new Promise(resolve => {
        let started = false, done = false;
        const end = ok => {
          if (done) return; done = true; clearTimeout(guard);
          this.busy = false;
          if (started) this.hooks.adEnd();   // un-pause + un-mute
          resolve(ok);
        };
        const guard = setTimeout(() => { if (!started) end(false); }, 15000); // an ad that never starts must not freeze the game
        try {
          this.sdk.ad.requestAd(type, {
            adStarted: () => { started = true; this.hooks.adStart(); },   // pause + mute
            adFinished: () => end(true),
            adError: () => end(false),                                    // also fires when no ad is available
          });
        } catch (e) { end(false); }
      });
    },
    /* Midgame ad at a natural break. Resolves when the break is over (ad shown, skipped or unavailable). */
    async midgame() {
      if (Date.now() - this.lastAd < (cfg.MIDGAME_MIN_SECONDS ?? 120) * 1000) return false;
      const ok = await this._show('midgame');
      if (ok) this.lastAd = Date.now();
      return ok;
    },
    /* Rewarded ad. Resolves true ONLY if the ad was watched to the end. Give the reward only then. */
    rewarded() { return this._show('rewarded'); },

    /* ---------- Multiplayer room data / invites ---------- */
    room(code, joinable) {
      try { this.sdk && this.sdk.game.updateRoom({ roomId: code, isJoinable: !!joinable, inviteParams: { roomName: code } }); } catch (e) {}
    },
    leftRoom() { try { this.sdk && this.sdk.game.leftRoom(); } catch (e) {} },
    inviteLink(code) {
      try { if (this.sdk) return this.sdk.game.inviteLink({ roomName: code }); } catch (e) {}
      return location.origin + location.pathname + '?roomName=' + code;
    },
    inviteRoom() { // room code if the game was opened from an invite link / friend join
      let c = null;
      try { c = this.sdk && this.sdk.game.getInviteParam('roomName'); } catch (e) {}
      if (!c) { try { c = new URLSearchParams(location.search).get('roomName'); } catch (e) {} }
      return c ? String(c).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4) : null;
    },
    get instantMP() { try { return !!(this.sdk && this.sdk.game.isInstantMultiplayer); } catch (e) { return false; } },
    onJoinRoom(cb) { try { this.sdk && this.sdk.game.addJoinRoomListener(p => { const c = p && (p.roomName || p.roomId); if (c) cb(String(c).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4)); }); } catch (e) {} },
    async username() {
      try { if (this.sdk && this.sdk.user.isUserAccountAvailable) { const u = await this.sdk.user.getUser(); return u && u.username; } } catch (e) {}
      return null;
    },
  };

  /* ---------- Saving: CrazyGames Data API (account-synced) with a localStorage fallback ---------- */
  const KEY = 'rimfall.save.v1';
  const Save = {
    d: { v: 1, ts: 0, best: 0, runs: 0, score: 0, matches: 0, kos: 0, cam: 3, muted: false },
    load() {
      const read = fn => { try { const r = fn(); if (r) { const o = JSON.parse(r); if (o && typeof o === 'object') return o; } } catch (e) {} return null; };
      const a = read(() => CG.sdk && CG.sdk.data.getItem(KEY)), b = read(() => localStorage.getItem(KEY));
      const pick = a && b ? ((a.ts || 0) >= (b.ts || 0) ? a : b) : (a || b);   // newest wins
      if (pick) Object.assign(this.d, pick);
      try { const old = +localStorage.getItem('rimfall-best'); if (old > this.d.best) this.d.best = old; } catch (e) {} // very old saves
    },
    write() { clearTimeout(this._t); this._t = setTimeout(() => this.flush(), 400); },   // batches rapid changes
    flush() {
      clearTimeout(this._t); this.d.ts = Date.now();
      const s = JSON.stringify(this.d);
      try { CG.sdk && CG.sdk.data.setItem(KEY, s); } catch (e) {}
      try { localStorage.setItem(KEY, s); } catch (e) {}
    },
  };
  addEventListener('pagehide', () => Save.flush());
  document.addEventListener('visibilitychange', () => { if (document.hidden) Save.flush(); });

  window.CG = CG; window.Save = Save;
})();
