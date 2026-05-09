const http = require('http');
const WebSocket = require('ws');
const fs = require('fs');
const path = require('path');

const PORT = process.env.PORT || 3000;

const server = http.createServer((req, res) => {
  const url = req.url.split('?')[0];
  let file = '';
  if (url === '/' || url === '/monitor') file = path.join(__dirname, 'monitor.html');
  else if (url === '/controller') file = path.join(__dirname, 'controller.html');
  else { res.writeHead(404); res.end('Not found'); return; }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(500); res.end('Error'); return; }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(data);
  });
});

const wss = new WebSocket.Server({ server });

let gs = { phase: 'lobby', map: 'city', laps: 3, botDiff: null, players: {}, results: [] };
let monitor = null;
let adminId = null;
let counter = 0;
const ips = new Map();

const COLORS = ['#FF3355','#3388FF','#00DDAA','#FFD600','#FF7700','#CC44FF'];
const BOTNAMES = ['ACE','BLAZE','FROST','VOLT','NOVA','REX'];

function send(ws, data) {
  if (ws && ws.readyState === 1) ws.send(JSON.stringify(data));
}
function toMonitor(data) { send(monitor, data); }
function toAll(data) {
  const s = JSON.stringify(data);
  for (const p of Object.values(gs.players))
    if (p.ws && p.ws.readyState === 1) p.ws.send(s);
}
function pubState() {
  const pl = {};
  for (const [id, p] of Object.entries(gs.players))
    pl[id] = { id: p.id, name: p.name, color: p.color, isAdmin: p.isAdmin, isBot: !!p.isBot, difficulty: p.diff || null, lap: p.lap || 0, finished: !!p.finished, finishTime: p.finishTime || null, place: p.place || null };
  return { phase: gs.phase, map: gs.map, laps: gs.laps, botDiff: gs.botDiff, players: pl, results: gs.results };
}
function getIP(req) {
  const f = req.headers['x-forwarded-for'];
  return f ? f.split(',')[0].trim() : req.socket.remoteAddress || 'unknown';
}

wss.on('connection', (ws, req) => {
  const ip = getIP(req);
  ws.ip = ip;

  ws.on('message', raw => {
    let m; try { m = JSON.parse(raw); } catch { return; }

    if (m.type === 'monitor_connect') {
      monitor = ws; ws.role = 'monitor';
      send(ws, { type: 'state', state: pubState() });
      return;
    }

    if (m.type === 'player_join') {
      if (gs.phase !== 'lobby') { send(ws, { type: 'rejected', reason: 'in_progress' }); return; }
      if (ips.has(ip)) { send(ws, { type: 'rejected', reason: 'already_joined' }); return; }
      const humans = Object.values(gs.players).filter(p => !p.isBot).length;
      if (humans >= 6) { send(ws, { type: 'rejected', reason: 'full' }); return; }
      counter++;
      const id = 'p' + counter;
      const idx = Object.keys(gs.players).length % 6;
      const isAdmin = Object.keys(gs.players).length === 0;
      if (isAdmin) adminId = id;
      gs.players[id] = { id, ws, name: (m.name || 'Racer').slice(0, 14), color: COLORS[idx], isAdmin, isBot: false, lap: 0, finished: false, finishTime: null, place: null, steer: 0, gas: false, brake: false };
      ips.set(ip, id);
      ws.role = 'player'; ws.pid = id;
      send(ws, { type: 'joined', id, isAdmin, color: COLORS[idx], name: gs.players[id].name, state: pubState() });
      toMonitor({ type: 'player_joined', id, name: gs.players[id].name, color: COLORS[idx], isAdmin });
      toAll({ type: 'state', state: pubState() });
      return;
    }

    if (m.type === 'settings') {
      if (ws.pid !== adminId) return;
      if (m.map) gs.map = m.map;
      if (m.laps) gs.laps = parseInt(m.laps) || 3;
      gs.botDiff = m.botDiff || null;
      const u = { type: 'settings', map: gs.map, laps: gs.laps, botDiff: gs.botDiff };
      toMonitor(u); toAll(u);
      return;
    }

    if (m.type === 'start') {
      if (ws.pid !== adminId) return;
      // Add bots
      if (gs.botDiff) {
        const humans = Object.values(gs.players).filter(p => !p.isBot).length;
        const add = Math.max(0, 3 - humans);
        for (let i = 0; i < add && Object.keys(gs.players).length < 6; i++) {
          counter++;
          const bid = 'bot' + counter;
          const idx = Object.keys(gs.players).length % 6;
          gs.players[bid] = { id: bid, ws: null, name: 'BOT ' + BOTNAMES[i], color: COLORS[idx], isAdmin: false, isBot: true, diff: gs.botDiff, lap: 0, finished: false, finishTime: null, place: null, steer: 0, gas: false, brake: false };
        }
      }
      gs.phase = 'countdown'; gs.results = [];
      for (const p of Object.values(gs.players)) { p.lap = 0; p.finished = false; p.finishTime = null; p.place = null; }
      toMonitor({ type: 'state', state: pubState() });
      toAll({ type: 'state', state: pubState() });
      let c = 3;
      const iv = setInterval(() => {
        toMonitor({ type: 'countdown', v: c }); toAll({ type: 'countdown', v: c });
        c--;
        if (c < 0) {
          clearInterval(iv);
          gs.phase = 'racing'; gs.startTime = Date.now();
          toMonitor({ type: 'go', t: gs.startTime }); toAll({ type: 'go', t: gs.startTime });
        }
      }, 1000);
      return;
    }

    if (m.type === 'input') {
      const p = gs.players[ws.pid];
      if (!p || gs.phase !== 'racing') return;
      p.steer = Math.max(-1, Math.min(1, m.steer || 0));
      p.gas = !!m.gas; p.brake = !!m.brake;
      return;
    }

    if (m.type === 'get_inputs') {
      const inp = {};
      for (const [id, p] of Object.entries(gs.players))
        inp[id] = { steer: p.steer || 0, gas: !!p.gas, brake: !!p.brake, isBot: !!p.isBot, diff: p.diff || null };
      toMonitor({ type: 'inputs', inp });
      return;
    }

    if (m.type === 'finished') {
      const p = gs.players[m.id];
      if (!p || p.finished) return;
      p.finished = true; p.finishTime = m.time;
      p.place = Object.values(gs.players).filter(x => x.finished).length;
      gs.results.push({ id: p.id, name: p.name, color: p.color, time: p.finishTime, place: p.place, isBot: !!p.isBot });
      toMonitor({ type: 'finished', id: p.id, name: p.name, place: p.place, time: p.finishTime });
      toAll({ type: 'finished', id: p.id, name: p.name, place: p.place, time: p.finishTime });
      if (Object.values(gs.players).every(x => x.finished)) {
        gs.phase = 'finished';
        toMonitor({ type: 'race_over', results: gs.results });
        toAll({ type: 'race_over', results: gs.results });
      }
      return;
    }

    if (m.type === 'restart') {
      if (ws.pid !== adminId) return;
      for (const [id, p] of Object.entries(gs.players)) if (p.isBot) delete gs.players[id];
      gs.phase = 'lobby'; gs.results = []; gs.botDiff = null;
      toMonitor({ type: 'state', state: pubState() });
      toAll({ type: 'state', state: pubState() });
      return;
    }
  });

  ws.on('close', () => {
    if (ws.role === 'monitor') { monitor = null; return; }
    if (ws.pid) {
      ips.delete(ws.ip);
      const wasAdmin = ws.pid === adminId;
      delete gs.players[ws.pid];
      if (wasAdmin) {
        const next = Object.values(gs.players).find(p => !p.isBot);
        if (next) { adminId = next.id; next.isAdmin = true; send(next.ws, { type: 'promoted' }); }
        else adminId = null;
      }
      toMonitor({ type: 'left', id: ws.pid });
      toAll({ type: 'left', id: ws.pid });
    }
  });
});

server.listen(PORT, () => {
  console.log(`\n🏁 VELOCITY Racing`);
  console.log(`   Monitor:    http://localhost:${PORT}/monitor`);
  console.log(`   Controller: http://localhost:${PORT}/controller\n`);
});
