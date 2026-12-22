'use strict';
// Hexhaven board art: procedurally painted SVG tiles (original artwork, drawn in code).
// Everything is deterministic per tile so the art doesn't change between redraws.
/* exported BoardArt */
const BoardArt = (() => {
  const SQ3 = Math.sqrt(3);
  const f = (n) => +n.toFixed(3);

  function rng(seed) {
    let a = seed >>> 0;
    return () => {
      a |= 0; a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const inHex = (x, y, R) => Math.abs(x) <= (SQ3 / 2) * R && Math.abs(x) / SQ3 + Math.abs(y) <= R;
  function scatter(r, n, R = 0.95, minD = 0) {
    const pts = [];
    for (let i = 0, guard = 0; pts.length < n && guard < n * 40; guard++) {
      const x = (r() * 2 - 1) * R, y = (r() * 2 - 1) * R;
      if (!inHex(x, y, R)) continue;
      if (minD && pts.some((p) => (p.x - x) ** 2 + (p.y - y) ** 2 < minD * minD)) continue;
      pts.push({ x, y }); i++;
    }
    return pts;
  }
  const pick = (r, a) => a[Math.floor(r() * a.length)];
  function blob(r, cx, cy, rad, n = 7, jit = 0.35) {
    const pts = [];
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2, rr = rad * (1 - jit / 2 + r() * jit);
      pts.push(`${f(cx + Math.cos(a) * rr)},${f(cy + Math.sin(a) * rr * 0.8)}`);
    }
    return pts.join(' ');
  }

  // ---------------- terrain painters (local coords, hex circumradius 1, centred on 0,0)
  const paint = {
    forest(r, ground) {
      let s = '<rect x="-1" y="-1" width="2" height="2" fill="url(#g-forest)"/>';
      // winding clearing path
      s += `<path d="M${f(-0.9 + r() * 0.2)},${f(0.3 + r() * 0.3)} Q${f(-0.1 + r() * 0.2)},${f(-0.2 + r() * 0.4)} ${f(0.8)},${f(-0.4 + r() * 0.3)}" stroke="#8a7a45" stroke-width=".05" fill="none" opacity=".55"/>`;
      const trees = scatter(r, 70, 0.98, 0.075).sort((a, b) => a.y - b.y);
      const greens = ['#2e7a32', '#3a8a39', '#256b2b', '#47983f', '#1f5f27', '#5aa547'];
      for (const t of trees) {
        const rad = 0.06 + r() * 0.05, c = pick(r, greens);
        s += `<circle cx="${f(t.x + 0.02)}" cy="${f(t.y + 0.03)}" r="${f(rad)}" fill="#0f2e14" opacity=".45"/>`;
        s += `<circle cx="${f(t.x)}" cy="${f(t.y)}" r="${f(rad)}" fill="${c}"/>`;
        s += `<circle cx="${f(t.x - rad * 0.3)}" cy="${f(t.y - rad * 0.35)}" r="${f(rad * 0.45)}" fill="#bff0a0" opacity=".22"/>`;
      }
      if (ground) return s;
      // a woodcutter's hut
      const hx = r() * 0.6 - 0.3, hy = 0.35 + r() * 0.2;
      s += `<rect x="${f(hx - 0.08)}" y="${f(hy - 0.04)}" width=".16" height=".09" fill="#8b5a2b" stroke="#3d2410" stroke-width=".012"/><path d="M${f(hx - 0.1)},${f(hy - 0.04)} L${f(hx)},${f(hy - 0.12)} L${f(hx + 0.1)},${f(hy - 0.04)} Z" fill="#6b3d1a"/>`;
      return s;
    },
    pasture(r, ground) {
      let s = '<rect x="-1" y="-1" width="2" height="2" fill="url(#g-pasture)"/>';
      for (let i = 0; i < 7; i++) s += `<polygon points="${blob(r, r() * 1.4 - 0.7, r() * 1.4 - 0.7, 0.18 + r() * 0.2, 8, 0.4)}" fill="${pick(r, ['#b9e07c', '#86bd4c', '#a5d468'])}" opacity=".55"/>`;
      for (const t of scatter(r, 45, 0.95)) s += `<path d="M${f(t.x - 0.025)},${f(t.y)} l.025,-.05 l.025,.05" stroke="#5c8f2f" stroke-width=".012" fill="none" opacity=".7"/>`;
      // stone wall / fence
      const fy = r() * 0.5 - 0.1;
      s += `<path d="M-.9,${f(fy)} Q0,${f(fy - 0.25 + r() * 0.5)} .9,${f(fy + r() * 0.3 - 0.15)}" stroke="#8d7a5a" stroke-width=".035" fill="none" stroke-dasharray=".05 .025" opacity=".8"/>`;
      for (let i = 0; i < 3; i++) s += `<circle cx="${f(r() * 1.2 - 0.6)}" cy="${f(r() * 1.2 - 0.6)}" r="${f(0.05 + r() * 0.04)}" fill="#3e8a35"/>`;
      if (ground) return s;
      // sheep
      for (const t of scatter(r, 5, 0.75, 0.22)) {
        const d = r() < 0.5 ? -1 : 1;
        s += `<g transform="translate(${f(t.x)},${f(t.y)})"><ellipse cx=".01" cy=".03" rx=".085" ry=".05" fill="#000" opacity=".2"/>
          <ellipse rx=".08" ry=".055" fill="#fbfaf3" stroke="#9a9a8a" stroke-width=".01"/>
          <ellipse cx="${f(0.08 * d)}" cy="-.015" rx=".032" ry=".026" fill="#2d2a26"/>
          <line x1="-.04" y1=".05" x2="-.04" y2=".08" stroke="#2d2a26" stroke-width=".015"/><line x1=".04" y1=".05" x2=".04" y2=".08" stroke="#2d2a26" stroke-width=".015"/></g>`;
      }
      return s;
    },
    fields(r, ground) {
      let s = '<rect x="-1" y="-1" width="2" height="2" fill="#d9a536"/>';
      const tones = ['#e9c54a', '#d4942a', '#f0d56c', '#c98a26', '#e6b43e'];
      const ang = r() * 60 - 30;
      // parcels of crops, each with furrow rows
      for (let i = 0; i < 6; i++) {
        const x = -1 + (i % 3) * 0.72 + r() * 0.1, y = -1 + Math.floor(i / 3) * 1.05 + r() * 0.1;
        const w = 0.6 + r() * 0.25, h = 0.85 + r() * 0.2, rot = ang + (r() * 30 - 15), tone = tones[i % tones.length];
        s += `<g transform="rotate(${f(rot)} ${f(x + w / 2)} ${f(y + h / 2)})"><rect x="${f(x)}" y="${f(y)}" width="${f(w)}" height="${f(h)}" fill="${tone}"/>`;
        for (let k = 0.04; k < w; k += 0.055) s += `<line x1="${f(x + k)}" y1="${f(y)}" x2="${f(x + k)}" y2="${f(y + h)}" stroke="#8a5a14" stroke-width=".01" opacity=".35"/>`;
        s += '</g>';
      }
      // farm track with hedges
      const y0 = r() * 0.6 - 0.3;
      s += `<path d="M-1,${f(y0)} C-.3,${f(y0 + 0.4)} .2,${f(y0 - 0.4)} 1,${f(y0 + 0.1)}" stroke="#9b6b3a" stroke-width=".06" fill="none"/>`;
      s += `<path d="M-1,${f(y0 - 0.06)} C-.3,${f(y0 + 0.34)} .2,${f(y0 - 0.46)} 1,${f(y0 + 0.04)}" stroke="#4d7f2c" stroke-width=".03" fill="none" stroke-dasharray=".04 .03"/>`;
      for (let i = 0; i < 4; i++) { const x = r() * 1.4 - 0.7, y = r() * 1.2 - 0.6; s += `<circle cx="${f(x + 0.015)}" cy="${f(y + 0.02)}" r=".055" fill="#000" opacity=".2"/><circle cx="${f(x)}" cy="${f(y)}" r=".055" fill="#3f7d2e"/>`; }
      if (ground) return s;
      // barn
      const bx = r() * 0.8 - 0.4, by = -0.45 - r() * 0.15;
      s += `<rect x="${f(bx - 0.08)}" y="${f(by)}" width=".16" height=".1" fill="#a33b23" stroke="#4a160b" stroke-width=".012"/><path d="M${f(bx - 0.1)},${f(by)} L${f(bx)},${f(by - 0.08)} L${f(bx + 0.1)},${f(by)} Z" fill="#5b4636"/>`;
      return s;
    },
    hills(r, ground) {
      let s = '<rect x="-1" y="-1" width="2" height="2" fill="url(#g-hills)"/>';
      // terraced clay pit
      const px = r() * 0.4 - 0.2, py = r() * 0.4 - 0.1;
      s += `<ellipse cx="${f(px)}" cy="${f(py)}" rx=".5" ry=".36" fill="#c4724a"/><ellipse cx="${f(px)}" cy="${f(py + 0.02)}" rx=".38" ry=".26" fill="#b0603a"/><ellipse cx="${f(px)}" cy="${f(py + 0.04)}" rx=".24" ry=".16" fill="#9c5232"/><ellipse cx="${f(px)}" cy="${f(py + 0.05)}" rx=".12" ry=".08" fill="#d38a5d"/>`;
      // rocky red ridges
      const rocks = scatter(r, ground ? 8 : 20, 0.97, 0.16).filter((p) => ((p.x - px) / 0.5) ** 2 + ((p.y - py) / 0.36) ** 2 > 1).sort((a, b) => a.y - b.y);
      for (const p of rocks) {
        const rad = 0.11 + r() * 0.08;
        s += `<polygon points="${blob(r, p.x + 0.025, p.y + 0.04, rad, 7)}" fill="#4a1b08" opacity=".6"/>`;
        s += `<polygon points="${blob(r, p.x, p.y, rad, 7)}" fill="${pick(r, ['#b4512a', '#a6461f', '#c2603a', '#9a3e1b'])}"/>`;
        s += `<polygon points="${blob(r, p.x - rad * 0.25, p.y - rad * 0.3, rad * 0.45, 6)}" fill="#e39066" opacity=".55"/>`;
      }
      for (const t of scatter(r, 14, 0.9)) s += `<circle cx="${f(t.x)}" cy="${f(t.y)}" r=".03" fill="#4f7f2a"/>`;
      return s;
    },
    mountains(r, ground) {
      let s = '<rect x="-1" y="-1" width="2" height="2" fill="url(#g-mountains)"/>';
      const peaks = scatter(r, ground ? 0 : 9, 0.9, 0.32).sort((a, b) => a.y - b.y);
      if (ground) for (let i = 0; i < 12; i++) s += `<polygon points="${blob(r, r() * 1.6 - 0.8, r() * 1.6 - 0.8, 0.12 + r() * 0.12, 7)}" fill="${pick(r, ['#9aa1a8', '#6f767e', '#858c94', '#b7bdc3'])}" opacity=".8"/>`;
      for (const p of peaks) {
        const w = 0.28 + r() * 0.18, h = 0.35 + r() * 0.25, tipX = p.x + (r() * 0.1 - 0.05), tipY = p.y - h * 0.6, base = p.y + h * 0.4;
        s += `<polygon points="${f(p.x - w)},${f(base + 0.03)} ${f(tipX + 0.03)},${f(tipY + 0.03)} ${f(p.x + w + 0.04)},${f(base + 0.03)}" fill="#1f2328" opacity=".35"/>`;
        s += `<polygon points="${f(p.x - w)},${f(base)} ${f(tipX)},${f(tipY)} ${f(p.x + 0.02)},${f(base)}" fill="#b4bac1"/>`;
        s += `<polygon points="${f(p.x + 0.02)},${f(base)} ${f(tipX)},${f(tipY)} ${f(p.x + w)},${f(base)}" fill="#6c737b"/>`;
        const sn = 0.3;
        s += `<polygon points="${f(tipX - w * sn)},${f(tipY + h * sn)} ${f(tipX)},${f(tipY)} ${f(tipX + w * sn)},${f(tipY + h * sn)} ${f(tipX + w * 0.1)},${f(tipY + h * sn * 0.7)} ${f(tipX - w * 0.05)},${f(tipY + h * sn * 1.05)}" fill="#f7f9fb"/>`;
      }
      for (const t of scatter(r, 18, 0.95)) s += `<circle cx="${f(t.x)}" cy="${f(t.y)}" r="${f(0.015 + r() * 0.02)}" fill="#4a5057" opacity=".6"/>`;
      return s;
    },
    desert(r) {
      let s = '<rect x="-1" y="-1" width="2" height="2" fill="url(#g-desert)"/>';
      for (let i = 0; i < 9; i++) {
        const y = -0.9 + i * 0.22 + r() * 0.08, a = r() * 0.2;
        s += `<path d="M-1,${f(y + 0.06)} Q-.4,${f(y - 0.14 - a)} .1,${f(y)} T1,${f(y - 0.05)} L1,${f(y + 0.12)} L-1,${f(y + 0.14)} Z" fill="${i % 2 ? '#f1d9a0' : '#e2bf78'}" opacity=".7"/>`;
        s += `<path d="M-1,${f(y + 0.06)} Q-.4,${f(y - 0.14 - a)} .1,${f(y)} T1,${f(y - 0.05)}" stroke="#c99a52" stroke-width=".015" fill="none" opacity=".8"/>`;
      }
      const ox = r() * 0.5 - 0.25, oy = 0.35;
      s += `<ellipse cx="${f(ox)}" cy="${f(oy)}" rx=".14" ry=".07" fill="#4aa3c8" stroke="#2c7a9c" stroke-width=".012"/>`;
      for (let i = 0; i < 4; i++) s += `<circle cx="${f(ox - 0.17 + i * 0.11)}" cy="${f(oy - 0.07 - (i % 2) * 0.03)}" r=".035" fill="#4c8a34"/>`;
      return s;
    },
  };

  function defs() {
    return `<defs>
      <linearGradient id="g-forest" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#2f6a2c"/><stop offset="1" stop-color="#1c4a22"/></linearGradient>
      <linearGradient id="g-pasture" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#a6d76a"/><stop offset="1" stop-color="#76ad40"/></linearGradient>
      <linearGradient id="g-hills" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#a7a457"/><stop offset="1" stop-color="#7f8a3c"/></linearGradient>
      <linearGradient id="g-mountains" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#8e949b"/><stop offset="1" stop-color="#555b62"/></linearGradient>
      <linearGradient id="g-desert" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f0d695"/><stop offset="1" stop-color="#ddb46a"/></linearGradient>
      <radialGradient id="g-sea" cx=".5" cy=".45" r=".75"><stop offset="0" stop-color="#4fb3e6"/><stop offset=".7" stop-color="#2f8fca"/><stop offset="1" stop-color="#1f6fa6"/></radialGradient>
      <radialGradient id="g-token" cx=".4" cy=".35" r=".75"><stop offset="0" stop-color="#fffdf6"/><stop offset=".75" stop-color="#f1e4c8"/><stop offset="1" stop-color="#dccaa3"/></radialGradient>
      <radialGradient id="g-robber" cx=".35" cy=".3" r=".8"><stop offset="0" stop-color="#5b5b5b"/><stop offset="1" stop-color="#121212"/></radialGradient>
      <linearGradient id="g-shade" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".18"/><stop offset=".5" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".22"/></linearGradient>
      <pattern id="p-waves" width="1.1" height=".55" patternUnits="userSpaceOnUse">
        <path d="M.05,.18 q.12,-.08 .24,0 t.24,0" stroke="#d6f0ff" stroke-width=".018" fill="none" opacity=".35"/>
        <path d="M.6,.44 q.1,-.07 .2,0 t.2,0" stroke="#d6f0ff" stroke-width=".015" fill="none" opacity=".25"/>
      </pattern>
      <filter id="f-rough" x="-5%" y="-5%" width="110%" height="110%"><feTurbulence type="fractalNoise" baseFrequency="1.3" numOctaves="3" seed="7"/><feDisplacementMap in="SourceGraphic" scale=".22" xChannelSelector="R" yChannelSelector="G"/></filter>
      <filter id="f-water" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency=".9 2.4" numOctaves="3" seed="11" result="n"/><feColorMatrix in="n" type="matrix" values="0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  0 0 0 .22 -.04" result="w"/><feComposite in="w" in2="SourceGraphic" operator="in" result="wm"/><feMerge><feMergeNode in="SourceGraphic"/><feMergeNode in="wm"/></feMerge></filter>
      <filter id="f-shadow" x="-50%" y="-50%" width="200%" height="200%"><feDropShadow dx=".03" dy=".05" stdDeviation=".035" flood-color="#000" flood-opacity=".45"/></filter>
      <filter id="f-soft" x="-50%" y="-50%" width="200%" height="200%"><feDropShadow dx=".02" dy=".035" stdDeviation=".02" flood-color="#000" flood-opacity=".5"/></filter>
    </defs>`;
  }

  function ship(p, RI, V, board) {
    const e = board.edges[p.edge], mx = (V[e.v[0]].x + V[e.v[1]].x) / 2, my = (V[e.v[0]].y + V[e.v[1]].y) / 2;
    p = { ...p, x: f(mx + (p.x - mx) * 1.6), y: f(my + (p.y - my) * 1.6) };
    const label = p.type === 'any' ? '<text x="0" y="-.22" font-size=".28" fill="#2a4fa8" font-weight="800" text-anchor="middle" dominant-baseline="middle">?</text>'
      : `<rect x="-.17" y="-.42" width=".34" height=".3" rx=".05" fill="${RI[p.type].color}"/><use href="#i-${p.type}" x="-.14" y="-.41" width=".28" height=".28"/>`;
    return `<g transform="translate(${p.x},${p.y}) scale(1.2)" filter="url(#f-soft)">
      <path d="M-.55,.12 L.55,.12 L.4,.33 L-.42,.33 Z" fill="#7a4b24" stroke="#3b220e" stroke-width=".03"/>
      <path d="M-.5,.18 L.5,.18" stroke="#c99a5a" stroke-width=".025"/>
      <line x1="0" y1=".14" x2="0" y2="-.62" stroke="#4a2f17" stroke-width=".04"/>
      <path d="M0,-.62 L.2,-.56 L0,-.5 Z" fill="#c0392b"/>
      <path d="M-.36,-.48 Q0,-.4 .36,-.48 L.33,.04 Q0,.11 -.33,.04 Z" fill="#f6ecd4" stroke="#9b8456" stroke-width=".025"/>
      ${label}
      <text x="0" y=".025" font-size=".17" font-weight="800" text-anchor="middle" font-family="Georgia, 'Times New Roman', serif" fill="#2b1d0e">${p.ratio}:1</text>
    </g>`;
  }

  // Static layer: sea, coast, painted tiles, harbours, number tokens.
  // soft: let the sea fade out at the edges (phones, where the board has no frame)
  function staticLayer(board, RI, soft = false) {
    const V = board.vertices;
    const xs = V.map((v) => v.x), ys = V.map((v) => v.y);
    const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
    const pad = 1.55;
    const vb = { x: minX - pad, y: minY - pad, w: maxX - minX + pad * 2, h: maxY - minY + pad * 2 };
    const poly = (hx, k) => hx.vertices.map((v) => `${f((V[v].x - hx.x) * k + hx.x)},${f((V[v].y - hx.y) * k + hx.y)}`).join(' ');
    let s = defs();
    if (soft) s += `<filter id="f-fade" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation=".28"/></filter><mask id="m-fade" maskUnits="userSpaceOnUse" x="${vb.x}" y="${vb.y}" width="${vb.w}" height="${vb.h}"><rect x="${vb.x + 0.6}" y="${vb.y + 0.6}" width="${vb.w - 1.2}" height="${vb.h - 1.2}" rx="1.5" fill="#fff" filter="url(#f-fade)"/></mask><g mask="url(#m-fade)">`;
    s += `<rect x="${f(vb.x + 0.08)}" y="${f(vb.y + 0.08)}" width="${f(vb.w - 0.16)}" height="${f(vb.h - 0.16)}" rx=".35" fill="url(#g-sea)" filter="url(#f-water)"/>`;
    s += `<rect x="${f(vb.x + 0.08)}" y="${f(vb.y + 0.08)}" width="${f(vb.w - 0.16)}" height="${f(vb.h - 0.16)}" rx=".35" fill="url(#p-waves)"/>`;
    if (soft) s += '</g>';
    // shallows, beach and tile frame
    s += `<g filter="url(#f-rough)">${board.hexes.map((hx) => `<polygon points="${poly(hx, 1.42)}" fill="#7fd0f0" opacity=".55"/>`).join('')}</g>`;
    s += `<g filter="url(#f-rough)">${board.hexes.map((hx) => `<polygon points="${poly(hx, 1.27)}" fill="#ecd29a"/>`).join('')}</g>`;
    s += `<g>${board.hexes.map((hx) => `<polygon points="${poly(hx, 1.06)}" fill="#f3e5c2"/>`).join('')}</g>`;
    // piers to harbours
    for (const p0 of board.ports) for (const vid of board.edges[p0.edge].v) {
      const e = board.edges[p0.edge], mx = (V[e.v[0]].x + V[e.v[1]].x) / 2, my = (V[e.v[0]].y + V[e.v[1]].y) / 2;
      const p = { x: f(mx + (p0.x - mx) * 1.45), y: f(my + (p0.y - my) * 1.45) };
      s += `<line x1="${p.x}" y1="${p.y}" x2="${V[vid].x}" y2="${V[vid].y}" stroke="#6b4a26" stroke-width=".06" stroke-dasharray=".04 .03" opacity=".9"/>`;
    }
    // painted tiles
    for (const hx of board.hexes) {
      const r = rng(hx.id * 7919 + hx.terrain.length * 131 + Math.round(hx.x * 100) * 3 + Math.round(hx.y * 100));
      const local = hx.vertices.map((v) => `${f(V[v].x - hx.x)},${f(V[v].y - hx.y)}`).join(' ');
      s += `<clipPath id="clip-${hx.id}"><polygon points="${local}"/></clipPath>`;
      s += `<g transform="translate(${hx.x},${hx.y}) scale(.97)"><g clip-path="url(#clip-${hx.id})">${paint[hx.terrain](r)}<polygon points="${local}" fill="url(#g-shade)"/></g>`;
      s += `<polygon points="${local}" fill="none" stroke="#5d4a2a" stroke-width=".025" opacity=".5"/></g>`;
    }
    for (const p of board.ports) s += ship(p, RI, V, board);
    // number tokens
    for (const hx of board.hexes) {
      if (!hx.number) continue;
      const hot = hx.number === 6 || hx.number === 8, pips = 6 - Math.abs(7 - hx.number), col = hot ? '#b3261e' : '#1d1d1d';
      s += `<g filter="url(#f-shadow)"><circle cx="${hx.x}" cy="${hx.y + 0.08}" r=".41" fill="url(#g-token)" stroke="#bda57a" stroke-width=".022"/></g>
        <text x="${hx.x}" y="${f(hx.y + 0.03)}" font-size="${hot ? 0.46 : 0.4}" font-weight="700" font-family="Georgia, 'Times New Roman', serif" text-anchor="middle" dominant-baseline="middle" fill="${col}">${hx.number}</text>`;
      for (let i = 0; i < pips; i++) s += `<circle cx="${f(hx.x + (i - (pips - 1) / 2) * 0.085)}" cy="${f(hx.y + 0.33)}" r=".032" fill="${col}"/>`;
    }
    return { svg: s, vb };
  }

  const houseD = 'M-.17,.15 L-.17,-.03 L0,-.19 L.17,-.03 L.17,.15 Z';
  const cityD = 'M-.3,.2 L-.3,-.04 L-.14,-.2 L.02,-.04 L.02,-.02 L.3,-.02 L.3,.2 Z';
  function building(v, type, color) {
    if (type === 'city') {
      return `<g transform="translate(${v.x},${v.y}) scale(1.45)" filter="url(#f-soft)" pointer-events="none">
        <path d="${cityD}" fill="${color}" stroke="#151515" stroke-width=".035" stroke-linejoin="round"/>
        <path d="M-.3,-.04 L-.14,-.2 L.02,-.04 Z" fill="#000" opacity=".22"/>
        <path d="M.02,-.02 L.3,-.02 L.3,.04 L.02,.04 Z" fill="#000" opacity=".18"/>
        <rect x="-.19" y=".05" width=".07" height=".1" fill="#151515" opacity=".55"/><rect x=".09" y=".06" width=".06" height=".06" fill="#fff6c8" opacity=".8"/><rect x=".2" y=".06" width=".06" height=".06" fill="#fff6c8" opacity=".8"/></g>`;
    }
    return `<g transform="translate(${v.x},${v.y}) scale(1.5)" filter="url(#f-soft)" pointer-events="none">
      <path d="${houseD}" fill="${color}" stroke="#151515" stroke-width=".035" stroke-linejoin="round"/>
      <path d="M-.17,-.03 L0,-.19 L.17,-.03 L.12,-.03 L0,-.13 L-.12,-.03 Z" fill="#000" opacity=".25"/>
      <rect x="-.04" y=".04" width=".08" height=".11" fill="#151515" opacity=".55"/></g>`;
  }
  function road(a, c, color) {
    const x1 = f(a.x + (c.x - a.x) * 0.16), y1 = f(a.y + (c.y - a.y) * 0.16), x2 = f(a.x + (c.x - a.x) * 0.84), y2 = f(a.y + (c.y - a.y) * 0.84);
    // no filter here: browsers don't draw a filtered shape without width, which made every vertical road invisible
    return `<line x1="${x1 + 0.02}" y1="${y1 + 0.045}" x2="${x2 + 0.02}" y2="${y2 + 0.045}" stroke="#000" stroke-width=".29" stroke-linecap="round" opacity=".35" pointer-events="none"/>
      <line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#151515" stroke-width=".28" stroke-linecap="round" pointer-events="none"/>
      <line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${color}" stroke-width=".19" stroke-linecap="round" pointer-events="none"/>
      <line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#fff" stroke-width=".045" stroke-linecap="round" opacity=".3" pointer-events="none"/>`;
  }
  function robber(hx) {
    return `<g transform="translate(${hx.x},${f(hx.y - 0.6)}) scale(1.5)" filter="url(#f-shadow)" pointer-events="none">
      <path d="M-.15,.2 C-.17,.02 -.1,-.08 -.07,-.1 L.07,-.1 C.1,-.08 .17,.02 .15,.2 Z" fill="url(#g-robber)" stroke="#000" stroke-width=".015"/>
      <circle cx="0" cy="-.17" r=".1" fill="url(#g-robber)" stroke="#000" stroke-width=".015"/>
      <ellipse cx="0" cy=".2" rx=".16" ry=".04" fill="#2a2a2a"/></g>`;
  }
  return { staticLayer, building, road, robber, paint, defs, rng };
})();
