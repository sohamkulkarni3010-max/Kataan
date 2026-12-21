'use strict';
// Hexhaven – authoritative game engine. All rules are enforced here.

const { randomInt } = require('crypto');
const bot = require('./bot');

const RES = ['timber', 'clay', 'wool', 'grain', 'stone'];
const TERRAIN_RES = { forest: 'timber', hills: 'clay', pasture: 'wool', fields: 'grain', mountains: 'stone', desert: null };
const COSTS = {
  road: { timber: 1, clay: 1 },
  settlement: { timber: 1, clay: 1, wool: 1, grain: 1 },
  city: { grain: 2, stone: 3 },
  dev: { wool: 1, grain: 1, stone: 1 },
};
const COLORS = ['#d64541', '#2f80ed', '#f2f2f2', '#f2994a', '#27ae60', '#9b51e0'];
const DEV_NAMES = { knight: 'Knight', roadBuilding: 'Road Building', yearOfPlenty: 'Year of Plenty', monopoly: 'Monopoly', vp: 'Victory Point' };
const RES_NAMES = { timber: 'Timber', clay: 'Clay', wool: 'Wool', grain: 'Grain', stone: 'Stone' };

class GameError extends Error {}
const fail = (m) => { throw new GameError(m); };

function shuffle(a) {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
const emptyRes = () => ({ timber: 0, clay: 0, wool: 0, grain: 0, stone: 0 });
const total = (r) => RES.reduce((s, k) => s + (r[k] || 0), 0);
const hasRes = (have, cost) => RES.every((k) => (have[k] || 0) >= (cost[k] || 0));
function moveRes(from, to, amounts) {
  for (const k of RES) { const n = amounts[k] || 0; from[k] -= n; to[k] += n; }
}
function resText(r) {
  return RES.filter((k) => r[k]).map((k) => `${r[k]} ${RES_NAMES[k]}`).join(', ') || 'nothing';
}
function parseRes(obj) {
  const out = emptyRes();
  if (!obj || typeof obj !== 'object') fail('Bad resources');
  for (const k of RES) {
    const n = obj[k] === undefined ? 0 : obj[k];
    if (!Number.isInteger(n) || n < 0 || n > 99) fail('Bad resource amount');
    out[k] = n;
  }
  return out;
}

// ---------------------------------------------------------------- board
function generateBoard(large) {
  const rows = large ? [3, 4, 5, 6, 5, 4, 3] : [3, 4, 5, 4, 3];
  const terrainCounts = large
    ? { forest: 6, pasture: 6, fields: 6, hills: 5, mountains: 5, desert: 2 }
    : { forest: 4, pasture: 4, fields: 4, hills: 3, mountains: 3, desert: 1 };
  const numberCounts = large
    ? { 2: 2, 3: 3, 4: 3, 5: 3, 6: 3, 8: 3, 9: 3, 10: 3, 11: 3, 12: 2 }
    : { 2: 1, 3: 2, 4: 2, 5: 2, 6: 2, 8: 2, 9: 2, 10: 2, 11: 2, 12: 1 };

  const W = Math.sqrt(3);
  const hexes = [], vertices = [], edges = [];
  const vMap = new Map(), eMap = new Map();
  rows.forEach((n, r) => {
    for (let i = 0; i < n; i++) {
      const x = (i - (n - 1) / 2) * W;
      const y = (r - (rows.length - 1) / 2) * 1.5;
      const hex = { id: hexes.length, x: +x.toFixed(4), y: +y.toFixed(4), vertices: [], terrain: null, number: null };
      for (let k = 0; k < 6; k++) {
        const a = (Math.PI / 180) * (60 * k - 30);
        const vx = x + Math.cos(a), vy = y + Math.sin(a);
        const key = Math.round(vx * 100) + ',' + Math.round(vy * 100);
        let v = vMap.get(key);
        if (!v) {
          v = { id: vertices.length, x: +vx.toFixed(4), y: +vy.toFixed(4), hexes: [], adj: [], edges: [], port: null };
          vertices.push(v); vMap.set(key, v);
        }
        v.hexes.push(hex.id);
        hex.vertices.push(v.id);
      }
      for (let k = 0; k < 6; k++) {
        const a = hex.vertices[k], b = hex.vertices[(k + 1) % 6];
        const key = Math.min(a, b) + '-' + Math.max(a, b);
        let e = eMap.get(key);
        if (!e) {
          e = { id: edges.length, v: [a, b], hexes: [] };
          edges.push(e); eMap.set(key, e);
          vertices[a].adj.push(b); vertices[b].adj.push(a);
          vertices[a].edges.push(e.id); vertices[b].edges.push(e.id);
        }
        e.hexes.push(hex.id);
      }
      hexes.push(hex);
    }
  });

  // hex adjacency (share an edge)
  const neighbors = hexes.map(() => new Set());
  for (const e of edges) if (e.hexes.length === 2) { neighbors[e.hexes[0]].add(e.hexes[1]); neighbors[e.hexes[1]].add(e.hexes[0]); }

  const terrains = [];
  for (const [t, c] of Object.entries(terrainCounts)) for (let i = 0; i < c; i++) terrains.push(t);
  const numbers = [];
  for (const [nn, c] of Object.entries(numberCounts)) for (let i = 0; i < c; i++) numbers.push(+nn);

  for (let attempt = 0; attempt < 5000; attempt++) {
    shuffle(terrains); shuffle(numbers);
    let ni = 0;
    hexes.forEach((h, i) => { h.terrain = terrains[i]; h.number = h.terrain === 'desert' ? null : numbers[ni++]; });
    const hot = (h) => h.number === 6 || h.number === 8;
    const ok = hexes.every((h) => !hot(h) || [...neighbors[h.id]].every((o) => !hot(hexes[o])));
    if (ok) break;
  }

  // ports, evenly spaced around the coast
  const coast = edges.filter((e) => e.hexes.length === 1);
  const mid = (e) => ({ x: (vertices[e.v[0]].x + vertices[e.v[1]].x) / 2, y: (vertices[e.v[0]].y + vertices[e.v[1]].y) / 2 });
  coast.sort((a, b) => Math.atan2(mid(a).y, mid(a).x) - Math.atan2(mid(b).y, mid(b).x));
  const portTypes = shuffle(large
    ? ['any', 'any', 'any', 'any', 'any', 'timber', 'clay', 'wool', 'wool', 'grain', 'stone']
    : ['any', 'any', 'any', 'any', 'timber', 'clay', 'wool', 'grain', 'stone']);
  const step = coast.length / portTypes.length;
  const ports = portTypes.map((type, i) => {
    const e = coast[Math.floor(i * step + step / 2) % coast.length];
    const m = mid(e), h = hexes[e.hexes[0]];
    const dx = m.x - h.x, dy = m.y - h.y, len = Math.hypot(dx, dy);
    const port = { edge: e.id, type, ratio: type === 'any' ? 3 : 2, x: +(m.x + (dx / len) * 0.55).toFixed(4), y: +(m.y + (dy / len) * 0.55).toFixed(4) };
    for (const vid of e.v) vertices[vid].port = { type, ratio: port.ratio };
    return port;
  });

  return { large, hexes, vertices, edges, ports };
}

// ---------------------------------------------------------------- game
const ACTIONS = new Set(['chat', 'settings', 'color', 'start', 'build', 'roll', 'discard', 'moveRobber', 'steal',
  'buyDev', 'playDev', 'endRoadBuilding', 'passBuild', 'bankTrade', 'offer', 'respond', 'acceptOffer', 'cancelOffer', 'endTurn',
  'addBot', 'removeBot', 'back']);
const LOBBY_ONLY = new Set(['settings', 'color', 'start', 'addBot', 'removeBot']);
// These don't count as making a move, so they don't restart the move clock.
const NOT_A_MOVE = new Set(['chat', 'offer', 'respond', 'cancelOffer', 'back']);

const TIMERS = [0, 15, 30, 60, 90, 120]; // seconds per move; 0 = no timer
const BOT_NAMES = ['Pine', 'Fern', 'Gull', 'Ember', 'Reed', 'Moss'];
const BOT_DELAY = 1100;       // pause between bot moves, so people can follow along
const BUILD_WINDOW = 30;      // longest wait for someone in the special building phase
const OFFLINE_GRACE = 15000;  // a dropped player gets this long to reconnect before the bot steps in
const OFFLINE_GRACE_NO_TIMER = 60000;

class Game {
  constructor(code) {
    this.code = code;
    this.phase = 'lobby';
    this.players = [];
    this.hostId = null;
    this.settings = { vpToWin: 10, boardSize: 'auto', discardLimit: 7, specialBuild: 'auto', turnTimer: 60, dice: 'balanced' };
    this.diceDeck = [];       // balanced dice: the rolls still to come
    this.lastSums = [];
    this.stepAt = Date.now(); // when the current move started
    this.autoKey = null;      // the turn a bot is finishing for someone who ran out of time
    this.log = [];
    this.chat = [];
    this.lastActivity = Date.now();
  }

  // ---------- players
  byKey(key) { return this.players.find((p) => p.key === key); }
  byId(id) { return this.players.find((p) => p.id === id); }
  addPlayer(key, name, isBot = false) {
    if (this.phase !== 'lobby') fail('That game has already started');
    if (this.players.length >= 6) fail('Room is full (6 players max)');
    name = String(name || '').trim().slice(0, 16) || `Player ${this.players.length + 1}`;
    const used = new Set(this.players.map((p) => p.color));
    const p = {
      key, id: 'p' + Math.random().toString(36).slice(2, 9), name, color: COLORS.find((c) => !used.has(c)),
      isBot, away: false, left: false, missed: 0, droppedAt: 0,
      connected: true, resources: emptyRes(), devCards: [], knights: 0,
      roadsLeft: 15, settlementsLeft: 5, citiesLeft: 4, playedDevThisTurn: false,
    };
    this.players.push(p);
    if (!this.hostId && !isBot) this.hostId = p.id;
    this.addLog(`${p.name} joined the room`);
    return p;
  }
  removePlayer(key) {
    const p = this.byKey(key);
    if (!p || this.phase !== 'lobby') return;
    this.players = this.players.filter((x) => x !== p);
    if (this.hostId === p.id) { const next = this.players.find((q) => !q.isBot); this.hostId = next ? next.id : null; }
    this.addLog(`${p.name} left the room`);
  }
  addLog(text) { this.log.push({ t: Date.now(), text }); if (this.log.length > 200) this.log.shift(); }
  current() { return this.players[this.turn]; }
  // The player allowed to act right now: during the special building phase that is the builder.
  actor() { return this.subphase === 'specialBuild' ? this.players[this.sbOrder[this.sbIdx]] : this.current(); }
  requireTurn(p) { if (this.actor() !== p) fail(this.subphase === 'specialBuild' ? 'Wait for your chance to build' : 'It is not your turn'); }
  requireSub(...subs) { if (!subs.includes(this.subphase)) fail('You cannot do that right now'); }
  requireMain() { if (this.phase !== 'main') fail('You cannot do that right now'); }

  act(key, a, byBot = false) {
    const p = this.byKey(key);
    if (!p) fail('You are not in this game');
    if (!a || typeof a.type !== 'string' || !ACTIONS.has(a.type)) fail('Unknown action');
    if (this.phase === 'ended' && a.type !== 'chat') fail('The game is over');
    if (LOBBY_ONLY.has(a.type) && this.phase !== 'lobby') fail('Game already started');
    if (!byBot) this.lastActivity = Date.now();
    const sub = this.subphase;
    this['do_' + a.type](p, a);
    if (!byBot && a.type !== 'chat') this.takeOver(p);
    if (a.type === 'start' || (!NOT_A_MOVE.has(a.type) && !(sub === 'discard' && this.subphase === 'discard'))) this.stepAt = Date.now();
    this.checkWin();
  }

  // ---------- lobby
  do_chat(p, a) {
    const text = String(a.text || '').trim().slice(0, 300);
    if (!text) return;
    this.chat.push({ t: Date.now(), pid: p.id, name: p.name, color: p.color, text });
    if (this.chat.length > 200) this.chat.shift();
  }
  do_settings(p, a) {
    if (this.phase !== 'lobby') fail('Game already started');
    if (p.id !== this.hostId) fail('Only the host can change settings');
    const s = a.settings || {};
    if (s.vpToWin !== undefined) {
      if (!Number.isInteger(s.vpToWin) || s.vpToWin < 3 || s.vpToWin > 20) fail('Victory points must be 3–20');
      this.settings.vpToWin = s.vpToWin;
    }
    if (s.boardSize !== undefined) {
      if (!['auto', 'standard', 'large'].includes(s.boardSize)) fail('Bad board size');
      this.settings.boardSize = s.boardSize;
    }
    if (s.discardLimit !== undefined) {
      if (!Number.isInteger(s.discardLimit) || s.discardLimit < 5 || s.discardLimit > 15) fail('Discard limit must be 5–15');
      this.settings.discardLimit = s.discardLimit;
    }
    if (s.turnTimer !== undefined) {
      if (!TIMERS.includes(s.turnTimer)) fail('Bad timer setting');
      this.settings.turnTimer = s.turnTimer;
    }
    if (s.dice !== undefined) {
      if (!['balanced', 'random'].includes(s.dice)) fail('Bad dice setting');
      this.settings.dice = s.dice;
    }
    if (s.specialBuild !== undefined) {
      if (!['auto', 'on', 'off'].includes(s.specialBuild)) fail('Bad special building setting');
      this.settings.specialBuild = s.specialBuild;
    }
  }
  do_addBot(p) {
    if (p.id !== this.hostId) fail('Only the host can add bots');
    const name = BOT_NAMES.find((n) => !this.players.some((q) => q.name === n));
    this.addPlayer('bot:' + Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2), name, true);
  }
  do_removeBot(p, a) {
    if (p.id !== this.hostId) fail('Only the host can remove bots');
    const b = this.byId(a.id);
    if (!b || !b.isBot) fail('That is not a bot');
    this.removePlayer(b.key);
  }
  do_color(p, a) {
    if (this.phase !== 'lobby') fail('Game already started');
    if (!COLORS.includes(a.color)) fail('Bad colour');
    if (this.players.some((q) => q !== p && q.color === a.color)) fail('Colour taken');
    p.color = a.color;
  }
  do_start(p) {
    if (this.phase !== 'lobby') fail('Game already started');
    if (p.id !== this.hostId) fail('Only the host can start the game');
    const n = this.players.length;
    if (n < 2) fail('You need at least 2 players');
    const large = this.settings.boardSize === 'large' || (this.settings.boardSize === 'auto' && n > 4);
    this.board = generateBoard(large);
    this.buildings = {};
    this.roads = {};
    const bankN = large ? 24 : 19;
    this.bank = { timber: bankN, clay: bankN, wool: bankN, grain: bankN, stone: bankN };
    const deck = [];
    const counts = large
      ? { knight: 20, vp: 5, roadBuilding: 3, yearOfPlenty: 3, monopoly: 3 }
      : { knight: 14, vp: 5, roadBuilding: 2, yearOfPlenty: 2, monopoly: 2 };
    for (const [t, c] of Object.entries(counts)) for (let i = 0; i < c; i++) deck.push(t);
    this.devDeck = shuffle(deck);
    this.robberHex = this.board.hexes.find((h) => h.terrain === 'desert').id;
    shuffle(this.players);
    const order = [...Array(n).keys()];
    this.setupOrder = [...order, ...order.slice().reverse()];
    this.setupStep = 0;
    this.turn = this.setupOrder[0];
    this.phase = 'setup';
    this.subphase = 'settlement';
    this.turnNumber = 0;
    this.dice = null;
    this.longestRoad = { pid: null, len: 0 };
    this.largestArmy = { pid: null, size: 0 };
    this.roadLens = {};
    this.tradeOffer = null;
    this.pendingDiscards = {};
    this.stealFrom = [];
    this.freeRoads = 0;
    this.returnTo = null;
    this.lastSettlement = null;
    this.winner = null;
    this.sbEnabled = this.settings.specialBuild === 'on' || (this.settings.specialBuild === 'auto' && n >= 5);
    this.sbOrder = [];
    this.sbIdx = 0;
    this.addLog(`Game started on the ${large ? 'large (5–6 player)' : 'standard'} island. First to ${this.settings.vpToWin} points wins!${this.sbEnabled ? ' Special building phase is on.' : ''}`);
    this.addLog(`Turn order: ${this.players.map((q) => q.name).join(' → ')}`);
  }

  // ---------- geometry helpers
  validVertex(id) { if (!Number.isInteger(id) || !this.board.vertices[id]) fail('Bad location'); return this.board.vertices[id]; }
  validEdge(id) { if (!Number.isInteger(id) || !this.board.edges[id]) fail('Bad location'); return this.board.edges[id]; }
  vertexFree(vid) {
    if (this.buildings[vid]) return false;
    return this.board.vertices[vid].adj.every((a) => !this.buildings[a]);
  }
  canSettle(p, vid, needRoad) {
    if (!this.vertexFree(vid)) return false;
    if (!needRoad) return true;
    return this.board.vertices[vid].edges.some((e) => this.roads[e] === p.id);
  }
  canRoad(p, eid) {
    if (this.roads[eid] !== undefined) return false;
    return this.board.edges[eid].v.some((vid) => {
      const b = this.buildings[vid];
      if (b) return b.owner === p.id;
      return this.board.vertices[vid].edges.some((x) => x !== eid && this.roads[x] === p.id);
    });
  }
  pay(p, cost) {
    if (!hasRes(p.resources, cost)) fail('Not enough resources');
    moveRes(p.resources, this.bank, cost);
  }

  // ---------- building
  do_build(p, a) {
    this.requireTurn(p);
    const kind = a.kind;
    if (this.phase === 'setup') {
      if (kind === 'settlement') {
        this.requireSub('settlement');
        const v = this.validVertex(a.id);
        if (!this.vertexFree(v.id)) fail('Too close to another settlement');
        this.buildings[v.id] = { owner: p.id, type: 'settlement' };
        p.settlementsLeft--;
        this.lastSettlement = v.id;
        const second = this.setupStep >= this.players.length;
        if (second) {
          const got = emptyRes();
          for (const hid of v.hexes) {
            const r = TERRAIN_RES[this.board.hexes[hid].terrain];
            if (r && this.bank[r] > 0) { this.bank[r]--; p.resources[r]++; got[r]++; }
          }
          this.addLog(`${p.name} placed their second settlement and collected ${resText(got)}`);
        } else this.addLog(`${p.name} placed a settlement`);
        this.subphase = 'road';
      } else if (kind === 'road') {
        this.requireSub('road');
        const e = this.validEdge(a.id);
        if (this.roads[e.id] !== undefined || !e.v.includes(this.lastSettlement)) fail('Road must touch the settlement you just placed');
        this.roads[e.id] = p.id;
        p.roadsLeft--;
        this.setupStep++;
        if (this.setupStep >= this.setupOrder.length) {
          this.phase = 'main';
          this.turn = 0;
          this.turnNumber = 1;
          this.subphase = 'roll';
          this.addLog(`Setup complete! ${this.current().name} rolls first.`);
        } else {
          this.turn = this.setupOrder[this.setupStep];
          this.subphase = 'settlement';
        }
        this.updateLongestRoad();
      } else fail('Place a settlement then a road');
      return;
    }
    this.requireMain();
    if (kind === 'road') {
      const e = this.validEdge(a.id);
      if (p.roadsLeft <= 0) fail('No roads left');
      if (!this.canRoad(p, e.id)) fail('A road must connect to your roads or buildings');
      if (this.subphase === 'roadBuilding') {
        this.freeRoads--;
      } else {
        this.requireSub('actions', 'specialBuild');
        this.pay(p, COSTS.road);
      }
      this.roads[e.id] = p.id;
      p.roadsLeft--;
      this.addLog(`${p.name} built a road`);
      if (this.subphase === 'roadBuilding') {
        const more = p.roadsLeft > 0 && this.board.edges.some((x) => this.canRoad(p, x.id));
        if (this.freeRoads <= 0 || !more) { this.subphase = this.returnTo; this.freeRoads = 0; }
      }
      this.updateLongestRoad();
    } else if (kind === 'settlement') {
      this.requireSub('actions', 'specialBuild');
      const v = this.validVertex(a.id);
      if (p.settlementsLeft <= 0) fail('No settlements left – upgrade one to a city');
      if (!this.canSettle(p, v.id, true)) fail('Settlements need a road of yours and 2 spaces from other buildings');
      this.pay(p, COSTS.settlement);
      this.buildings[v.id] = { owner: p.id, type: 'settlement' };
      p.settlementsLeft--;
      this.addLog(`${p.name} built a settlement`);
      this.updateLongestRoad();
    } else if (kind === 'city') {
      this.requireSub('actions', 'specialBuild');
      const v = this.validVertex(a.id);
      const b = this.buildings[v.id];
      if (!b || b.owner !== p.id || b.type !== 'settlement') fail('Cities upgrade one of your settlements');
      if (p.citiesLeft <= 0) fail('No cities left');
      this.pay(p, COSTS.city);
      b.type = 'city';
      p.citiesLeft--;
      p.settlementsLeft++;
      this.addLog(`${p.name} upgraded a settlement to a city`);
    } else fail('Bad build');
    this.sbAfterBuild(p);
  }

  // ---------- longest road / largest army
  roadLength(pid) {
    const { vertices, edges } = this.board;
    let best = 0;
    const dfs = (vid, used, len) => {
      if (len > best) best = len;
      const b = this.buildings[vid];
      if (len > 0 && b && b.owner !== pid) return; // opponent's building cuts the road
      for (const eid of vertices[vid].edges) {
        if (this.roads[eid] !== pid || used.has(eid)) continue;
        used.add(eid);
        const e = edges[eid];
        dfs(e.v[0] === vid ? e.v[1] : e.v[0], used, len + 1);
        used.delete(eid);
      }
    };
    for (const k of Object.keys(this.roads)) {
      if (this.roads[k] !== pid) continue;
      for (const vid of edges[+k].v) dfs(vid, new Set(), 0);
    }
    return best;
  }
  updateLongestRoad() {
    const lens = {};
    for (const p of this.players) lens[p.id] = this.roadLength(p.id);
    this.roadLens = lens;
    const max = Math.max(0, ...Object.values(lens));
    const holder = this.longestRoad.pid;
    if (holder && lens[holder] === max && max >= 5) { this.longestRoad.len = max; return; }
    const top = this.players.filter((p) => lens[p.id] === max);
    if (max >= 5 && top.length === 1) {
      this.longestRoad = { pid: top[0].id, len: max };
      this.addLog(`🛣️ ${top[0].name} now has the Longest Road (${max})`);
    } else if (holder) {
      this.longestRoad = { pid: null, len: 0 };
      this.addLog(`🛣️ Nobody holds the Longest Road now`);
    }
  }
  updateLargestArmy(p) {
    if (p.knights >= 3 && p.knights > this.largestArmy.size) {
      if (this.largestArmy.pid !== p.id) this.addLog(`⚔️ ${p.name} now has the Largest Army (${p.knights})`);
      this.largestArmy = { pid: p.id, size: p.knights };
    }
  }

  vp(p, includeHidden) {
    let v = 0;
    for (const b of Object.values(this.buildings)) if (b.owner === p.id) v += b.type === 'city' ? 2 : 1;
    if (this.longestRoad && this.longestRoad.pid === p.id) v += 2;
    if (this.largestArmy && this.largestArmy.pid === p.id) v += 2;
    if (includeHidden) v += p.devCards.filter((c) => c.type === 'vp').length;
    return v;
  }
  checkWin() {
    if (this.phase !== 'main') return;
    const p = this.current();
    if (this.vp(p, true) >= this.settings.vpToWin) {
      this.phase = 'ended';
      this.winner = p.id;
      this.addLog(`🏆 ${p.name} wins with ${this.vp(p, true)} victory points!`);
    }
  }

  // ---------- dice, robber
  do_roll(p) {
    this.requireMain(); this.requireTurn(p); this.requireSub('roll');
    const [d1, d2] = this.dice = this.rollDice();
    const sum = d1 + d2;
    this.addLog(`🎲 ${p.name} rolled ${sum}`);
    if (sum === 7) {
      this.pendingDiscards = {};
      for (const q of this.players) {
        const t = total(q.resources);
        if (t > this.settings.discardLimit) this.pendingDiscards[q.id] = Math.floor(t / 2);
      }
      this.returnTo = 'actions';
      const names = Object.keys(this.pendingDiscards).map((id) => this.byId(id).name);
      if (names.length) { this.subphase = 'discard'; this.addLog(`Raider! ${names.join(', ')} must discard half their cards`); }
      else this.subphase = 'moveRobber';
    } else {
      this.produce(sum);
      this.subphase = 'actions';
    }
  }
  // Balanced dice draw from a shuffled deck holding each of the 36 dice combinations once, so every number
  // comes up about as often as it should. A repeat of the last total is made less likely, and the same
  // total never comes three times in a row. The deck is refilled with a third left, so nobody can count it out.
  rollDice() {
    if (this.settings.dice === 'random') return [randomInt(1, 7), randomInt(1, 7)];
    if (this.diceDeck.length <= 12) for (let a = 1; a <= 6; a++) for (let b = 1; b <= 6; b++) this.diceDeck.push([a, b]);
    const [x, y] = this.lastSums;
    const weight = (d) => { const sum = d[0] + d[1]; return sum !== x ? 10 : x === y ? 0 : 4; };
    let n = randomInt(this.diceDeck.reduce((t, d) => t + weight(d), 0));
    const i = this.diceDeck.findIndex((d) => (n -= weight(d)) < 0);
    const [d] = this.diceDeck.splice(i, 1);
    this.lastSums = [d[0] + d[1], x];
    return d;
  }
  produce(sum) {
    const gains = {};
    const need = emptyRes();
    for (const p of this.players) gains[p.id] = emptyRes();
    for (const h of this.board.hexes) {
      if (h.number !== sum || h.id === this.robberHex) continue;
      const r = TERRAIN_RES[h.terrain];
      for (const vid of h.vertices) {
        const b = this.buildings[vid];
        if (!b) continue;
        const amt = b.type === 'city' ? 2 : 1;
        gains[b.owner][r] += amt;
        need[r] += amt;
      }
    }
    for (const r of RES) {
      if (need[r] <= this.bank[r]) continue;
      const recips = this.players.filter((p) => gains[p.id][r] > 0);
      if (recips.length === 1) gains[recips[0].id][r] = this.bank[r];
      else for (const p of recips) gains[p.id][r] = 0;
      this.addLog(`The bank ran short of ${RES_NAMES[r]}`);
    }
    for (const p of this.players) {
      const g = gains[p.id];
      if (total(g) === 0) continue;
      moveRes(this.bank, p.resources, g);
      this.addLog(`${p.name} collected ${resText(g)}`);
    }
  }
  do_discard(p, a) {
    if (this.subphase !== 'discard' || !this.pendingDiscards[p.id]) fail('You do not need to discard');
    const r = parseRes(a.resources);
    if (total(r) !== this.pendingDiscards[p.id]) fail(`Discard exactly ${this.pendingDiscards[p.id]} cards`);
    if (!hasRes(p.resources, r)) fail('You do not have those cards');
    moveRes(p.resources, this.bank, r);
    delete this.pendingDiscards[p.id];
    this.addLog(`${p.name} discarded ${total(r)} cards`);
    if (Object.keys(this.pendingDiscards).length === 0) this.subphase = 'moveRobber';
  }
  do_moveRobber(p, a) {
    this.requireMain(); this.requireTurn(p); this.requireSub('moveRobber');
    const hid = a.hex;
    if (!Number.isInteger(hid) || !this.board.hexes[hid]) fail('Bad hex');
    if (hid === this.robberHex) fail('The raider must move to a different tile');
    this.robberHex = hid;
    this.addLog(`${p.name} moved the raider`);
    const victims = new Set();
    for (const vid of this.board.hexes[hid].vertices) {
      const b = this.buildings[vid];
      if (b && b.owner !== p.id && total(this.byId(b.owner).resources) > 0) victims.add(b.owner);
    }
    const list = [...victims];
    if (list.length === 0) this.subphase = this.returnTo;
    else if (list.length === 1) { this.stealCard(p, this.byId(list[0])); this.subphase = this.returnTo; }
    else { this.stealFrom = list; this.subphase = 'steal'; }
  }
  do_steal(p, a) {
    this.requireTurn(p); this.requireSub('steal');
    if (!this.stealFrom.includes(a.target)) fail('Pick a player next to the raider');
    this.stealCard(p, this.byId(a.target));
    this.stealFrom = [];
    this.subphase = this.returnTo;
  }
  stealCard(p, victim) {
    const pool = [];
    for (const r of RES) for (let i = 0; i < victim.resources[r]; i++) pool.push(r);
    if (!pool.length) return;
    const r = pool[Math.floor(Math.random() * pool.length)];
    victim.resources[r]--; p.resources[r]++;
    this.addLog(`${p.name} stole a card from ${victim.name}`);
  }

  // ---------- development cards
  do_buyDev(p) {
    this.requireMain(); this.requireTurn(p); this.requireSub('actions', 'specialBuild');
    if (!this.devDeck.length) fail('No development cards left');
    this.pay(p, COSTS.dev);
    p.devCards.push({ type: this.devDeck.pop(), bought: this.turnNumber });
    this.addLog(`${p.name} bought a development card`);
    this.sbAfterBuild(p);
  }
  do_playDev(p, a) {
    this.requireMain(); this.requireTurn(p); this.requireSub('roll', 'actions');
    if (p.playedDevThisTurn) fail('Only one development card per turn');
    const idx = p.devCards.findIndex((c) => c.type === a.card && c.type !== 'vp' && c.bought < this.turnNumber);
    if (idx < 0) fail('You cannot play that card (cards bought this turn must wait)');
    const type = a.card;
    if (type === 'yearOfPlenty') {
      const picks = a.res;
      if (!Array.isArray(picks) || picks.length !== 2 || !picks.every((r) => RES.includes(r))) fail('Pick two resources');
      const want = emptyRes(); picks.forEach((r) => want[r]++);
      if (!hasRes(this.bank, want)) fail('The bank does not have those');
      moveRes(this.bank, p.resources, want);
      this.addLog(`${p.name} played Year of Plenty and took ${resText(want)}`);
    } else if (type === 'monopoly') {
      const r = a.res;
      if (!RES.includes(r)) fail('Pick a resource');
      let n = 0;
      for (const q of this.players) if (q !== p) { n += q.resources[r]; q.resources[r] = 0; }
      p.resources[r] += n;
      this.addLog(`${p.name} played Monopoly on ${RES_NAMES[r]} and took ${n}`);
    } else if (type === 'roadBuilding') {
      this.freeRoads = Math.min(2, p.roadsLeft);
      if (this.freeRoads === 0) fail('You have no roads left');
      this.returnTo = this.subphase;
      this.subphase = 'roadBuilding';
      this.addLog(`${p.name} played Road Building`);
    } else if (type === 'knight') {
      p.knights++;
      this.addLog(`${p.name} played a Knight`);
      this.updateLargestArmy(p);
      this.returnTo = this.subphase;
      this.subphase = 'moveRobber';
    }
    p.devCards.splice(idx, 1);
    p.playedDevThisTurn = true;
  }
  do_endRoadBuilding(p) {
    this.requireTurn(p); this.requireSub('roadBuilding');
    this.freeRoads = 0;
    this.subphase = this.returnTo;
  }

  // ---------- trading
  ratios(p) {
    const r = { timber: 4, clay: 4, wool: 4, grain: 4, stone: 4 };
    if (!this.board) return r;
    for (const [vid, b] of Object.entries(this.buildings)) {
      if (b.owner !== p.id) continue;
      const port = this.board.vertices[+vid].port;
      if (!port) continue;
      if (port.type === 'any') for (const k of RES) r[k] = Math.min(r[k], 3);
      else r[port.type] = 2;
    }
    return r;
  }
  do_bankTrade(p, a) {
    this.requireMain(); this.requireTurn(p); this.requireSub('actions');
    const { give, get } = a;
    if (!RES.includes(give) || !RES.includes(get) || give === get) fail('Pick two different resources');
    const ratio = this.ratios(p)[give];
    if (p.resources[give] < ratio) fail(`You need ${ratio} ${RES_NAMES[give]}`);
    if (this.bank[get] < 1) fail('The bank is out of that');
    p.resources[give] -= ratio; this.bank[give] += ratio;
    this.bank[get]--; p.resources[get]++;
    this.addLog(`${p.name} traded ${ratio} ${RES_NAMES[give]} with the bank for 1 ${RES_NAMES[get]}`);
  }
  do_offer(p, a) {
    this.requireMain(); this.requireTurn(p); this.requireSub('actions');
    const give = parseRes(a.give), get = parseRes(a.get);
    if (!total(give) || !total(get)) fail('Both sides of a trade need at least one card');
    if (!hasRes(p.resources, give)) fail('You do not have what you are offering');
    this.tradeOffer = { id: Math.random().toString(36).slice(2, 8), at: Date.now(), from: p.id, give, get, responses: {} };
    this.addLog(`${p.name} offers ${resText(give)} for ${resText(get)}`);
  }
  do_respond(p, a) {
    const o = this.tradeOffer;
    if (!o || o.id !== a.offerId) fail('That offer is gone');
    if (o.from === p.id) fail('You made this offer');
    if (a.accept && !hasRes(p.resources, o.get)) fail('You do not have the cards they want');
    o.responses[p.id] = a.accept ? 'accept' : 'decline';
  }
  do_acceptOffer(p, a) {
    this.requireTurn(p);
    const o = this.tradeOffer;
    if (!o || o.from !== p.id) fail('No offer to complete');
    if (o.responses[a.with] !== 'accept') fail('That player has not accepted');
    const q = this.byId(a.with);
    if (!hasRes(p.resources, o.give)) fail('You no longer have the offered cards');
    if (!hasRes(q.resources, o.get)) fail(`${q.name} no longer has the cards`);
    moveRes(p.resources, q.resources, o.give);
    moveRes(q.resources, p.resources, o.get);
    this.addLog(`🤝 ${p.name} traded ${resText(o.give)} to ${q.name} for ${resText(o.get)}`);
    this.tradeOffer = null;
  }
  do_cancelOffer(p) {
    if (this.tradeOffer && this.tradeOffer.from === p.id) this.tradeOffer = null;
  }

  do_endTurn(p) {
    this.requireMain(); this.requireTurn(p); this.requireSub('actions');
    this.tradeOffer = null;
    p.playedDevThisTurn = false;
    if (this.sbEnabled) {
      const n = this.players.length;
      this.sbOrder = [...Array(n - 1).keys()].map((k) => (this.turn + 1 + k) % n);
      this.sbIdx = 0;
      this.subphase = 'specialBuild';
      this.sbAdvance();
    } else this.nextTurn();
  }
  nextTurn() {
    this.subphase = 'roll';
    this.sbOrder = [];
    this.sbIdx = 0;
    this.turn = (this.turn + 1) % this.players.length;
    this.turnNumber++;
    this.dice = null;
    this.addLog(`— ${this.current().name}'s turn —`);
  }

  // ---------- special building phase (5–6 players)
  // After each turn, every other player in order may build or buy dev cards (no trading, no playing cards).
  // Players who can't afford anything, or are offline, are skipped automatically.
  canBuildAnything(p) {
    const r = p.resources, { vertices, edges } = this.board;
    if (this.devDeck.length && hasRes(r, COSTS.dev)) return true;
    if (p.citiesLeft && hasRes(r, COSTS.city) && Object.values(this.buildings).some((b) => b.owner === p.id && b.type === 'settlement')) return true;
    if (p.settlementsLeft && hasRes(r, COSTS.settlement) && vertices.some((v) => this.canSettle(p, v.id, true))) return true;
    if (p.roadsLeft && hasRes(r, COSTS.road) && edges.some((e) => this.canRoad(p, e.id))) return true;
    return false;
  }
  sbAdvance() {
    while (this.sbIdx < this.sbOrder.length) {
      const q = this.players[this.sbOrder[this.sbIdx]];
      if ((q.connected || this.botRuns(q)) && this.canBuildAnything(q)) return;
      this.sbIdx++;
    }
    this.nextTurn();
  }
  sbAfterBuild(p) {
    if (this.subphase === 'specialBuild' && this.actor() === p && !this.canBuildAnything(p)) { this.sbIdx++; this.sbAdvance(); }
  }
  do_passBuild(p) {
    this.requireMain(); this.requireSub('specialBuild'); this.requireTurn(p);
    this.sbIdx++;
    this.sbAdvance();
  }
  // Called by the server when a player's last connection drops.
  playerDisconnected(key, left = false) {
    const p = this.byKey(key);
    if (!p) return;
    p.connected = false;
    p.left = left;
    p.droppedAt = Date.now();
    if (this.phase === 'main' && this.subphase === 'specialBuild' && this.actor() === p) { this.sbIdx++; this.sbAdvance(); this.stepAt = Date.now(); }
  }
  playerConnected(key) {
    const p = this.byKey(key);
    if (!p) return;
    if (!this.hasHumans()) this.stepAt = Date.now(); // the game was paused while everyone was gone
    if (p.left || p.away) this.takeOver(p);
    p.connected = true;
  }

  // ---------- move clock and bots
  hasHumans() { return this.players.some((p) => !p.isBot && p.connected); }
  botRuns(p) { return p.isBot || p.left || p.away; }
  turnKey() { return [this.phase, this.turnNumber, this.setupStep, this.subphase === 'specialBuild' ? 'b' + this.sbIdx : ''].join(':'); }
  autoPlaying(p) { return this.botRuns(p) || (this.autoKey === this.turnKey() && this.actor() === p); }
  // The player is back in charge of their own seat.
  takeOver(p) {
    if (this.phase !== 'lobby' && this.phase !== 'ended') {
      const waiting = this.waitingOn().includes(p);
      if (waiting && this.autoPlaying(p)) this.stepAt = Date.now();
      if (this.actor() === p) this.autoKey = null;
      if (p.away || p.left) this.addLog(`${p.name} is back`);
    }
    p.away = false; p.left = false; p.missed = 0;
  }
  do_back() {}
  waitingOn() {
    if (this.phase !== 'setup' && this.phase !== 'main') return [];
    if (this.subphase === 'discard') return Object.keys(this.pendingDiscards).map((id) => this.byId(id));
    return [this.actor()];
  }
  // How long player p has for this move, in ms (null = no limit).
  moveLimit() {
    const t = this.settings.turnTimer;
    if (!t) return null;
    return 1000 * (this.subphase === 'specialBuild' ? Math.min(t, BUILD_WINDOW) : t);
  }
  deadline(p) {
    const limit = this.moveLimit();
    const at = limit === null ? Infinity : this.stepAt + limit;
    if (p.connected) return at;
    return Math.min(at, Math.max(this.stepAt, p.droppedAt) + (limit === null ? OFFLINE_GRACE_NO_TIMER : OFFLINE_GRACE));
  }
  // The next thing that happens by itself: a bot move, a bot's answer to an offer, or someone's time running out.
  // The game pauses while no person is connected.
  nextDue() {
    if (!this.hasHumans()) return null;
    let due = null;
    const add = (at, kind, p) => { if (at !== Infinity && (!due || at < due.at)) due = { at, kind, p }; };
    for (const p of this.waitingOn()) {
      if (this.autoPlaying(p)) add(this.stepAt + BOT_DELAY, 'bot', p); else add(this.deadline(p), 'timeout', p);
    }
    const o = this.tradeOffer;
    if (o && this.phase === 'main') this.players.forEach((q, i) => {
      if (q.id !== o.from && !o.responses[q.id] && this.botRuns(q)) add(o.at + 700 + i * 250, 'respond', q);
    });
    return due;
  }
  // Runs the next due event. Returns true if something happened.
  tick(now = Date.now()) {
    const due = this.nextDue();
    if (!due || due.at > now) return false;
    const { p, kind } = due;
    if (kind === 'respond') {
      const o = this.tradeOffer;
      // Bots weigh the offer; for a person who is away, never give their cards to someone else.
      this.act(p.key, { type: 'respond', offerId: o.id, accept: p.isBot && bot.wantsTrade(this, p, o, COSTS) }, true);
      return true;
    }
    if (kind === 'timeout') {
      if (this.subphase === 'specialBuild') { // building here is optional, so just move on
        this.addLog(`⏱️ ${p.name} skipped building`);
        this.act(p.key, { type: 'passBuild' }, true);
        return true;
      }
      p.missed++;
      if (p.missed >= 2 || !p.connected) { p.away = true; this.addLog(`🤖 ${p.name} is away – a bot is playing for them`); }
      else {
        this.addLog(`⏱️ ${p.name} ran out of time – the bot is playing this turn`);
        if (this.actor() === p) this.autoKey = this.turnKey();
      }
    }
    this.botMove(p);
    return true;
  }
  botMove(p) {
    try { this.act(p.key, bot.choose(this, p, COSTS), true); } catch (e) {
      if (!(e instanceof GameError)) throw e;
      this.botErrors = (this.botErrors || 0) + 1;
      this.act(p.key, bot.safeMove(this, p, COSTS), true);
    }
  }
  clockView(me) {
    const w = this.waitingOn();
    const p = w.includes(me) ? me : w[0];
    if (!p || !this.hasHumans() || this.autoPlaying(p)) return null;
    const at = this.deadline(p);
    if (at === Infinity) return null;
    return { ms: Math.max(0, at - Date.now()), total: this.moveLimit() || OFFLINE_GRACE_NO_TIMER };
  }

  // ---------- views
  legalFor(p) {
    const L = { settlements: [], roads: [], cities: [], hexes: [] };
    if (!this.board || this.actor() !== p) return L;
    const { vertices, edges, hexes } = this.board;
    if (this.phase === 'setup') {
      if (this.subphase === 'settlement') L.settlements = vertices.filter((v) => this.vertexFree(v.id)).map((v) => v.id);
      else L.roads = vertices[this.lastSettlement].edges.filter((e) => this.roads[e] === undefined);
    } else if (this.phase === 'main') {
      const building = this.subphase === 'actions' || this.subphase === 'specialBuild';
      if ((building || this.subphase === 'roadBuilding') && p.roadsLeft > 0)
        L.roads = edges.filter((e) => this.canRoad(p, e.id)).map((e) => e.id);
      if (building) {
        if (p.settlementsLeft > 0) L.settlements = vertices.filter((v) => this.canSettle(p, v.id, true)).map((v) => v.id);
        if (p.citiesLeft > 0) L.cities = Object.keys(this.buildings).filter((k) => this.buildings[k].owner === p.id && this.buildings[k].type === 'settlement').map(Number);
      }
      if (this.subphase === 'moveRobber') L.hexes = hexes.filter((h) => h.id !== this.robberHex).map((h) => h.id);
    }
    return L;
  }

  viewFor(key) {
    const me = this.byKey(key);
    const started = this.phase !== 'lobby';
    const reveal = this.phase === 'ended';
    const view = {
      code: this.code, phase: this.phase, settings: this.settings, hostId: this.hostId, colors: COLORS,
      you: me ? me.id : null,
      log: this.log.slice(-80), chat: this.chat.slice(-80),
      players: this.players.map((p) => {
        const o = { id: p.id, name: p.name, color: p.color, connected: p.connected, isBot: p.isBot };
        if (started) Object.assign(o, { auto: this.phase !== 'ended' && this.autoPlaying(p),
          resCount: total(p.resources), devCount: p.devCards.length, knights: p.knights,
          roadsLeft: p.roadsLeft, settlementsLeft: p.settlementsLeft, citiesLeft: p.citiesLeft,
          vp: this.vp(p, p === me || reveal), roadLen: this.roadLens[p.id] || 0,
        });
        return o;
      }),
    };
    if (!started) return view;
    Object.assign(view, {
      board: this.board, buildings: this.buildings, roads: this.roads, robberHex: this.robberHex,
      currentId: this.current().id, sbEnabled: this.sbEnabled,
      builderId: this.subphase === 'specialBuild' ? this.actor().id : null,
      nextId: this.players[(this.turn + 1) % this.players.length].id, subphase: this.subphase, dice: this.dice, bank: this.bank,
      devDeckCount: this.devDeck.length, longestRoad: this.longestRoad, largestArmy: this.largestArmy,
      tradeOffer: this.tradeOffer, pendingDiscards: this.pendingDiscards, stealFrom: this.stealFrom,
      freeRoads: this.freeRoads, winner: this.winner, turnNumber: this.turnNumber,
      setupRound: this.phase === 'setup' ? (this.setupStep < this.players.length ? 1 : 2) : null,
      costs: COSTS, clock: this.clockView(me),
    });
    if (me) {
      view.me = {
        resources: me.resources,
        devCards: me.devCards.map((c) => ({ type: c.type, playable: c.type !== 'vp' && c.bought < this.turnNumber })),
        playedDevThisTurn: me.playedDevThisTurn,
        ratios: this.ratios(me),
      };
      view.legal = this.legalFor(me);
    }
    if (reveal) view.revealed = this.players.map((p) => ({ id: p.id, vpCards: p.devCards.filter((c) => c.type === 'vp').length }));
    return view;
  }
}

module.exports = { Game, GameError, generateBoard, RES, COSTS, COLORS, DEV_NAMES, TIMERS };
