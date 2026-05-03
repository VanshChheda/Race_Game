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
    if (err) { res.writeHead(500); res.end('Error'); return; }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(data);
  });
});

const wss = new WebSocket.Server({ server });

let gameState = {
  phase: 'lobby',
  map: 'city',
  laps: 3,
  botDifficulty: null, // null = no bot, 'easy'|'medium'|'hard'
  players: {},
  countdown: 0,
  startTime: null,
  raceResults: []
};

let monitorWs = null;
let adminId = null;
let playerCounter = 0;

// Track connected IPs to prevent duplicate joins
const connectedIPs = new Map(); // ip -> playerId

const COLORS = ['#E8192C','#0066FF','#00D4AA','#FFD600','#FF6B00','#AA44FF'];
const NAMES  = ['Shadow','Blaze','Frost','Volt','Nova','Phantom'];

function sendToMonitor(data) {
  if (monitorWs && monitorWs.readyState === WebSocket.OPEN)
    monitorWs.send(JSON.stringify(data));
}

function broadcastPlayers(data) {
  for (const p of Object.values(gameState.players)) {
    if (p.ws && p.ws.readyState === WebSocket.OPEN)
      p.ws.send(JSON.stringify(data));
  }
}

function getPublicState() {
  const players = {};
  for (const [id, p] of Object.entries(gameState.players)) {
    players[id] = {
      id: p.id, name: p.name, color: p.color, isAdmin: p.isAdmin, isBot: p.isBot || false,
      x: p.x, y: p.y, angle: p.angle, speed: p.speed,
      lap: p.lap, checkpoint: p.checkpoint,
      finished: p.finished, finishTime: p.finishTime, place: p.place
    };
  }
  return { phase: gameState.phase, map: gameState.map, laps: gameState.laps,
           botDifficulty: gameState.botDifficulty, players, raceResults: gameState.raceResults };
}

function getClientIP(req) {
  const forwarded = req.headers['x-forwarded-for'];
  return forwarded ? forwarded.split(',')[0].trim() : req.socket.remoteAddress;
}

wss.on('connection', (ws, req) => {
  const clientIP = getClientIP(req);
  ws.clientIP = clientIP;

  ws.on('message', (raw) => {
    let msg;
    try { msg = JSON.parse(raw); } catch { return; }

    switch (msg.type) {

      case 'monitor_connect': {
        monitorWs = ws;
        ws.role = 'monitor';
        ws.send(JSON.stringify({ type: 'game_state', state: getPublicState() }));
        break;
      }

      case 'player_join': {
        // Block duplicate connections from same IP
        if (connectedIPs.has(clientIP)) {
          ws.send(JSON.stringify({ type: 'join_rejected', reason: 'already_joined' }));
          return;
        }
        const count = Object.keys(gameState.players).length;
        if (count >= 6) { ws.send(JSON.stringify({ type: 'join_rejected', reason: 'full' })); return; }
        if (gameState.phase !== 'lobby') { ws.send(JSON.stringify({ type: 'join_rejected', reason: 'in_progress' })); return; }

        playerCounter++;
        const id = 'p' + playerCounter;
        const isAdmin = count === 0;
        if (isAdmin) adminId = id;

        const player = {
          id, ws, isBot: false,
          name: (msg.name || NAMES[count]).slice(0, 14),
          color: COLORS[count],
          isAdmin,
          x: 0, y: 0, angle: 0,
          vx: 0, vy: 0, speed: 0,
          steering: 0, gas: false, brake: false,
          lap: 0, checkpoint: -1,
          finished: false, finishTime: null, place: null
        };
        gameState.players[id] = player;
        connectedIPs.set(clientIP, id);
        ws.role = 'player';
        ws.playerId = id;

        ws.send(JSON.stringify({ type: 'joined', id, isAdmin, color: player.color, name: player.name, state: getPublicState() }));
        sendToMonitor({ type: 'player_joined', id, name: player.name, color: player.color, isAdmin });
        broadcastPlayers({ type: 'game_state', state: getPublicState() });
        break;
      }

      case 'admin_settings': {
        if (ws.playerId !== adminId) return;
        if (msg.map) gameState.map = msg.map;
        if (msg.laps) gameState.laps = parseInt(msg.laps);
        if (msg.botDifficulty !== undefined) gameState.botDifficulty = msg.botDifficulty;
        const upd = { type: 'settings_changed', map: gameState.map, laps: gameState.laps, botDifficulty: gameState.botDifficulty };
        sendToMonitor(upd);
        broadcastPlayers(upd);
        break;
      }

      case 'start_game': {
        if (ws.playerId !== adminId) return;
        const humanCount = Object.keys(gameState.players).length;
        if (humanCount < 1) return;

        // Add bots if solo mode or if admin wants bots
        if (gameState.botDifficulty) {
          const botCount = Math.max(0, 3 - humanCount); // fill up to 3 total
          for (let b = 0; b < botCount && humanCount + b < 6; b++) {
            playerCounter++;
            const bid = 'bot' + playerCounter;
            const idx = humanCount + b;
            gameState.players[bid] = {
              id: bid, ws: null, isBot: true,
              difficulty: gameState.botDifficulty,
              name: 'BOT ' + NAMES[idx % NAMES.length],
              color: COLORS[idx % COLORS.length],
              isAdmin: false,
              x: 0, y: 0, angle: 0,
              vx: 0, vy: 0, speed: 0,
              steering: 0, gas: false, brake: false,
              lap: 0, checkpoint: -1,
              finished: false, finishTime: null, place: null
            };
          }
        }

        gameState.phase = 'countdown';
        gameState.raceResults = [];
        Object.values(gameState.players).forEach(p => {
          p.lap=0; p.checkpoint=-1; p.finished=false;
          p.finishTime=null; p.place=null; p.speed=0;
        });

        const stateMsg = { type: 'game_state', state: getPublicState() };
        sendToMonitor(stateMsg);
        broadcastPlayers(stateMsg);

        let count = 3;
        const timer = setInterval(() => {
          count--;
          gameState.countdown = count;
          const cd = { type: 'countdown', value: count };
          sendToMonitor(cd); broadcastPlayers(cd);
          if (count <= 0) {
            clearInterval(timer);
            gameState.phase = 'racing';
            gameState.startTime = Date.now();
            const go = { type: 'race_start', startTime: gameState.startTime };
            sendToMonitor(go); broadcastPlayers(go);
          }
        }, 1000);
        break;
      }

      case 'input': {
        const p = gameState.players[ws.playerId];
        if (!p || gameState.phase !== 'racing') return;
        p.steering = Math.max(-1, Math.min(1, msg.steering || 0));
        p.gas   = !!msg.gas;
        p.brake = !!msg.brake;
        break;
      }

      case 'get_inputs': {
        const inputs = {};
        for (const [id, p] of Object.entries(gameState.players))
          inputs[id] = { steering: p.steering, gas: p.gas, brake: p.brake, isBot: p.isBot, difficulty: p.difficulty };
        sendToMonitor({ type: 'inputs', inputs });
        break;
      }

      case 'player_update': {
        const p = gameState.players[msg.id];
        if (!p) return;
        p.x=msg.x; p.y=msg.y; p.angle=msg.angle; p.speed=msg.speed;
        p.lap=msg.lap; p.checkpoint=msg.checkpoint;
        if (msg.finished && !p.finished) {
          p.finished=true; p.finishTime=msg.finishTime;
          const place = Object.values(gameState.players).filter(pl=>pl.finished).length;
          p.place = place;
          gameState.raceResults.push({ id:p.id, name:p.name, color:p.color, time:p.finishTime, place, isBot:p.isBot||false });
          const fm = { type:'player_finished', id:p.id, name:p.name, place, time:p.finishTime, isBot:p.isBot };
          sendToMonitor(fm); broadcastPlayers(fm);
          if (Object.values(gameState.players).every(pl=>pl.finished)) {
            gameState.phase='finished';
            const em = { type:'race_ended', results:gameState.raceResults };
            sendToMonitor(em); broadcastPlayers(em);
          }
        }
        break;
      }

      case 'bot_input': {
        // Monitor sends computed bot inputs back to server
        const p = gameState.players[msg.id];
        if (!p || !p.isBot) return;
        p.steering = msg.steering; p.gas = msg.gas; p.brake = msg.brake;
        break;
      }

      case 'restart': {
        if (ws.playerId !== adminId) return;
        // Remove bots
        for (const [id, p] of Object.entries(gameState.players)) {
          if (p.isBot) delete gameState.players[id];
        }
        gameState.phase='lobby'; gameState.raceResults=[];
        gameState.botDifficulty=null;
        const rst = { type:'game_state', state:getPublicState() };
        sendToMonitor(rst); broadcastPlayers(rst);
        break;
      }
    }
  });

  ws.on('close', () => {
    if (ws.role === 'monitor') { monitorWs=null; return; }
    if (ws.role === 'player' && ws.playerId) {
      const id = ws.playerId;
      connectedIPs.delete(ws.clientIP);
      const wasAdmin = id === adminId;
      delete gameState.players[id];
      if (wasAdmin) {
        const human = Object.entries(gameState.players).find(([,p])=>!p.isBot);
        if (human) { adminId=human[0]; human[1].isAdmin=true; if(human[1].ws) human[1].ws.send(JSON.stringify({type:'promoted_admin'})); }
        else adminId=null;
      }
      sendToMonitor({ type:'player_left', id });
      broadcastPlayers({ type:'player_left', id });
    }
  });
});

server.listen(PORT, () => {
  console.log(`\n🏁 VELOCITY — Game Server`);
  console.log(`   Monitor    → http://localhost:${PORT}/monitor`);
  console.log(`   Controller → http://localhost:${PORT}/controller`);
  console.log(`\n   Find your LAN IP with: ipconfig (Windows)`);
});
