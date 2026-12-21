'use strict';
// Plays many full games with random bots against the engine and checks invariants.
const assert = require('assert');
const { Game, GameError, RES } = require('../game');

const pick = (a) => a[Math.floor(Math.random() * a.length)];
const sumRes = (r) => RES.reduce((s, k) => s + r[k], 0);

function conserve(g) {
  const per = g.board.large ? 24 : 19;
  for (const r of RES) {
    const t = g.bank[r] + g.players.reduce((s, p) => s + p.resources[r], 0);
    assert.strictEqual(t, per, `resource ${r} not conserved: ${t}`);
    assert(g.bank[r] >= 0);
    for (const p of g.players) assert(p.resources[r] >= 0, 'negative resources');
  }
}

function tryAct(g, key, a) {
  try { g.act(key, a); return true; } catch (e) { if (!(e instanceof GameError)) throw e; return false; }
}

function playGame(n, opts = {}) {
  const g = new Game('TEST');
  const keys = [];
  for (let i = 0; i < n; i++) { keys.push('key-' + i + '-xxxxxxxx'); g.addPlayer(keys[i], 'Bot' + i); }
  if (opts.board) g.do_settings(g.players[0], { settings: { boardSize: opts.board } });
  if (opts.sb) g.do_settings(g.players[0], { settings: { specialBuild: opts.sb } });
  g.act(g.players.find((p) => p.id === g.hostId).key, { type: 'start' });
  assert.strictEqual(g.board.hexes.length, (n > 4 || opts.board === 'large') && opts.board !== 'standard' ? 30 : 19);

  let steps = 0;
  const stats = { trades: 0, devPlayed: 0, cities: 0, sevens: 0, sbBuilds: 0 };
  assert.strictEqual(g.sbEnabled, opts.sb === 'on' || (opts.sb !== 'off' && n >= 5));
  while (g.phase !== 'ended' && steps++ < 20000) {
    // discards from anybody
    if (g.subphase === 'discard') {
      for (const [pid, need] of Object.entries(g.pendingDiscards)) {
        const p = g.byId(pid);
        const d = { timber: 0, clay: 0, wool: 0, grain: 0, stone: 0 };
        let left = need;
        while (left) { const r = pick(RES.filter((k) => p.resources[k] > d[k])); d[r]++; left--; }
        assert(tryAct(g, p.key, { type: 'discard', resources: d }));
      }
      continue;
    }
    const p = g.current();
    const L = g.legalFor(p);
    if (g.phase === 'setup') {
      if (g.subphase === 'settlement') assert(tryAct(g, p.key, { type: 'build', kind: 'settlement', id: pick(L.settlements) }));
      else assert(tryAct(g, p.key, { type: 'build', kind: 'road', id: pick(L.roads) }));
      continue;
    }
    if (g.subphase === 'specialBuild') {
      assert(g.sbEnabled, 'special build without it enabled');
      const b = g.actor();
      assert(b !== g.current(), 'player who ended the turn is building');
      assert(g.canBuildAnything(b), 'builder who cannot afford anything was not skipped');
      // forbidden during the special building phase
      assert(!tryAct(g, b.key, { type: 'bankTrade', give: 'grain', get: 'wool' }), 'bank trade allowed in special build');
      assert(!tryAct(g, b.key, { type: 'offer', give: { grain: 1 }, get: { wool: 1 } }), 'offer allowed in special build');
      assert(!tryAct(g, b.key, { type: 'playDev', card: 'knight' }), 'dev card played in special build');
      assert(!tryAct(g, b.key, { type: 'roll' }), 'roll allowed in special build');
      for (const q of g.players) if (q !== b) assert(!tryAct(g, q.key, { type: 'buyDev' }) || false, 'non-builder bought');
      const L2 = g.legalFor(b);
      const before = g.sbIdx;
      const tries = [() => L2.cities.length && tryAct(g, b.key, { type: 'build', kind: 'city', id: pick(L2.cities) }),
        () => L2.settlements.length && tryAct(g, b.key, { type: 'build', kind: 'settlement', id: pick(L2.settlements) }),
        () => tryAct(g, b.key, { type: 'buyDev' }),
        () => L2.roads.length && tryAct(g, b.key, { type: 'build', kind: 'road', id: pick(L2.roads) })];
      let built = false;
      if (Math.random() < 0.7) for (const t of tries) if (t()) { built = true; stats.sbBuilds++; break; }
      if (!built || (g.subphase === 'specialBuild' && g.sbIdx === before && Math.random() < 0.5)) {
        if (g.subphase === 'specialBuild' && g.actor() === b) assert(tryAct(g, b.key, { type: 'passBuild' }));
      }
      conserve(g);
      continue;
    }
    switch (g.subphase) {
      case 'roll':
        if (Math.random() < 0.2) tryAct(g, p.key, { type: 'playDev', card: 'knight' }) && stats.devPlayed++;
        if (g.subphase === 'roll') { assert(tryAct(g, p.key, { type: 'roll' })); if (g.dice[0] + g.dice[1] === 7) stats.sevens++; }
        break;
      case 'moveRobber': assert(tryAct(g, p.key, { type: 'moveRobber', hex: pick(L.hexes) })); break;
      case 'steal': assert(tryAct(g, p.key, { type: 'steal', target: pick(g.stealFrom) })); break;
      case 'roadBuilding':
        if (L.roads.length) assert(tryAct(g, p.key, { type: 'build', kind: 'road', id: pick(L.roads) }));
        else assert(tryAct(g, p.key, { type: 'endRoadBuilding' }));
        break;
      case 'actions': {
        // greedy-ish random bot
        let did = true, guard = 0;
        while (did && guard++ < 30 && g.subphase === 'actions' && g.phase === 'main') {
          did = false;
          const L2 = g.legalFor(p);
          if (L2.cities.length && tryAct(g, p.key, { type: 'build', kind: 'city', id: pick(L2.cities) })) { did = true; stats.cities++; continue; }
          if (L2.settlements.length && tryAct(g, p.key, { type: 'build', kind: 'settlement', id: pick(L2.settlements) })) { did = true; continue; }
          if (Math.random() < 0.5 && tryAct(g, p.key, { type: 'buyDev' })) { did = true; continue; }
          if (Math.random() < 0.3) {
            const card = pick(['knight', 'roadBuilding', 'yearOfPlenty', 'monopoly']);
            if (tryAct(g, p.key, { type: 'playDev', card, res: card === 'monopoly' ? pick(RES) : [pick(RES), pick(RES)] })) { stats.devPlayed++; did = true; break; }
          }
          if (L2.roads.length && Math.random() < 0.6 && tryAct(g, p.key, { type: 'build', kind: 'road', id: pick(L2.roads) })) { did = true; continue; }
          if (Math.random() < 0.3 && tryAct(g, p.key, { type: 'bankTrade', give: pick(RES), get: pick(RES) })) { did = true; continue; }
          // player trade
          if (Math.random() < 0.2) {
            const give = pick(RES.filter((k) => p.resources[k] > 0) || []);
            if (give) {
              const get = pick(RES.filter((k) => k !== give));
              if (tryAct(g, p.key, { type: 'offer', give: { [give]: 1 }, get: { [get]: 1 } })) {
                for (const q of g.players) if (q !== p) tryAct(g, q.key, { type: 'respond', offerId: g.tradeOffer.id, accept: Math.random() < 0.5 });
                const acc = Object.keys(g.tradeOffer.responses).find((id) => g.tradeOffer.responses[id] === 'accept');
                if (acc && tryAct(g, p.key, { type: 'acceptOffer', with: acc })) stats.trades++;
                else tryAct(g, p.key, { type: 'cancelOffer' });
              }
            }
          }
        }
        if (g.phase === 'main' && g.subphase === 'actions') assert(tryAct(g, p.key, { type: 'endTurn' }));
        break;
      }
      default: throw new Error('stuck in ' + g.subphase);
    }
    conserve(g);
    // illegal moves must be rejected
    const other = g.players.find((q) => q !== g.current());
    assert(!tryAct(g, other.key, { type: 'endTurn' }), 'non-current player ended turn');
  }
  assert.strictEqual(g.phase, 'ended', 'game did not finish');
  const w = g.byId(g.winner);
  assert(g.vp(w, true) >= g.settings.vpToWin);
  // views must not leak other players' hands
  const view = g.viewFor(g.players[0].key);
  assert(!JSON.stringify(view).includes('key-1-'), 'player key leaked');
  assert(view.players[1].resources === undefined, 'hand leaked');
  return { turns: g.turnNumber, ...stats, roadHolder: !!g.longestRoad.pid, armyHolder: !!g.largestArmy.pid };
}

const results = [];
for (const n of [2, 3, 4, 5, 6, 6, 6, 6]) for (let i = 0; i < 6; i++) results.push({ n, ...playGame(n) });
for (let i = 0; i < 4; i++) results.push({ n: 6, ...playGame(6, { sb: 'off' }) });
for (let i = 0; i < 4; i++) results.push({ n: 3, ...playGame(3, { sb: 'on' }) });
results.push({ n: 3, ...playGame(3, { board: 'large' }) });
results.push({ n: 6, ...playGame(6, { board: 'standard' }) });
const avg = (k) => (results.reduce((s, r) => s + r[k], 0) / results.length).toFixed(1);
console.log(`Played ${results.length} full games OK. avg turns ${avg('turns')}, trades ${avg('trades')}, devs ${avg('devPlayed')}, cities ${avg('cities')}, 7s ${avg('sevens')}`);
console.log(`Special-build purchases: ${results.reduce((s, r) => s + r.sbBuilds, 0)} across ${results.filter((r) => r.sbBuilds).length} games`);
console.log(`Longest road awarded in ${results.filter((r) => r.roadHolder).length}, largest army in ${results.filter((r) => r.armyHolder).length} games`);
