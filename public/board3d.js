// Hexhaven 3D board: tiles, scenery, harbours and pieces built with three.js (all original models made from simple shapes).
/* global BoardArt */
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

const TOP = 0.3;        // height of tile tops
const MARGIN = 64;       // flat map: pixels drawn beyond each screen edge, so there is something to slide in
const SAND_TOP = 0.12;  // height of the beach
const DEG = Math.PI / 180;

function hexShape(R) {
  const s = new THREE.Shape();
  for (let k = 0; k < 6; k++) {
    const a = (60 * k - 30) * DEG, x = R * Math.cos(a), y = -R * Math.sin(a);
    if (k === 0) s.moveTo(x, y); else s.lineTo(x, y);
  }
  s.closePath();
  return s;
}
function prism(R, depth) {
  const g = new THREE.ExtrudeGeometry(hexShape(R), { depth, bevelEnabled: false });
  g.rotateX(-Math.PI / 2);
  return g;
}
const inHex = (x, y, R) => Math.abs(x) <= (Math.sqrt(3) / 2) * R && Math.abs(x) / Math.sqrt(3) + Math.abs(y) <= R;
function scatter(r, n, R, minD, avoid) {
  const pts = [];
  for (let guard = 0; pts.length < n && guard < n * 60; guard++) {
    const x = (r() * 2 - 1) * R, y = (r() * 2 - 1) * R;
    if (!inHex(x, y, R) || Math.hypot(x, y) < avoid) continue;
    if (pts.some((p) => (p.x - x) ** 2 + (p.y - y) ** 2 < minD * minD)) continue;
    pts.push({ x, y });
  }
  return pts;
}
const pick = (r, a) => a[Math.floor(r() * a.length)];
let lite = false; // phones: simpler surfaces that are much cheaper to draw
const mat = (color, { roughness = 0.85, metalness = 0, ...o } = {}) => (lite ? new THREE.MeshLambertMaterial({ color, ...o })
  : new THREE.MeshStandardMaterial({ color, roughness, metalness, ...o }));

// Collects many copies of one shape and draws them in a single batch.
class Batch {
  constructor(geo, material) { this.geo = geo; this.mat = material; this.items = []; }
  add(x, y, z, sx, sy, sz, ry = 0, color = null, rx = 0, rz = 0) { this.items.push({ x, y, z, sx, sy, sz, ry, rx, rz, color }); }
  build(group) {
    if (!this.items.length) return;
    const m = new THREE.InstancedMesh(this.geo, this.mat, this.items.length);
    const d = new THREE.Object3D(), c = new THREE.Color();
    this.items.forEach((it, i) => {
      d.position.set(it.x, it.y, it.z); d.rotation.set(it.rx, it.ry, it.rz); d.scale.set(it.sx, it.sy, it.sz); d.updateMatrix();
      m.setMatrixAt(i, d.matrix);
      m.setColorAt(i, c.set(it.color || '#ffffff'));
    });
    m.castShadow = true; m.receiveShadow = true;
    group.add(m);
  }
}

function canvasTex(w, h, draw) {
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
  draw(cv.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}
const BASE_COLORS = { forest: '#2c6a2e', pasture: '#93c955', fields: '#dfae3c', hills: '#9b9a50', mountains: '#7b8288', desert: '#e8cd8c' };

export class Board3D {
  // flat (phones and tablets): the board is drawn once as a picture; moving and zooming slides that picture,
  // and it is only drawn again, sharply, when the finger lifts. Otherwise the camera can turn freely.
  constructor(container, onPick, RI, { flat = false } = {}) {
    this.container = container; this.onPick = onPick; this.RI = RI; this.flat = lite = flat;
    const small = Math.min(window.innerWidth, window.innerHeight) < 700;
    const r = this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    r.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFShadowMap; r.shadowMap.autoUpdate = false;
    r.outputColorSpace = THREE.SRGBColorSpace; r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.05;
    // What you see and touch. The flat map shows a copy of each drawing on a plain canvas: some browsers leave out a strip
    // of a WebGL canvas when a panel covers part of it, and the copy also survives when Android resets the graphics.
    const el = this.el = flat ? document.createElement('canvas') : r.domElement;
    if (flat) this.ctx = el.getContext('2d', { alpha: false });
    el.className = 'board3d';
    container.appendChild(el);

    const scene = this.scene = new THREE.Scene();
    scene.background = new THREE.Color('#15567f');
    scene.fog = new THREE.Fog('#15567f', 22, 55);
    this.camera = new THREE.PerspectiveCamera(38, 1, 0.1, 200);
    if (!flat) this.addControls(el);

    scene.add(new THREE.HemisphereLight('#e3f1ff', '#7a6236', 1.15));
    const sun = this.sun = new THREE.DirectionalLight('#fff1d8', 2.4);
    sun.position.set(-6, 14, 7);
    sun.castShadow = true;
    sun.shadow.mapSize.set(small ? 1024 : 2048, small ? 1024 : 2048);
    sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.02;
    scene.add(sun); scene.add(sun.target);

    this.staticG = new THREE.Group(); this.dynG = new THREE.Group(); this.pickG = new THREE.Group();
    scene.add(this.staticG, this.dynG, this.pickG);
    this.colorMats = new Map();
    this.shared = this.makeShared();
    this.raycaster = new THREE.Raycaster();
    this.userMoved = false;
    if (flat) this.addMapGestures(el);

    // click vs drag
    let down = null;
    el.addEventListener('pointerdown', (e) => { down = e.isPrimary ? { x: e.clientX, y: e.clientY } : null; });
    el.addEventListener('pointerup', (e) => {
      if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 7) return;
      const hit = this.hitTest(e);
      if (hit) this.onPick({ ...hit, touch: e.pointerType === 'touch' });
    });
    el.addEventListener('pointermove', (e) => {
      if (e.buttons) return;
      el.style.cursor = this.pickG.children.length && this.hitTest(e) ? 'pointer' : 'grab';
    });

    r.domElement.addEventListener('webglcontextrestored', () => this.redraw());
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(container);
    this.resize();
    if (!flat) r.setAnimationLoop(() => this.frame());
  }

  addControls(el) {
    const controls = this.controls = new OrbitControls(this.camera, el);
    controls.enableDamping = true; controls.dampingFactor = 0.12;
    controls.maxPolarAngle = 72 * DEG; controls.minPolarAngle = 0;
    controls.minDistance = 3; controls.maxDistance = 60;
    controls.screenSpacePanning = false;
    controls.touches = { ONE: THREE.TOUCH.PAN, TWO: THREE.TOUCH.DOLLY_PAN }; // fingers move and zoom the map, never tilt it
    controls.addEventListener('start', () => { this.touching = true; });
    controls.addEventListener('end', () => { this.touching = false; });
    controls.addEventListener('change', () => { if (this.touching) this.userMoved = true; this.keepInView(); this.dirty = true; });
  }

  // Asking for a redraw: the turning camera has a running loop, the flat map only draws when asked.
  get dirty() { return this.isDirty; }
  set dirty(v) {
    this.isDirty = v;
    if (v && this.flat && !this.raf) this.raf = requestAnimationFrame(() => { this.raf = 0; this.drawMap(); });
  }

  // ------------------------------------------------ flat map (phones and tablets)
  // The camera stays put. this.map = { z, x, y }: zoom, and which part of the zoomed picture is in the top left corner.
  // The canvas holds the picture for this.drawn plus a margin m, and CSS moves and scales it from there to this.map.
  addMapGestures(el) {
    el.style.touchAction = 'none';
    el.style.transformOrigin = '0 0'; el.style.willChange = 'transform';
    Object.assign(el.style, { position: 'absolute', left: 0, top: 0 });
    this.container.style.background = '#3a95c9'; // the sea, for the moment an edge isn't drawn yet
    const ptrs = new Map();
    const local = () => { const r = this.container.getBoundingClientRect(), p = [...ptrs.values()]; const n = p.length;
      return { x: p.reduce((a, q) => a + q.x, 0) / n - r.left, y: p.reduce((a, q) => a + q.y, 0) / n - r.top, d: n > 1 ? Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y) : 0 }; };
    let last = null, moved = 0;
    el.addEventListener('pointerdown', (e) => {
      ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY }); try { el.setPointerCapture(e.pointerId); } catch { /* finger already gone */ }
      if (ptrs.size === 1) moved = 0;
      last = local();
    });
    el.addEventListener('pointermove', (e) => {
      if (!ptrs.has(e.pointerId) || !this.map) return;
      ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
      const now = local(), k = now.d && last.d ? now.d / last.d : 1;
      moved += Math.hypot(now.x - last.x, now.y - last.y) + Math.abs(now.d - last.d);
      if (moved < 7) { last = now; return; } // a tap, not a drag
      this.touching = this.userMoved = true;
      this.moveMap(now.x - last.x, now.y - last.y, k, now.x, now.y);
      last = now;
    });
    const up = (e) => {
      if (!ptrs.delete(e.pointerId)) return;
      if (ptrs.size) { last = local(); return; }
      if (this.touching) { this.touching = false; this.dirty = true; }
    };
    el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
    el.addEventListener('wheel', (e) => {
      if (!this.map) return;
      e.preventDefault();
      const r = this.container.getBoundingClientRect();
      this.userMoved = true; this.moveMap(0, 0, Math.exp(-e.deltaY * 0.0015), e.clientX - r.left, e.clientY - r.top);
      clearTimeout(this.wheelT); this.wheelT = setTimeout(() => { this.dirty = true; }, 120);
    }, { passive: false });
  }
  // Shifts by dx, dy and zooms by k around the point fx, fy (all in screen pixels).
  moveMap(dx, dy, k, fx, fy) {
    const m = this.map, z = THREE.MathUtils.clamp(m.z * k, 0.8, 4.5); k = z / m.z;
    m.x = (m.x + fx - dx) * k - fx; m.y = (m.y + fy - dy) * k - fy; m.z = z;
    // dragging can't lose the island off the screen
    const { W, H } = this, cx = W / 2 * z, cy = H / 2 * z, rx = this.islandW / 2 * z, ry = this.islandH / 2 * z;
    m.x = THREE.MathUtils.clamp(m.x, cx - rx - W / 2, cx + rx - W / 2);
    m.y = THREE.MathUtils.clamp(m.y, cy - ry - H / 2, cy + ry - H / 2);
    if (!this.slideRaf) this.slideRaf = requestAnimationFrame(() => { this.slideRaf = 0; this.slideMap(); });
  }
  slideMap() {
    const m = this.map, d = this.drawn;
    if (!d || !m) return;
    const k = m.z / d.z, left = (d.x - d.m) * k - m.x, top = (d.y - d.m) * k - m.y, size = 2 * d.m;
    this.el.style.transform = `translate(${left}px, ${top}px) scale(${k})`;
    // moved past the drawn margin: draw the next part, but not too often
    const gap = Math.max(left, top, this.W - left - (this.W + size) * k, this.H - top - (this.H + size) * k);
    if (this.touching && gap > 24 && m.z > 1.02 && performance.now() - this.lastDraw > Math.max(250, (this.drawMs || 0) * 8)) this.dirty = true;
  }
  drawMap() {
    this.isDirty = false;
    if (!this.map || !this.board) return;
    const { W, H } = this, { z, x, y } = this.map;
    const m = MARGIN;
    this.camera.setViewOffset(W * z, H * z, x - m, y - m, W + 2 * m, H + 2 * m);
    this.renderer.render(this.scene, this.camera);
    const gl = this.renderer.domElement, el = this.el;
    if (this.renderer.getContext().isContextLost()) return; // keep the last picture; it is drawn again once the graphics are back
    if (el.width !== gl.width || el.height !== gl.height) { el.width = gl.width; el.height = gl.height; }
    this.ctx.drawImage(gl, 0, 0);
    this.drawn = { z, x, y, m };
    this.lastDraw = performance.now();
    this.slideMap();
    this.tuneQuality();
  }
  setCanvas(w, h) {
    this.renderer.setSize(w, h, false);
    const s = this.el.style; s.width = `${w}px`; s.height = `${h}px`;
  }
  // Weak graphics chips get a slightly less sharp picture: time a few complete drawings and step down if they are slow.
  tuneQuality() {
    if (this.tuned >= 3 || !this.artReady || this.touching) return;
    const gl = this.renderer.getContext(), px = new Uint8Array(4), t = performance.now();
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); // finish what is still queued
    const t0 = performance.now();
    this.renderer.render(this.scene, this.camera); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    const ms = performance.now() - t0, ratio = this.renderer.getPixelRatio();
    this.tuned = (this.tuned || 0) + 1; this.drawMs = Math.round(ms); this.waitMs = Math.round(t0 - t);
    if (ms > 45 && ratio > 1.25) { this.renderer.setPixelRatio(ms > 110 ? 1.25 : Math.max(1.25, ratio - 0.5)); this.dirty = true; } else this.tuned = 3;
  }

  makeShared() {
    const pickMat = new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.8, depthWrite: false });
    const roofShape = new THREE.Shape(); roofShape.moveTo(-0.13, 0); roofShape.lineTo(0.13, 0); roofShape.lineTo(0, 0.11); roofShape.closePath();
    const roof = new THREE.ExtrudeGeometry(roofShape, { depth: 0.18, bevelEnabled: false }); roof.translate(0, 0, -0.09);
    const cityRoofShape = new THREE.Shape(); cityRoofShape.moveTo(-0.09, 0); cityRoofShape.lineTo(0.09, 0); cityRoofShape.lineTo(0, 0.1); cityRoofShape.closePath();
    const cityRoof = new THREE.ExtrudeGeometry(cityRoofShape, { depth: 0.16, bevelEnabled: false }); cityRoof.translate(0, 0, -0.08);
    const pawn = new THREE.LatheGeometry([
      new THREE.Vector2(0, 0), new THREE.Vector2(0.15, 0), new THREE.Vector2(0.15, 0.04), new THREE.Vector2(0.1, 0.07),
      new THREE.Vector2(0.07, 0.2), new THREE.Vector2(0.11, 0.27), new THREE.Vector2(0.06, 0.3), new THREE.Vector2(0, 0.31)], 24);
    return {
      pickMat,
      glowMat: new THREE.MeshBasicMaterial({ color: '#ffe066', depthTest: false, transparent: true, opacity: 0.95, toneMapped: false }),
      chosenMat: new THREE.MeshBasicMaterial({ color: '#ffd21f', depthTest: false, toneMapped: false }),
      box: new THREE.BoxGeometry(1, 1, 1),
      roof, cityRoof, pawn,
      head: new THREE.SphereGeometry(0.085, 20, 14),
      spot: new THREE.SphereGeometry(0.12, 20, 14),
      ring: new THREE.TorusGeometry(0.36, 0.045, 10, 32).rotateX(Math.PI / 2),
      hexPick: new THREE.CircleGeometry(0.9, 6).rotateX(-Math.PI / 2).rotateY(Math.PI / 6),
      hexRing: new THREE.RingGeometry(0.8, 0.93, 6).rotateX(-Math.PI / 2).rotateY(Math.PI / 6),
      hexFill: new THREE.MeshBasicMaterial({ color: '#fff7d6', transparent: true, opacity: 0.22, depthWrite: false }),
      ringMat: new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.9, depthWrite: false, depthTest: false }),
      dark: mat('#1d1d1f', { roughness: 0.45, metalness: 0.2 }),
    };
  }
  colorMat(c, k = 1) {
    const key = c + k;
    if (!this.colorMats.has(key)) this.colorMats.set(key, mat(new THREE.Color(c).multiplyScalar(k), { roughness: 0.55 }));
    return this.colorMats.get(key);
  }

  resize() {
    const w = this.container.clientWidth || 1, h = this.container.clientHeight || 1;
    if (this.flat) {
      if (w === this.W && h === this.H) return;
      this.W = w; this.H = h; this.setCanvas(w + 2 * MARGIN, h + 2 * MARGIN);
      this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
      if (this.board) this.fit(); // a new screen shape (for example, the phone was turned)
      return;
    }
    this.renderer.setSize(w, h, false);
    this.dirty = true;
    this.renderer.domElement.style.width = '100%'; this.renderer.domElement.style.height = '100%';
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
    if (this.board && !this.userMoved) this.fit();
  }
  // Space covered by the interface on phones: { top, right, bottom, left } in pixels, or null for the desktop layout.
  setInsets(ins) {
    const k = JSON.stringify(ins);
    if (k === this.insKey) return;
    this.insKey = k; this.insets = ins;
    if (this.board && !this.userMoved) this.fit();
  }
  // Phones: find the closest camera distance that shows the whole island and its ships inside the free space.
  fitInside(ins) {
    const W = this.container.clientWidth || 1, H = this.container.clientHeight || 1;
    const fw = Math.max(80, W - ins.left - ins.right), fh = Math.max(80, H - ins.top - ins.bottom);
    const cam = this.camera, c = this.center, v = new THREE.Vector3();
    let el = 76 * DEG;
    cam.clearViewOffset();
    const place = (d) => {
      cam.position.set(c.x, d * Math.sin(el), c.z + d * Math.cos(el)); cam.lookAt(c.x, 0.15, c.z); cam.updateMatrixWorld();
      let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
      for (const p of this.outline) {
        v.copy(p).project(cam);
        const x = (v.x + 1) / 2 * W, y = (1 - v.y) / 2 * H;
        x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
      }
      return { x0, x1, y0, y1 };
    };
    const closest = () => {
      let lo = 4, hi = 60;
      for (let i = 0; i < 20; i++) { const d = (lo + hi) / 2, b = place(d); if (b.x1 - b.x0 <= fw - 6 && b.y1 - b.y0 <= fh - 6) hi = d; else lo = d; }
      return hi;
    };
    // look from almost straight above; tilt more only when that makes the island clearly bigger
    let hi = closest(), best = el;
    for (const deg of [70, 64, 58]) { el = deg * DEG; const d = closest(); if (d < hi * 0.97) { hi = d; best = el; } }
    el = best;
    const b = place(hi);
    if (this.flat) {
      this.islandW = b.x1 - b.x0; this.islandH = b.y1 - b.y0; this.userMoved = false;
      this.map = { z: 1, x: (b.x0 + b.x1) / 2 - (ins.left + fw / 2), y: (b.y0 + b.y1) / 2 - (ins.top + fh / 2) };
      this.setFog(hi); this.dirty = true;
      return;
    }
    cam.setViewOffset(W, H, (b.x0 + b.x1) / 2 - (ins.left + fw / 2), (b.y0 + b.y1) / 2 - (ins.top + fh / 2), W, H);
    this.controls.target.set(c.x, 0.15, c.z);
    this.setFog(hi);
    this.controls.update(); this.dirty = true;
  }
  setFog(d) { this.scene.fog.near = Math.max(22, d * 1.4); this.scene.fog.far = Math.max(55, d * 3); }
  // Dragging can't lose the island off the screen.
  keepInView() {
    if (!this.center) return;
    const t = this.controls.target, dx = t.x - this.center.x, dz = t.z - this.center.z, len = Math.hypot(dx, dz), max = this.radius * 0.8;
    if (len <= max) return;
    const mx = dx * (max / len - 1), mz = dz * (max / len - 1);
    t.x += mx; t.z += mz; this.camera.position.x += mx; this.camera.position.z += mz;
  }
  fit() {
    if (this.insets || this.flat) return this.fitInside(this.insets || { top: 64, right: 8, bottom: 120, left: 8 });
    this.camera.clearViewOffset(); this.setFog(0);
    const c = this.center, R = this.radius;
    const t = Math.tan((this.camera.fov / 2) * DEG);
    const portrait = this.camera.aspect < 0.85;
    // On tall screens the width is the limit, so let the outer ships touch the edges.
    const d = Math.max(R / t, R / (t * this.camera.aspect)) * (portrait ? 0.86 : 0.98);
    const el = 58 * DEG;
    // Aim a little below the centre so the island sits clear of the card dock.
    const cz = c.z + R * (portrait ? 0.16 : 0.06);
    this.camera.position.set(c.x, d * Math.sin(el), cz + d * Math.cos(el));
    this.controls.target.set(c.x, 0.15, cz);
    this.controls.update();
  }
  zoom(k) {
    if (this.flat) { this.userMoved = true; this.moveMap(0, 0, k, this.W / 2, this.H / 2); this.dirty = true; return; }
    const off = this.camera.position.clone().sub(this.controls.target).multiplyScalar(1 / k);
    const len = THREE.MathUtils.clamp(off.length(), this.controls.minDistance, this.controls.maxDistance);
    this.camera.position.copy(this.controls.target).add(off.setLength(len));
    this.userMoved = true; this.controls.update();
  }
  moved() { return this.userMoved; }
  reset() { this.userMoved = false; this.fit(); }

  hitTest(e) {
    if (!this.pickG.children.length) return null;
    if (e.pointerType === 'touch') { // a finger picks the nearest spot, it doesn't have to hit it exactly
      const near = this.pickPoints().filter((p) => p.kind !== 'h').map((p) => ({ p, d: Math.hypot(p.x - e.clientX, p.y - e.clientY) })).sort((a, c) => a.d - c.d)[0];
      if (near) return near.d < 32 ? { kind: near.p.kind, id: near.p.id } : null;
    }
    const rect = this.el.getBoundingClientRect();
    const p = new THREE.Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
    this.raycaster.setFromCamera(p, this.camera);
    const hits = this.raycaster.intersectObjects(this.pickG.children, false);
    return hits.length ? hits[0].object.userData : null;
  }

  // Screen positions of the current clickable spots (used by automated tests).
  pickPoints() {
    const rect = this.el.getBoundingClientRect(), v = new THREE.Vector3();
    return this.pickG.children.map((m) => {
      m.getWorldPosition(v).project(this.camera);
      return { ...m.userData, x: rect.left + (v.x + 1) / 2 * rect.width, y: rect.top + (1 - v.y) / 2 * rect.height };
    });
  }

  // Redraws only when something changed, so an idle board costs (almost) nothing.
  redraw() { this.dirty = true; this.renderer.shadowMap.needsUpdate = true; }

  frame() {
    this.controls.update();
    const now = performance.now(), t = now / 1000;
    const pulse = this.pickG.children.length && now - (this.lastDraw || 0) > 50;
    if (!this.dirty && !pulse) return;
    this.dirty = false; this.lastDraw = now;
    this.shared.pickMat.opacity = 0.55 + 0.35 * Math.sin(t * 4);
    this.shared.ringMat.opacity = 0.6 + 0.4 * Math.sin(t * 4);
    this.renderer.render(this.scene, this.camera);
  }

  destroy() {
    clearTimeout(this.flashT); clearTimeout(this.wheelT); cancelAnimationFrame(this.raf); cancelAnimationFrame(this.slideRaf);
    this.map = this.board = null; this.container.style.background = '';
    this.renderer.setAnimationLoop(null);
    this.ro.disconnect();
    this.controls?.dispose();
    this.renderer.dispose(); this.renderer.forceContextLoss();
    this.el.remove();
  }

  // ------------------------------------------------ static island
  buildStatic(board) {
    const g = this.staticG;
    g.clear();
    this.artReady = false; this.art = []; // pictures still being painted
    const V = board.vertices;
    const xs = V.map((v) => v.x), zs = V.map((v) => v.y);
    this.center = new THREE.Vector3((Math.min(...xs) + Math.max(...xs)) / 2, 0, (Math.min(...zs) + Math.max(...zs)) / 2);
    this.radius = Math.max(...V.map((v) => Math.hypot(v.x - this.center.x, v.y - this.center.z))) + 1.1;
    const R = this.radius + 1;
    this.outline = V.map((v) => new THREE.Vector3(v.x, TOP, v.y));
    Object.assign(this.sun.shadow.camera, { left: -R, right: R, top: R, bottom: -R, near: 1, far: 50 });
    this.sun.position.set(this.center.x - 6, 14, this.center.z + 7);
    this.sun.target.position.copy(this.center);
    this.sun.shadow.camera.updateProjectionMatrix();

    // sea
    const waves = canvasTex(256, 256, (c, w, h) => {
      c.fillStyle = '#2b84c2'; c.fillRect(0, 0, w, h);
      c.strokeStyle = 'rgba(210,240,255,.35)'; c.lineWidth = 3;
      for (let i = 0; i < (this.insets ? 9 : 26); i++) { // calmer water on small screens
        const x = Math.random() * w, y = Math.random() * h;
        c.beginPath(); c.moveTo(x, y); c.quadraticCurveTo(x + 14, y - 8, x + 28, y); c.quadraticCurveTo(x + 42, y + 8, x + 56, y); c.stroke();
      }
    });
    waves.wrapS = waves.wrapT = THREE.RepeatWrapping; waves.repeat.set(52, 52);
    const sea = new THREE.Mesh(new THREE.PlaneGeometry(180, 180).rotateX(-Math.PI / 2), mat('#ffffff', { map: waves, roughness: 0.35 }));
    sea.position.set(this.center.x, 0, this.center.z); sea.receiveShadow = true; g.add(sea);

    const shallowGeo = new THREE.CircleGeometry(1.42, 6).rotateX(-Math.PI / 2).rotateY(Math.PI / 6);
    const shallowMat = mat('#62bde4', { roughness: 0.3 });
    const sandGeo = prism(1.2, SAND_TOP), sandMat = mat('#e6cb8e');
    const tileGeo = prism(0.965, TOP - SAND_TOP);
    const sideMat = mat('#8a6b3f');
    const RI = this.RI;

    const B = {
      trunk: new Batch(new THREE.CylinderGeometry(0.022, 0.032, 1, 6), mat('#ffffff')),
      cone: new Batch(new THREE.ConeGeometry(1, 1, 7), mat('#ffffff', { flatShading: true })),
      peak: new Batch(new THREE.ConeGeometry(1, 1, 6), mat('#ffffff', { flatShading: true, roughness: 0.95 })),
      snow: new Batch(new THREE.ConeGeometry(1, 1, 6), mat('#ffffff', { flatShading: true, roughness: 0.6 })),
      rock: new Batch(new THREE.DodecahedronGeometry(1, 0), mat('#ffffff', { flatShading: true })),
      brick: new Batch(new THREE.BoxGeometry(1, 1, 1), mat('#ffffff', { roughness: 0.9 })),
      blob: new Batch(new THREE.SphereGeometry(1, 14, 10), mat('#ffffff')),
      sheaf: new Batch(new THREE.ConeGeometry(1, 1, 7), mat('#ffffff', { flatShading: true })),
      bale: new Batch(new THREE.CylinderGeometry(1, 1, 1, 14), mat('#ffffff')),
      cactus: new Batch(new THREE.CylinderGeometry(1, 1, 1, 8), mat('#ffffff')),
    };

    for (const hx of board.hexes) {
      const shallow = new THREE.Mesh(shallowGeo, shallowMat); shallow.position.set(hx.x, 0.004, hx.y); shallow.receiveShadow = true; g.add(shallow);
      const sand = new THREE.Mesh(sandGeo, sandMat); sand.position.set(hx.x, 0, hx.y); sand.receiveShadow = true; g.add(sand);
      // painted ground texture from the 2D art
      const seed = hx.id * 7919 + hx.terrain.length * 131 + Math.round(hx.x * 100) * 3 + Math.round(hx.y * 100);
      const tex = canvasTex(512, 512, (c, w, h) => { c.fillStyle = BASE_COLORS[hx.terrain]; c.fillRect(0, 0, w, h); });
      const img = new Image();
      this.whenPainted(img, () => { tex.image.getContext('2d').drawImage(img, 0, 0, 512, 512); tex.needsUpdate = true; });
      img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(
        `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-1 -1 2 2" width="512" height="512">${BoardArt.defs()}${BoardArt.paint[hx.terrain](BoardArt.rng(seed), true)}</svg>`);
      tex.repeat.set(0.5, 0.5); tex.offset.set(0.5, 0.5);
      const tile = new THREE.Mesh(tileGeo, [mat('#ffffff', { map: tex, roughness: 0.95 }), sideMat]);
      tile.position.set(hx.x, SAND_TOP, hx.y); tile.receiveShadow = true; tile.castShadow = true; g.add(tile);
      this.decorate(hx, BoardArt.rng(seed + 17), B);
      if (hx.number) this.addToken(hx, g);
    }
    for (const b of Object.values(B)) b.build(g);
    for (const p of board.ports) this.addShip(p, board, g, RI);
    const art = this.art;
    Promise.all(art).then(() => { if (art === this.art && this.board) { this.artReady = true; this.dirty = true; } });
  }
  // Runs draw once the picture has loaded. The flat map waits for all of them, so it isn't drawn again for every single one.
  whenPainted(img, draw) {
    this.art.push(new Promise((done) => { img.onload = () => { draw(); if (!this.flat) this.dirty = true; done(); }; img.onerror = done; }));
  }

  decorate(hx, r, B) {
    const X = (p) => hx.x + p.x, Z = (p) => hx.y + p.y;
    const greens = ['#2f7d32', '#3c8d3a', '#276b2b', '#4b9b43', '#1f5f27'];
    if (hx.terrain === 'forest') {
      for (const p of scatter(r, 13, 0.8, 0.17, 0.46)) {
        let s = 0.8 + r() * 0.45; if (p.y > 0.25) s *= 0.8;
        B.trunk.add(X(p), TOP + 0.05 * s, Z(p), s, 0.1 * s, s, 0, '#6b4423');
        const c = pick(r, greens);
        B.cone.add(X(p), TOP + 0.1 * s + 0.13 * s, Z(p), 0.14 * s, 0.26 * s, 0.14 * s, r() * 6, c);
        B.cone.add(X(p), TOP + 0.1 * s + 0.3 * s, Z(p), 0.1 * s, 0.2 * s, 0.1 * s, r() * 6, c);
      }
    } else if (hx.terrain === 'mountains') {
      const pts = scatter(r, 5, 0.75, 0.32, 0.5).sort((a, b) => a.y - b.y);
      pts.forEach((p, i) => {
        const front = p.y > 0.2, h = (front ? 0.32 : 0.5) + r() * 0.22, rad = (front ? 0.2 : 0.27) + r() * 0.07, ry = r() * 6;
        B.peak.add(X(p), TOP + h / 2, Z(p), rad, h, rad, ry, pick(r, ['#8d949b', '#7a8189', '#9ea4aa', '#6c737a']));
        const sh = h * 0.34;
        B.snow.add(X(p), TOP + h - sh / 2 + 0.004, Z(p), rad * 0.36, sh, rad * 0.36, ry, '#f4f7fa');
        if (i % 2 === 0) B.rock.add(X(p) + 0.12, TOP + 0.03, Z(p) + 0.14, 0.06, 0.05, 0.06, ry, '#5e656c');
      });
    } else if (hx.terrain === 'hills') {
      for (const p of scatter(r, 3, 0.72, 0.38, 0.5)) {
        const ry = r() * Math.PI, cos = Math.cos(ry), sin = Math.sin(ry);
        const reds = ['#b5482a', '#a63f22', '#c45a34', '#9a3a1e'];
        const place = (dx, layer) => B.brick.add(X(p) + dx * cos, TOP + 0.03 + layer * 0.055, Z(p) - dx * sin, 0.13, 0.05, 0.065, ry, pick(r, reds));
        [-0.14, 0, 0.14].forEach((dx) => place(dx, 0));
        [-0.07, 0.07].forEach((dx) => place(dx, 1));
        place(0, 2);
      }
      for (const p of scatter(r, 4, 0.82, 0.25, 0.48)) B.blob.add(X(p), TOP, Z(p), 0.16, 0.08, 0.13, r() * 6, pick(r, ['#b9643c', '#a8552f', '#c77248']));
      for (const p of scatter(r, 5, 0.85, 0.12, 0.45)) B.rock.add(X(p), TOP + 0.02, Z(p), 0.05, 0.04, 0.05, r() * 6, '#7c3a1c');
    } else if (hx.terrain === 'pasture') {
      for (const p of scatter(r, 5, 0.78, 0.22, 0.5)) {
        const ry = r() * Math.PI * 2;
        B.blob.add(X(p), TOP + 0.07, Z(p), 0.085, 0.06, 0.06, ry, '#fbfaf4');
        B.blob.add(X(p) + Math.cos(ry) * 0.085, TOP + 0.085, Z(p) - Math.sin(ry) * 0.085, 0.034, 0.032, 0.03, ry, '#2d2a26');
        for (const lx of [-0.04, 0.04]) B.cactus.add(X(p) + Math.cos(ry) * lx, TOP + 0.02, Z(p) - Math.sin(ry) * lx, 0.01, 0.04, 0.01, 0, '#2d2a26');
      }
      for (const p of scatter(r, 6, 0.85, 0.15, 0.45)) B.blob.add(X(p), TOP + 0.03, Z(p), 0.07, 0.06, 0.07, 0, pick(r, greens));
    } else if (hx.terrain === 'fields') {
      for (const p of scatter(r, 9, 0.8, 0.15, 0.47)) B.sheaf.add(X(p), TOP + 0.09, Z(p), 0.05, 0.18, 0.05, r() * 6, pick(r, ['#e9b93a', '#d9a22c', '#f2cf5a']));
      for (const p of scatter(r, 3, 0.75, 0.3, 0.5)) B.bale.add(X(p), TOP + 0.055, Z(p), 0.055, 0.12, 0.055, r() * 6, '#e3c35d', 0, Math.PI / 2);
    } else if (hx.terrain === 'desert') {
      for (const p of scatter(r, 3, 0.7, 0.4, 0.45)) B.blob.add(X(p), TOP, Z(p), 0.32, 0.08, 0.18, r() * 6, '#e9cf8d');
      for (const p of scatter(r, 3, 0.8, 0.3, 0.5)) {
        B.cactus.add(X(p), TOP + 0.09, Z(p), 0.03, 0.18, 0.03, 0, '#4e8c3a');
        B.cactus.add(X(p) + 0.045, TOP + 0.11, Z(p), 0.018, 0.07, 0.018, 0, '#4e8c3a');
      }
    }
  }

  addToken(hx, g) {
    const hot = hx.number === 6 || hx.number === 8, col = hot ? '#b3261e' : '#1d1d1d', pips = 6 - Math.abs(7 - hx.number);
    const tex = canvasTex(256, 256, (c, w) => {
      const grd = c.createRadialGradient(w * 0.42, w * 0.38, 10, w / 2, w / 2, w / 2);
      grd.addColorStop(0, '#fffdf6'); grd.addColorStop(0.8, '#f1e4c8'); grd.addColorStop(1, '#dccaa3');
      c.fillStyle = grd; c.beginPath(); c.arc(w / 2, w / 2, w / 2, 0, Math.PI * 2); c.fill();
      c.fillStyle = col; c.textAlign = 'center'; c.textBaseline = 'middle';
      c.font = `bold ${hot ? 128 : 112}px Georgia, 'Times New Roman', serif`; c.fillText(String(hx.number), w / 2, w * 0.44);
      for (let i = 0; i < pips; i++) { c.beginPath(); c.arc(w / 2 + (i - (pips - 1) / 2) * 22, w * 0.76, 8, 0, Math.PI * 2); c.fill(); }
    });
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.37, 0.37, 0.05, 40), mat('#e8dbbd', { depthTest: false }));
    body.renderOrder = 2; // numbers always stay readable in front of the scenery
    body.position.set(hx.x, TOP + 0.025, hx.y); body.castShadow = true; g.add(body);
    if (this.insets) body.scale.set(1.12, 1, 1.12);
    const face = new THREE.Mesh(new THREE.CircleGeometry(0.37, 40).rotateX(-Math.PI / 2), mat('#ffffff', { map: tex, roughness: 0.7, depthTest: false }));
    if (this.insets) face.scale.set(1.12, 1, 1.12);
    face.renderOrder = 3;
    face.position.set(hx.x, TOP + 0.051, hx.y); g.add(face);
  }

  addShip(p, board, g, RI) {
    const V = board.vertices, e = board.edges[p.edge];
    const out = this.insets ? 1.25 : 1.55; // ships sit closer on phones, leaving more room for the island
    const mx = (V[e.v[0]].x + V[e.v[1]].x) / 2, mz = (V[e.v[0]].y + V[e.v[1]].y) / 2;
    const sx = mx + (p.x - mx) * out, sz = mz + (p.y - mz) * out;
    // piers to the two harbour corners
    for (const vid of e.v) {
      const v = V[vid], dx = sx - v.x, dz = sz - v.y, len = Math.hypot(dx, dz) * 0.8;
      const plank = new THREE.Mesh(this.shared.box, mat('#8b5a2b'));
      plank.scale.set(len, 0.03, 0.07);
      plank.position.set(v.x + dx * 0.4, 0.09, v.y + dz * 0.4);
      plank.rotation.y = -Math.atan2(dz, dx); plank.castShadow = true; plank.receiveShadow = true; g.add(plank);
    }
    const ship = new THREE.Group();
    const hullShape = new THREE.Shape(); hullShape.moveTo(-0.26, 0); hullShape.lineTo(0.26, 0); hullShape.lineTo(0.36, 0.13); hullShape.lineTo(-0.36, 0.13); hullShape.closePath();
    const hull = new THREE.Mesh(new THREE.ExtrudeGeometry(hullShape, { depth: 0.18, bevelEnabled: false }).translate(0, -0.03, -0.09), mat('#7a4b24'));
    const deck = new THREE.Mesh(this.shared.box, mat('#a8743f')); deck.scale.set(0.7, 0.02, 0.17); deck.position.y = 0.1;
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.018, 1.12, 8), mat('#4a2f17')); mast.position.set(0, 0.66, -0.03);
    const any = p.type === 'any';
    const sailTex = canvasTex(256, 220, (c, w, h) => {
      c.fillStyle = '#f6ecd4'; c.fillRect(0, 0, w, h);
      if (!any) { c.fillStyle = RI[p.type].color; c.fillRect(0, 0, w, h * 0.58); }
      c.strokeStyle = '#a58c5c'; c.lineWidth = 8; c.strokeRect(4, 4, w - 8, h - 8);
      c.textAlign = 'center'; c.textBaseline = 'middle';
      if (any) { c.font = 'bold 120px Georgia, serif'; c.fillStyle = '#2a4fa8'; c.fillText('?', w / 2, h * 0.34); }
      c.font = 'bold 88px Georgia, serif'; c.fillStyle = '#2b1d0e'; c.fillText(`${p.ratio}:1`, w / 2, h * 0.78);
    });
    if (!any) { // same drawing as on the cards
      const img = new Image();
      this.whenPainted(img, () => { sailTex.image.getContext('2d').drawImage(img, 72, 9, 112, 112); sailTex.needsUpdate = true; });
      img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32" width="112" height="112">${document.getElementById('i-' + p.type).innerHTML}</svg>`);
    }
    const sail = new THREE.Mesh(new THREE.PlaneGeometry(0.6, 0.52), new THREE.MeshBasicMaterial({ map: sailTex, side: THREE.DoubleSide, toneMapped: false }));
    sail.position.set(0, 0.85, 0.2); sail.rotation.x = this.insets ? -1 : -0.6; // lean back so the harbour rate faces the player
    const flag = new THREE.Mesh(new THREE.PlaneGeometry(0.13, 0.07), mat('#c0392b', { side: THREE.DoubleSide })); flag.position.set(0.07, 1.18, -0.03);
    for (const m of [hull, deck, mast, sail, flag]) { m.castShadow = !this.insets; ship.add(m); }
    for (const dx of [-0.42, 0.42]) this.outline.push(new THREE.Vector3(sx + dx, 0, sz + 0.2), new THREE.Vector3(sx + dx, 1.3, sz));
    ship.position.set(sx, 0, sz);
    ship.scale.setScalar(1.15);
    g.add(ship);
  }

  // ------------------------------------------------ pieces & highlights
  update(S, mode, pending = null) {
    const b = S.board;
    const key = S.code + ':' + b.hexes.map((h) => h.terrain + h.number).join(',');
    if (key !== this.key) { this.key = key; this.board = b; this.buildStatic(b); this.userMoved = false; this.fit(); }
    const V = b.vertices, L = S.legal || { settlements: [], roads: [], cities: [], hexes: [] };
    const colorOf = (pid) => (S.players.find((p) => p.id === pid) || {}).color || '#999';
    const D = this.dynG, P = this.pickG, sh = this.shared;
    const roll = S.dice && S.subphase === 'actions' ? `${S.turnNumber}:${S.dice}` : null;
    // most messages (chat, trades, cards) don't change the board, so there is nothing to draw
    const pieces = JSON.stringify([key, S.roads, Object.entries(S.buildings).map(([v, x]) => [v, x.owner, x.type]), S.robberHex, S.players.map((p) => p.color)]);
    const look = JSON.stringify([pieces, roll, mode, pending, !!this.insets, mode && L]);
    if (look === this.look) return;
    if (pieces !== this.pieces) this.renderer.shadowMap.needsUpdate = true;
    this.look = look; this.pieces = pieces;
    D.clear(); P.clear();
    this.dirty = true;
    const add = (m, grp = D) => { m.castShadow = true; m.receiveShadow = true; grp.add(m); return m; };

    for (const [eid, pid] of Object.entries(S.roads)) {
      const [a, c] = b.edges[+eid].v.map((i) => V[i]);
      const m = add(new THREE.Mesh(sh.box, this.colorMat(colorOf(pid))));
      m.scale.set(Math.hypot(c.x - a.x, c.y - a.y) * 0.62, 0.11, 0.15);
      m.position.set((a.x + c.x) / 2, TOP + 0.055, (a.y + c.y) / 2);
      m.rotation.y = -Math.atan2(c.y - a.y, c.x - a.x);
    }
    for (const [vid, bd] of Object.entries(S.buildings)) {
      const v = V[+vid], col = colorOf(bd.owner), grp = new THREE.Group();
      if (bd.type === 'city') {
        const main = add(new THREE.Mesh(sh.box, this.colorMat(col)), grp); main.scale.set(0.34, 0.16, 0.2); main.position.set(0.04, 0.08, 0);
        const tower = add(new THREE.Mesh(sh.box, this.colorMat(col)), grp); tower.scale.set(0.15, 0.3, 0.16); tower.position.set(-0.1, 0.15, 0);
        const roof = add(new THREE.Mesh(sh.cityRoof, this.colorMat(col, 0.62)), grp); roof.position.set(-0.1, 0.3, 0);
      } else {
        const body = add(new THREE.Mesh(sh.box, this.colorMat(col)), grp); body.scale.set(0.22, 0.15, 0.17); body.position.y = 0.075;
        const roof = add(new THREE.Mesh(sh.roof, this.colorMat(col, 0.62)), grp); roof.position.y = 0.15;
      }
      grp.scale.setScalar(bd.type === 'city' ? 1.5 : 1.6);
      grp.position.set(v.x, TOP, v.y);
      D.add(grp);
    }
    // light up the tiles that match the roll for a moment
    if (roll && roll !== this.lastRoll) { this.flashUntil = performance.now() + 2500; clearTimeout(this.flashT); this.flashT = setTimeout(() => { D.remove(this.flashG); this.dirty = true; }, 2500); }
    this.lastRoll = roll || this.lastRoll;
    this.flashG = new THREE.Group();
    if (roll && performance.now() < this.flashUntil) for (const hx of b.hexes) if (hx.number === S.dice[0] + S.dice[1] && hx.id !== S.robberHex) {
      const m = new THREE.Mesh(sh.hexRing, sh.glowMat); m.renderOrder = 4; m.position.set(hx.x, TOP + 0.05, hx.y); this.flashG.add(m);
    }
    D.add(this.flashG);
    const rh = b.hexes[S.robberHex];
    const robber = new THREE.Group();
    add(new THREE.Mesh(sh.pawn, sh.dark), robber);
    const head = add(new THREE.Mesh(sh.head, sh.dark), robber); head.position.y = 0.37;
    robber.position.set(rh.x, TOP, rh.y - 0.5);
    robber.children.forEach((m) => { m.renderOrder = 4; });
    D.add(robber);

    const pickMesh = (geo, data) => { const m = new THREE.Mesh(geo, sh.pickMat); m.userData = data; m.renderOrder = 5; if (this.insets && geo !== sh.box && data.kind !== 'h') m.scale.setScalar(1.3); if (pending && pending.kind === data.kind && pending.id === data.id) { m.material = sh.chosenMat; m.renderOrder = 7; if (data.kind === 'v') m.scale.setScalar(mode === 'city' ? 1.3 : 1.9); } P.add(m); return m; };
    if (mode === 'settlement') for (const vid of L.settlements) pickMesh(sh.spot, { kind: 'v', id: vid }).position.set(V[vid].x, TOP + 0.1, V[vid].y);
    if (mode === 'city') for (const vid of L.cities) pickMesh(sh.ring, { kind: 'v', id: vid }).position.set(V[vid].x, TOP + 0.08, V[vid].y);
    if (mode === 'road') for (const eid of L.roads) {
      const [a, c] = b.edges[eid].v.map((i) => V[i]);
      const m = pickMesh(sh.box, { kind: 'e', id: eid });
      m.scale.set(Math.hypot(c.x - a.x, c.y - a.y) * 0.6, 0.06, 0.13);
      m.position.set((a.x + c.x) / 2, TOP + 0.05, (a.y + c.y) / 2);
      m.rotation.y = -Math.atan2(c.y - a.y, c.x - a.x);
    }
    if (mode === 'robber') for (const hid of L.hexes) {
      const m = pickMesh(sh.hexPick, { kind: 'h', id: hid }); m.material = sh.hexFill;
      m.position.set(b.hexes[hid].x, TOP + 0.06, b.hexes[hid].y);
      const ring = new THREE.Mesh(sh.hexRing, sh.ringMat); ring.renderOrder = 6; ring.position.y = 0.02; m.add(ring);
    }
  }
}
