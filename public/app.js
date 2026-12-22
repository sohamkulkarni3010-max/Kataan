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
const ic = (n) => `<svg class="ic" aria-hidden="true"><use href="#i-${n}"/></svg>`;
const DEV_IC = { knight: 'sword', roadBuilding: 'path', yearOfPlenty: 'gift', monopoly: 'coins', vp: 'star' };
const costHtml = (c) => RES.flatMap((r) => Array(c[r] || 0).fill(`<span class="rchip" style="--rc:${RI[r].color}" title="${RI[r].name}">${ic(r)}</span>`)).join('');
const costIcons = (c) => RES.flatMap((r) => Array(c[r] || 0).fill(RI[r].icon)).join('');
const resLine = (r) => RES.filter((k) => r[k]).map((k) => `<span class="rchip n" style="--rc:${RI[k].color}" title="${RI[k].name}">${r[k]}${ic(k)}</span>`).join(' ');

// ---------------------------------------------------------------- identity & state
let key = localStorage.getItem('hh_key');
if (!key) { key = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join(''); localStorage.setItem('hh_key', key); }
let room = null;
let S = null;
let mode = null; // 'road' | 'settlement' | 'city' | 'robber'
let tab = 'log';
let seenChat = 0;
let pending = null; // spot picked by touch, waiting for a confirming tap
const ui = { give: {}, get: {}, discard: {}, discardNeed: 0, discardRound: null, modal: null, dismissedWin: false };
let gains = {}; // cards you just received, shown as a short +n on the hand

$('nameInput').value = localStorage.getItem('hh_name') || '';
const native = window.HexhavenApp || null; // set when the page runs inside the Android app
if (!native && /Android/.test(navigator.userAgent) && !matchMedia('(display-mode: standalone)').matches) $('getApp').classList.remove('hidden');
let urlRoom = new URLSearchParams(location.search).get('room');
if (urlRoom) $('codeInput').value = urlRoom.toUpperCase();

const phoneMQ = matchMedia('(max-width: 860px), (max-height: 500px)');
const isPhone = () => phoneMQ.matches;
const TAP = matchMedia('(pointer: coarse)').matches ? 'Tap' : 'Click';
// Only touch the page when the content really changed, so a tap is never lost and animations don't replay.
function setHtml(el, h) { if (el.lastHtml === h) return false; el.lastHtml = h; el.innerHTML = h; return true; }

function toast(msg, html) {
  const t = $('toast'); if (html) t.innerHTML = html; else t.textContent = msg; t.classList.add('show');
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
    room = null; urlRoom = null; S = null; localStorage.removeItem('hh_room'); history.replaceState(null, '', location.pathname);
    pending = null; openSheet(null); destroyBoard(); show('home');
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
async function invite() {
  const url = `${location.origin}${location.pathname}?room=${S.code}`;
  if (native) return native.share(`Join my Hexhaven game (room ${S.code}): ${url}`);
  if (isPhone() && navigator.share) { try { await navigator.share({ title: 'Hexhaven', text: `Join my Hexhaven game (room ${S.code})`, url }); return; } catch (e) { if (e.name === 'AbortError') return; } }
  try { await navigator.clipboard.writeText(url); toast('Link copied!'); } catch { toast(`Room code: ${S.code}`); }
}
$('copyBtn').onclick = invite;
$('inviteBtn').onclick = invite;
if (native || (isPhone() && navigator.share)) $('copyBtn').textContent = $('inviteBtn').textContent = 'Invite friends';
$('startBtn').onclick = () => act('start');
$('addBotBtn').onclick = () => act('addBot');
$('chatForm').onsubmit = (e) => { e.preventDefault(); const text = $('chatInput').value.trim(); if (text) act('chat', { text }); $('chatInput').value = ''; };
document.querySelectorAll('.tab').forEach((b) => (b.onclick = () => { tab = b.dataset.tab; renderFeeds(); }));

// ---------------------------------------------------------------- phone sheet (game info, log and chat)
let sheet = null; // null | 'game' | 'log' | 'chat'
function openSheet(v) {
  sheet = v;
  if (v === 'log' || v === 'chat') tab = v;
  $('side').classList.toggle('open', !!v);
  $('shade').classList.toggle('hidden', !v);
  if (v) { $('side').dataset.view = $('shade').dataset.view = v; $('sheetTitle').textContent = { game: 'Game', log: 'Game log', chat: 'Chat' }[v]; } else document.activeElement?.blur();
  $('logBtn').classList.toggle('on', v === 'log'); $('chatBtn').classList.toggle('on', v === 'chat');
  renderFeeds();
  if (v === 'log' || v === 'chat') { const l = $(v + 'List'); l.scrollTop = l.scrollHeight; }
}
$('menuBtn').onclick = $('strip').onclick = () => openSheet('game');
$('chatBtn').onclick = () => openSheet(sheet === 'chat' ? null : 'chat');
$('ticker').onclick = $('logBtn').onclick = () => openSheet(sheet === 'log' ? null : 'log');
$('sheetClose').onclick = $('shade').onclick = () => openSheet(null);
// The Android app calls this for the back button. Returns true when there was something to close.
window.hexhavenBack = () => {
  if (sheet) { openSheet(null); return true; }
  if (ui.modal) { ui.modal = null; renderModal(); return true; }
  if (pending) { pending = null; render(); return true; }
  return false;
};
// keep the chat box above the on-screen keyboard (iPhone overlays it instead of resizing the page)
if (window.visualViewport) {
  const kb = () => document.documentElement.style.setProperty('--kb', `${Math.max(0, Math.round(innerHeight - visualViewport.height - visualViewport.offsetTop))}px`);
  visualViewport.addEventListener('resize', kb); visualViewport.addEventListener('scroll', kb);
}

socket.on('connect', () => {
  const code = room || (urlRoom ? urlRoom.toUpperCase() : null) || localStorage.getItem('hh_room');
  const name = localStorage.getItem('hh_name');
  if (code && name) socket.emit('join', { code, name, key }, (r) => { if (!r.error) enterRoom(code); else if (room) toast(r.error); });
});
socket.on('disconnect', () => toast('Connection lost – reconnecting…'));
socket.on('state', (s) => {
  const wasMine = S && waitingOnMe();
  if (S && S.me && s.me && S.code === s.code) {
    const up = Object.fromEntries(RES.map((k) => [k, s.me.resources[k] - S.me.resources[k]]).filter(([, n]) => n > 0));
    if (Object.keys(up).length) { gains = up; clearTimeout(ui.gainT); ui.gainT = setTimeout(() => { gains = {}; }, 1500); }
  }
  S = s;
  clockEnd = s.clock ? performance.now() + s.clock.ms : null;
  render();
  if (!wasMine && waitingOnMe() && s.clock && document.hidden) document.title = '⏰ Your move – Hexhaven';
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden) return;
  document.title = 'Hexhaven';
  if (!socket.connected) socket.connect(); // back from another app: don't wait for the next retry
});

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
    const txt = sec >= 60 ? `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}` : `${sec}s`;
    if (el.textContent === txt) return;
    el.textContent = txt;
    el.classList.toggle('low', sec <= 10);
    el.style.setProperty('--left', left / S.clock.total);
  });
  $('timeBar').style.transform = `scaleX(${left === null ? 0 : Math.ceil((left / S.clock.total) * 200) / 200})`; // small steps, so the screen can rest in between
  $('timeBar').classList.toggle('low', left !== null && sec <= 10);
}
setInterval(tickClock, 200);

function show(id) { native?.keepAwake(id !== 'home'); document.body.classList.toggle('playing', id === 'game'); ['home', 'lobby', 'game'].forEach((x) => $(x).classList.toggle('hidden', x !== id)); }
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
      boardView = new Board3DClass(host, onPick, RI, { flat: isPhone() || matchMedia('(pointer: coarse)').matches });
    } catch (e) {
      console.warn('3D board unavailable, using 2D', e);
      viewMode = '2d';
      toast('3D isn’t available on this device – showing the 2D board');
    }
  }
  if (!boardView) boardView = new SvgBoard(host, onPick, RI);
  $('viewBtn').textContent = viewMode === '3d' ? '2D' : '3D';
  $('viewBtn').title = viewMode === '3d' ? 'Switch to flat 2D board' : 'Switch to 3D board';
  $('viewBtn2').textContent = viewMode === '3d' ? 'Use 2D board' : 'Use 3D board';
  layout();
  if (S && S.board) boardView.update(S, mode, pending);
}
window.__hh = { board: () => boardView };
function destroyBoard() { if (boardView) { boardView.destroy(); boardView = null; } }
$('viewBtn').onclick = async () => { if (boardLoading) await boardLoading; viewMode = viewMode === '3d' ? '2d' : '3d'; localStorage.setItem('hh_view', viewMode); destroyBoard(); boardLoading = ensureBoard().finally(() => { boardLoading = null; }); };
$('viewBtn2').onclick = () => { openSheet(null); $('viewBtn').click(); };
// On phones the board fills the screen; tell it which edges are covered by the player strip and the cards.
function layout() {
  if (!S || $('game').classList.contains('hidden')) return;
  const ban = $('banner'), phone = isPhone();
  if (!phone) { ban.style.cssText = ''; if (boardView) boardView.setInsets(null); return; }
  const st = $('stage').getBoundingClientRect(), strip = $('strip').getBoundingClientRect(), act = document.querySelector('.sp.active');
  const side = matchMedia('(max-height: 500px) and (orientation: landscape)').matches; // held sideways: players sit in a column on the left
  // the status flag hangs from whoever is playing
  ban.classList.toggle('hidden', !act);
  if (act) {
    const a = act.getBoundingClientRect();
    ban.style.minWidth = side ? '' : `${a.width}px`;
    const w = ban.offsetWidth;
    ban.style.left = `${side ? a.right + 2 : Math.max(8, Math.min(st.width - w - 8, a.left + a.width / 2 - w / 2))}px`;
    ban.style.top = `${side ? a.top + 4 : a.bottom - 1}px`;
  }
  if (!boardView) return;
  const low = (side ? document.querySelector('.hand') || $('logBtn') : $('logBtn')).getBoundingClientRect(), top = $('toprow').getBoundingClientRect();
  boardView.setInsets(side ? { top: top.bottom + 2, bottom: st.bottom - low.top + 2, left: strip.right, right: 100 }
    : { top: strip.bottom + 32, bottom: st.bottom - low.top + 4, left: 0, right: 0 });
}
const markMoved = () => setTimeout(() => $('stage').classList.toggle('moved', !!(boardView && boardView.moved())), 60);
$('boardHost').addEventListener('pointerup', markMoved); $('boardHost').addEventListener('pointercancel', markMoved);
window.addEventListener('resize', () => { if (S && S.phase !== 'lobby') render(); });
$('zoomIn').onclick = () => boardView && boardView.zoom(1.3);
$('zoomOut').onclick = () => boardView && boardView.zoom(1 / 1.3);
$('zoomFit').onclick = () => { if (boardView) boardView.reset(); markMoved(); };

function onPick({ kind, id, touch }) {
  if (!S) return;
  // Fingers are less precise than a mouse: the first tap selects a spot, the second (or the Build button) confirms it.
  if (touch && kind !== 'h' && !(pending && pending.kind === kind && pending.id === id)) { pending = { kind, id }; render(); return; }
  pending = null;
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
  if (boardView) boardView.update(S, mode, pending); else if (!boardLoading) boardLoading = ensureBoard().finally(() => { boardLoading = null; });
  renderBanner();
  renderPlayers();
  renderDock();
  renderOffer();
  renderFeeds();
  renderModal();
  layout();
}

function renderLobby() {
  $('lobbyCode').textContent = S.code;
  $('shareLink').value = `${location.origin}${location.pathname}?room=${S.code}`;
  $('lobbyCount').textContent = `(${S.players.length}/6)`;
  setHtml($('lobbyPlayers'), S.players.map((p) =>
    `<li><span class="avatar" style="background:${p.color}">${esc(p.name[0] || '?')}</span><b>${esc(p.name)}</b>${p.id === S.hostId ? ' <span class="badge">host</span>' : ''}${p.isBot ? ' <span class="badge bot">🤖 bot</span>' : ''}${p.id === S.you ? ' <span class="muted">(you)</span>' : ''}${p.isBot && S.hostId === S.you ? `<button class="small ghost rmbot" data-rmbot="${p.id}" title="Remove this bot">✕</button>` : ''}</li>`).join(''));
  $('lobbyPlayers').querySelectorAll('[data-rmbot]').forEach((b) => (b.onclick = () => act('removeBot', { id: b.dataset.rmbot })));
  $('addBotBtn').classList.toggle('hidden', S.hostId !== S.you || S.players.length >= 6);
  const mine = me();
  const taken = new Set(S.players.filter((p) => p.id !== S.you).map((p) => p.color));
  setHtml($('colorPick'), '<span class="muted small">Your colour</span>' + S.colors.map((c) =>
    `<button style="background:${c}" class="${mine && mine.color === c ? 'mine' : ''}" ${taken.has(c) ? 'disabled' : ''} data-color="${c}" title="Pick colour"></button>`).join(''));
  $('colorPick').querySelectorAll('button').forEach((b) => (b.onclick = () => act('color', { color: b.dataset.color })));
  const host = S.hostId === S.you, st = S.settings, dis = host ? '' : 'disabled';
  const opts = (cur, list) => list.map(([v, l]) => `<option value="${v}" ${v === cur ? 'selected' : ''}>${l}</option>`).join('');
  setHtml($('lobbySettings'), `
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
      <option value="off" ${st.specialBuild === 'off' ? 'selected' : ''}>Off</option></select>`);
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
  syncModeOnly();
  const L = S.legal || {}, list = mode === 'road' ? L.roads : mode === 'settlement' ? L.settlements : mode === 'city' ? L.cities : null;
  if (pending && !(list && list.includes(pending.id) && (pending.kind === 'e') === (mode === 'road'))) pending = null;
}
function syncModeOnly() {
  if (myBuild()) { if (!['road', 'settlement', 'city'].includes(mode)) mode = null; return; }
  if (!myTurn() || S.phase === 'ended' || S.subphase === 'specialBuild') { mode = null; return; }
  if (S.phase === 'setup') mode = S.subphase === 'settlement' ? 'settlement' : 'road';
  else if (S.subphase === 'moveRobber') mode = 'robber';
  else if (S.subphase === 'roadBuilding') mode = 'road';
  else if (S.subphase !== 'actions') mode = null;
  else if (mode === 'robber') mode = null;
}

// The few words that fit on the status flag of a phone.
function shortStatus() {
  const me = S.subphase === 'specialBuild' ? myBuild() : myTurn(), sub = S.subphase;
  if (S.phase === 'setup') return `${me ? 'Place' : 'Placing'} ${sub}`;
  const t = { roll: ['Roll the dice', 'Rolling'], discard: ['Discarding', 'Discarding'], moveRobber: ['Move the Raider', 'Moving Raider'], steal: ['Steal a card', 'Stealing'], specialBuild: ['Build now', 'May build'], roadBuilding: ['Free roads', 'Free roads'], actions: ['Your turn', 'Playing'] }[sub] || ['Your turn', 'Playing'];
  return t[me ? 0 : 1];
}
function renderBanner() {
  const cur = pById(S.currentId), mine = myTurn();
  let txt;
  if (S.phase === 'ended') txt = `🏆 ${esc(pById(S.winner).name)} wins!`;
  else if (S.phase === 'setup') txt = mine ? `Place a ${S.subphase === 'settlement' ? 'settlement on a glowing corner' : 'road next to it'} · round ${S.setupRound}` : `${esc(cur.name)} is placing a ${S.subphase} · round ${S.setupRound}`;
  else if (S.subphase === 'roll') txt = mine ? 'Your turn – roll the dice' : `${esc(cur.name)} is about to roll`;
  else if (S.subphase === 'discard') txt = `Raider! Waiting for ${Object.keys(S.pendingDiscards).map((id) => esc(pById(id).name)).join(', ')} to discard`;
  else if (S.subphase === 'moveRobber') txt = mine ? `${TAP} a tile to move the Raider` : `${esc(cur.name)} is moving the Raider`;
  else if (S.subphase === 'steal') txt = mine ? 'Choose who to steal from' : `${esc(cur.name)} is choosing who to rob`;
  else if (S.subphase === 'specialBuild') {
    const next = esc(pById(S.nextId).name);
    txt = myBuild() ? (mode ? `${TAP} a glowing spot to build a ${mode}` : `🔨 Special building – build or buy before ${next} rolls`) : `🔨 ${esc(pById(S.builderId).name)} may build before ${next} rolls`;
  } else if (S.subphase === 'roadBuilding') txt = mine ? `Place ${S.freeRoads} free road${S.freeRoads > 1 ? 's' : ''}` : `${esc(cur.name)} is building free roads`;
  else if (mine) txt = mode ? `${TAP} a glowing spot to build a ${mode}` : 'Build, trade, then end your turn';
  else txt = `${esc(cur.name)}'s turn`;
  const hint = waitingOnMe() && !(me() && me().auto) && (S.phase === 'setup' || S.subphase === 'specialBuild' || (mode && S.subphase !== 'discard')) ? txt : null;
  setHtml($('ticker'), hint || (S.log.length ? logHtml(S.log[S.log.length - 1].text) : ''));
  $('ticker').classList.toggle('hint', !!hint);
  const who = S.phase === 'ended' ? null : (S.subphase === 'specialBuild' ? pById(S.builderId) : cur);
  setHtml($('banner'), (who ? `<span class="dot" style="background:${who.color}"></span>` : '') + `<span class="long">${txt}</span><span class="short">${shortStatus()}</span><span class="clock hidden"></span>`);
  tickClock();
  $('banner').classList.toggle('mine', S.subphase === 'specialBuild' ? myBuild() : mine && S.phase !== 'ended');
  $('sideCode').textContent = S.code;
  $('sideGoal').textContent = `First to ${S.settings.vpToWin} points${S.sbEnabled ? ' · special building on' : ''}${S.settings.turnTimer ? ` · ${S.settings.turnTimer}s per move` : ''}`;
  $('leaveGameBtn').textContent = S.phase === 'ended' ? 'Back to menu' : 'Leave';
}

function renderPlayers() {
  let h = '', strip = '';
  for (const p of S.players) {
    const active = S.phase !== 'ended' && (S.subphase === 'specialBuild' ? p.id === S.builderId : p.id === S.currentId);
    const badges = (S.longestRoad.pid === p.id ? '<span class="badge" title="Longest Road +2">🛣️ Longest road</span>' : '') + (S.largestArmy.pid === p.id ? '<span class="badge" title="Largest Army +2">⚔️ Largest army</span>' : '');
    h += `<div class="pcard ${active ? 'active' : ''} ${p.connected ? '' : 'off'}" style="--pc:${p.color}">
      <span class="avatar" style="background:${p.color}">${esc(p.name[0] || '?')}</span>
      <div class="pinfo"><div class="pname">${esc(p.name)}${p.id === S.you ? ' <span class="muted">(you)</span>' : ''}${p.connected ? '' : ' <span class="offline">offline</span>'}${p.isBot ? ' <span class="badge bot">🤖 bot</span>' : ''}${p.auto && !p.isBot ? ' <span class="badge bot" title="A bot is playing this seat for now">🤖 bot playing</span>' : ''}</div>
        <div class="pstats"><span title="Resource cards">${ic('cards')} ${p.resCount}</span><span class="pd" title="Development cards">${ic('dev')} ${p.devCount}</span><span title="Knights played">${ic('sword')} ${p.knights}</span><span title="Longest road length">${ic('path')} ${p.roadLen}</span></div>
        ${badges ? `<div class="pbadges">${badges}</div>` : ''}</div>
      <div class="pvp" title="Victory points"><b>${p.vp}</b><small>${p.id === S.you || S.phase === 'ended' ? 'VP' : 'VP+'}</small></div></div>`;
    strip += `<div class="sp ${active ? 'active' : ''} ${p.connected ? '' : 'off'}" style="--pc:${p.color}">
      <div class="sph"><b>${p.vp}</b><span>${p.auto && !p.isBot ? ic('bot') : ''}${p.id === S.you ? 'You' : esc(p.name)}</span></div>
      <div class="spb"><span class="mc" title="Resource cards">${p.resCount}</span><span class="mc dev" title="Development cards">${p.devCount}</span><span class="st ${S.largestArmy.pid === p.id ? 'top' : ''}" title="Knights played">${ic('sword')}${p.knights}</span><span class="st ${S.longestRoad.pid === p.id ? 'top' : ''}" title="Longest road">${ic('path')}${p.roadLen}</span></div></div>`;
  }
  setHtml($('players'), h);
  $('strip').dataset.n = S.players.length;
  setHtml($('strip'), strip);
  const bank = S.bank ? RES.map((r) => `<span class="rchip n" style="--rc:${RI[r].color}" title="${RI[r].name}">${ic(r)}${S.bank[r]}</span>`).join('') + `<span class="rchip n" style="--rc:#7c3aed" title="Development cards">${ic('dev')}${S.devDeckCount}</span>` : '';
  setHtml($('sideInfo'), bank && `<div class="lbl">Bank</div><div class="bankline">${bank}</div>`);
  setHtml($('bankRow'), bank);
  setHtml($('goalChip'), `${ic('star')}${S.settings.vpToWin}`);
  if (S.costs) setHtml($('costs'), `<div class="lbl">Building costs</div>${[['road', 'Road', 'road'], ['house', 'Settlement · 1 point', 'settlement'], ['city', 'City · 2 points', 'city'], ['dev', 'Dev card', 'dev']].map(([i, l, k]) => `<div class="costline"><span class="ci ${i}" style="color:${me() ? me().color : '#888'}">${ic(i)}</span><span>${l}</span><span>${costHtml(S.costs[k])}</span></div>`).join('')}`);
}

const DIE = { 1: [5], 2: [1, 9], 3: [1, 5, 9], 4: [1, 3, 7, 9], 5: [1, 3, 5, 7, 9], 6: [1, 3, 4, 6, 7, 9] };
const dieFace = (n, red) => `<div class="die ${red ? 'red' : ''}" title="${n}">${[1, 2, 3, 4, 5, 6, 7, 8, 9].map((c) => `<i class="${DIE[n].includes(c) ? 'on' : ''}"></i>`).join('')}</div>`;

function renderDock() {
  const m = me(), my = S.me, mine = myTurn(), main = S.phase === 'main';
  if (!my) { setHtml($('dock'), ''); return; }
  const acts = mine && main && S.subphase === 'actions';
  const builds = acts || myBuild();
  const res = my.resources, C = S.costs;
  const can = (c) => RES.every((r) => (res[r] || 0) >= (c[r] || 0));
  let h = '<div class="hand">';
  for (const r of RES) h += `<div class="rcard ${res[r] ? `s${Math.min(res[r], 5)}` : 'zero'} ${gains[r] ? 'gain' : ''}" style="--rc:${RI[r].color}" title="${RI[r].name}"><span class="ric">${ic(r)}</span><span class="rcount">${res[r]}</span>${gains[r] ? `<span class="plus">+${gains[r]}</span>` : ''}</div>`;
  if (!RES.some((r) => res[r]) && !my.devCards.length) h += '<span class="nocards">Your cards will appear here</span>';
  const groups = {};
  for (const c of my.devCards) { const g = (groups[c.type] ||= { n: 0, playable: false }); g.n++; if (c.playable) g.playable = true; }
  const canPlay = mine && main && (S.subphase === 'roll' || S.subphase === 'actions') && !my.playedDevThisTurn;
  if (my.devCards.length) h += '<span class="sep"></span>';
  for (const [t, g] of Object.entries(groups)) {
    const ok = t !== 'vp' && canPlay && g.playable;
    h += `<button class="dcard ${ok ? 'ready' : ''}" data-dev="${t}" ${ok ? '' : `aria-disabled="true" data-why="${DEV[t].name}: ${DEV[t].desc}${t === 'vp' ? '' : ' Not playable right now.'}"`} title="${DEV[t].name}: ${DEV[t].desc}${t !== 'vp' && !ok ? ' (not playable now)' : ''}"><span class="ric">${ic(DEV_IC[t])}</span><span class="rcount">${g.n}</span></button>`;
  }
  h += '</div><div class="acts">';
  const what = pending && (pending.kind === 'e' ? 'road' : mode);
  if (pending) {
    h += `<div class="confirm"><b>Build ${what} here?</b><button class="big" data-a="unpick">Cancel</button><button class="primary big" data-a="confirmPick">✓ Build</button></div>`;
  } else if (main || isPhone()) {
    // On your turn a button you can't afford stays tappable and explains what is missing.
    const btn = (k, icon, label, short, cost, enabled, attr, left) => `<button class="act ${mode === k && builds ? 'on' : ''} ${builds && !enabled ? 'no' : ''}" ${attr} ${builds ? '' : 'disabled'} ${builds && !enabled ? `aria-disabled="true" data-why="${left === 0 ? `No ${label.toLowerCase()} pieces left` : label}" ${left === 0 ? '' : `data-cost="${cost}"`}` : ''} title="${label}: ${costIcons(C[cost])}"><span class="ai" style="color:${m.color}">${ic(icon)}</span><span class="al"><span class="long">${label}</span><span class="short">${short}</span></span><span class="ac">${costHtml(C[cost])}</span>${k ? `<span class="aleft" title="Pieces left">${left}</span>` : ''}</button>`;
    h += btn('road', 'road', 'Road', 'Road', 'road', builds && can(C.road) && m.roadsLeft, 'data-mode="road"', m.roadsLeft);
    h += btn('settlement', 'house', 'Settlement', 'House', 'settlement', builds && can(C.settlement) && m.settlementsLeft, 'data-mode="settlement"', m.settlementsLeft);
    h += btn('city', 'city', 'City', 'City', 'city', builds && can(C.city) && m.citiesLeft, 'data-mode="city"', m.citiesLeft);
    h += btn('', 'dev', 'Dev card', 'Card', 'dev', builds && can(C.dev) && S.devDeckCount, 'data-a="buyDev"', S.devDeckCount).replace('class="ai"', 'class="ai devi"');
    h += `<button class="act" data-a="openTrade" ${acts ? '' : 'disabled'} title="Trade with players or the bank"><span class="ai">${ic('trade')}</span><span class="al">Trade</span></button>`;
  }
  let t = '';
  const dice = S.dice ? `<div class="dice">${dieFace(S.dice[0], false)}${dieFace(S.dice[1], true)}</div>` : '';
  setHtml($('phoneDice'), dice);
  t += dice;
  if (pending) t = '';
  else if (m.auto) t += '<button class="primary" data-a="back">' + ic('bot') + '<span>Take over</span></button>';
  else if (mine && main && S.subphase === 'roll') t += '<button class="primary big" data-a="roll">' + ic('dice') + '<span>Roll</span></button>';
  else if (mine && S.subphase === 'roadBuilding') t += '<button class="big" data-a="endRoadBuilding">Skip<span class="long"> roads</span></button>';
  else if (acts) t += '<button class="primary big" data-a="endTurn">' + ic('end') + '<span>End turn</span></button>';
  else if (myBuild()) t += '<button class="primary big" data-a="passBuild">' + ic('end') + '<span>Done<span class="long"> building</span></span></button>';
  if (t) h += `<div class="turnbox">${t}</div>`;
  h += '</div>';
  h = h.replace('<div class="acts"></div>', '');
  setHtml($('dock'), h);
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
  setHtml(box, h);
  box.classList.toggle('mine', o.from === S.you);
  box.classList.remove('hidden');
}

// Log lines with coloured names and card icons.
function logHtml(text) {
  const rx = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), byName = new Map(S.players.map((p) => [p.name, p])), byRes = new Map(RES.map((r) => [RI[r].name, r]));
  const names = [...byName.keys()].sort((a, b) => b.length - a.length).map(rx).join('|');
  const re = new RegExp(`(\\d+) (${[...byRes.keys()].join('|')})(?![\\w])|(?<![\\w])(${names})(?![\\w])`, 'g');
  let out = '', at = 0;
  for (const m of text.matchAll(re)) {
    out += esc(text.slice(at, m.index)); at = m.index + m[0].length;
    if (m[2]) { const k = byRes.get(m[2]); out += `<span class="rchip n" style="--rc:${RI[k].color}" title="${m[2]}">${m[1]}${ic(k)}</span>`; } else out += `<b class="ln" style="--pc:${byName.get(m[3]).color}">${esc(m[3])}</b>`;
  }
  return out + esc(text.slice(at));
}
function renderFeeds() {
  if (!S) return;
  document.querySelectorAll('.tab').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
  $('logList').classList.toggle('hidden', tab !== 'log');
  $('chatList').classList.toggle('hidden', tab !== 'chat');
  const atBottom = (el) => el.scrollHeight - el.scrollTop - el.clientHeight < 30;
  const ll = $('logList'), lb = atBottom(ll);
  setHtml(ll, S.log.map((l) => `<div>${logHtml(l.text)}</div>`).join(''));
  if (lb) ll.scrollTop = ll.scrollHeight;
  const cl = $('chatList'), cb = atBottom(cl);
  setHtml(cl, S.chat.map((c) => `<div><b style="color:${c.color === '#f2f2f2' ? '#888' : c.color}">${esc(c.name)}:</b> ${esc(c.text)}</div>`).join('') || '<div class="muted">No messages yet.</div>');
  if (cb) cl.scrollTop = cl.scrollHeight;
  const last = S.chat.length ? S.chat[S.chat.length - 1].t : 0;
  if (tab === 'chat' && (!isPhone() || sheet === 'chat')) seenChat = last;
  $('chatBadge').textContent = $('chatDot').textContent = S.chat.filter((c) => c.t > seenChat && c.pid !== S.you).length || '';
}

// ---------------------------------------------------------------- dock & popup clicks
function onUiClick(e) {
  const t = e.target.closest('button');
  if (!t || t.disabled || !S) return;
  const a = t.dataset.a;
  if (t.dataset.cost) return toast('', `${t.dataset.why} costs ${costHtml(S.costs[t.dataset.cost])}`);
  if (t.dataset.why) return toast(t.dataset.why);
  if (a === 'confirmPick') return pending && onPick(pending);
  if (a === 'unpick') { pending = null; return render(); }
  if (t.dataset.mode) {
    const L = S.legal || {}, spots = { road: L.roads, settlement: L.settlements, city: L.cities }[t.dataset.mode];
    if (mode !== t.dataset.mode && spots && !spots.length) return toast(t.dataset.mode === 'city' ? 'You need a settlement to upgrade' : `No free spot for a ${t.dataset.mode} yet`);
  }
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
  if (a === 'openTrade') { $('toast').classList.remove('show'); ui.modal = { kind: 'trade' }; renderModal(); return; }
  if (a) act(a);
}
$('dock').addEventListener('click', onUiClick);
$('offerPop').addEventListener('click', onUiClick);

// ---------------------------------------------------------------- modals
// A resource card you tap to add one, with a minus button to take one back.
const stepCard = (r, n, max, attr) => `<div class="step"><button class="tile" style="--rc:${RI[r].color}" ${attr(1)} ${n >= max ? 'disabled' : ''} aria-label="Add ${RI[r].name}"><span class="ric">${ic(r)}</span>${n ? `<span class="rcount">${n}</span>` : ''}</button><button class="minus" ${attr(-1)} ${n ? '' : 'disabled'} aria-label="Remove ${RI[r].name}">−</button></div>`;
const haveRow = (have) => `<div class="cardrow have">${RES.map((r) => `<span>have ${have[r]}</span>`).join('')}</div>`;
// If the chosen cards match your bank or harbour rates, returns the list of bank trades to make.
function bankPlan() {
  const R = S.me.ratios, take = RES.flatMap((r) => Array(ui.get[r] || 0).fill(r)), pay = [];
  for (const r of RES) { const n = ui.give[r] || 0; if (n % R[r] || (n && ui.get[r])) return null; pay.push(...Array(n / R[r]).fill(r)); }
  if (!pay.length || pay.length !== take.length || RES.some((r) => (ui.get[r] || 0) > S.bank[r])) return null;
  return pay.map((give, i) => ({ give, get: take[i] }));
}
function tradeModal() {
  const my = S.me, some = (o) => RES.some((r) => o[r]);
  let h = '';
  for (const side of ['get', 'give']) {
    h += `<div class="tside ${side}"><div class="lbl">${side === 'give' ? 'You give' : 'You get'}</div><div class="cardrow">${RES.map((r) => stepCard(r, ui[side][r] || 0, side === 'give' ? my.resources[r] : 19, (d) => `data-step="${side}:${r}:${d}"`)).join('')}</div>`;
    if (side === 'give') h += `<div class="cardrow have">${RES.map((r) => `<span>have ${my.resources[r]}<br><b>${my.ratios[r]}:1</b></span>`).join('')}</div>`;
    h += '</div>';
  }
  return `<div class="mhead"><h3>Trade</h3><span class="clock hidden" title="Time left"></span><button class="ghost" data-m="cancelTrade" aria-label="Close">✕</button></div>${h}
    <div class="row"><button class="big" data-m="clearTrade" ${some(ui.give) || some(ui.get) ? '' : 'disabled'}>Clear</button><button class="big grow bankbtn" data-m="bankTrade" ${bankPlan() ? '' : 'disabled'}>With bank</button><button class="primary big grow" data-m="offer" ${S.tradeOffer || !some(ui.give) || !some(ui.get) ? 'disabled' : ''}>Ask players</button></div>
    <p class="muted small tnote">${S.tradeOffer ? 'You already have an offer out.' : 'Bank: give the number of cards shown under each card to get 1 of your choice.'}</p>`;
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
    h = `<h3>The Raider strikes! Discard ${need} card${need > 1 ? 's' : ''}</h3><div class="cardrow">${RES.map((r) => stepCard(r, ui.discard[r] || 0, sel >= need ? 0 : S.me.resources[r], (d) => `data-dstep="${r}:${d}"`)).join('')}</div>${haveRow(S.me.resources)}
      <button class="primary big" data-m="discard" ${sel === need ? '' : 'disabled'}>Discard (${sel}/${need})</button>`;
  } else if (S.subphase === 'steal' && myTurn() && !botActs) {
    h = `<h3>Steal a card from…</h3><div class="pickrow">${S.stealFrom.map((id) => { const p = pById(id); return `<button data-steal="${id}"><span class="avatar xs" style="background:${p.color}">${esc(p.name[0])}</span> ${esc(p.name)} (${p.resCount})</button>`; }).join('')}</div>`;
  } else if (ui.modal && ui.modal.kind === 'yop') {
    const picks = ui.modal.picks;
    h = `<h3>🎁 Year of Plenty – pick 2 resources</h3><div class="pickrow">${RES.map((r) => `<button data-yop="${r}" ${S.bank[r] ? '' : 'disabled'}><span class="rchip big" style="--rc:${RI[r].color}">${ic(r)}</span><br>${RI[r].name}</button>`).join('')}</div>
      <div>Chosen: ${picks.map((r) => costHtml({ [r]: 1 })).join(' ') || '—'}</div>
      <div class="row"><button data-m="cancel">Cancel</button><button class="primary grow" data-m="yop" ${picks.length === 2 ? '' : 'disabled'}>Take them</button></div>`;
  } else if (ui.modal && ui.modal.kind === 'mono') {
    h = `<h3>💰 Monopoly – which resource?</h3><div class="pickrow">${RES.map((r) => `<button data-mono="${r}"><span class="rchip big" style="--rc:${RI[r].color}">${ic(r)}</span><br>${RI[r].name}</button>`).join('')}</div><button data-m="cancel">Cancel</button>`;
  } else if (ui.modal && ui.modal.kind === 'trade') h = tradeModal();
  const kind = S.phase !== 'ended' && h && ui.modal && ui.modal.kind === 'trade' && h.includes('tside') ? 'trade' : '';
  box.dataset.kind = kind;
  if (h && S.phase !== 'ended' && !kind) h = '<span class="clock modalclock hidden" title="Time left"></span>' + h;
  box.classList.toggle('hidden', !h);
  setHtml(body, h || '');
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
  else if (d.m === 'cancelTrade') { ui.modal = null; ui.give = {}; ui.get = {}; renderModal(); }
  else if (d.step) {
    const [side, r, n] = d.step.split(':');
    ui[side][r] = Math.max(0, Math.min(side === 'give' ? S.me.resources[r] : 19, (ui[side][r] || 0) + +n));
    renderModal();
  } else if (d.m === 'clearTrade') { ui.give = {}; ui.get = {}; renderModal(); }
  else if (d.m === 'offer') { act('offer', { give: ui.give, get: ui.get }); ui.give = {}; ui.get = {}; ui.modal = null; renderModal(); }
  else if (d.m === 'bankTrade') { for (const t of bankPlan() || []) act('bankTrade', t); ui.give = {}; ui.get = {}; ui.modal = null; renderModal(); }
});

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
