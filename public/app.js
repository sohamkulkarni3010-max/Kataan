'use strict';
/* global io */
const socket = io();
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const RES = ['timber', 'clay', 'wool', 'grain', 'stone'];
const RI = {
  timber: { icon: '🌲', name: 'Timber', color: '#2f6b3a' },
  clay: { icon: '🧱', name: 'Clay', color: '#b8572c' },
  wool: { icon: '🐑', name: 'Wool', color: '#6fa83a' },
  grain: { icon: '🌾', name: 'Grain', color: '#c9a227' },
  stone: { icon: '🪨', name: 'Stone', color: '#6f757e' },
};
const DEV = {
  knight: { name: 'Knight', icon: '⚔️', desc: 'Move the Raider and steal a card.' },
  roadBuilding: { name: 'Road Building', icon: '🛣️', desc: 'Build 2 roads for free.' },
  yearOfPlenty: { name: 'Year of Plenty', icon: '🎁', desc: 'Take any 2 resources from the bank.' },
  monopoly: { name: 'Monopoly', icon: '💰', desc: 'Name a resource; everyone gives you all of theirs.' },
  vp: { name: 'Victory Point', icon: '⭐', desc: 'Worth 1 point (counted automatically).' },
};
const costIcons = (c) => RES.flatMap((r) => Array(c[r] || 0).fill(RI[r].icon)).join('');

// ---------------------------------------------------------------- identity
let key = localStorage.getItem('hh_key');
if (!key) { key = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join(''); localStorage.setItem('hh_key', key); }
let room = null;
let S = null;          // latest server state
let mode = null;       // 'road' | 'settlement' | 'city' | 'robber'
let tab = 'log';
let seenChat = 0;
const ui = { give: {}, get: {}, bankGive: null, bankGet: null, discard: {}, discardNeed: 0, modal: null };

$('nameInput').value = localStorage.getItem('hh_name') || '';
const urlRoom = new URLSearchParams(location.search).get('room');
if (urlRoom) $('codeInput').value = urlRoom.toUpperCase();

function toast(msg) {
  const t = $('toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('show'), 2600);
}
function act(type, data = {}) {
  socket.emit('action', { type, ...data }, (res) => { if (res && res.error) toast(res.error); });
}
function getName() {
  const n = $('nameInput').value.trim();
  if (!n) { toast('Enter your name first'); $('nameInput').focus(); return null; }
  localStorage.setItem('hh_name', n);
  return n;
}
function enterRoom(code) {
  room = code;
  localStorage.setItem('hh_room', code);
  history.replaceState(null, '', `?room=${code}`);
}

$('createBtn').onclick = () => {
  const name = getName(); if (!name) return;
  socket.emit('create', { name, key }, (r) => (r.error ? toast(r.error) : enterRoom(r.code)));
};
$('joinBtn').onclick = () => {
  const name = getName(); if (!name) return;
  const code = $('codeInput').value.trim().toUpperCase();
  if (!code) return toast('Enter a room code');
  socket.emit('join', { code, name, key }, (r) => (r.error ? toast(r.error) : enterRoom(code)));
};
$('codeInput').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('joinBtn').click(); });
$('leaveBtn').onclick = () => {
  socket.emit('leave', {}, () => {
    room = null; S = null; localStorage.removeItem('hh_room'); history.replaceState(null, '', location.pathname); show('home');
  });
};
$('copyBtn').onclick = () => { navigator.clipboard?.writeText($('shareLink').value); toast('Link copied!'); };
$('startBtn').onclick = () => act('start');
$('chatForm').onsubmit = (e) => {
  e.preventDefault();
  const text = $('chatInput').value.trim();
  if (text) act('chat', { text });
  $('chatInput').value = '';
};
document.querySelectorAll('.tab').forEach((b) => (b.onclick = () => { tab = b.dataset.tab; renderFeeds(); }));

// Auto re-join after refresh / reconnect
socket.on('connect', () => {
  const code = room || (urlRoom ? urlRoom.toUpperCase() : null) || localStorage.getItem('hh_room');
  const name = localStorage.getItem('hh_name');
  if (code && name) socket.emit('join', { code, name, key }, (r) => { if (!r.error) enterRoom(code); else if (room) toast(r.error); });
});
socket.on('disconnect', () => toast('Connection lost – reconnecting…'));
socket.on('state', (s) => { S = s; render(); });

function show(id) { ['home', 'lobby', 'game'].forEach((x) => $(x).classList.toggle('hidden', x !== id)); }
const me = () => S && S.players.find((p) => p.id === S.you);
const pById = (id) => S.players.find((p) => p.id === id);
const myTurn = () => S && S.currentId === S.you;
const myBuild = () => S && S.subphase === 'specialBuild' && S.builderId === S.you;

// ---------------------------------------------------------------- render
function render() {
  if (!S) return show('home');
  if (S.phase === 'lobby') { show('lobby'); renderLobby(); return; }
  show('game');
  syncMode();
  drawBoard();
  renderBanner();
  renderDice();
  renderPanel();
  renderFeeds();
  renderModal();
}

function renderLobby() {
  $('lobbyCode').textContent = S.code;
  $('shareLink').value = `${location.origin}${location.pathname}?room=${S.code}`;
  $('lobbyCount').textContent = `(${S.players.length}/6)`;
  $('lobbyPlayers').innerHTML = S.players.map((p) =>
    `<li><span class="swatch" style="background:${p.color}"></span><b>${esc(p.name)}</b>${p.id === S.hostId ? ' <span class="badge">host</span>' : ''}${p.id === S.you ? ' <span class="muted">(you)</span>' : ''}</li>`).join('');
  const mine = me();
  const taken = new Set(S.players.filter((p) => p.id !== S.you).map((p) => p.color));
  $('colorPick').innerHTML = '<span class="muted small">Your colour:</span>' + S.colors.map((c) =>
    `<button style="background:${c}" class="${mine && mine.color === c ? 'mine' : ''}" ${taken.has(c) ? 'disabled' : ''} data-color="${c}" title="Pick colour"></button>`).join('');
  $('colorPick').querySelectorAll('button').forEach((b) => (b.onclick = () => act('color', { color: b.dataset.color })));
  const host = S.hostId === S.you;
  const st = S.settings;
  const dis = host ? '' : 'disabled';
  $('lobbySettings').innerHTML = `
    <span>Points to win</span><select id="setVp" ${dis}>${[6, 7, 8, 9, 10, 11, 12, 13, 14, 15].map((n) => `<option ${n === st.vpToWin ? 'selected' : ''}>${n}</option>`).join('')}</select>
    <span>Island size</span><select id="setBoard" ${dis}>
      <option value="auto" ${st.boardSize === 'auto' ? 'selected' : ''}>Auto (large for 5–6 players)</option>
      <option value="standard" ${st.boardSize === 'standard' ? 'selected' : ''}>Standard (19 tiles)</option>
      <option value="large" ${st.boardSize === 'large' ? 'selected' : ''}>Large (30 tiles)</option></select>
    <span>Raider discard when over</span><select id="setDiscard" ${dis}>${[5, 6, 7, 8, 9, 10, 12].map((n) => `<option ${n === st.discardLimit ? 'selected' : ''}>${n}</option>`).join('')}</select>
    <span title="After each turn, the other players may build (no trading)">Special building phase</span><select id="setSb" ${dis}>
      <option value="auto" ${st.specialBuild === 'auto' ? 'selected' : ''}>Auto (5–6 players)</option>
      <option value="on" ${st.specialBuild === 'on' ? 'selected' : ''}>Always on</option>
      <option value="off" ${st.specialBuild === 'off' ? 'selected' : ''}>Off</option></select>`;
  if (host) {
    $('setVp').onchange = (e) => act('settings', { settings: { vpToWin: +e.target.value } });
    $('setBoard').onchange = (e) => act('settings', { settings: { boardSize: e.target.value } });
    $('setDiscard').onchange = (e) => act('settings', { settings: { discardLimit: +e.target.value } });
    $('setSb').onchange = (e) => act('settings', { settings: { specialBuild: e.target.value } });
  }
  $('startBtn').classList.toggle('hidden', !host);
  $('startBtn').disabled = S.players.length < 2;
  $('lobbyHint').textContent = host
    ? (S.players.length < 2 ? 'Waiting for at least one more player…' : 'Start whenever everyone is in.')
    : 'Waiting for the host to start the game…';
}

function syncMode() {
  if (myBuild()) { if (!['road', 'settlement', 'city'].includes(mode)) mode = null; return; }
  if (!myTurn() || S.phase === 'ended' || S.subphase === 'specialBuild') { mode = null; return; }
  if (S.phase === 'setup') mode = S.subphase === 'settlement' ? 'settlement' : 'road';
  else if (S.subphase === 'moveRobber') mode = 'robber';
  else if (S.subphase === 'roadBuilding') mode = 'road';
  else if (S.subphase !== 'actions') mode = null;
  else if (mode === 'robber') mode = null;
}

let staticKey = null;
// ---- zoom & pan (wheel, pinch, drag, +/- buttons)
let baseVB = null;
const view = { z: 1, cx: 0, cy: 0 };
let dragMoved = false;
function applyView() {
  if (!baseVB) return;
  view.z = Math.min(4, Math.max(1, view.z));
  const w = baseVB.w / view.z, h = baseVB.h / view.z;
  view.cx = Math.min(baseVB.x + baseVB.w - w / 2, Math.max(baseVB.x + w / 2, view.cx));
  view.cy = Math.min(baseVB.y + baseVB.h - h / 2, Math.max(baseVB.y + h / 2, view.cy));
  $('board').setAttribute('viewBox', `${view.cx - w / 2} ${view.cy - h / 2} ${w} ${h}`);
  $('zoomOut').disabled = view.z <= 1; $('zoomFit').disabled = view.z <= 1; $('zoomIn').disabled = view.z >= 4;
}
function unitsPerPx() {
  const svg = $('board'), w = baseVB.w / view.z, h = baseVB.h / view.z;
  return 1 / Math.min(svg.clientWidth / w, svg.clientHeight / h);
}
function zoomBy(k) { view.z *= k; applyView(); }
$('zoomIn').onclick = () => zoomBy(1.35);
$('zoomOut').onclick = () => zoomBy(1 / 1.35);
$('zoomFit').onclick = () => { if (baseVB) { view.z = 1; view.cx = baseVB.x + baseVB.w / 2; view.cy = baseVB.y + baseVB.h / 2; applyView(); } };
$('board').addEventListener('wheel', (e) => { if (!baseVB) return; e.preventDefault(); zoomBy(e.deltaY < 0 ? 1.15 : 1 / 1.15); }, { passive: false });
const ptrs = new Map();
let pinch0 = null, start = null;
$('board').addEventListener('pointerdown', (e) => {
  ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
  dragMoved = false; start = { x: e.clientX, y: e.clientY };
  if (ptrs.size === 2) { const [a, b] = [...ptrs.values()]; pinch0 = { d: Math.hypot(a.x - b.x, a.y - b.y), z: view.z }; }
});
window.addEventListener('pointermove', (e) => {
  const prev = ptrs.get(e.pointerId);
  if (!prev || !baseVB) return;
  ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (ptrs.size === 2 && pinch0) {
    const [a, b] = [...ptrs.values()];
    view.z = pinch0.z * Math.hypot(a.x - b.x, a.y - b.y) / pinch0.d; dragMoved = true; applyView(); return;
  }
  if (Math.hypot(e.clientX - start.x, e.clientY - start.y) > 6) dragMoved = true;
  if (dragMoved && view.z > 1) { const u = unitsPerPx(); view.cx -= (e.clientX - prev.x) * u; view.cy -= (e.clientY - prev.y) * u; applyView(); }
});
const endPtr = (e) => { ptrs.delete(e.pointerId); if (ptrs.size < 2) pinch0 = null; };
window.addEventListener('pointerup', endPtr);
window.addEventListener('pointercancel', endPtr);

function drawBoard() {
  const b = S.board, V = b.vertices, L = S.legal || { settlements: [], roads: [], cities: [], hexes: [] };
  const svg = $('board');
  const key = S.code + ':' + b.hexes.map((h) => h.terrain + h.number).join(',');
  if (key !== staticKey) {
    const st = BoardArt.staticLayer(b, RI);
    baseVB = st.vb;
    view.z = 1; view.cx = st.vb.x + st.vb.w / 2; view.cy = st.vb.y + st.vb.h / 2;
    applyView();
    svg.innerHTML = `<g id="staticLayer">${st.svg}</g><g id="dynLayer"></g>`;
    staticKey = key;
  }
  const color = (pid) => (pById(pid) || {}).color || '#999';
  let out = '';
  // clickable tile overlays (used when moving the Raider)
  for (const hx of b.hexes) {
    const pick = mode === 'robber' && L.hexes.includes(hx.id);
    const pts = hx.vertices.map((v) => `${V[v].x},${V[v].y}`).join(' ');
    out += `<polygon class="hexpick ${pick ? 'pick' : ''}" data-h="${hx.id}" points="${pts}"/>`;
  }
  for (const [eid, pid] of Object.entries(S.roads)) {
    const [a, c] = b.edges[+eid].v.map((i) => V[i]);
    out += BoardArt.road(a, c, color(pid));
  }
  for (const [vid, bd] of Object.entries(S.buildings)) out += BoardArt.building(V[+vid], bd.type, color(bd.owner));
  out += BoardArt.robber(b.hexes[S.robberHex]);
  if (mode === 'road') for (const eid of L.roads) {
    const [a, c] = b.edges[eid].v.map((i) => V[i]);
    out += `<line class="espot" data-e="${eid}" x1="${a.x + (c.x - a.x) * 0.2}" y1="${a.y + (c.y - a.y) * 0.2}" x2="${a.x + (c.x - a.x) * 0.8}" y2="${a.y + (c.y - a.y) * 0.8}"/>`;
  }
  if (mode === 'settlement') for (const vid of L.settlements) out += `<circle class="spot" data-v="${vid}" cx="${V[vid].x}" cy="${V[vid].y}" r=".21"/>`;
  if (mode === 'city') for (const vid of L.cities) out += `<circle class="spot" data-v="${vid}" cx="${V[vid].x}" cy="${V[vid].y}" r=".42" fill-opacity=".5"/>`;
  $('dynLayer').innerHTML = out;
}

$('board').addEventListener('click', (e) => {
  if (dragMoved) { dragMoved = false; return; }
  const t = e.target.closest('[data-v],[data-e],[data-h]');
  if (!t || !S) return;
  if (t.dataset.e !== undefined && mode === 'road') { act('build', { kind: 'road', id: +t.dataset.e }); if (S.phase === 'main' && (S.subphase === 'actions' || S.subphase === 'specialBuild')) mode = null; }
  else if (t.dataset.v !== undefined && (mode === 'settlement' || mode === 'city')) { act('build', { kind: mode, id: +t.dataset.v }); if (S.phase === 'main') mode = null; }
  else if (t.dataset.h !== undefined && mode === 'robber') act('moveRobber', { hex: +t.dataset.h });
});

function renderBanner() {
  const cur = pById(S.currentId);
  const mine = myTurn();
  let txt = '';
  if (S.phase === 'ended') txt = `🏆 ${esc(pById(S.winner).name)} wins!`;
  else if (S.phase === 'setup') txt = mine ? `Setup round ${S.setupRound}: place a ${S.subphase === 'settlement' ? 'settlement on a glowing corner' : 'road next to it'}` : `${esc(cur.name)} is placing a ${S.subphase} (setup round ${S.setupRound})`;
  else if (S.subphase === 'roll') txt = mine ? 'Your turn – roll the dice!' : `${esc(cur.name)} is about to roll`;
  else if (S.subphase === 'discard') {
    const names = Object.keys(S.pendingDiscards).map((id) => esc(pById(id).name));
    txt = `Raider! Waiting for ${names.join(', ')} to discard`;
  } else if (S.subphase === 'moveRobber') txt = mine ? 'Click a tile to move the Raider' : `${esc(cur.name)} is moving the Raider`;
  else if (S.subphase === 'steal') txt = mine ? 'Choose who to steal from' : `${esc(cur.name)} is choosing who to rob`;
  else if (S.subphase === 'specialBuild') {
    const next = esc(pById(S.nextId).name);
    txt = myBuild()
      ? (mode ? `Special building: click a glowing spot to build a ${mode}` : `🔨 Special building phase: you may build or buy before ${next} rolls (no trading)`)
      : `🔨 Special building: ${esc(pById(S.builderId).name)} may build before ${next} rolls`;
  } else if (S.subphase === 'roadBuilding') txt = mine ? `Place ${S.freeRoads} free road${S.freeRoads > 1 ? 's' : ''}` : `${esc(cur.name)} is building free roads`;
  else if (mine) txt = mode ? `Click a glowing spot to build a ${mode} (or press the button again to cancel)` : 'Your turn – build, trade, then end your turn';
  else txt = `${esc(cur.name)}'s turn`;
  $('banner').innerHTML = txt;
  $('banner').classList.toggle('mine', S.subphase === 'specialBuild' ? myBuild() : mine && S.phase !== 'ended');
}

function renderDice() {
  const d = S.dice;
  const P = { 1: [5], 2: [1, 9], 3: [1, 5, 9], 4: [1, 3, 7, 9], 5: [1, 3, 5, 7, 9], 6: [1, 3, 4, 6, 7, 9] };
  const face = (n, red) => `<div class="die ${red ? 'red' : ''}" title="${n}">${[1, 2, 3, 4, 5, 6, 7, 8, 9].map((c) => `<i class="${P[n].includes(c) ? 'on' : ''}"></i>`).join('')}</div>`;
  $('dice').innerHTML = d ? face(d[0], false) + face(d[1], true) + `<div class="dsum">${d[0] + d[1]}</div>` : '';
}

function renderPanel() {
  const m = me(), my = S.me, mine = myTurn(), main = S.phase === 'main';
  const acts = mine && main && S.subphase === 'actions';
  const builds = acts || myBuild();
  let h = '';

  // players
  h += `<div class="box"><h4>Players <span class="muted small">Room ${S.code} · to win: ${S.settings.vpToWin}</span></h4><div class="players">`;
  for (const p of S.players) {
    const badges = (S.longestRoad.pid === p.id ? '<span class="badge" title="Longest Road">🛣️ +2</span>' : '') + (S.largestArmy.pid === p.id ? '<span class="badge" title="Largest Army">⚔️ +2</span>' : '');
    h += `<div class="pl ${p.id === S.currentId && S.subphase !== 'specialBuild' ? 'turn' : ''} ${p.id === S.builderId ? 'building' : ''} ${p.connected ? '' : 'off'}">
      <span class="swatch" style="background:${p.color}"></span>
      <div><div class="nm">${esc(p.name)}${p.id === S.you ? ' (you)' : ''}${badges}</div>
      <div class="st">${p.id === S.builderId ? '🔨 building · ' : ''}🃏 ${p.resCount} · 📜 ${p.devCount} · ⚔️ ${p.knights} · 🛣️ ${p.roadLen}</div></div>
      <div class="vp" title="Victory points">${p.vp}${p.id === S.you || S.phase === 'ended' ? '' : '+'}</div></div>`;
  }
  h += '</div></div>';

  if (!my) { $('panel').innerHTML = h; return; }

  // hand
  h += `<div class="box"><h4>Your hand <span>${m.vp} VP</span></h4><div class="hand">`;
  for (const r of RES) h += `<div class="rc ${my.resources[r] ? '' : 'zero'}" style="background-color:${RI[r].color}"><span class="num">${my.resources[r]}</span><span class="ic">${RI[r].icon}</span><small>${RI[r].name}</small></div>`;
  h += '</div></div>';

  // actions
  if (main) {
    const res = my.resources, C = S.costs;
    const can = (c) => RES.every((r) => (res[r] || 0) >= (c[r] || 0));
    h += '<div class="box"><h4>Actions</h4><div class="actions">';
    if (mine && S.subphase === 'roll') h += '<button class="primary big wide" data-a="roll">🎲 Roll dice</button>';
    if (mine && S.subphase === 'roadBuilding') h += '<button class="wide" data-a="endRoadBuilding">Skip remaining free roads</button>';
    if (myBuild()) h += '<div class="wide small sbnote">🔨 Special building phase – build or buy now, or pass.</div>';
    h += `<button data-mode="road" class="${mode === 'road' && builds ? 'on' : ''}" ${builds && can(C.road) && m.roadsLeft ? '' : 'disabled'}>Road (${m.roadsLeft})<span class="cost">${costIcons(C.road)}</span></button>
      <button data-mode="settlement" class="${mode === 'settlement' && builds ? 'on' : ''}" ${builds && can(C.settlement) && m.settlementsLeft ? '' : 'disabled'}>Settlement (${m.settlementsLeft})<span class="cost">${costIcons(C.settlement)}</span></button>
      <button data-mode="city" class="${mode === 'city' && builds ? 'on' : ''}" ${builds && can(C.city) && m.citiesLeft ? '' : 'disabled'}>City (${m.citiesLeft})<span class="cost">${costIcons(C.city)}</span></button>
      <button data-a="buyDev" ${builds && can(C.dev) && S.devDeckCount ? '' : 'disabled'}>Dev card (${S.devDeckCount})<span class="cost">${costIcons(C.dev)}</span></button>`;
    if (mine && S.subphase === 'actions') h += '<button class="primary big wide" data-a="endTurn">End turn ➜</button>';
    if (myBuild()) h += '<button class="primary big wide" data-a="passBuild">Done building ➜</button>';
    h += '</div></div>';
  }

  // dev cards
  if (my.devCards.length) {
    const groups = {};
    for (const c of my.devCards) { const g = (groups[c.type] ||= { n: 0, playable: false }); g.n++; if (c.playable) g.playable = true; }
    const canPlay = mine && main && (S.subphase === 'roll' || S.subphase === 'actions') && !my.playedDevThisTurn;
    h += '<div class="box"><h4>Development cards</h4><div class="devs">';
    for (const [t, g] of Object.entries(groups)) {
      h += `<div class="dev" title="${DEV[t].desc}"><span>${DEV[t].icon} ${DEV[t].name} ×${g.n}</span>${t === 'vp' ? '<span class="muted small">+1 VP</span>' : `<button class="small" data-dev="${t}" ${canPlay && g.playable ? '' : 'disabled'}>Play</button>`}</div>`;
    }
    h += '</div></div>';
  }

  // trading
  if (main) h += renderTrade(acts);

  // bank summary
  if (S.bank) h += `<div class="box small muted">Bank: ${RES.map((r) => `${RI[r].icon}${S.bank[r]}`).join(' ')} · Dev cards left: ${S.devDeckCount}</div>`;

  if (S.phase === 'ended') h += '<div class="box"><button class="primary big" style="width:100%" data-a="newGame">Back to menu</button></div>';
  else h += '<div class="box"><button class="small" style="width:100%" data-a="leaveGame">🚪 Leave game</button></div>';
  $('panel').innerHTML = h;
}

function renderTrade(acts) {
  const my = S.me, o = S.tradeOffer;
  let h = '<div class="box"><h4>Trade</h4>';
  const line = (r) => RES.filter((k) => r[k]).map((k) => `${r[k]}${RI[k].icon}`).join(' ');
  if (o) {
    const from = pById(o.from);
    if (o.from === S.you) {
      h += `<div class="offer"><div>You offer <b>${line(o.give)}</b> for <b>${line(o.get)}</b></div>`;
      for (const p of S.players) if (p.id !== S.you) {
        const r = o.responses[p.id];
        h += `<div class="resp"><span><span class="swatch" style="background:${p.color}"></span> ${esc(p.name)}</span>${r === 'accept' ? `<button class="small primary" data-with="${p.id}">Trade ✓</button>` : r === 'decline' ? '<span class="muted">declined</span>' : '<span class="muted">thinking…</span>'}</div>`;
      }
      h += '<button class="small" data-a="cancelOffer">Cancel offer</button></div>';
    } else {
      const canAfford = RES.every((k) => my.resources[k] >= (o.get[k] || 0));
      const r = o.responses[S.you];
      h += `<div class="offer"><div><b>${esc(from.name)}</b> gives <b>${line(o.give)}</b><br>and wants <b>${line(o.get)}</b></div>
        <div class="row">${r ? `<span class="muted">You ${r}ed.</span>` : ''}
        <button class="small primary" data-respond="1" ${canAfford && r !== 'accept' ? '' : 'disabled'}>Accept</button>
        <button class="small" data-respond="0" ${r === 'decline' ? 'disabled' : ''}>Decline</button></div></div>`;
    }
  }
  if (acts && !o) {
    const R = my.ratios;
    h += '<div class="small muted" style="margin-bottom:4px">Offer to all players:</div><div class="trade-grid"><span></span>' + RES.map((r) => `<span>${RI[r].icon}</span>`).join('');
    for (const side of ['give', 'get']) {
      h += `<span class="lbl">${side === 'give' ? 'Give' : 'Get'}</span>`;
      for (const r of RES) h += `<div class="step"><button data-step="${side}:${r}:1">▲</button><b>${ui[side][r] || 0}</b><button data-step="${side}:${r}:-1">▼</button></div>`;
    }
    h += '</div><div class="row" style="margin-top:6px"><button class="small primary grow" data-a="offer">Propose trade</button><button class="small" data-a="clearTrade">Clear</button></div>';
    h += `<div class="small muted" style="margin:10px 0 4px">Bank / harbour (your rates: ${RES.map((r) => `${RI[r].icon}${R[r]}:1`).join(' ')})</div>
      <div class="row"><select id="bankGive"><option value="">Give…</option>${RES.map((r) => `<option value="${r}" ${ui.bankGive === r ? 'selected' : ''} ${my.resources[r] >= R[r] ? '' : 'disabled'}>${R[r]}× ${RI[r].icon} ${RI[r].name}</option>`).join('')}</select>
      <select id="bankGet"><option value="">Get…</option>${RES.map((r) => `<option value="${r}" ${ui.bankGet === r ? 'selected' : ''}>1× ${RI[r].icon} ${RI[r].name}</option>`).join('')}</select>
      <button class="small primary" data-a="bankTrade">Trade</button></div>`;
  } else if (!o) h += `<div class="small muted">${S.subphase === 'specialBuild' ? 'No trading during the special building phase.' : 'Trading opens on your turn after rolling. Offers from others appear here.'}</div>`;
  return h + '</div>';
}

$('panel').addEventListener('click', (e) => {
  const t = e.target.closest('button');
  if (!t || t.disabled || !S) return;
  const a = t.dataset.a;
  if (t.dataset.mode) { mode = mode === t.dataset.mode ? null : t.dataset.mode; render(); return; }
  if (t.dataset.dev) {
    const c = t.dataset.dev;
    if (c === 'yearOfPlenty') { ui.modal = { kind: 'yop', picks: [] }; renderModal(); }
    else if (c === 'monopoly') { ui.modal = { kind: 'mono' }; renderModal(); }
    else act('playDev', { card: c });
    return;
  }
  if (t.dataset.step) {
    const [side, r, d] = t.dataset.step.split(':');
    ui[side][r] = Math.max(0, Math.min(side === 'give' ? S.me.resources[r] : 19, (ui[side][r] || 0) + +d));
    render(); return;
  }
  if (t.dataset.with) { act('acceptOffer', { with: t.dataset.with }); return; }
  if (t.dataset.respond !== undefined) { act('respond', { offerId: S.tradeOffer.id, accept: t.dataset.respond === '1' }); return; }
  if (a === 'offer') { act('offer', { give: ui.give, get: ui.get }); ui.give = {}; ui.get = {}; return; }
  if (a === 'clearTrade') { ui.give = {}; ui.get = {}; render(); return; }
  if (a === 'bankTrade') {
    if (!ui.bankGive || !ui.bankGet) return toast('Pick what to give and what to get');
    act('bankTrade', { give: ui.bankGive, get: ui.bankGet }); return;
  }
  if (a === 'newGame') { $('leaveBtn').click(); return; }
  if (a === 'leaveGame') { if (confirm('Leave this game? You can rejoin with the room link while it is still running.')) $('leaveBtn').click(); return; }
  if (a) act(a);
});
$('panel').addEventListener('change', (e) => {
  if (e.target.id === 'bankGive') ui.bankGive = e.target.value || null;
  if (e.target.id === 'bankGet') ui.bankGet = e.target.value || null;
});

function renderFeeds() {
  if (!S) return;
  document.querySelectorAll('.tab').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
  $('logList').classList.toggle('hidden', tab !== 'log');
  $('chatList').classList.toggle('hidden', tab !== 'chat');
  const ll = $('logList');
  const atBottom = (el) => el.scrollHeight - el.scrollTop - el.clientHeight < 30;
  const lb = atBottom(ll);
  ll.innerHTML = S.log.map((l) => `<div>${esc(l.text)}</div>`).join('');
  if (lb) ll.scrollTop = ll.scrollHeight;
  const cl = $('chatList'), cb = atBottom(cl);
  cl.innerHTML = S.chat.map((c) => `<div><b style="color:${c.color === '#f2f2f2' ? '#888' : c.color}">${esc(c.name)}:</b> ${esc(c.text)}</div>`).join('') || '<div class="muted">No messages yet.</div>';
  if (cb) cl.scrollTop = cl.scrollHeight;
  const last = S.chat.length ? S.chat[S.chat.length - 1].t : 0;
  if (tab === 'chat') seenChat = last;
  const unread = S.chat.filter((c) => c.t > seenChat && c.pid !== S.you).length;
  $('chatBadge').textContent = unread || '';
}

// ---------------------------------------------------------------- modals
function renderModal() {
  const box = $('modal'), body = $('modalBody');
  const need = S.pendingDiscards && S.pendingDiscards[S.you];
  let h = null;
  if (S.phase === 'ended') {
    const w = pById(S.winner);
    if (!ui.dismissedWin) {
      const rows = [...S.players].sort((a, b) => b.vp - a.vp).map((p) => {
        const vc = (S.revealed || []).find((r) => r.id === p.id);
        return `<div class="resp"><span><span class="swatch" style="background:${p.color}"></span> ${esc(p.name)}</span><b>${p.vp} VP${vc && vc.vpCards ? ` <span class="muted small">(${vc.vpCards}⭐)</span>` : ''}</b></div>`;
      }).join('');
      h = `<h3>🏆 ${esc(w.name)} wins!</h3>${rows}<button class="primary" data-m="closeWin">View board</button>`;
    }
  } else if (S.subphase === 'discard' && need) {
    if (ui.discardRound !== S.turnNumber) { ui.discard = {}; ui.discardNeed = need; ui.discardRound = S.turnNumber; }
    const sel = RES.reduce((s, r) => s + (ui.discard[r] || 0), 0);
    h = `<h3>The Raider strikes! Discard ${need} card${need > 1 ? 's' : ''}</h3><div class="trade-grid"><span></span>${RES.map((r) => `<span>${RI[r].icon}</span>`).join('')}
      <span class="lbl">Have</span>${RES.map((r) => `<span>${S.me.resources[r]}</span>`).join('')}
      <span class="lbl">Discard</span>${RES.map((r) => `<div class="step"><button data-dstep="${r}:1">▲</button><b>${ui.discard[r] || 0}</b><button data-dstep="${r}:-1">▼</button></div>`).join('')}</div>
      <button class="primary" data-m="discard" ${sel === need ? '' : 'disabled'}>Discard (${sel}/${need})</button>`;
  } else if (S.subphase === 'steal' && myTurn()) {
    h = `<h3>Steal a card from…</h3><div class="pickrow">${S.stealFrom.map((id) => { const p = pById(id); return `<button data-steal="${id}"><span class="swatch" style="background:${p.color}"></span> ${esc(p.name)} (${p.resCount})</button>`; }).join('')}</div>`;
  } else if (ui.modal && ui.modal.kind === 'yop') {
    const picks = ui.modal.picks;
    h = `<h3>🎁 Year of Plenty – pick 2 resources</h3><div class="pickrow">${RES.map((r) => `<button data-yop="${r}" ${S.bank[r] ? '' : 'disabled'}>${RI[r].icon}<br>${RI[r].name}</button>`).join('')}</div>
      <div>Chosen: ${picks.map((r) => RI[r].icon).join(' ') || '—'}</div>
      <div class="row"><button data-m="cancel">Cancel</button><button class="primary grow" data-m="yop" ${picks.length === 2 ? '' : 'disabled'}>Take them</button></div>`;
  } else if (ui.modal && ui.modal.kind === 'mono') {
    h = `<h3>💰 Monopoly – which resource?</h3><div class="pickrow">${RES.map((r) => `<button data-mono="${r}">${RI[r].icon}<br>${RI[r].name}</button>`).join('')}</div><button data-m="cancel">Cancel</button>`;
  }
  box.classList.toggle('hidden', !h);
  body.innerHTML = h || '';
}

$('modalBody').addEventListener('click', (e) => {
  const t = e.target.closest('button');
  if (!t || t.disabled) return;
  const d = t.dataset;
  if (d.dstep) {
    const [r, n] = d.dstep.split(':');
    const sel = RES.reduce((s, k) => s + (ui.discard[k] || 0), 0);
    const v = (ui.discard[r] || 0) + +n;
    if (v < 0 || v > S.me.resources[r] || (+n > 0 && sel >= ui.discardNeed)) return;
    ui.discard[r] = v; renderModal();
  } else if (d.m === 'discard') act('discard', { resources: ui.discard });
  else if (d.steal) act('steal', { target: d.steal });
  else if (d.yop) { if (ui.modal.picks.length < 2) ui.modal.picks.push(d.yop); else ui.modal.picks = [d.yop]; renderModal(); }
  else if (d.m === 'yop') { act('playDev', { card: 'yearOfPlenty', res: ui.modal.picks }); ui.modal = null; renderModal(); }
  else if (d.mono) { act('playDev', { card: 'monopoly', res: d.mono }); ui.modal = null; renderModal(); }
  else if (d.m === 'cancel') { ui.modal = null; renderModal(); }
  else if (d.m === 'closeWin') { ui.dismissedWin = true; renderModal(); }
});

// tabletop (tilted) view toggle
let tilt = localStorage.getItem('hh_tilt');
tilt = tilt === null ? window.innerWidth > 860 : tilt === '1';
function applyTilt() { $('boardWrap').classList.toggle('tilt', tilt); $('tiltBtn').classList.toggle('on', tilt); }
$('tiltBtn').onclick = () => { tilt = !tilt; localStorage.setItem('hh_tilt', tilt ? '1' : '0'); applyTilt(); };
applyTilt();

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
