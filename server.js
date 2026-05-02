const http = require('http');
const WebSocket = require('ws');
const fs = require('fs');
const path = require('path');

const PORT = process.env.PORT || 3000;

const server = http.createServer((req, res) => {
  let filePath = '';
  const url = req.url.split('?')[0];

  if (url === '/' || url === '/monitor') {
    filePath = path.join(__dirname, 'monitor.html');
  } else if (url === '/controller') {
    filePath = path.join(__dirname, 'controller.html');
  } else {
    res.writeHead(404);
    res.end('Not found');
    return;
  }

  fs.readFile(filePath, (err, data) => {
    if (err) {
      res.writeHead(500);
      res.end('Error loading file');
      return;
    }
    const ext = path.extname(filePath);
    const mime = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css' };
    res.writeHead(200, { 'Content-Type': mime[ext] || 'text/plain' });
    res.end(data);
  });
});

const wss = new WebSocket.Server({ server });

// Game state
let gameState = {
  phase: 'lobby',      // lobby | countdown | racing | finished
  map: 'city',
  laps: 3,
  players: {},         // id -> player object
  countdown: 0,
  startTime: null,
  raceResults: []
};

let monitorWs = null;
let adminId = null;
let playerCounter = 0;

const COLORS = ['#FF4444','#44AAFF','#44FF88','#FFD700','#FF8C00','#CC44FF'];
const NAMES = ['Racer 1','Racer 2','Racer 3','Racer 4','Racer 5','Racer 6'];

function broadcast(data, excludeWs = null) {
  const msg = JSON.stringify(data);
  wss.clients.forEach(client => {
    if (client !== excludeWs && client.readyState === WebSocket.OPEN) {
      client.send(msg);
    }
  });
}

function sendToMonitor(data) {
  if (monitorWs && monitorWs.readyState === WebSocket.OPEN) {
    monitorWs.send(JSON.stringify(data));
  }
}

function sendToPlayer(playerId, data) {
  const player = gameState.players[playerId];
  if (player && player.ws && player.ws.readyState === WebSocket.OPEN) {
    player.ws.send(JSON.stringify(data));
  }
}

function getPublicGameState() {
  const players = {};
  for (const [id, p] of Object.entries(gameState.players)) {
    players[id] = {
      id: p.id, name: p.name, color: p.color,
      x: p.x, y: p.y, angle: p.angle,
      speed: p.speed, lap: p.lap, checkpoint: p.checkpoint,
      finished: p.finished, finishTime: p.finishTime, place: p.place,
      isAdmin: p.isAdmin, isBot: p.isBot, difficulty: p.difficulty
    };
  }
  return {
    phase: gameState.phase, map: gameState.map, laps: gameState.laps,
    players, countdown: gameState.countdown, raceResults: gameState.raceResults
  };
}

wss.on('connection', (ws) => {
  ws.on('message', (raw) => {
    let msg;
    try { msg = JSON.parse(raw); } catch { return; }

    switch (msg.type) {
      case 'monitor_connect': {
        monitorWs = ws;
        ws.role = 'monitor';
        ws.send(JSON.stringify({ type: 'game_state', state: getPublicGameState() }));
        break;
      }

      case 'player_join': {
        const count = Object.keys(gameState.players).length;
        if (count >= 6 || gameState.phase !== 'lobby') {
          ws.send(JSON.stringify({ type: 'join_rejected', reason: count >= 6 ? 'full' : 'in_progress' }));
          return;
        }

        // Prevent multiple entries from the same phone
        if (msg.deviceId) {
          const isAlreadyJoined = Object.values(gameState.players).some(p => !p.isBot && p.deviceId === msg.deviceId);
          if (isAlreadyJoined) {
            ws.send(JSON.stringify({ type: 'join_rejected', reason: 'already_joined' }));
            return;
          }
        }
        playerCounter++;
        const id = 'p' + playerCounter;
        const isAdmin = count === 0;
        if (isAdmin) adminId = id;

        const player = {
          id, ws, deviceId: msg.deviceId,
          name: msg.name || NAMES[count],
          color: COLORS[count],
          isAdmin, isBot: false,
          x: 0, y: 0, angle: 0,
          speed: 0, steering: 0,
          gas: false, brake: false,
          lap: 0, checkpoint: 0,
          finished: false, finishTime: null, place: null
        };
        gameState.players[id] = player;
        ws.role = 'player';
        ws.playerId = id;

        ws.send(JSON.stringify({
          type: 'joined',
          id, isAdmin,
          color: player.color,
          name: player.name,
          state: getPublicGameState()
        }));

        sendToMonitor({ type: 'player_joined', id, name: player.name, color: player.color, isAdmin });
        // Notify other players
        for (const [pid, p] of Object.entries(gameState.players)) {
          if (pid !== id && p.ws && p.ws.readyState === WebSocket.OPEN) {
            p.ws.send(JSON.stringify({ type: 'game_state', state: getPublicGameState() }));
          }
        }
        break;
      }

      case 'add_bot': {
        if (ws.playerId !== adminId) return;
        const count = Object.keys(gameState.players).length;
        if (count >= 6 || gameState.phase !== 'lobby') return;
        
        playerCounter++;
        const id = 'bot' + playerCounter;
        const diffColors = { easy: '#44FF88', medium: '#FFD700', hard: '#FF4444' };
        const diffNames = { easy: 'Bot (Easy)', medium: 'Bot (Medium)', hard: 'Bot (Hard)' };
        
        const player = {
          id, ws: null,
          name: diffNames[msg.difficulty] || 'Bot',
          color: diffColors[msg.difficulty] || COLORS[count],
          isAdmin: false, isBot: true, difficulty: msg.difficulty,
          x: 0, y: 0, angle: 0,
          speed: 0, steering: 0,
          gas: false, brake: false,
          lap: 0, checkpoint: 0,
          finished: false, finishTime: null, place: null
        };
        gameState.players[id] = player;
        
        sendToMonitor({ type: 'player_joined', id, name: player.name, color: player.color, isAdmin: false, isBot: true, difficulty: player.difficulty });
        for (const p of Object.values(gameState.players)) {
          if (p.ws && p.ws.readyState === WebSocket.OPEN) {
            p.ws.send(JSON.stringify({ type: 'game_state', state: getPublicGameState() }));
          }
        }
        break;
      }

      case 'remove_bot': {
        if (ws.playerId !== adminId) return;
        const bots = Object.values(gameState.players).filter(p => p.isBot);
        if (bots.length > 0) {
          const botToRemove = bots[bots.length - 1];
          delete gameState.players[botToRemove.id];
          sendToMonitor({ type: 'player_left', id: botToRemove.id });
          for (const p of Object.values(gameState.players)) {
            if (p.ws && p.ws.readyState === WebSocket.OPEN) {
              p.ws.send(JSON.stringify({ type: 'player_left', id: botToRemove.id }));
            }
          }
        }
        break;
      }

      case 'admin_settings': {
        if (ws.playerId !== adminId) return;
        if (msg.map) gameState.map = msg.map;
        if (msg.laps) gameState.laps = msg.laps;
        sendToMonitor({ type: 'settings_changed', map: gameState.map, laps: gameState.laps });
        // Broadcast to all players
        for (const p of Object.values(gameState.players)) {
          if (p.ws && p.ws.readyState === WebSocket.OPEN) {
            p.ws.send(JSON.stringify({ type: 'settings_changed', map: gameState.map, laps: gameState.laps }));
          }
        }
        break;
      }

      case 'start_game': {
        if (ws.playerId !== adminId) return;
        if (Object.keys(gameState.players).length < 1) return;
        gameState.phase = 'countdown';
        gameState.countdown = 3;
        gameState.raceResults = [];

        // Reset player positions
        const playerList = Object.values(gameState.players);
        playerList.forEach((p, i) => {
          p.lap = 0; p.checkpoint = -1;
          p.finished = false; p.finishTime = null; p.place = null;
          p.speed = 0; p.gas = false; p.brake = false;
          // Starting grid positions set by monitor
        });

        const stateMsg = { type: 'game_state', state: getPublicGameState() };
        sendToMonitor(stateMsg);
        for (const p of Object.values(gameState.players)) {
          if (p.ws && p.ws.readyState === WebSocket.OPEN) p.ws.send(JSON.stringify(stateMsg));
        }

        let count = 3;
        const timer = setInterval(() => {
          count--;
          gameState.countdown = count;
          const cd = { type: 'countdown', value: count };
          sendToMonitor(cd);
          for (const p of Object.values(gameState.players)) {
            if (p.ws && p.ws.readyState === WebSocket.OPEN) p.ws.send(JSON.stringify(cd));
          }
          if (count <= 0) {
            clearInterval(timer);
            gameState.phase = 'racing';
            gameState.startTime = Date.now();
            const go = { type: 'race_start', startTime: gameState.startTime };
            sendToMonitor(go);
            for (const p of Object.values(gameState.players)) {
              if (p.ws && p.ws.readyState === WebSocket.OPEN) p.ws.send(JSON.stringify(go));
            }
          }
        }, 1000);
        break;
      }

      case 'input': {
        const p = gameState.players[ws.playerId];
        if (!p || gameState.phase !== 'racing') return;
        if (msg.steering !== undefined) p.steering = Math.max(-1, Math.min(1, msg.steering));
        if (msg.gas !== undefined) p.gas = msg.gas;
        if (msg.brake !== undefined) p.brake = msg.brake;
        break;
      }

      case 'player_update': {
        // Monitor sends back computed positions
        const p = gameState.players[msg.id];
        if (!p) return;
        p.x = msg.x; p.y = msg.y; p.angle = msg.angle;
        p.speed = msg.speed; p.lap = msg.lap; p.checkpoint = msg.checkpoint;
        if (msg.finished && !p.finished) {
          p.finished = true;
          p.finishTime = msg.finishTime;
          const finishedCount = Object.values(gameState.players).filter(pl => pl.finished).length;
          p.place = finishedCount;
          gameState.raceResults.push({ id: p.id, name: p.name, color: p.color, time: p.finishTime, place: p.place });

          const finishMsg = { type: 'player_finished', id: p.id, name: p.name, place: p.place, time: p.finishTime };
          sendToMonitor(finishMsg);
          for (const pl of Object.values(gameState.players)) {
            if (pl.ws && pl.ws.readyState === WebSocket.OPEN) pl.ws.send(JSON.stringify(finishMsg));
          }

          if (finishedCount >= Object.keys(gameState.players).length) {
            gameState.phase = 'finished';
            const endMsg = { type: 'race_ended', results: gameState.raceResults };
            sendToMonitor(endMsg);
            for (const pl of Object.values(gameState.players)) {
              if (pl.ws && pl.ws.readyState === WebSocket.OPEN) pl.ws.send(JSON.stringify(endMsg));
            }
          }
        }
        break;
      }

      case 'restart': {
        if (ws.playerId !== adminId) return;
        gameState.phase = 'lobby';
        gameState.raceResults = [];
        const rst = { type: 'game_state', state: getPublicGameState() };
        sendToMonitor(rst);
        for (const p of Object.values(gameState.players)) {
          if (p.ws && p.ws.readyState === WebSocket.OPEN) p.ws.send(JSON.stringify(rst));
        }
        break;
      }

      case 'get_inputs': {
        // Monitor requests all player inputs each frame
        const inputs = {};
        for (const [id, p] of Object.entries(gameState.players)) {
          if (!p.isBot) {
            inputs[id] = { steering: p.steering, gas: p.gas, brake: p.brake };
          }
        }
        if (monitorWs && monitorWs.readyState === WebSocket.OPEN) {
          monitorWs.send(JSON.stringify({ type: 'inputs', inputs }));
        }
        break;
      }
    }
  });

  ws.on('close', () => {
    if (ws.role === 'monitor') { monitorWs = null; return; }
    if (ws.role === 'player' && ws.playerId) {
      const id = ws.playerId;
      const wasAdmin = id === adminId;
      delete gameState.players[id];

      if (wasAdmin) {
        const remaining = Object.keys(gameState.players);
        if (remaining.length > 0) {
          adminId = remaining[0];
          gameState.players[adminId].isAdmin = true;
          sendToPlayer(adminId, { type: 'promoted_admin' });
        } else {
          adminId = null;
        }
      }
      sendToMonitor({ type: 'player_left', id });
      for (const p of Object.values(gameState.players)) {
        if (p.ws && p.ws.readyState === WebSocket.OPEN) {
          p.ws.send(JSON.stringify({ type: 'player_left', id }));
        }
      }
    }
  });
});

server.listen(PORT, () => {
  console.log(`\n🏁 Racing Game Server running!`);
  console.log(`   Monitor: http://localhost:${PORT}/monitor`);
  console.log(`   Controller: http://localhost:${PORT}/controller`);
  console.log(`\n   For LAN play, use your local IP address.`);
});
