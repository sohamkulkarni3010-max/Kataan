// Flat 2D board (fallback when 3D is unavailable, or when the player picks 2D view).
/* global BoardArt */
export class SvgBoard {
  constructor(container, onPick, RI) {
    this.container = container; this.onPick = onPick; this.RI = RI;
    const svg = this.svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('class', 'board2d');
    container.appendChild(svg);
    this.view = { z: 1, cx: 0, cy: 0 };
    this.dragMoved = false;
    const ptrs = new Map();
    let pinch0 = null, start = null;
    svg.addEventListener('wheel', (e) => { if (!this.vb) return; e.preventDefault(); this.zoom(e.deltaY < 0 ? 1.15 : 1 / 1.15); }, { passive: false });
    svg.addEventListener('pointerdown', (e) => {
      ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
      this.touch = e.pointerType === 'touch';
      this.dragMoved = false; start = { x: e.clientX, y: e.clientY };
      if (ptrs.size === 2) { const [a, b] = [...ptrs.values()]; pinch0 = { d: Math.hypot(a.x - b.x, a.y - b.y), z: this.view.z }; }
    });
    this.onMove = (e) => {
      const prev = ptrs.get(e.pointerId);
      if (!prev || !this.vb) return;
      ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (ptrs.size === 2 && pinch0) {
        const [a, b] = [...ptrs.values()];
        this.view.z = (pinch0.z * Math.hypot(a.x - b.x, a.y - b.y)) / pinch0.d; this.dragMoved = true; this.apply(); return;
      }
      if (Math.hypot(e.clientX - start.x, e.clientY - start.y) > 6) this.dragMoved = true;
      if (this.dragMoved && this.view.z > 1) { const u = this.unitsPerPx(); this.view.cx -= (e.clientX - prev.x) * u; this.view.cy -= (e.clientY - prev.y) * u; this.apply(); }
    };
    this.onUp = (e) => { ptrs.delete(e.pointerId); if (ptrs.size < 2) pinch0 = null; };
    window.addEventListener('pointermove', this.onMove);
    window.addEventListener('pointerup', this.onUp);
    window.addEventListener('pointercancel', this.onUp);
    svg.addEventListener('click', (e) => {
      if (this.dragMoved) { this.dragMoved = false; return; }
      let t = e.target.closest('[data-v],[data-e],[data-h]');
      const touch = this.touch, spots = touch ? [...svg.querySelectorAll('.spot,.espot')] : [];
      if (spots.length) { // a finger picks the nearest spot
        const near = spots.map((s) => { const r = s.getBoundingClientRect(); return { s, d: Math.hypot(r.left + r.width / 2 - e.clientX, r.top + r.height / 2 - e.clientY) }; }).sort((a, b) => a.d - b.d)[0];
        t = near.d < 32 ? near.s : null;
      }
      if (!t) return;
      if (t.dataset.e !== undefined) this.onPick({ kind: 'e', id: +t.dataset.e, touch });
      else if (t.dataset.v !== undefined) this.onPick({ kind: 'v', id: +t.dataset.v, touch });
      else this.onPick({ kind: 'h', id: +t.dataset.h });
    });
  }
  apply() {
    const vb = this.vb, v = this.view;
    v.z = Math.min(4, Math.max(1, v.z));
    const w = vb.w / v.z, h = vb.h / v.z;
    v.cx = Math.min(vb.x + vb.w - w / 2, Math.max(vb.x + w / 2, v.cx));
    v.cy = Math.min(vb.y + vb.h - h / 2, Math.max(vb.y + h / 2, v.cy));
    this.svg.setAttribute('viewBox', `${v.cx - w / 2} ${v.cy - h / 2} ${w} ${h}`);
  }
  unitsPerPx() {
    const w = this.vb.w / this.view.z, h = this.vb.h / this.view.z;
    return 1 / Math.min(this.svg.clientWidth / w, this.svg.clientHeight / h);
  }
  setInsets(ins) {
    const k = JSON.stringify(ins);
    if (k === this.insKey) return;
    this.insKey = k;
    const i = ins || { top: 0, right: 0, bottom: 0, left: 0 }; // keep clear of the phone interface
    Object.assign(this.svg.style, { position: 'absolute', left: `${i.left}px`, top: `${i.top}px`, width: `calc(100% - ${i.left + i.right}px)`, height: `calc(100% - ${i.top + i.bottom}px)`, overflow: 'visible' });
  }
  zoom(k) { this.view.z *= k; this.apply(); }
  moved() { return this.view.z > 1.01; }
  reset() { if (!this.vb) return; this.view = { z: 1, cx: this.vb.x + this.vb.w / 2, cy: this.vb.y + this.vb.h / 2 }; this.apply(); }
  destroy() {
    window.removeEventListener('pointermove', this.onMove);
    window.removeEventListener('pointerup', this.onUp);
    window.removeEventListener('pointercancel', this.onUp);
    this.svg.remove();
  }
  update(S, mode, pending = null) {
    const chosen = (k, id) => (pending && pending.kind === k && pending.id === id ? ' chosen' : '');
    const b = S.board, V = b.vertices, L = S.legal || { settlements: [], roads: [], cities: [], hexes: [] };
    const key = S.code + ':' + b.hexes.map((h) => h.terrain + h.number).join(',');
    if (key !== this.key) {
      const st = BoardArt.staticLayer(b, this.RI);
      this.vb = st.vb; this.key = key;
      this.svg.innerHTML = `<g>${st.svg}</g><g class="dyn"></g>`;
      this.reset();
    }
    const color = (pid) => (S.players.find((p) => p.id === pid) || {}).color || '#999';
    let out = '';
    for (const hx of b.hexes) {
      const pick = mode === 'robber' && L.hexes.includes(hx.id);
      out += `<polygon class="hexpick ${pick ? 'pick' : ''}" data-h="${hx.id}" points="${hx.vertices.map((v) => `${V[v].x},${V[v].y}`).join(' ')}"/>`;
    }
    for (const [eid, pid] of Object.entries(S.roads)) { const [a, c] = b.edges[+eid].v.map((i) => V[i]); out += BoardArt.road(a, c, color(pid)); }
    for (const [vid, bd] of Object.entries(S.buildings)) out += BoardArt.building(V[+vid], bd.type, color(bd.owner));
    out += BoardArt.robber(b.hexes[S.robberHex]);
    if (mode === 'road') for (const eid of L.roads) {
      const [a, c] = b.edges[eid].v.map((i) => V[i]);
      out += `<line class="espot${chosen('e', eid)}" data-e="${eid}" x1="${a.x + (c.x - a.x) * 0.2}" y1="${a.y + (c.y - a.y) * 0.2}" x2="${a.x + (c.x - a.x) * 0.8}" y2="${a.y + (c.y - a.y) * 0.8}"/>`;
    }
    if (mode === 'settlement') for (const vid of L.settlements) out += `<circle class="spot${chosen('v', vid)}" data-v="${vid}" cx="${V[vid].x}" cy="${V[vid].y}" r=".21"/>`;
    if (mode === 'city') for (const vid of L.cities) out += `<circle class="spot${chosen('v', vid)}" data-v="${vid}" cx="${V[vid].x}" cy="${V[vid].y}" r=".42" fill-opacity=".5"/>`;
    this.svg.querySelector('.dyn').innerHTML = out;
  }
}
