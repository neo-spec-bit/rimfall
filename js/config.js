/*
  RIMFALL SETTINGS  (the only file you normally need to edit)

  SERVER_URL  = the address of YOUR multiplayer server (see README.md, "Step 1: host the server").
                Use wss:// (secure) for anything that is not on your own computer.
                While this still contains "YOUR-SERVER", online play is switched off and the game
                says so honestly. Solo mode works without any server.
*/
window.RIMFALL_CONFIG = {
  SERVER_URL: (location.hostname === 'localhost' || location.hostname === '127.0.0.1')
    ? 'ws://localhost:8080'                 // local testing: run the server on your own computer
    : 'wss://YOUR-SERVER.example.com',      // <-- put your real server address here before publishing
  MIDGAME_MIN_SECONDS: 120,                 // we never ask for midgame ads more often than this
};
