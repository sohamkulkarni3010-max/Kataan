/* global io */
import { SvgBoard } from './svgboard.js';

const socket = io();
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const RES = ['timber', 'clay', 'wool', 'grain', 'stone'];
const RI = {
  timber: { icon: '🌲', name: 'Timber', color: '#2f7d32' },
  clay: { icon: '🧱', name: 'Clay', color: '#c2562b' },
  wool: { icon: '🐑', name: 'Wool', color: '#7cb342' },
  grain: { icon: '🌾', name: 'Grain', color: '#e0a800' },
  stone: { icon: '🪨', name: 'Stone', color: '#6f7a86' },
};
const DEV = {
  knight: { name: 'Knight', icon: '⚔️', desc: 'Move the Raider and steal a card.' },
  roadBuilding: { name: 'Road Building', icon: '🛣️', desc: 'Build 2 roads for free.' },
  yearOfPlenty: { name: 'Year of Plenty', icon: '🎁', desc: 'Take any 2 resources from the bank.' },
  monopoly: { name: 'Monopoly', icon: '💰', desc: 'Name a resource; everyone gives you all of theirs.' },
  vp: { name: 'Victory Point', icon: '⭐', desc: 'Worth 1 point (counted automatically).' },
};
const costIcons = (c) => RES.flatMap((r) => Array(c[r] || 0).fill(RI[r].icon)).join('');
const resLine = (r) => RES.filter((k) => r[k]).map((k) => `<span class="chip">${r[k]}${RI[k].icon}</span>`).join(' ');

// ---------------------------------------------------------------- identity & state
let key = localStorage.getItem('hh_key');
if (!key) { key = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join(''); localStorage.setItem('hh_key', key); }
let room = null;
let S = null;
let mode = null; // 'road' | 'settlement' | 'city' | 'robber'
let tab = 'log';
let seenChat = 0;
const ui = { give: {}, get: {}, bankGive: null, bankGet: null, discard: {}, discardNeed: 0, discardRound: null, modal: null, dismissedWin: false, tradeTab: 'players' };

$('nameInput').value = localStorage.getItem('hh_name') || '';
const urlRoom = new URLSearchParams(location.search).get('room');
if (urlRoom) $('codeInput').value = urlRoom.toUpperCase();

function toast(msg) {
  const t = $('toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('show'), 2600);
}
function act(type, data = {}) { socket.emit('action', { type, ...data }, (res) => { if (res && res.error) toast(res.error); }); }
function getName() {
  const n = $('nameInput').value.trim();
  if (!n) { toast('Enter your name first'); $('nameInput').focus(); return null; }
  localStorage.setItem('hh_name', n);
  return n;
}
function enterRoom(code) { room = code; localStorage.setItem('hh_room', code); history.replaceState(null, '', `?room=${code}`); }
function leaveRoom() {
  socket.emit('leave', {}, () => {
    room = null; S = null; localStorage.removeItem('hh_room'); history.replaceState(null, '', location.pathname);
    destroyBoard(); show('home');
  });
}

$('createBtn').onclick = () => { const name = getName(); if (name) socket.emit('create', { name, key }, (r) => (r.error ? toast(r.error) : enterRoom(r.code))); };
$('joinBtn').onclick = () => {
  const name = getName(); if (!name) return;
  const code = $('codeInput').value.trim().toUpperCase();
  if (!code) return toast('Enter a room code');
  socket.emit('join', { code, name, key }, (r) => (r.error ? toast(r.error) : enterRoom(code)));
};
$('codeInput').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('joinBtn').click(); });
$('leaveBtn').onclick = leaveRoom;
$('leaveGameBtn').onclick = () => { if (S && S.phase === 'ended') leaveRoom(); else if (confirm('Leave this game? You can rejoin with the room link while it is still running.')) leaveRoom(); };
$('copyBtn').onclick = () => { navigator.clipboard?.writeText($('shareLink').value); toast('Link copied!'); };
$('startBtn').onclick = () => act('start');
$('addBotBtn').onclick = () => act('addBot');
$('chatForm').onsubmit = (e) => { e.preventDefault(); const text = $('chatInput').value.trim(); if (text) act('chat', { text }); $('chatInput').value = ''; };
document.querySelectorAll('.tab').forEach((b) => (b.onclick = () => { tab = b.dataset.tab; renderFeeds(); }));

socket.on('connect', () => {
  const code = room || (urlRoom ? urlRoom.toUpperCase() : null) || localStorage.getItem('hh_room');
  const name = localStorage.getItem('hh_name');
  if (code && name) socket.emit('join', { code, name, key }, (r) => { if (!r.error) enterRoom(code); else if (room) toast(r.error); });
});
socket.on('disconnect', () => toast('Connection lost – reconnecting…'));
socket.on('state', (s) => {
  const wasMine = S && waitingOnMe();
  S = s;
  clockEnd = s.clock ? performance.now() + s.clock.ms : null;
  render();
  if (!wasMine && waitingOnMe() && s.clock && document.hidden) document.title = '⏰ Your move – Hexhaven';
});
document.addEventListener('visibilitychange', () => { if (!document.hidden) document.title = 'Hexhaven'; });

// ---------------------------------------------------------------- move timer
let clockEnd = null;
const waitingOnMe = () => S && (S.phase === 'setup' || S.phase === 'main')
  && (S.subphase === 'discard' ? !!S.pendingDiscards[S.you] : S.subphase === 'specialBuild' ? S.builderId === S.you : S.currentId === S.you);
function tickClock() {
  const left = clockEnd === null || !S || !S.clock ? null : Math.max(0, clockEnd - performance.now());
  const sec = left === null ? 0 : Math.ceil(left / 1000);
  document.querySelectorAll('.clock').forEach((el) => {
    el.classList.toggle('hidden', left === null);
    if (left === null) return;
    el.textContent = sec >= 60 ? `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}` : `${sec}s`;
    el.classList.toggle('low', sec <= 10);
    el.style.setProperty('--left', left / S.clock.total);
  });
}
setInterval(tickClock, 200);

function show(id) { ['home', 'lobby', 'game'].forEach((x) => $(x).classList.toggle('hidden', x !== id)); }
const me = () => S && S.players.find((p) => p.id === S.you);
const pById = (id) => S.players.find((p) => p.id === id);
const myTurn = () => S && S.currentId === S.you;
const myBuild = () => S && S.subphase === 'specialBuild' && S.builderId === S.you;

// ---------------------------------------------------------------- board (3D with 2D fallback)
let viewMode = localStorage.getItem('hh_view') || '3d';
let boardView = null;
let Board3DClass = null;
let boardLoading = null;
async function ensureBoard() {
  if (boardView) return;
  const host = $('boardHost');
  host.innerHTML = '';
  if (viewMode === '3d') {
    try {
      if (!Board3DClass) Board3DClass = (await import('./board3d.js')).Board3D;
      if (boardView) return;
      boardView = new Board3DClass(host, onPick, RI);
    } catch (e) {
      console.warn('3D board unavailable, using 2D', e);
      viewMode = '2d';
      toast('3D isn’t available on this device – showing the 2D board');
    }
  }
  if (!boardView) boardView = new SvgBoard(host, onPick, RI);
  $('viewBtn').textContent = viewMode === '3d' ? '2D' : '3D';
  $('viewBtn').title = viewMode === '3d' ? 'Switch to flat 2D board' : 'Switch to 3D board';
  if (S && S.board) boardView.update(S, mode);
}
window.__hh = { board: () => boardView };
function destroyBoard() { if (boardView) { boardView.destroy(); boardView = null; } }
$('viewBtn').onclick = async () => { if (boardLoading) await boardLoading; viewMode = viewMode === '3d' ? '2d' : '3d'; localStorage.setItem('hh_view', viewMode); destroyBoard(); boardLoading = ensureBoard().finally(() => { boardLoading = null; }); };
$('zoomIn').onclick = () => boardView && boardView.zoom(1.3);
$('zoomOut').onclick = () => boardView && boardView.zoom(1 / 1.3);
$('zoomFit').onclick = () => boardView && boardView.reset();

function onPick({ kind, id }) {
  if (!S) return;
  const building = S.phase === 'main' && (S.subphase === 'actions' || S.subphase === 'specialBuild');
  if (kind === 'e' && mode === 'road') { act('build', { kind: 'road', id }); if (building) mode = null; }
  else if (kind === 'v' && (mode === 'settlement' || mode === 'city')) { act('build', { kind: mode, id }); if (S.phase === 'main') mode = null; }
  else if (kind === 'h' && mode === 'robber') act('moveRobber', { hex: id });
  else return;
  render();
}

// ---------------------------------------------------------------- render
function render() {
  if (!S) return show('home');
  if (S.phase === 'lobby') { show('lobby'); renderLobby(); return; }
  show('game');
  syncMode();
  if (boardView) boardView.update(S, mode); else if (!boardLoading) boardLoading = ensureBoard().finally(() => { boardLoading = null; });
  renderBanner();
  renderPlayers();
  renderDock();
  renderOffer();
  renderFeeds();
  renderModal();
}

function renderLobby() {
  $('lobbyCode').textContent = S.code;
  $('shareLink').value = `${location.origin}${location.pathname}?room=${S.code}`;
  $('lobbyCount').textContent = `(${S.players.length}/6)`;
  $('lobbyPlayers').innerHTML = S.players.map((p) =>
    `<li><span class="avatar" style="background:${p.color}">${esc(p.name[0] || '?')}</span><b>${esc(p.name)}</b>${p.id === S.hostId ? ' <span class="badge">host</span>' : ''}${p.isBot ? ' <span class="badge bot">🤖 bot</span>' : ''}${p.id === S.you ? ' <span class="muted">(you)</span>' : ''}${p.isBot && S.hostId === S.you ? `<button class="small ghost rmbot" data-rmbot="${p.id}" title="Remove this bot">✕</button>` : ''}</li>`).join('');
  $('lobbyPlayers').querySelectorAll('[data-rmbot]').forEach((b) => (b.onclick = () => act('removeBot', { id: b.dataset.rmbot })));
  $('addBotBtn').classList.toggle('hidden', S.hostId !== S.you || S.players.length >= 6);
  const mine = me();
  const taken = new Set(S.players.filter((p) => p.id !== S.you).map((p) => p.color));
  $('colorPick').innerHTML = '<span class="muted small">Your colour</span>' + S.colors.map((c) =>
    `<button style="background:${c}" class="${mine && mine.color === c ? 'mine' : ''}" ${taken.has(c) ? 'disabled' : ''} data-color="${c}" title="Pick colour"></button>`).join('');
  $('colorPick').querySelectorAll('button').forEach((b) => (b.onclick = () => act('color', { color: b.dataset.color })));
  const host = S.hostId === S.you, st = S.settings, dis = host ? '' : 'disabled';
  const opts = (cur, list) => list.map(([v, l]) => `<option value="${v}" ${v === cur ? 'selected' : ''}>${l}</option>`).join('');
  $('lobbySettings').innerHTML = `
    <span title="When time runs out, a bot plays the move">Time per move</span><select id="setTimer" ${dis}>${opts(st.turnTimer, [[15, '15 seconds (fast)'], [30, '30 seconds'], [60, '60 seconds'], [90, '90 seconds'], [120, '2 minutes'], [0, 'No limit']])}</select>
    <span title="Balanced dice follow the expected odds closely and avoid repeats">Dice</span><select id="setDice" ${dis}>${opts(st.dice, [['balanced', 'Balanced'], ['random', 'Fully random']])}</select>
    <span>Points to win</span><select id="setVp" ${dis}>${[6, 7, 8, 9, 10, 11, 12, 13, 14, 15].map((n) => `<option ${n === st.vpToWin ? 'selected' : ''}>${n}</option>`).join('')}</select>
    <span>Island size</span><select id="setBoard" ${dis}>
      <option value="auto" ${st.boardSize === 'auto' ? 'selected' : ''}>Auto (large for 5–6)</option>
      <option value="standard" ${st.boardSize === 'standard' ? 'selected' : ''}>Standard (19 tiles)</option>
      <option value="large" ${st.boardSize === 'large' ? 'selected' : ''}>Large (30 tiles)</option></select>
    <span>Raider discard when over</span><select id="setDiscard" ${dis}>${[5, 6, 7, 8, 9, 10, 12].map((n) => `<option ${n === st.discardLimit ? 'selected' : ''}>${n}</option>`).join('')}</select>
    <span title="After each turn, the other players may build (no trading)">Special building phase</span><select id="setSb" ${dis}>
      <option value="auto" ${st.specialBuild === 'auto' ? 'selected' : ''}>Auto (5–6 players)</option>
      <option value="on" ${st.specialBuild === 'on' ? 'selected' : ''}>Always on</option>
      <option value="off" ${st.specialBuild === 'off' ? 'selected' : ''}>Off</option></select>`;
  if (host) {
    $('setTimer').onchange = (e) => act('settings', { settings: { turnTimer: +e.target.value } });
    $('setDice').onchange = (e) => act('settings', { settings: { dice: e.target.value } });
    $('setVp').onchange = (e) => act('settings', { settings: { vpToWin: +e.target.value } });
    $('setBoard').onchange = (e) => act('settings', { settings: { boardSize: e.target.value } });
    $('setDiscard').onchange = (e) => act('settings', { settings: { discardLimit: +e.target.value } });
    $('setSb').onchange = (e) => act('settings', { settings: { specialBuild: e.target.value } });
  }
  $('startBtn').classList.toggle('hidden', !host);
  $('startBtn').disabled = S.players.length < 2;
  $('lobbyHint').textContent = host ? (S.players.length < 2 ? 'Invite a friend or add a bot to start.' : 'Start whenever everyone is in.') : 'Waiting for the host to start the game…';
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

function renderBanner() {
  const cur = pById(S.currentId), mine = myTurn();
  let txt;
  if (S.phase === 'ended') txt = `🏆 ${esc(pById(S.winner).name)} wins!`;
  else if (S.phase === 'setup') txt = mine ? `Place a ${S.subphase === 'settlement' ? 'settlement on a glowing corner' : 'road next to it'} · round ${S.setupRound}` : `${esc(cur.name)} is placing a ${S.subphase} · round ${S.setupRound}`;
  else if (S.subphase === 'roll') txt = mine ? 'Your turn – roll the dice' : `${esc(cur.name)} is about to roll`;
  else if (S.subphase === 'discard') txt = `Raider! Waiting for ${Object.keys(S.pendingDiscards).map((id) => esc(pById(id).name)).join(', ')} to discard`;
  else if (S.subphase === 'moveRobber') txt = mine ? 'Click a tile to move the Raider' : `${esc(cur.name)} is moving the Raider`;
  else if (S.subphase === 'steal') txt = mine ? 'Choose who to steal from' : `${esc(cur.name)} is choosing who to rob`;
  else if (S.subphase === 'specialBuild') {
    const next = esc(pById(S.nextId).name);
    txt = myBuild() ? (mode ? `Click a glowing spot to build a ${mode}` : `🔨 Special building – build or buy before ${next} rolls`) : `🔨 ${esc(pById(S.builderId).name)} may build before ${next} rolls`;
  } else if (S.subphase === 'roadBuilding') txt = mine ? `Place ${S.freeRoads} free road${S.freeRoads > 1 ? 's' : ''}` : `${esc(cur.name)} is building free roads`;
  else if (mine) txt = mode ? `Click a glowing spot to build a ${mode}` : 'Build, trade, then end your turn';
  else txt = `${esc(cur.name)}'s turn`;
  const who = S.phase === 'ended' ? null : (S.subphase === 'specialBuild' ? pById(S.builderId) : cur);
  $('banner').innerHTML = (who ? `<span class="dot" style="background:${who.color}"></span>` : '') + `<span>${txt}</span><span class="clock hidden"></span>`;
  tickClock();
  $('banner').classList.toggle('mine', S.subphase === 'specialBuild' ? myBuild() : mine && S.phase !== 'ended');
  $('sideCode').textContent = S.code;
  $('sideGoal').textContent = `First to ${S.settings.vpToWin} points${S.sbEnabled ? ' · special building on' : ''}${S.settings.turnTimer ? ` · ${S.settings.turnTimer}s per move` : ''}`;
  $('leaveGameBtn').textContent = S.phase === 'ended' ? 'Back to menu' : 'Leave';
}

function renderPlayers() {
  let h = '';
  for (const p of S.players) {
    const active = S.phase !== 'ended' && (S.subphase === 'specialBuild' ? p.id === S.builderId : p.id === S.currentId);
    const badges = (S.longestRoad.pid === p.id ? '<span class="badge" title="Longest Road +2">🛣️ Longest road</span>' : '') + (S.largestArmy.pid === p.id ? '<span class="badge" title="Largest Army +2">⚔️ Largest army</span>' : '');
    h += `<div class="pcard ${active ? 'active' : ''} ${p.connected ? '' : 'off'}" style="--pc:${p.color}">
      <span class="avatar" style="background:${p.color}">${esc(p.name[0] || '?')}</span>
      <div class="pinfo"><div class="pname">${esc(p.name)}${p.id === S.you ? ' <span class="muted">(you)</span>' : ''}${p.connected ? '' : ' <span class="offline">offline</span>'}${p.isBot ? ' <span class="badge bot">🤖 bot</span>' : ''}${p.auto && !p.isBot ? ' <span class="badge bot" title="A bot is playing this seat for now">🤖 bot playing</span>' : ''}</div>
        <div class="pstats"><span title="Resource cards">🃏 ${p.resCount}</span><span title="Development cards">📜 ${p.devCount}</span><span title="Knights played">⚔️ ${p.knights}</span><span title="Longest road length">🛣️ ${p.roadLen}</span></div>
        ${badges ? `<div class="pbadges">${badges}</div>` : ''}</div>
      <div class="pvp" title="Victory points"><b>${p.vp}</b><small>${p.id === S.you || S.phase === 'ended' ? 'VP' : 'VP+'}</small></div></div>`;
  }
  $('players').innerHTML = h;
  $('sideInfo').innerHTML = S.bank ? `Bank ${RES.map((r) => `${RI[r].icon}${S.bank[r]}`).join(' ')} · 📜 ${S.devDeckCount}` : '';
}

const DIE = { 1: [5], 2: [1, 9], 3: [1, 5, 9], 4: [1, 3, 7, 9], 5: [1, 3, 5, 7, 9], 6: [1, 3, 4, 6, 7, 9] };
const dieFace = (n, red) => `<div class="die ${red ? 'red' : ''}" title="${n}">${[1, 2, 3, 4, 5, 6, 7, 8, 9].map((c) => `<i class="${DIE[n].includes(c) ? 'on' : ''}"></i>`).join('')}</div>`;

function renderDock() {
  const m = me(), my = S.me, mine = myTurn(), main = S.phase === 'main';
  if (!my) { $('dock').innerHTML = ''; return; }
  const acts = mine && main && S.subphase === 'actions';
  const builds = acts || myBuild();
  const res = my.resources, C = S.costs;
  const can = (c) => RES.every((r) => (res[r] || 0) >= (c[r] || 0));
  let h = '<div class="hand">';
  for (const r of RES) h += `<div class="rcard ${res[r] ? '' : 'zero'}" style="--rc:${RI[r].color}" title="${RI[r].name}"><span class="ric">${RI[r].icon}</span><span class="rcount">${res[r]}</span></div>`;
  const groups = {};
  for (const c of my.devCards) { const g = (groups[c.type] ||= { n: 0, playable: false }); g.n++; if (c.playable) g.playable = true; }
  const canPlay = mine && main && (S.subphase === 'roll' || S.subphase === 'actions') && !my.playedDevThisTurn;
  if (my.devCards.length) h += '<span class="sep"></span>';
  for (const [t, g] of Object.entries(groups)) {
    const ok = t !== 'vp' && canPlay && g.playable;
    h += `<button class="dcard ${ok ? 'ready' : ''}" data-dev="${t}" ${ok ? '' : 'disabled'} title="${DEV[t].name}: ${DEV[t].desc}${t !== 'vp' && !ok ? ' (not playable now)' : ''}"><span class="ric">${DEV[t].icon}</span><span class="rcount">${g.n}</span></button>`;
  }
  h += '</div><div class="acts">';
  if (main) {
    const btn = (k, icon, label, cost, enabled, attr) => `<button class="act ${mode === k && builds ? 'on' : ''}" ${attr} ${enabled ? '' : 'disabled'} title="${label}: ${cost}"><span class="ai">${icon}</span><span class="al">${label}</span><span class="ac">${cost}</span></button>`;
    h += btn('road', '🛣️', `Road`, costIcons(C.road), builds && can(C.road) && m.roadsLeft, 'data-mode="road"');
    h += btn('settlement', '🏠', `Settlement`, costIcons(C.settlement), builds && can(C.settlement) && m.settlementsLeft, 'data-mode="settlement"');
    h += btn('city', '🏰', `City`, costIcons(C.city), builds && can(C.city) && m.citiesLeft, 'data-mode="city"');
    h += btn('', '📜', `Dev card`, costIcons(C.dev), builds && can(C.dev) && S.devDeckCount, 'data-a="buyDev"');
    h += `<button class="act" data-a="openTrade" ${acts ? '' : 'disabled'} title="Trade with players or the bank"><span class="ai">🤝</span><span class="al">Trade</span><span class="ac">&nbsp;</span></button>`;
  }
  let t = '';
  if (S.dice) t += `<div class="dice">${dieFace(S.dice[0], false)}${dieFace(S.dice[1], true)}</div>`;
  if (m.auto) t += '<button class="primary" data-a="back">🤖 Take over</button>';
  else if (mine && main && S.subphase === 'roll') t += '<button class="primary big" data-a="roll">🎲 Roll</button>';
  else if (mine && S.subphase === 'roadBuilding') t += '<button class="big" data-a="endRoadBuilding">Skip roads</button>';
  else if (acts) t += '<button class="primary big" data-a="endTurn">End turn</button>';
  else if (myBuild()) t += '<button class="primary big" data-a="passBuild">Done building</button>';
  if (t) h += `<div class="turnbox">${t}</div>`;
  h += '</div>';
  if (!main && !t) h = h.replace('<div class="acts"></div>', '');
  $('dock').innerHTML = h;
}

function renderOffer() {
  const o = S.tradeOffer, box = $('offerPop');
  if (!o || S.phase !== 'main') { box.classList.add('hidden'); return; }
  const from = pById(o.from);
  let h;
  if (o.from === S.you) {
    h = `<div class="ohead">Your offer</div><div class="oline">Give ${resLine(o.give)}</div><div class="oline">Get ${resLine(o.get)}</div><div class="oresp">`;
    for (const p of S.players) if (p.id !== S.you) {
      const r = o.responses[p.id];
      h += `<div class="resp"><span><span class="avatar xs" style="background:${p.color}">${esc(p.name[0])}</span> ${esc(p.name)}</span>${r === 'accept' ? `<button class="small primary" data-with="${p.id}">Trade</button>` : r === 'decline' ? '<span class="muted small">declined</span>' : '<span class="muted small">…</span>'}</div>`;
    }
    h += '</div><button class="small ghost" data-a="cancelOffer">Cancel offer</button>';
  } else {
    const canAfford = RES.every((k) => S.me && S.me.resources[k] >= (o.get[k] || 0));
    const r = o.responses[S.you];
    h = `<div class="ohead"><span class="avatar xs" style="background:${from.color}">${esc(from.name[0])}</span> ${esc(from.name)} offers</div>
      <div class="oline">You get ${resLine(o.give)}</div><div class="oline">You give ${resLine(o.get)}</div>
      <div class="row"><button class="small primary grow" data-respond="1" ${canAfford && r !== 'accept' ? '' : 'disabled'}>${r === 'accept' ? 'Accepted ✓' : 'Accept'}</button>
      <button class="small grow" data-respond="0" ${r === 'decline' ? 'disabled' : ''}>${r === 'decline' ? 'Declined' : 'Decline'}</button></div>`;
  }
  box.innerHTML = h;
  box.classList.remove('hidden');
}

function renderFeeds() {
  if (!S) return;
  document.querySelectorAll('.tab').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
  $('logList').classList.toggle('hidden', tab !== 'log');
  $('chatList').classList.toggle('hidden', tab !== 'chat');
  const atBottom = (el) => el.scrollHeight - el.scrollTop - el.clientHeight < 30;
  const ll = $('logList'), lb = atBottom(ll);
  ll.innerHTML = S.log.map((l) => `<div>${esc(l.text)}</div>`).join('');
  if (lb) ll.scrollTop = ll.scrollHeight;
  const cl = $('chatList'), cb = atBottom(cl);
  cl.innerHTML = S.chat.map((c) => `<div><b style="color:${c.color === '#f2f2f2' ? '#888' : c.color}">${esc(c.name)}:</b> ${esc(c.text)}</div>`).join('') || '<div class="muted">No messages yet.</div>';
  if (cb) cl.scrollTop = cl.scrollHeight;
  const last = S.chat.length ? S.chat[S.chat.length - 1].t : 0;
  if (tab === 'chat') seenChat = last;
  $('chatBadge').textContent = S.chat.filter((c) => c.t > seenChat && c.pid !== S.you).length || '';
}

// ---------------------------------------------------------------- dock & popup clicks
function onUiClick(e) {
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
  if (t.dataset.with) { act('acceptOffer', { with: t.dataset.with }); return; }
  if (t.dataset.respond !== undefined) { act('respond', { offerId: S.tradeOffer.id, accept: t.dataset.respond === '1' }); return; }
  if (a === 'openTrade') { ui.modal = { kind: 'trade' }; renderModal(); return; }
  if (a) act(a);
}
$('dock').addEventListener('click', onUiClick);
$('offerPop').addEventListener('click', onUiClick);

// ---------------------------------------------------------------- modals
function tradeModal() {
  const my = S.me, R = my.ratios, tabBtn = (k, l) => `<button class="seg ${ui.tradeTab === k ? 'on' : ''}" data-ttab="${k}">${l}</button>`;
  let h = `<div class="mhead"><h3>Trade</h3><button class="ghost small" data-m="cancel">✕</button></div><div class="segs">${tabBtn('players', 'With players')}${tabBtn('bank', 'With bank / harbour')}</div>`;
  if (ui.tradeTab === 'players') {
    if (S.tradeOffer) h += '<p class="muted">You already have an offer out – see the panel on the board.</p>';
    h += '<div class="trade-grid"><span></span>' + RES.map((r) => `<span class="th">${RI[r].icon}</span>`).join('');
    h += '<span class="lbl">You have</span>' + RES.map((r) => `<span class="muted">${my.resources[r]}</span>`).join('');
    for (const side of ['give', 'get']) {
      h += `<span class="lbl">${side === 'give' ? 'You give' : 'You get'}</span>`;
      for (const r of RES) h += `<div class="step"><button data-step="${side}:${r}:1">▲</button><b>${ui[side][r] || 0}</b><button data-step="${side}:${r}:-1">▼</button></div>`;
    }
    h += `</div><div class="row"><button data-m="clearTrade">Clear</button><button class="primary grow" data-m="offer" ${S.tradeOffer ? 'disabled' : ''}>Offer to everyone</button></div>`;
  } else {
    h += `<p class="muted small">Your rates: ${RES.map((r) => `${RI[r].icon} ${R[r]}:1`).join(' · ')}</p>
      <div class="lbl">Give</div><div class="pickrow">${RES.map((r) => `<button class="${ui.bankGive === r ? 'on' : ''}" data-bgive="${r}" ${my.resources[r] >= R[r] ? '' : 'disabled'}>${R[r]}× ${RI[r].icon}</button>`).join('')}</div>
      <div class="lbl">Get</div><div class="pickrow">${RES.map((r) => `<button class="${ui.bankGet === r ? 'on' : ''}" data-bget="${r}" ${S.bank[r] ? '' : 'disabled'}>1× ${RI[r].icon}</button>`).join('')}</div>
      <button class="primary" data-m="bankTrade" ${ui.bankGive && ui.bankGet && ui.bankGive !== ui.bankGet ? '' : 'disabled'}>Trade with bank</button>`;
  }
  return h;
}

function renderModal() {
  const box = $('modal'), body = $('modalBody');
  const botActs = !!(me() && me().auto); // a bot is making this choice for you right now
  const need = !botActs && S.pendingDiscards && S.pendingDiscards[S.you];
  let h = null;
  if (ui.modal && ui.modal.kind === 'trade' && !(myTurn() && S.phase === 'main' && S.subphase === 'actions')) ui.modal = null;
  if (ui.modal && (!myTurn() || botActs)) ui.modal = null; // the turn moved on (for example, time ran out)
  if (S.phase === 'ended') {
    if (!ui.dismissedWin) {
      const w = pById(S.winner);
      const rows = [...S.players].sort((a, b) => b.vp - a.vp).map((p) => {
        const vc = (S.revealed || []).find((r) => r.id === p.id);
        return `<div class="resp"><span><span class="avatar xs" style="background:${p.color}">${esc(p.name[0])}</span> ${esc(p.name)}</span><b>${p.vp} VP${vc && vc.vpCards ? ` <span class="muted small">(${vc.vpCards}⭐)</span>` : ''}</b></div>`;
      }).join('');
      h = `<h3>🏆 ${esc(w.name)} wins!</h3>${rows}<div class="row"><button data-m="closeWin" class="grow">View board</button><button class="primary grow" data-m="menu">Back to menu</button></div>`;
    }
  } else if (S.subphase === 'discard' && need) {
    if (ui.discardRound !== S.turnNumber) { ui.discard = {}; ui.discardNeed = need; ui.discardRound = S.turnNumber; }
    const sel = RES.reduce((s, r) => s + (ui.discard[r] || 0), 0);
    h = `<h3>The Raider strikes! Discard ${need} card${need > 1 ? 's' : ''}</h3><div class="trade-grid"><span></span>${RES.map((r) => `<span class="th">${RI[r].icon}</span>`).join('')}
      <span class="lbl">You have</span>${RES.map((r) => `<span class="muted">${S.me.resources[r]}</span>`).join('')}
      <span class="lbl">Discard</span>${RES.map((r) => `<div class="step"><button data-dstep="${r}:1">▲</button><b>${ui.discard[r] || 0}</b><button data-dstep="${r}:-1">▼</button></div>`).join('')}</div>
      <button class="primary" data-m="discard" ${sel === need ? '' : 'disabled'}>Discard (${sel}/${need})</button>`;
  } else if (S.subphase === 'steal' && myTurn() && !botActs) {
    h = `<h3>Steal a card from…</h3><div class="pickrow">${S.stealFrom.map((id) => { const p = pById(id); return `<button data-steal="${id}"><span class="avatar xs" style="background:${p.color}">${esc(p.name[0])}</span> ${esc(p.name)} (${p.resCount})</button>`; }).join('')}</div>`;
  } else if (ui.modal && ui.modal.kind === 'yop') {
    const picks = ui.modal.picks;
    h = `<h3>🎁 Year of Plenty – pick 2 resources</h3><div class="pickrow">${RES.map((r) => `<button data-yop="${r}" ${S.bank[r] ? '' : 'disabled'}>${RI[r].icon}<br>${RI[r].name}</button>`).join('')}</div>
      <div>Chosen: ${picks.map((r) => RI[r].icon).join(' ') || '—'}</div>
      <div class="row"><button data-m="cancel">Cancel</button><button class="primary grow" data-m="yop" ${picks.length === 2 ? '' : 'disabled'}>Take them</button></div>`;
  } else if (ui.modal && ui.modal.kind === 'mono') {
    h = `<h3>💰 Monopoly – which resource?</h3><div class="pickrow">${RES.map((r) => `<button data-mono="${r}">${RI[r].icon}<br>${RI[r].name}</button>`).join('')}</div><button data-m="cancel">Cancel</button>`;
  } else if (ui.modal && ui.modal.kind === 'trade') h = tradeModal();
  if (h && S.phase !== 'ended') h = '<span class="clock modalclock hidden" title="Time left"></span>' + h;
  box.classList.toggle('hidden', !h);
  body.innerHTML = h || '';
  tickClock();
}

$('modal').addEventListener('click', (e) => { if (e.target === $('modal') && ui.modal) { ui.modal = null; renderModal(); } });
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
  else if (d.m === 'menu') leaveRoom();
  else if (d.ttab) { ui.tradeTab = d.ttab; renderModal(); }
  else if (d.step) {
    const [side, r, n] = d.step.split(':');
    ui[side][r] = Math.max(0, Math.min(side === 'give' ? S.me.resources[r] : 19, (ui[side][r] || 0) + +n));
    renderModal();
  } else if (d.m === 'clearTrade') { ui.give = {}; ui.get = {}; renderModal(); }
  else if (d.m === 'offer') { act('offer', { give: ui.give, get: ui.get }); ui.give = {}; ui.get = {}; ui.modal = null; renderModal(); }
  else if (d.bgive) { ui.bankGive = d.bgive; renderModal(); }
  else if (d.bget) { ui.bankGet = d.bget; renderModal(); }
  else if (d.m === 'bankTrade') act('bankTrade', { give: ui.bankGive, get: ui.bankGet });
});

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
