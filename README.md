# Hexhaven

An online multiplayer island trading and building game for **2–6 players**. Collect resources, build roads, settlements and cities, trade with friends, and be the first to reach the target score.

- Real-time online play: create a room and share the link or the 5-letter code.
- 2–6 players. With 5–6 players you get a **large 30-tile island**, a bigger bank (24 of each resource) and a bigger dev-card deck.
- Custom settings: time per move, dice, points to win, island size, the Raider discard limit, and the special building phase.
- **Move timer**: 15, 30, 60, 90 or 120 seconds per move, or no limit. When time runs out a bot plays the rest of that turn. After two misses in a row, or if someone leaves, a bot covers the seat until they come back and press "Take over".
- **Bots**: the host can fill empty seats with bots, so you can also play alone.
- **Balanced dice** (default): rolls are drawn from a shuffled deck of all 36 dice combinations, so numbers follow the expected odds closely and the same total never comes three times in a row. "Fully random" dice are also available.
- **Special building phase** (on by default with 5–6 players): after each turn, every other player in order may build or buy development cards before the next player rolls. Trading and playing cards aren't allowed then. Players who can't afford anything, or are offline, are skipped automatically.
- Full rules: setup in snake order, dice production, the Raider on a 7 (discard, move, steal), harbours (3:1 and 2:1), bank trades, player-to-player trade offers, development cards (Knight, Road Building, Year of Plenty, Monopoly, Victory Point), Longest Road and Largest Army.
- **3D board** (drawn with three.js): mountains, forests, brick piles, sheep, ships, houses and roads. Drag to turn it, scroll or pinch to zoom, or press **2D** for a flat board that is lighter on older devices.
- Works on phones, tablets and desktops, and can be installed as an app ("Add to Home Screen" / "Install app").
- On phones the game is one full screen: bank and players on top, your cards and big buttons at the bottom, with log, chat and trading in pop-up panels. Tap a spot once to choose it and again (or **Build**) to confirm; drag to move the map and pinch to zoom.
- Refreshing or reconnecting keeps your seat.
- In-game chat and a game log.
- All rules run on the server, so players can't cheat from their browser and can't see other players' hands.

## Run it on your computer

Requires Node.js 18 or newer.

```bash
npm install
```

```bash
npm start
```

Open http://localhost:3000. Other people on the same Wi-Fi can join at `http://<your-computer's-IP>:3000`.

To check the rules engine (it plays 58 full bot games):

```bash
npm test
```

## Put it online (so friends anywhere can join)

The game is one small Node.js server and uses WebSockets, so it needs a host that runs Node. Static-only hosts like GitHub Pages or plain Netlify won't work.

**Render (free tier):** click [![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/sohamkulkarni3010-max/Kataan) and sign in. The included `render.yaml` sets everything up. Or do it by hand:
1. Push this folder to a GitHub repository.
2. On render.com, choose New → Web Service and pick the repo.
3. Set the build command to `npm install` and the start command to `npm start`.
4. Deploy, then share the `https://…onrender.com` link.

**Railway / Fly.io / any Docker host:** a `Dockerfile` is included.

```bash
docker build -t hexhaven .
```

```bash
docker run -p 3000:3000 hexhaven
```

**A VPS:** run `npm install && npm start` behind any reverse proxy that passes WebSocket upgrades. Set `PORT` to change the port.

Rooms are kept in memory, so restarting the server ends games in progress. Idle rooms are cleared after 6 hours.

## Android app

`android/` is a small native app that shows the online game full screen. It uses the same server, so app and browser players can share a room, and changes to the website reach the app without a new version. It adds a "waking up the server" screen, Android's share menu, a working back button, invite links that open in the app, and it keeps the screen on during a game.

- **Install:** open the site on an Android phone (8.0 or newer) and tap **Get the Android app** (`public/hexhaven.apk`). It is a test version: it has not been tried on a real phone yet. Android asks you to allow installs from your browser the first time.
- **Build it:** install JDK 17+, Gradle 8.13+ and the Android SDK (platform 36), then run the command below.
- **Signing:** the key is not in this repository. Set `HEXHAVEN_KEYSTORE_PROPERTIES` to the path of your `keystore.properties`. Every update must be signed with the same key, or phones refuse it. Raise `versionCode` in `android/app/build.gradle` for each release, and copy the result to `public/hexhaven.apk`.
- **Another address:** change `gameHost` in `android/app/build.gradle`. If you use another key, also update its fingerprint in `public/.well-known/assetlinks.json`.

```bash
cd android && gradle assembleRelease
```

## Project layout

| File | What it does |
|---|---|
| `game.js` | Rules engine: board generation, every action, scoring |
| `bot.js` | How the bot chooses its moves |
| `server.js` | Express + Socket.IO server: rooms, joining, reconnecting |
| `public/` | Browser client: `index.html`, `app.js` (interface), `board3d.js` (3D board), `svgboard.js` and `board.js` (2D board and tile art), `style.css`, app manifest and icon |
| `android/` | Android app (one Java file, no libraries) |
| `test/sim.js` | Plays full random-bot games and checks the rules hold |
