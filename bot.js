'use strict';
// The bot: plays seats the host filled with bots, and covers for players who run out of time or leave.
// It only looks at things a person in that seat could see: its own hand and the public board.
const RES = ['timber', 'clay', 'wool', 'grain', 'stone'];
const TERRAIN_RES = { forest: 'timber', hills: 'clay', pasture: 'wool', fields: 'grain', mountains: 'stone' };

const total = (r) => RES.reduce((s, k) => s + (r[k] || 0), 0);
const has = (have, need) => RES.every((k) => (have[k] || 0) >= (need[k] || 0));
const pips = (n) => (n ? 6 - Math.abs(7 - n) : 0);
function best(list, score) {
  let top = null, topS = -Infinity;
  for (const x of list) { const s = score(x) + Math.random() * 0.01; if (s > topS) { topS = s; top = x; } }
  return top;
}

const ownBuildings = (g, p) => Object.keys(g.buildings).filter((v) => g.buildings[v].owner === p.id).map(Number);

// How much each resource is rolled for this player.
function income(g, p) {
  const inc = Object.fromEntries(RES.map((r) => [r, 0]));
  for (const vid of ownBuildings(g, p)) for (const hid of g.board.vertices[vid].hexes) {
    const h = g.board.hexes[hid], r = TERRAIN_RES[h.terrain];
    if (r) inc[r] += pips(h.number) * (g.buildings[vid].type === 'city' ? 2 : 1);
  }
  return inc;
}

function vertexScore(g, vid, inc) {
  const v = g.board.vertices[vid], seen = new Set();
  let s = 0;
  for (const hid of v.hexes) {
    const h = g.board.hexes[hid], r = TERRAIN_RES[h.terrain];
    if (!r) continue;
    s += pips(h.number);
    if (!inc[r] && !seen.has(r)) s += 1.6; // a resource we don't have yet
    seen.add(r);
  }
  if (v.port) s += 1;
  return s;
}

// Best open building spot reachable through this road, worth less the further away it is.
function roadScore(g, p, eid, inc) {
  const { vertices, edges } = g.board;
  let top = 0;
  const seen = new Set();
  let layer = edges[eid].v.filter((vid) => !g.buildings[vid] && !vertices[vid].edges.some((e) => e !== eid && g.roads[e] === p.id));
  for (let dist = 0; dist < 4 && layer.length; dist++) {
    const next = [];
    for (const vid of layer) {
      if (seen.has(vid)) continue;
      seen.add(vid);
      if (g.vertexFree(vid)) top = Math.max(top, vertexScore(g, vid, inc) / (dist + 1));
      if (g.buildings[vid]) continue; // can't build through someone else's building
      for (const e of vertices[vid].edges) if (g.roads[e] === undefined && e !== eid) next.push(edges[e].v[0] === vid ? edges[e].v[1] : edges[e].v[0]);
    }
    layer = next;
  }
  return top;
}

function bestRoad(g, p) {
  const L = g.legalFor(p), inc = income(g, p);
  if (!L.roads.length) return null;
  const id = best(L.roads, (e) => roadScore(g, p, e, inc));
  return { id, score: roadScore(g, p, id, inc) };
}

// What the bot is saving up for.
function goal(g, p, L, COSTS) {
  if (p.settlementsLeft > 0 && L.settlements.length) return COSTS.settlement;
  if (p.citiesLeft > 0 && L.cities.length) return COSTS.city;
  if (p.settlementsLeft > 0 && L.roads.length) return COSTS.road;
  return g.devDeck.length ? COSTS.dev : COSTS.road;
}
function currentGoal(g, p, COSTS) {
  const own = ownBuildings(g, p);
  return goal(g, p, {
    settlements: g.board.vertices.filter((v) => g.canSettle(p, v.id, true)),
    cities: own.filter((v) => g.buildings[v].type === 'settlement'),
    roads: p.roadsLeft > 0 ? g.board.edges.filter((e) => g.canRoad(p, e.id)) : [],
  }, COSTS);
}

function chooseBuild(g, p, COSTS) {
  const L = g.legalFor(p), r = p.resources, inc = income(g, p);
  if (L.cities.length && has(r, COSTS.city)) return { type: 'build', kind: 'city', id: best(L.cities, (v) => vertexScore(g, v, inc)) };
  if (L.settlements.length && has(r, COSTS.settlement)) return { type: 'build', kind: 'settlement', id: best(L.settlements, (v) => vertexScore(g, v, inc)) };
  const crowded = total(r) > g.settings.discardLimit;
  if (L.roads.length && has(r, COSTS.road) && (crowded || !L.settlements.length)) {
    const road = bestRoad(g, p);
    const chasing = (g.roadLens[p.id] || 0) >= 4 && g.longestRoad.pid !== p.id;
    if (road.score > 0 || chasing) return { type: 'build', kind: 'road', id: road.id };
  }
  if (g.devDeck.length && has(r, COSTS.dev)) {
    const want = goal(g, p, L, COSTS);
    // Buy a card if it doesn't get in the way of the current plan.
    if (crowded || want === COSTS.dev || RES.every((k) => r[k] - (COSTS.dev[k] || 0) >= Math.min(r[k], want[k] || 0))) return { type: 'buyDev' };
  }
  return null;
}

function chooseDev(g, p, COSTS) {
  if (p.playedDevThisTurn) return null;
  const can = (t) => p.devCards.some((c) => c.type === t && c.bought < g.turnNumber);
  const blocked = g.board.hexes[g.robberHex].vertices.some((v) => g.buildings[v] && g.buildings[v].owner === p.id);
  if (can('knight') && (blocked || (g.subphase === 'actions' && g.largestArmy.pid !== p.id))) return { type: 'playDev', card: 'knight' };
  if (g.subphase !== 'actions') return null;
  if (can('roadBuilding') && p.roadsLeft > 0 && g.legalFor(p).roads.length) return { type: 'playDev', card: 'roadBuilding' };
  const want = currentGoal(g, p, COSTS);
  const missing = RES.flatMap((k) => Array(Math.max(0, (want[k] || 0) - p.resources[k])).fill(k));
  if (can('yearOfPlenty') && missing.length && missing.length <= 2) {
    const res = [missing[0], missing[1] || missing[0]], need = {};
    for (const k of res) need[k] = (need[k] || 0) + 1;
    if (has(g.bank, need)) return { type: 'playDev', card: 'yearOfPlenty', res };
  }
  if (can('monopoly') && missing.length) return { type: 'playDev', card: 'monopoly', res: missing[0] };
  return null;
}

function chooseBankTrade(g, p, COSTS) {
  const want = currentGoal(g, p, COSTS), r = p.resources, rate = g.ratios(p);
  const get = best(RES.filter((k) => (want[k] || 0) > r[k] && g.bank[k] > 0), (k) => (want[k] || 0) - r[k]);
  if (!get) return null;
  const give = best(RES.filter((k) => k !== get && r[k] - (want[k] || 0) >= rate[k]), (k) => r[k] - (want[k] || 0) - rate[k]);
  return give ? { type: 'bankTrade', give, get } : null;
}

function chooseDiscard(g, p, COSTS) {
  const want = currentGoal(g, p, COSTS), left = { ...p.resources }, out = Object.fromEntries(RES.map((k) => [k, 0]));
  for (let n = g.pendingDiscards[p.id]; n > 0; n--) {
    const k = best(RES.filter((x) => left[x] > 0), (x) => left[x] - 3 * Math.min(left[x], want[x] || 0) / Math.max(1, left[x]));
    left[k]--; out[k]++;
  }
  return { type: 'discard', resources: out };
}

function chooseHex(g, p) {
  return best(g.legalFor(p).hexes, (hid) => {
    const h = g.board.hexes[hid];
    let s = 0;
    for (const vid of h.vertices) {
      const b = g.buildings[vid];
      if (!b) continue;
      const w = pips(h.number) * (b.type === 'city' ? 2 : 1);
      if (b.owner === p.id) s -= 3 * w + 2;
      else { const q = g.byId(b.owner); s += w * (1 + g.vp(q, false) / 5) + (total(q.resources) ? 1 : 0); }
    }
    return s;
  });
}

// The next move for player p, who must be someone the game is waiting for.
function choose(g, p, COSTS) {
  if (g.subphase === 'discard') return chooseDiscard(g, p, COSTS);
  const L = g.legalFor(p);
  if (g.phase === 'setup') {
    const inc = income(g, p);
    if (g.subphase === 'settlement') return { type: 'build', kind: 'settlement', id: best(L.settlements, (v) => vertexScore(g, v, inc)) };
    return { type: 'build', kind: 'road', id: best(L.roads, (e) => roadScore(g, p, e, inc)) };
  }
  switch (g.subphase) {
    case 'roll': return chooseDev(g, p, COSTS) || { type: 'roll' };
    case 'moveRobber': return { type: 'moveRobber', hex: chooseHex(g, p) };
    case 'steal': return { type: 'steal', target: best(g.stealFrom, (id) => g.vp(g.byId(id), false)) };
    case 'roadBuilding': { const r = bestRoad(g, p); return r ? { type: 'build', kind: 'road', id: r.id } : { type: 'endRoadBuilding' }; }
    case 'specialBuild': return chooseBuild(g, p, COSTS) || { type: 'passBuild' };
    default: return chooseDev(g, p, COSTS) || chooseBuild(g, p, COSTS) || chooseBankTrade(g, p, COSTS) || { type: 'endTurn' };
  }
}

// A move that is always allowed, in case the chosen one is refused.
function safeMove(g, p, COSTS) {
  if (g.phase === 'setup' || g.subphase === 'discard') return choose(g, p, COSTS);
  return {
    roll: { type: 'roll' }, moveRobber: { type: 'moveRobber', hex: g.legalFor(p).hexes[0] }, steal: { type: 'steal', target: g.stealFrom[0] },
    roadBuilding: { type: 'endRoadBuilding' }, specialBuild: { type: 'passBuild' }, actions: { type: 'endTurn' },
  }[g.subphase];
}

// Should a bot take this trade? Yes if it brings the bot closer to its goal without giving up needed cards.
function wantsTrade(g, p, offer, COSTS) {
  if (!has(p.resources, offer.get)) return false;
  const want = currentGoal(g, p, COSTS);
  const short = (r) => RES.reduce((s, k) => s + Math.max(0, (want[k] || 0) - r[k]), 0);
  const after = Object.fromEntries(RES.map((k) => [k, p.resources[k] + (offer.give[k] || 0) - (offer.get[k] || 0)]));
  const from = g.byId(offer.from);
  if (g.vp(from, false) >= g.settings.vpToWin - 2) return false; // don't help someone about to win
  if (total(offer.get) > total(offer.give) + 1) return false;
  return short(after) < short(p.resources) || (short(after) === short(p.resources) && total(after) > total(p.resources));
}

module.exports = { choose, safeMove, wantsTrade };
