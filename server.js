'use strict';
const path = require('path');
const http = require('http');
const express = require('express');
const { Server } = require('socket.io');
const { Game, GameError } = require('./game');

const PORT = process.env.PORT || 3000;
const app = express();
app.use(express.static(path.join(__dirname, 'public')));
// 3D library for the board (served from the installed package)
app.use('/vendor/three', express.static(path.join(__dirname, 'node_modules', 'three')));
app.get('/health', (_req, res) => res.send('ok'));

const server = http.createServer(app);
const io = new Server(server, { cors: { origin: '*' } });

const rooms = new Map(); // code -> Game

function newCode() {
  const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  let code;
  do { code = Array.from({ length: 5 }, () => A[Math.floor(Math.random() * A.length)]).join(''); } while (rooms.has(code));
  return code;
}

async function broadcast(game) {
  const sockets = await io.in(game.code).fetchSockets();
  for (const s of sockets) s.emit('state', game.viewFor(s.data.key));
}

function errMsg(e) {
  if (e instanceof GameError) return e.message;
  console.error(e);
  return 'Something went wrong';
}

function attach(socket, game, key) {
  socket.data.key = key;
  socket.data.code = game.code;
  socket.join(game.code);
  const p = game.byKey(key);
  if (p) p.connected = true;
}

io.on('connection', (socket) => {
  socket.on('create', ({ name, key } = {}, cb = () => {}) => {
    try {
      if (typeof key !== 'string' || key.length < 8) throw new GameError('Bad player key');
      const game = new Game(newCode());
      rooms.set(game.code, game);
      game.addPlayer(key, name);
      attach(socket, game, key);
      cb({ ok: true, code: game.code });
      broadcast(game);
    } catch (e) { cb({ error: errMsg(e) }); }
  });

  socket.on('join', ({ code, name, key } = {}, cb = () => {}) => {
    try {
      if (typeof key !== 'string' || key.length < 8) throw new GameError('Bad player key');
      code = String(code || '').trim().toUpperCase();
      const game = rooms.get(code);
      if (!game) throw new GameError('No room with that code');
      if (socket.data.code && socket.data.code !== code) socket.leave(socket.data.code);
      if (!game.byKey(key)) game.addPlayer(key, name);
      attach(socket, game, key);
      cb({ ok: true, code });
      broadcast(game);
    } catch (e) { cb({ error: errMsg(e) }); }
  });

  socket.on('leave', (_d, cb = () => {}) => {
    const game = rooms.get(socket.data.code);
    if (game) {
      socket.leave(game.code);
      if (game.phase === 'lobby') game.removePlayer(socket.data.key);
      else game.playerDisconnected(socket.data.key);
      broadcast(game);
    }
    socket.data.code = null;
    cb({ ok: true });
  });

  socket.on('action', (a, cb = () => {}) => {
    const game = rooms.get(socket.data.code);
    if (!game) return cb({ error: 'You are not in a room' });
    try {
      game.act(socket.data.key, a);
      cb({ ok: true });
      broadcast(game);
    } catch (e) { cb({ error: errMsg(e) }); }
  });

  socket.on('disconnect', async () => {
    const game = rooms.get(socket.data.code);
    if (!game) return;
    const others = (await io.in(game.code).fetchSockets()).some((s) => s.data.key === socket.data.key);
    if (others) return;
    if (game.phase === 'lobby') game.removePlayer(socket.data.key);
    else game.playerDisconnected(socket.data.key);
    broadcast(game);
  });
});

// Clean up rooms nobody has touched for 6 hours.
setInterval(() => {
  const cutoff = Date.now() - 6 * 3600 * 1000;
  for (const [code, g] of rooms) if (g.lastActivity < cutoff || g.players.length === 0) rooms.delete(code);
}, 10 * 60 * 1000).unref();

server.listen(PORT, () => console.log(`Hexhaven running on http://localhost:${PORT}`));
