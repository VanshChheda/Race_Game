const http = require('http');
const WebSocket = require('ws');
const fs = require('fs');
const path = require('path');

const PORT = process.env.PORT || 3000;

const server = http.createServer((req, res) => {
  const url = req.url.split('?')[0];
  let filePath = '';
  if (url === '/' || url === '/monitor') filePath = path.join(__dirname, 'monitor.html');
  else if (url === '/controller') filePath = path.join(__dirname, 'controller.html');
  else { res.writeHead(404); res.end('Not found'); return; }

  fs.readFile(filePath, (err, data) => {
    if (err) { res.writeHead(500); res.end('Server error'); return; }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(data);
  });
});

const wss = new WebSocket.Server({ server });

// ── Game State ──────────────────────────────
let gs = {
  phase: 'lobby',       // lobby | countdown | racing | finished
  map: 'city',
  laps: 3,
  botDifficulty: null,  // null | 'easy' | 'medium' | 'hard'
  players: {},
  raceResults: [],
};

let monitorWs  = null;
let adminId    = null;
let playerCounter = 0;

// Duplicate-join prevention: IP → playerId
const connectedIPs = new Map();

const COLORS = ['#E8192C','#0066FF','#00D4AA','#FFD600','#FF6B00','#AA44FF'];
const NAMES  = ['Shadow','Blaze','Frost','Volt','Nova','Phantom'];

// ── Helpers ──────────────────────────────────
function toMonitor(data) {
  if (monitorWs && monitorWs.readyState === WebSocket.OPEN)
    monitorWs.send(JSON.stringify(data));
}

function toAllPlayers(data) {
  const msg = JSON.stringify(data);
  for (const p of Object.values(gs.players))
    if (p.ws && p.ws.readyState === WebSocket.OPEN)
      p.ws.send(msg);
}

function toPlayer(id, data) {
  const p = gs.players[id];
  if (p && p.ws && p.ws.readyState === WebSocket.OPEN)
    p.ws.send(JSON.stringify(data));
}

function publicState() {
  const players = {};
  for (const [id, p] of Object.entries(gs.players)) {
    players[id] = {
      id: p.id, name: p.name, color: p.color,
      isAdmin: p.isAdmin, isBot: !!p.isBot,
      difficulty: p.difficulty || null,
      // runtime fields (updated during race)
      pos: p.pos || 0, x: p.x || 0,
      speed: p.speed || 0, lap: p.lap || 0,
      finished: p.finished || false,
      finishTime: p.finishTime || null,
      place: p.place || null,
    };
  }
  return { phase: gs.phase, map: gs.map, laps: gs.laps,
           botDifficulty: gs.botDifficulty, players, raceResults: gs.raceResults };
}

function getClientIP(req) {
  const fwd = req.headers['x-forwarded-for'];
  return fwd ? fwd.split(',')[0].trim() : (req.socket.remoteAddress || 'unknown');
}

// ── Countdown helper ─────────────────────────
function runCountdown(onGo) {
  let count = 3;
  const cd = { type: 'countdown', value: count };
  toMonitor(cd); toAllPlayers(cd);

  const iv = setInterval(() => {
    count--;
    const cd2 = { type: 'countdown', value: count };
    toMonitor(cd2); toAllPlayers(cd2);
    if (count <= 0) {
      clearInterval(iv);
      onGo();
    }
  }, 1000);
}

// ── WebSocket handler ─────────────────────────
wss.on('connection', (ws, req) => {
  const ip = getClientIP(req);
  ws.clientIP = ip;

  ws.on('message', raw => {
    let msg;
    try { msg = JSON.parse(raw); } catch { return; }

    switch (msg.type) {

      // ── Monitor registers ──────────────────
      case 'monitor_connect': {
        monitorWs = ws;
        ws.role = 'monitor';
        ws.send(JSON.stringify({ type: 'game_state', state: publicState() }));
        break;
      }

      // ── Player joins ───────────────────────
      case 'player_join': {
        // Block if race in progress
        if (gs.phase !== 'lobby') {
          ws.send(JSON.stringify({ type: 'join_rejected', reason: 'in_progress' }));
          return;
        }
        // Block full lobby
        const humanCount = Object.values(gs.players).filter(p => !p.isBot).length;
        if (humanCount >= 6) {
          ws.send(JSON.stringify({ type: 'join_rejected', reason: 'full' }));
          return;
        }
        // Block same IP rejoining
        if (connectedIPs.has(ip)) {
          ws.send(JSON.stringify({ type: 'join_rejected', reason: 'already_joined' }));
          return;
        }

        playerCounter++;
        const id = 'p' + playerCounter;
        const isAdmin = Object.keys(gs.players).length === 0;
        if (isAdmin) adminId = id;

        const colorIdx = Object.keys(gs.players).length % COLORS.length;
        const player = {
          id, ws,
          name: (msg.name || NAMES[colorIdx]).slice(0, 14),
          color: COLORS[colorIdx],
          isAdmin, isBot: false,
          // race state
          pos: 0, x: 0, speed: 0, lap: 0,
          finished: false, finishTime: null, place: null,
        };
        gs.players[id] = player;
        connectedIPs.set(ip, id);
        ws.role   = 'player';
        ws.playerId = id;

        ws.send(JSON.stringify({
          type: 'joined', id, isAdmin,
          color: player.color, name: player.name,
          state: publicState(),
        }));
        toMonitor({ type: 'player_joined', id, name: player.name, color: player.color, isAdmin });
        toAllPlayers({ type: 'game_state', state: publicState() });
        break;
      }

      // ── Admin changes settings ─────────────
      case 'admin_settings': {
        if (ws.playerId !== adminId) return;
        if (msg.map)  gs.map  = msg.map;
        if (msg.laps) gs.laps = parseInt(msg.laps) || 3;
        gs.botDifficulty = msg.botDifficulty || null;
        const upd = { type: 'settings_changed', map: gs.map, laps: gs.laps, botDifficulty: gs.botDifficulty };
        toMonitor(upd); toAllPlayers(upd);
        break;
      }

      // ── Admin starts race ──────────────────
      case 'start_game': {
        if (ws.playerId !== adminId) return;
        const humans = Object.values(gs.players).filter(p => !p.isBot);
        if (humans.length < 1) return;

        // Inject bots if solo mode
        if (gs.botDifficulty) {
          const need = Math.max(0, 3 - humans.length);
          for (let b = 0; b < need && Object.keys(gs.players).length < 6; b++) {
            playerCounter++;
            const bid = 'bot' + playerCounter;
            const idx = Object.keys(gs.players).length % COLORS.length;
            gs.players[bid] = {
              id: bid, ws: null, isBot: true,
              difficulty: gs.botDifficulty,
              name: `BOT·${NAMES[idx]}`,
              color: COLORS[idx],
              isAdmin: false,
              pos: 0, x: 0, speed: 0, lap: 0,
              finished: false, finishTime: null, place: null,
            };
          }
        }

        // Reset race state
        gs.phase = 'countdown';
        gs.raceResults = [];
        for (const p of Object.values(gs.players)) {
          p.pos = 0; p.x = 0; p.speed = 0; p.lap = 0;
          p.finished = false; p.finishTime = null; p.place = null;
        }

        const stateMsg = { type: 'game_state', state: publicState() };
        toMonitor(stateMsg); toAllPlayers(stateMsg);

        runCountdown(() => {
          gs.phase = 'racing';
          gs.startTime = Date.now();
          const go = { type: 'race_start', startTime: gs.startTime };
          toMonitor(go); toAllPlayers(go);
        });
        break;
      }

      // ── Phone sends input every 50ms ───────
      case 'input': {
        const p = gs.players[ws.playerId];
        if (!p || gs.phase !== 'racing') return;
        p._steering = Math.max(-1, Math.min(1, msg.steering || 0));
        p._gas   = !!msg.gas;
        p._brake = !!msg.brake;
        break;
      }

      // ── Monitor polls inputs each frame ────
      // (Monitor runs all physics including bots, so it just needs human inputs)
      case 'get_inputs': {
        const inputs = {};
        for (const [id, p] of Object.entries(gs.players)) {
          inputs[id] = {
            steering: p._steering || 0,
            gas:      p._gas      || false,
            brake:    p._brake    || false,
            isBot:    p.isBot,
            difficulty: p.difficulty || null,
          };
        }
        toMonitor({ type: 'inputs', inputs });
        break;
      }

      // ── Monitor reports car positions back ─
      case 'player_update': {
        const p = gs.players[msg.id];
        if (!p) return;
        // Store latest position for public state
        p.pos = msg.x || 0;   // track progress (0-100)
        p.x   = msg.y || 0;   // lateral offset
        p.speed = msg.speed || 0;
        p.lap   = msg.lap   || 0;

        if (msg.finished && !p.finished) {
          p.finished   = true;
          p.finishTime = msg.finishTime;
          const place  = Object.values(gs.players).filter(pl => pl.finished).length;
          p.place = place;
          gs.raceResults.push({
            id: p.id, name: p.name, color: p.color,
            time: p.finishTime, place, isBot: p.isBot || false,
          });

          const fm = { type: 'player_finished', id: p.id, name: p.name, place, time: p.finishTime, isBot: p.isBot };
          toMonitor(fm); toAllPlayers(fm);

          // Check race over
          if (Object.values(gs.players).every(pl => pl.finished)) {
            gs.phase = 'finished';
            const em = { type: 'race_ended', results: gs.raceResults };
            toMonitor(em); toAllPlayers(em);
          }
        }
        break;
      }

      // ── Admin restarts ─────────────────────
      case 'restart': {
        if (ws.playerId !== adminId) return;
        // Remove bots
        for (const [id, p] of Object.entries(gs.players))
          if (p.isBot) delete gs.players[id];
        gs.phase = 'lobby';
        gs.raceResults = [];
        gs.botDifficulty = null;
        const rst = { type: 'game_state', state: publicState() };
        toMonitor(rst); toAllPlayers(rst);
        break;
      }
    }
  });

  // ── Disconnect ────────────────────────────
  ws.on('close', () => {
    if (ws.role === 'monitor') { monitorWs = null; return; }
    if (ws.role === 'player' && ws.playerId) {
      const id = ws.playerId;
      connectedIPs.delete(ws.clientIP);
      const wasAdmin = (id === adminId);
      delete gs.players[id];

      // Promote next human to admin
      if (wasAdmin) {
        const nextHuman = Object.values(gs.players).find(p => !p.isBot);
        if (nextHuman) {
          adminId = nextHuman.id;
          nextHuman.isAdmin = true;
          toPlayer(adminId, { type: 'promoted_admin' });
        } else {
          adminId = null;
        }
      }
      toMonitor({ type: 'player_left', id });
      toAllPlayers({ type: 'player_left', id });
    }
  });
});

server.listen(PORT, () => {
  console.log('\n🏁  VELOCITY — Game Server Ready');
  console.log(`     Monitor    →  http://localhost:${PORT}/monitor`);
  console.log(`     Controller →  http://localhost:${PORT}/controller`);
  console.log('\n     For LAN: open cmd → ipconfig → use IPv4 address');
});
