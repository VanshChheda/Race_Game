# 🏁 TURBO RUSH — Complete Setup Guide

## What You Built
- **monitor.html** — Full-screen race display for your laptop
- **controller.html** — Phone controller (works on Android + iOS)
- **server.js** — WebSocket server connecting everything

---

## STEP 1: Install Node.js (Free, One-Time)

1. Go to **https://nodejs.org**
2. Click the **LTS** button (green, recommended)
3. Download and install it (just keep clicking Next)
4. Restart your computer after install

**Verify it worked:** Open Command Prompt and type:
```
node --version
```
You should see something like `v20.x.x`

---

## STEP 2: Set Up the Game Files

1. Create a folder anywhere, e.g. `C:\TurboRush\`
2. Put these 3 files inside it:
   - `server.js`
   - `monitor.html`
   - `controller.html`
   - `package.json`

3. Open **Command Prompt** in that folder:
   - Hold `Shift` + Right-click inside the folder
   - Select "Open PowerShell window here" or "Open Command Prompt here"

4. Install the one dependency:
```
npm install
```

5. Start the server:
```
node server.js
```

You'll see:
```
🏁 Racing Game Server running!
   Monitor: http://localhost:3000/monitor
   Controller: http://localhost:3000/controller
```

---

## STEP 3: Play on Your Local Network (Same WiFi)

### Find Your Local IP Address:
1. Open Command Prompt
2. Type: `ipconfig`
3. Find **IPv4 Address** under your WiFi adapter — looks like `192.168.x.x`

### Open the Monitor:
- Open Chrome/Edge on your laptop
- Go to: `http://localhost:3000/monitor`
- Put this in fullscreen (press F11)

### Players Join on Phone:
- Make sure phones are on the **same WiFi** as your laptop
- Open browser on phone
- Go to: `http://192.168.x.x:3000/controller` (use YOUR IP)
- OR scan the QR code shown on the monitor screen!

**The monitor screen shows a QR code automatically — phones just scan it!**

---

## STEP 4: How to Play

1. **First phone to join = Admin** (gets to choose map, laps, start game)
2. Up to 6 phones can join total
3. Admin picks map and laps from their phone
4. Admin presses START RACE
5. Everyone races! Use buttons or tilt your phone to steer

### Controls:
- **◀ ▶** buttons = Steer left/right
- **⬆** = Gas (accelerate)
- **⬇** = Brake
- Switch to **TILT** mode to steer by tilting your phone!

---

## STEP 5: Make It Playable From ANYWHERE (Free Hosting)

To let friends join from a different network, use **Render.com** (free):

### Deploy to Render (Free Forever):

1. **Create a GitHub account** at https://github.com (free)

2. **Create a new repository:**
   - Click + → New repository
   - Name it `turbo-rush`
   - Make it Public
   - Click Create

3. **Upload your files:**
   - Click "uploading an existing file"
   - Drag and drop: `server.js`, `monitor.html`, `controller.html`, `package.json`
   - Click "Commit changes"

4. **Create Render account** at https://render.com (free)

5. **Deploy:**
   - Click "New +" → "Web Service"
   - Connect your GitHub account
   - Select your `turbo-rush` repository
   - Settings:
     - **Name:** turbo-rush (or anything)
     - **Runtime:** Node
     - **Build Command:** `npm install`
     - **Start Command:** `node server.js`
     - **Plan:** Free
   - Click "Create Web Service"

6. **Your game is live!** Render gives you a URL like:
   `https://turbo-rush-xxxx.onrender.com`

7. **Share these URLs:**
   - Monitor: `https://turbo-rush-xxxx.onrender.com/monitor`
   - Controller: `https://turbo-rush-xxxx.onrender.com/controller`

> ⚠️ **Note:** Free Render apps sleep after 15 minutes of inactivity. First load may take 30-60 seconds to wake up. This is normal on the free tier.

---

## STEP 6: Keep Your Laptop Server Running (For LAN Play)

If playing locally, keep Command Prompt open with `node server.js` running.

### Auto-start on Windows (Optional):
1. Press `Win + R`, type `shell:startup`, press Enter
2. Create a file `start-game.bat` with:
```
@echo off
cd C:\TurboRush
node server.js
```
3. Copy this file to the startup folder

---

## GAME FEATURES

### 10 Maps:
1. 🏙️ **City Circuit** — Urban twisty track
2. 🏜️ **Desert Dunes** — Sandy oval with sand traps
3. ❄️ **Arctic Blast** — Figure-8 with ice patches
4. 🌲 **Forest Rush** — Winding forest path
5. 💜 **Neon Speedway** — Glowing oval with neon effects
6. 🌋 **Volcano Run** — Bumpy volcanic circuit
7. 🌊 **Ocean Drive** — Coastal track with puddles
8. ☁️ **Sky Highway** — Figure-8 in the clouds
9. 💎 **Crystal Cave** — Dark cave with walls
10. 🏰 **Castle Chase** — Complex castle layout

### 10 Obstacle Types:
- 🛢️ **Oil Slick** — Stops your car dead
- 🪨 **Rock Bump** — Slows you down
- 🧱 **Wall** — Bounces you back
- 🟫 **Mud Pit** — Heavy slowdown
- 🧊 **Ice Patch** — Makes you go faster (dangerous!)
- 🔶 **Barrel** — Bounces on collision
- ⭕ **Tire Stack** — Slight bounce
- 🔺 **Traffic Cone** — Medium slowdown
- 💧 **Puddle** — Mild slowdown
- 🏜️ **Sand Trap** — Strong slowdown

### Controller Modes:
- **Buttons Mode** — Left/Right + Gas/Brake buttons
- **Tilt Mode** — Tilt phone left/right to steer (gyroscope)

---

## TROUBLESHOOTING

**"Can't connect" on phone:**
- Make sure phone and laptop are on the same WiFi
- Check your IP with `ipconfig` again
- Try turning off Windows Firewall temporarily

**"Port in use" error:**
- Another program is using port 3000
- Edit server.js line 3, change `3000` to `3001`
- Use that port in all URLs

**Game runs slowly:**
- Close other browser tabs on the monitor laptop
- Use Chrome or Edge (best performance)
- Reduce number of players if needed

**Phone controller not responding:**
- Refresh the controller page
- Make sure you're on the same WiFi network

---

## SYSTEM REQUIREMENTS

- **Laptop:** Windows 11, any modern browser (Chrome recommended)
- **Phones:** Any Android or iOS phone with a modern browser
- **Network:** All devices on same WiFi for LAN play
- **Internet:** Only needed for online (Render) hosting

---

*Built with Node.js + WebSockets + HTML5 Canvas*
*No paid services required • 100% Free to run*
