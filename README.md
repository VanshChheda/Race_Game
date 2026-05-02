# 🏁 TURBO RUSH — Multiplayer Racing Game

> Laptop = Monitor | Phone = Controller | 2–6 Players | 100% Free

---

## ▶ Run the Game Right Now

Open the **VS Code terminal** (`Ctrl + `` ` ``) and run:

```bash
npm install
node server.js
```

Then open your browser:
- **Monitor (Laptop):** http://localhost:3000/monitor
- **Controller (Phone):** http://YOUR-LAN-IP:3000/controller

---

## 📁 File Structure

```
turbo-rush/
├── server.js          ← WebSocket game server (run this)
├── monitor.html       ← Laptop screen (race track + HUD)
├── controller.html    ← Phone controller (iOS + Android)
├── package.json       ← Dependencies (just "ws")
├── README.md          ← This file
└── SETUP_GUIDE.md     ← Full step-by-step deployment guide
```

---

## 🎮 How to Play

1. Run `node server.js` in terminal
2. Open `http://localhost:3000/monitor` on laptop → press **F11** for fullscreen
3. Players scan the **QR code** on screen with their phones
4. First phone to join becomes **Admin** (controls settings + start)
5. Admin picks map & laps → hits **START RACE** 🏁

---

## 🗺️ 10 Maps | 🚧 10 Obstacles | 📱 2 Control Modes

| Maps | Obstacles |
|------|-----------|
| 🏙️ City Circuit | 🛢️ Oil Slick |
| 🏜️ Desert Dunes | 🪨 Rock Bump |
| ❄️ Arctic Blast | 🧱 Wall (bounces) |
| 🌲 Forest Rush | 🟫 Mud Pit |
| 💜 Neon Speedway | 🧊 Ice Patch |
| 🌋 Volcano Run | 🔶 Barrel |
| 🌊 Ocean Drive | ⭕ Tire Stack |
| ☁️ Sky Highway | 🔺 Traffic Cone |
| 💎 Crystal Cave | 💧 Puddle |
| 🏰 Castle Chase | 🏜️ Sand Trap |

**Control modes:** Button (Left/Right + Gas/Brake) or **Tilt** (gyroscope steering)

---

## 🌐 Deploy Online for Free (Render.com)

See **SETUP_GUIDE.md** for full instructions.
Takes ~15 minutes. Free forever. Anyone can join from anywhere.

---

## ⚙️ Requirements

- Node.js 16+ → https://nodejs.org
- All players on same WiFi (for LAN) OR deployed to Render (for internet)
- Browser: Chrome / Edge (recommended)
