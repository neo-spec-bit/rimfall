# Rimfall – CrazyGames build

A 3D car-combat arena (ram rivals off a shrinking platform, collect ammo crates, shoot with roof guns).
This folder is your game **prepared for CrazyGames**: SDK, ads, saving, and real online multiplayer.

> **Read this first – what is finished and what needs YOU**
> * Finished and tested: CrazyGames SDK integration, ads (midgame + rewarded), pause/mute, saving, the multiplayer
>   **server** and the multiplayer **client** (tested together with 39 server checks + 59 client checks).
> * **Needs you:** the multiplayer server must be hosted somewhere (Step 1). Until you put its address into
>   `js/config.js` (Step 2), the **Online derby button is switched off** and says so. Solo mode works without it.
> * **Not testable by me:** the real CrazyGames SDK (it only runs on crazygames.com/localhost) and a real phone/desktop
>   browser. I tested against a faithful mock of the SDK. Do the 10-minute check in "Step 4".

---------------------------------------------------------------------------------------------------

## 1. What is in the folder

```
index.html           the game page (this is what CrazyGames opens)
css/                 styles + local fonts
js/config.js         ★ the only file you normally edit (server address)
js/cg.js             CrazyGames SDK: loading, gameplay events, ads, saving, invites
js/net.js            talks to the multiplayer server
js/game.js           the game itself (your original code, patched)
vendor/three.min.js  3D engine (three.js r128, bundled so nothing is loaded from the internet except the SDK)
fonts/               fonts (bundled)
server/              ★ the multiplayer server (Node.js) – you host this
tests/               automated tests
```

## 2. Run it on your computer

You need **Node.js 18+** (https://nodejs.org). Open a terminal in this folder.

```bash
# Terminal 1 – the multiplayer server
cd server
npm install
npm start                      # prints: Rimfall server listening on port 8080

# Terminal 2 – the game (any simple web server works)
npx serve .                    # or: python3 -m http.server 3000
```
Open http://localhost:3000 (use `localhost`, not your network IP). Solo works at once. For multiplayer open the page in
**two browser tabs**: tab 1 → *Online derby → Create private room*, tab 2 → *Join with code*.
On `localhost` the game automatically uses `ws://localhost:8080`.

## 3. Publishing step by step

### Step 1 – Host the multiplayer server (needed for online play)
The server is a tiny Node.js program (`server/server.js`). It must run 24/7 on the internet with **HTTPS/WSS** (CrazyGames
pages are secure, so they can only connect to `wss://` addresses). Easiest options:

**Option A – Render.com (simplest, no command line)**
1. Put the `server/` folder in a GitHub repository (the repository root should contain `package.json` and `server.js`).
2. Render → *New + → Web Service* → connect the repository.
3. Build command `npm install`, start command `npm start`. Choose an always-on plan (free plans go to sleep, which makes
   the first player wait ~30–60 s).
4. When it is live you get an address like `https://rimfall-xyz.onrender.com`. Your WebSocket address is the same with
   `wss://`: `wss://rimfall-xyz.onrender.com`. Check `https://rimfall-xyz.onrender.com/health` shows `{"ok":true,...}`.

**Option B – Fly.io** (`fly launch` inside `server/` – it uses the included `Dockerfile`; `fly deploy`).
**Option C – your own VPS**: `npm install`, run with `pm2 start server.js`, put Caddy/nginx in front for TLS (wss).

Cost/accounts: a hosting account (a small always-on instance is roughly a few dollars per month). Nothing else is needed.
Settings (optional environment variables): see `server/.env.example` (room size up to 8, match length, etc.).

### Step 2 – Tell the game where the server is
Open `js/config.js` and replace `wss://YOUR-SERVER.example.com` with your address, e.g. `wss://rimfall-xyz.onrender.com`.

### Step 3 – Zip and upload
Zip **only these** (the zip must have `index.html` at its top level, not inside a folder):
`index.html, css/, js/, fonts/, vendor/`  (this is the ready-made `rimfall-crazygames-game.zip`).
Do **not** upload `server/` or `tests/`. Then, in the CrazyGames Developer Portal (https://developer.crazygames.com):
create a developer account → add a game → upload the zip → set it as a **multiplayer** game, and enable the SDK modules you
use (ads, data/saving, multiplayer rooms/invites). Portal menus change, so follow their current "Publishing" guide.

### Step 4 – 10-minute check before you submit
1. Open the CrazyGames "preview/test" of your upload (or your game on `localhost`, where the SDK runs in `local` mode, which simulates ads).
2. Solo: play, die → **game-over screen** → press *Solo again* → a midgame ad should appear **before** the next run starts (not during play).
3. Die → **Revive (watch an ad)** → only after the ad finishes you are revived.
4. Open the game in two browsers → *Create private room* → copy the invite link → *Join* on the other → start → play → results.
5. Browser console (F12): no red errors. Resize the window and test on a phone.
6. If online fails with "Rejected connection from origin" in the **server log**, put that origin into `ALLOWED_ORIGINS` (or leave `*`).

## 4. How things work

**CrazyGames SDK (`js/cg.js`)** – `init()` with 9 s timeout; `loadingStart/Stop` around loading; `gameplayStart/Stop` are sent
automatically (only while you are really driving: not in menus, not paused, not dead, not during ads, not on results);
mute follows CrazyGames' `muteAudio` setting plus your own Sound button; if the SDK is missing the game just runs standalone.

**Ads**
* *Midgame*: only at natural breaks – when you start a new solo run after finishing one, or when you enter online
  matchmaking/rooms after you played before. Never during driving. Never before your very first game. At most one per 120 s
  (`MIDGAME_MIN_SECONDS` in `js/config.js`), and CrazyGames applies its own limits too.
* *Rewarded* (optional, player's choice): **Revive** once per run, and **Start next solo run with 40 ammo**. The reward is given
  only when the SDK reports the ad **finished**; an error, no-fill, or closing gives nothing. Not offered online (fairness)
  and hidden if an ad blocker is detected (the game still works).
* While an ad plays the simulation, sound and gameplay events are paused and a screen blocks clicks.

**Saving (`Save` in `js/cg.js`)** – best score, runs, matches, KOs, camera choice and sound setting. Stored with the CrazyGames
Data API (follows the player's account) and mirrored in `localStorage` as a fallback; the newest copy wins. Written 0.4 s after a change,
and on tab close.
> **Honest note:** your game had **no permanent upgrades** to preserve (only a best score), so none exist. The save file is
> versioned (`v: 1`) so an upgrade shop can be added later without losing progress. Ask me if you want one.

**Multiplayer design**
* *Server* (`server/server.js`, Node + `ws`): public **Quick match** (fills the fullest open room, otherwise opens a new one,
  auto-starts 10 s after 2 players), **private rooms** with a 4-letter code (host presses Start, needs ≥ 2 players), join in
  progress, 2–4 players by default, **up to 8** (`MAX_PLAYERS=8`). A match is 120 s or first to 8 knock-outs; then results; then lobby.
* *Who decides what*: each player's **device drives its own car** (controls stay instant). The **server is the referee**: ammo,
  firing rate, bullet flight and hits, ramming damage (using recent speed), the shrinking rim, crates (spawn, who grabbed them),
  deaths, respawns, knock-out credit, scores and match results. Cars are sent 20×/s, snapshots go out 15×/s, and remote cars are smoothed.
* *Anti-cheat basics*: teleports and impossible speeds are ignored, spam is rate-limited, message size is capped, you can only
  grab crates you are next to, and you can't shoot without ammo.
* *CrazyGames friends*: when you create a room the game announces it (`updateRoom`), builds invite links with the SDK
  (`inviteLink`), auto-joins from an invite (`getInviteParam`) or friend "join" (`addJoinRoomListener`), and creates a room
  straight away for instant multiplayer. These CrazyGames multiplayer APIs are marked "subject to change" in their docs –
  re-check them if invites stop working.
* No fake players: if nobody else is in the room, the game says "Waiting for another player".

## 5. Controls
Keyboard: WASD/arrows drive, Shift drift, Space boost, mouse aim + click or F to fire, C switches view (2D top-down is the default; also Chase, Cockpit and Arena 3D views), P pause (solo).
Touch: on-screen pads (Left, Right, Fire, Drift, Boost, Gas); drag on the screen to aim.

## 6. Bugs found and fixed while preparing
* Keys could stay "stuck" after switching windows → released on blur. Right-click/long-press menu disabled.
* Audio could play during ads/after muting → all sound now goes through one master volume that ads/mute/pause control.
* Memory leak: 3D car models were never freed → now disposed.
* Slow phones: automatic quality drop (shadows off, then lower resolution) and lower default resolution on touch devices.
* The old online mode depended on Claude's hosting → fully replaced by the server above (Claude-specific code is gone).
* Fonts/three.js were loaded from the internet → bundled locally.
* Server bugs caught by the tests: stale velocity could cause fake ram hits; spawn point arrived before "match started".

## 7. Maintenance
* Change server address/ad spacing: `js/config.js`. Change room size, match length: server environment variables.
* Update the game: edit `js/game.js`, re-zip, re-upload. Update the server: redeploy `server/`.
* Run the tests any time: `cd server && npm install && npm test` and `cd tests && npm install && cd .. && node tests/client_smoke.js`.
* Scaling: one small Node process handles many rooms; if you outgrow it, run a second server and split by region.

## 8. Licences
three.js (MIT), `ws` (MIT), Big Shoulders Display and Barlow fonts (SIL Open Font Licence 1.1, via Fontsource).
