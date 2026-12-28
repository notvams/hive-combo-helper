// Reads a hive screenshot: finds the honeycomb, then names the bee in every slot.
import { BEES, FACES, FACE_SIZE } from './data.js';

const S3 = Math.sqrt(3);
export const COLS = 5;
export const ROWS = 10;
export const idx = (c, r) => (r - 1) * COLS + c - 1;
export const cr = i => [i % COLS + 1, Math.floor(i / COLS) + 1];
export const up = (c, r) => c % 2 ? r * 2 : r * 2 + 1;
// Slot centre in hexagon units (1 = hexagon radius). y grows downward.
export const center = (c, r) => [(c - 1) * 1.5, -up(c, r) * S3 / 2];

export function project(H, x, y) {
  const w = H[6] * x + H[7] * y + 1;
  return [(H[0] * x + H[1] * y + H[2]) / w, (H[3] * x + H[4] * y + H[5]) / w];
}

// Perspective transform taking four source points onto four target points.
export function homography(src, dst) {
  const A = [];
  for (let i = 0; i < 4; i++) {
    const [x, y] = src[i], [u, v] = dst[i];
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y, u], [0, 0, 0, x, y, 1, -v * x, -v * y, v]);
  }
  for (let k = 0; k < 8; k++) {
    let p = k;
    for (let i = k + 1; i < 8; i++) if (Math.abs(A[i][k]) > Math.abs(A[p][k])) p = i;
    if (Math.abs(A[p][k]) < 1e-10) return null;
    [A[k], A[p]] = [A[p], A[k]];
    for (let i = 0; i < 8; i++) if (i !== k) {
      const f = A[i][k] / A[k][k];
      if (f) for (let j = k; j < 9; j++) A[i][j] -= f * A[k][j];
    }
  }
  return A.map((r, i) => r[8] / r[i]);
}

export const cornerSlots = rows => [center(1, rows), center(5, rows), center(1, 1), center(5, 1)];
export const gridFrom = (corners, rows) => homography(cornerSlots(rows), corners);

export function hsv(r, g, b) {
  const M = Math.max(r, g, b), m = Math.min(r, g, b), d = M - m;
  let h = 0;
  if (d) h = M === r ? ((g - b) / d + 6) % 6 : M === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, M ? d / M : 0, M / 255];
}

function shrink(img, max) {
  const s = Math.min(1, max / Math.max(img.w, img.h));
  if (s === 1) return { ...img, s };
  const w = Math.round(img.w * s), h = Math.round(img.h * s), d = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const x0 = Math.floor(x / s), x1 = Math.min(img.w, Math.max(x0 + 1, Math.floor((x + 1) / s)));
    const y0 = Math.floor(y / s), y1 = Math.min(img.h, Math.max(y0 + 1, Math.floor((y + 1) / s)));
    let a = 0, b = 0, c = 0, n = 0;
    for (let v = y0; v < y1; v++) for (let u = x0; u < x1; u++) {
      const p = (v * img.w + u) * 4; a += img.d[p]; b += img.d[p + 1]; c += img.d[p + 2]; n++;
    }
    const q = (y * w + x) * 4; d[q] = a / n; d[q + 1] = b / n; d[q + 2] = c / n; d[q + 3] = 255;
  }
  return { w, h, d, s };
}

function blur(src, w, h, rad) {
  let a = src;
  for (const [n, m, sx, sy] of [[h, w, 1, w], [w, h, w, 1]]) {
    const o = new Float32Array(w * h);
    for (let j = 0; j < n; j++) {
      let sum = 0;
      const at = i => a[j * sy + Math.max(0, Math.min(m - 1, i)) * sx];
      for (let i = -rad; i <= rad; i++) sum += at(i);
      for (let i = 0; i < m; i++) { o[j * sy + i * sx] = sum / (2 * rad + 1); sum += at(i + rad + 1) - at(i - rad); }
    }
    a = o;
  }
  return a;
}

const RIM = [], CORE = [];
for (let e = 0; e < 6; e++) for (const t of [.2, .5, .8]) {
  const a = e * Math.PI / 3, b = a + Math.PI / 3;
  RIM.push([Math.cos(a) * (1 - t) + Math.cos(b) * t, Math.sin(a) * (1 - t) + Math.sin(b) * t]);
}
for (let k = 0; k < 6; k++) CORE.push([Math.cos(k * Math.PI / 3) * .42, Math.sin(k * Math.PI / 3) * .42]);
CORE.push([0, 0]);

const sample = (m, w, h, x, y) => {
  x = Math.round(x); y = Math.round(y);
  return x < 0 || y < 0 || x >= w || y >= h ? 0 : m[y * w + x];
};
function rimScore(m, w, h, H, c, r) {
  const [cx, cy] = center(c, r);
  let rim = 0, core = 0, low = 1;
  for (let e = 0; e < 6; e++) {
    let s = 0;
    for (let k = 0; k < 3; k++) { const o = RIM[e * 3 + k]; s += sample(m, w, h, ...project(H, cx + o[0], cy + o[1])); }
    rim += s / 18; low = Math.min(low, s / 3);
  }
  for (const o of CORE) core += sample(m, w, h, ...project(H, cx + o[0], cy + o[1])) / CORE.length;
  return { rim, core, low };
}

// Finds the honeycomb from its orange frame. Returns corner slot centres (tl, tr, bl, br) in image pixels.
export function findGrid(full) {
  const a = locate(full);
  if (!a) return null;
  // Second pass on just the hive, at full detail.
  const xs = a.corners.map(p => p[0]), ys = a.corners.map(p => p[1]), W = Math.max(...xs) - Math.min(...xs), D = Math.max(...ys) - Math.min(...ys), m = Math.max(W, D) * .3;
  const x0 = Math.max(0, Math.floor(Math.min(...xs) - m)), y0 = Math.max(0, Math.floor(Math.min(...ys) - m * 1.6));
  const x1 = Math.min(full.w, Math.ceil(Math.max(...xs) + m)), y1 = Math.min(full.h, Math.ceil(Math.max(...ys) + m));
  if ((x1 - x0) * (y1 - y0) > .8 * full.w * full.h) return a;
  const d = new Uint8ClampedArray((x1 - x0) * (y1 - y0) * 4);
  for (let y = y0; y < y1; y++) d.set(full.d.subarray((y * full.w + x0) * 4, (y * full.w + x1) * 4), (y - y0) * (x1 - x0) * 4);
  const b = locate({ w: x1 - x0, h: y1 - y0, d });
  if (!b || b.count * b.quality < a.count * a.quality) return a;
  b.corners = b.corners.map(p => [p[0] + x0, p[1] + y0]);
  return b;
}

function locate(full) {
  const img = shrink(full, 640), { w, h, d } = img, mask = new Float32Array(w * h), wide = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const [H, S, V] = hsv(d[i * 4], d[i * 4 + 1], d[i * 4 + 2]);
    if (H >= 26 && H <= 49 && S > .6 && V > .42) mask[i] = 1;
    if (H >= 26 && H <= 68 && S > .3 && V > .42) wide[i] = 1; // also the glow that gifted slots spill on the frame
  }
  // Largest connected frame-coloured regions, joined over small gaps.
  const near = blur(wide, w, h, 2), seen = new Uint8Array(w * h), blobs = [];
  for (let i = 0; i < w * h; i++) {
    if (seen[i] || near[i] < .12) continue;
    const st = [i]; seen[i] = 1;
    const xs = new Uint32Array(w), ys = new Uint32Array(h); let n = 0;
    while (st.length) {
      const p = st.pop(), x = p % w, y = (p - x) / w;
      if (mask[p]) { xs[x]++; ys[y]++; n++; }
      for (const q of [x && p - 1, x < w - 1 && p + 1, y && p - w, y < h - 1 && p + w])
        if (q && !seen[q] && near[q] >= .12) { seen[q] = 1; st.push(q); }
    }
    if (n < 250) continue;
    const cut = (a, f) => { let s = 0, k = 0; while (k < a.length && (s += a[k]) < n * f) k++; return k; };
    blobs.push({ n, x0: cut(xs, .004), x1: cut(xs, .996), y0: cut(ys, .004), y1: cut(ys, .996) });
  }
  blobs.sort((a, b) => b.n - a.n);
  const soft = [blur(mask, w, h, 4), blur(mask, w, h, 2), blur(mask, w, h, 1)];
  const total = (m, H, rows) => {
    let s = 0;
    for (let c = 1; c <= COLS; c++) for (let r = 1; r <= rows; r++) {
      const q = rimScore(m, w, h, H, c, r);
      // Missing top slots cost nothing; every slot in the five starting rows must be there.
      const v = q.rim - .8 * q.core - .33;
      s += r <= 5 ? v : Math.max(v, -.12);
    }
    return s;
  };
  const starts = [];
  for (const b of blobs.slice(0, 3)) {
    const R0 = (b.x1 - b.x0) / 8, mx = (b.x0 + b.x1) / 2;
    for (let rows = 5; rows <= ROWS; rows++) {
      const ry = (b.y1 - b.y0) / ((rows + .5) * S3), found = [];
      if (ry / R0 < .68 || ry / R0 > 1.5) continue;
      for (const kx of [.92, 1]) for (const dy of [-.5, 0, .5]) for (const [t, u, roll] of [[1, 1, 0], [.8, 1, 0], [1, .8, 0], [1, 1, .09], [1, 1, -.09]]) {
        const X = 3 * R0 * kx, y1 = b.y1 - ry * S3 / 2 + dy * ry, y0 = y1 - (rows - 1) * ry * S3, my = (y0 + y1) / 2;
        const C = [[mx - X * t, y0], [mx + X * t, y0], [mx - X * u, y1], [mx + X * u, y1]].map(([x, y]) => [x - (y - my) * roll, y + (x - mx) * roll]);
        found.push({ s: total(soft[0], gridFrom(C, rows), rows), C, rows, R: R0 });
      }
      found.sort((a, b) => b.s - a.s); starts.push(...found.slice(0, 3));
    }
  }
  if (!starts.length) return null;
  const climb = (g, m, steps) => {
    let C = g.C.map(p => [...p]), s = total(m, gridFrom(C, g.rows), g.rows);
    const moves = [];
    for (const v of [[1, 0], [0, 1]]) {
      for (const set of [[0, 1, 2, 3], [0, 1], [2, 3], [0, 2], [1, 3], [0], [1], [2], [3]]) moves.push(set.map(i => [i, ...v]));
      moves.push([0, 1, 2, 3].map(i => [i, v[0] * (i % 2 ? 1 : -1), v[1] * (i < 2 ? -1 : 1)]));
    }
    for (const st of steps) for (let go = true, n = 0; go && n < 25; n++) {
      go = false;
      for (const mv of moves) for (const k of [st, -st]) {
        const D = C.map(p => [...p]);
        for (const [i, x, y] of mv) { D[i][0] += x * k; D[i][1] += y * k; }
        const H = gridFrom(D, g.rows); if (!H) continue;
        const t = total(m, H, g.rows);
        if (t > s + 1e-4) { s = t; C = D; go = true; }
      }
    }
    return { ...g, C, s };
  };
  let top = starts.map(g => climb(g, soft[0], [g.R * .4, g.R * .2, g.R * .1])).sort((a, b) => b.s - a.s).slice(0, 6);
  top = top.map(g => climb(climb(g, soft[1], [g.R * .15, g.R * .07, 1]), soft[2], [1, .5])).sort((a, b) => b.s - a.s);
  let g = top[0], H = gridFrom(g.C, g.rows);
  const wideSoft = blur(wide, w, h, 1);
  const framed = (c, r) => { const q = rimScore(wideSoft, w, h, H, c, r); return q.rim > .6 && q.low > .2; };
  // Started a row too high? Slide down.
  for (let n = 0; n < 3 && [1, 2, 3, 4, 5].filter(c => framed(c, 0)).length >= 3; n++) {
    const [a, b] = [center(1, 0), center(5, 0)], t = cornerSlots(g.rows);
    g = climb({ ...g, rows: Math.min(ROWS, g.rows + 1), C: (g.rows < ROWS ? [t[0], t[1], a, b] : [center(1, ROWS - 1), center(5, ROWS - 1), a, b]).map(p => project(H, ...p)) }, soft[2], [2, 1, .5]);
    H = gridFrom(g.C, g.rows);
  }
  // The frame around the top slots can be hidden by glow: keep adding rows while real slots turn up.
  while (g.rows < ROWS && [1, 2, 3, 4, 5].some(c => framed(c, g.rows + 1))) {
    g = climb({ ...g, rows: g.rows + 1, C: cornerSlots(g.rows + 1).map(p => project(H, ...p)) }, soft[2], [2, 1, .5]);
    H = gridFrom(g.C, g.rows);
  }
  const slots = [];
  let good = 0, rows = 5;
  for (let c = 1; c <= COLS; c++) for (let r = 1; r <= g.rows; r++) {
    const ok = framed(c, r);
    slots[idx(c, r)] = r <= 5 || ok;
    if (ok) { good++; rows = Math.max(rows, r); }
  }
  for (let c = 1; c <= COLS; c++) for (let r = ROWS; r > 1; r--) if (slots[idx(c, r)]) slots[idx(c, r - 1)] = true;
  const count = slots.filter(Boolean).length;
  // Re-express the corners for the number of rows really present.
  const corners = cornerSlots(rows).map(p => project(H, ...p).map(v => v / img.s));
  return { corners, rows, slots: Array.from({ length: 50 }, (_, i) => !!slots[i]), quality: good / count, count };
}

/* ---------- naming the bee in a slot ---------- */
const N = 40; // a slot is sampled as 40x40, covering -1..1 hexagon units
const bytes = typeof Buffer !== 'undefined' ? Buffer.from(FACES, 'base64') : Uint8Array.from(atob(FACES), c => c.charCodeAt(0));
export const facePixel = (b, x, y) => bytes[(b * FACE_SIZE + y) * FACE_SIZE + x];
const inHex = (x, y, s) => Math.abs(y) <= S3 / 2 * s && Math.abs(x) + Math.abs(y) / S3 <= s;
const pos = i => [((i % N) + .5) / N * 2 - 1, ((i / N | 0) + .5) / N * 2 - 1];
const inDigits = (x, y) => x < -.27 && y > -.2 && y < .42;
const DW = 48, DH = 40; // finer sampling of the level number
const FACE_ZONE = [], RAYS = [];
for (let i = 0; i < N * N; i++) {
  const [x, y] = pos(i);
  if (inHex(x, y, .74) && !inDigits(x, y)) FACE_ZONE.push(i);
}

for (let k = 0; k < 72; k++) {
  const e = k / 12 | 0, t = (k % 12 + .5) / 12, a = e * Math.PI / 3, b = a + Math.PI / 3, ray = [];
  for (let s = .7; s < .99; s += .03) {
    const x = (Math.cos(a) * (1 - t) + Math.cos(b) * t) * s, y = (Math.sin(a) * (1 - t) + Math.sin(b) * t) * s;
    if (!inDigits(x, y)) ray.push(Math.round((y + 1) / 2 * N - .5) * N + Math.round((x + 1) / 2 * N - .5));
  }
  if (ray.length > 6) RAYS.push(ray);
}

const unit = v => {
  let m = 0, s = 0; for (const a of v) m += a; m /= v.length;
  const o = new Float32Array(v.length); for (let i = 0; i < v.length; i++) { o[i] = v[i] - m; s += o[i] * o[i]; }
  s = 1 / (Math.sqrt(s) || 1); for (let i = 0; i < v.length; i++) o[i] *= s;
  return o;
};
let bank;
function templates() {
  if (bank) return bank;
  bank = BEES.map((b, bi) => {
    const list = [];
    for (const size of [1.24, 1.36, 1.5]) for (const dx of [-.04, .03, .1]) for (const dy of [-.02, .05, .12])
      list.push(unit(FACE_ZONE.map(i => {
        const [x, y] = pos(i), u = ((x - dx) / size + .5) * FACE_SIZE - .5, v = ((y - dy) / size + .5) * FACE_SIZE - .5;
        const x0 = Math.floor(u), y0 = Math.floor(v), a = u - x0, c = v - y0;
        const g = (X, Y) => X < 0 || Y < 0 || X >= FACE_SIZE || Y >= FACE_SIZE ? 0 : facePixel(bi, X, Y) >> 4;
        return (g(x0, y0) * (1 - a) + g(x0 + 1, y0) * a) * (1 - c) + (g(x0, y0 + 1) * (1 - a) + g(x0 + 1, y0 + 1) * a) * c;
      })));
    return list;
  });
  return bank;
}

export const RARITY = { Common: [198, 140, 60], Rare: [235, 236, 242], Epic: [252, 220, 25], Legendary: [80, 235, 230], Mythic: [200, 172, 246], Event: [165, 232, 110] };
const hueGap = (a, b) => { const d = Math.abs(a - b) % 360; return Math.min(d, 360 - d); };
function rarityCost([r, g, b]) {
  const [h, s, v] = hsv(r, g, b), k = x => Math.max(0, x);
  return {
    Rare: k(s - .07) * 6,
    Epic: hueGap(h, 53) / 28 + k(.5 - s) * 3 + k(.72 - v) * 1.5,
    Common: hueGap(h, 36) / 14 + k(.4 - s) * 3 + k(v - .92) * 2,
    Event: hueGap(h, 93) / 28 + k(.25 - s) * 3,
    Legendary: hueGap(h, 178) / 30 + k(.25 - s) * 3,
    Mythic: hueGap(h, 264) / 40 + k(.1 - s) * 6,
  };
}

export const MUTATIONS = { 'Ability Rate': [184, 165, 237], 'Attack': [232, 58, 54], 'Convert Rate': [254, 202, 65], 'Critical Chance': [71, 207, 114], 'Energy': [172, 140, 88], 'Gather Amount': [206, 255, 128], 'Instant Conversion': [243, 254, 30], 'Movespeed': [79, 184, 240] };

function patch(img, H, c, r, W = N, D = N, box = [-1, -1, 1, 1]) {
  const [cx, cy] = center(c, r), P = new Float32Array(W * D * 3);
  const [ax] = project(H, cx - .5, cy), [bx] = project(H, cx + .5, cy), k = Math.max(1, Math.min(4, Math.round((bx - ax) * (box[2] - box[0]) / W)));
  for (let i = 0; i < W * D; i++) {
    let R = 0, G = 0, B = 0;
    for (let a = 0; a < k; a++) for (let b = 0; b < k; b++) {
      const x = box[0] + ((i % W) + (a + .5) / k) / W * (box[2] - box[0]), y = box[1] + ((i / W | 0) + (b + .5) / k) / D * (box[3] - box[1]);
      const [u, v] = project(H, cx + x, cy + y), fx = u - .5, fy = v - .5, x0 = Math.floor(fx), y0 = Math.floor(fy), p = fx - x0, q = fy - y0;
      for (const [X, Y, w] of [[x0, y0, (1 - p) * (1 - q)], [x0 + 1, y0, p * (1 - q)], [x0, y0 + 1, (1 - p) * q], [x0 + 1, y0 + 1, p * q]]) {
        const o = (Math.max(0, Math.min(img.h - 1, Y)) * img.w + Math.max(0, Math.min(img.w - 1, X))) * 4;
        R += img.d[o] * w; G += img.d[o + 1] * w; B += img.d[o + 2] * w;
      }
    }
    P[i * 3] = R / k / k; P[i * 3 + 1] = G / k / k; P[i * 3 + 2] = B / k / k;
  }
  return P;
}
const px = (P, i) => [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]];
const gap = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

function background(P) {
  // Densest colour in the slot: the flat fill behind the face.
  // Dark pixels are skipped when possible, or Vector's black triangle would win.
  const all = FACE_ZONE.map(i => px(P, i)), light = all.filter(p => Math.max(...p) > 95);
  const pts = light.length > all.length * .12 ? light : all;
  const densest = from => {
    let best, n = -1;
    for (let i = 0; i < from.length; i += 3) { let k = 0; for (let j = 0; j < from.length; j += 2) if (gap(from[i], from[j]) < 26) k++; if (k > n) { n = k; best = from[i]; } }
    const near = from.filter(p => gap(p, best) < 30);
    return { bg: [0, 1, 2].map(k => near.reduce((s, p) => s + p[k], 0) / near.length), flat: near.length / pts.length };
  };
  // Ninja and Cobalt have faces bigger than the fill, so runner-up colours are tried as well.
  const out = [densest(pts)]; let rest = pts;
  let last = out[0].bg;
  while (out.length < 3) {
    const prev = last;
    rest = rest.filter(p => gap(p, prev) > 50);
    if (rest.length < pts.length * .1) break;
    const next = densest(rest); if (next.flat < .08) break;
    last = next.bg;
    const [h, s] = hsv(...next.bg); if (h > 54 && h < 68 && s > .5) continue; // that's the gifted rim, not a fill
    out.push(next);
  }
  return out;
}

// Bright pixels of the level number: they sit between two dark outline pixels.
function levelStrokes(level) {
  const strokes = [];
  for (let Y = 0; Y < DH; Y++) for (let X = 0; X < DW; X++) {
    const p = px(level, Y * DW + X), hi = Math.max(...p); if (hi < 90) continue;
    let L = 0;
    for (const [dx, dy] of [[1, 0], [0, 1], [1, 1], [1, -1]]) {
      const dark = s => { for (let k = 2; k <= 9; k++) { const x = X + dx * k * s, y = Y + dy * k * s; if (x < 0 || y < 0 || x >= DW || y >= DH) return 0; if (Math.max(...px(level, y * DW + x)) < Math.min(165, hi * .7)) return 1; } return 0; };
      if (dark(1) && dark(-1)) L++;
    }
    if (L) strokes.push(p);
  }
  return strokes;
}

export function readSlot(P, level) {
  const fills = background(P), { bg, flat } = fills[0], lum = .3 * bg[0] + .59 * bg[1] + .11 * bg[2];
  const [bh, bs] = hsv(...bg);
  if (flat > .9 && lum < 125 && (bs > .3 && bh > 20 && bh < 65 || lum < 60)) return { bee: null, gifted: false, mut: '', sure: .9, bg };
  const T = templates(), scores = new Float64Array(BEES.length).fill(-9);
  for (const { bg } of fills) {
    const [fh, fs] = hsv(...bg), yellow = fh > 25 && fh < 70 && fs > .4;
    const face = unit(FACE_ZONE.map(i => {
      const p = px(P, i), [h, s, v] = hsv(...p);
      return !yellow && h > 50 && h < 68 && s > .5 && v > .8 ? 0 : Math.min(140, gap(p, bg)); // ignore the gifted rim
    })), cost = rarityCost(bg);
    let red = 0, blue = 0, dark = 0;
    for (const i of FACE_ZONE) {
      const p = px(P, i); if (gap(p, bg) < 60) continue;
      if (p[0] > p[2] + 60 && p[0] > p[1] + 55) red++; else if (p[2] > p[0] + 45) blue++; else if (Math.max(...p) < 125) dark++;
    }
    const n = red + blue + dark || 1, ink = { red: red / n, blue: blue / n, dark: dark / n };
    BEES.forEach((b, i) => {
      let m = -1;
      for (const t of T[i]) { let s = 0; for (let k = 0; k < t.length; k++) s += t[k] * face[k]; if (s > m) m = s; }
      scores[i] = Math.max(scores[i], m - .45 * Math.min(1.6, cost[b.rarity]) + .22 * ink[b.ink]);
    });
  }
  const rank = BEES.map((b, i) => ({ bee: b.name, s: scores[i] })).sort((a, b) => b.s - a.s);

  // Gifted slots have a bright lemon rim just inside the frame.
  let glow = 0;
  const lemon = bh > 43 && bh < 56 && bs > .5 ? Math.min(58, Math.max(56.5, bh + 5)) : 55; // Epic slots are yellow themselves
  for (const ray of RAYS) if (ray.some(i => { const [h, s, v] = hsv(...px(P, i)); return h >= lemon && h <= 68 && s > .45 && v > .86; })) glow++;
  glow /= RAYS.length;

  // Mutated bees have a coloured level number: look at bright strokes hugging the number's dark outline.
  const strokes = levelStrokes(level);
  let mut = '', tint = null, share = 1;
  if (strokes.length >= 25) {
    share = strokes.filter(p => { const [, s, v] = hsv(...p); return s < .2 && v > .8; }).length / strokes.length;
    if (share < .12) {
      const own = strokes.filter(p => hsv(...p)[1] > .25), clear = own.filter(p => gap(p, bg) > 30), use = clear.length > own.length * .35 ? clear : own;
      use.sort((a, b) => { const p = hsv(...a), q = hsv(...b); return q[1] * q[2] - p[1] * p[2]; });
      const vivid = use.slice(0, Math.ceil(use.length * .5));
      if (vivid.length > 8) {
        tint = [0, 1, 2].map(k => vivid.map(p => p[k]).sort((a, b) => a - b)[vivid.length >> 1]);
        const [h, s] = hsv(...tint); let d = 1e9;
        for (const m in MUTATIONS) { const q = hsv(...MUTATIONS[m]), e = hueGap(h, q[0]) / 14 + Math.abs(s - q[1]) + gap(tint, MUTATIONS[m]) / 250; if (e < d) { d = e; mut = m; } }
      }
    }
  }
  return { bee: rank[0].bee, gifted: glow > (lemon > 55 ? .5 : .4), mut, sure: Math.max(0, Math.min(1, (rank[0].s - rank[1].s) * 5)), alt: rank.slice(1, 4).map(r => r.bee), glow, tint, share, strokes: strokes.length, bg, score: rank[0].s };
}

export function readHive(img, grid) {
  const H = gridFrom(grid.corners, grid.rows), slots = grid.slots.map((open, i) => open ? {
    face: patch(img, H, ...cr(i)), level: patch(img, H, ...cr(i), DW, DH, [-1.02, -.24, -.2, .44]) } : null);
  // Most level numbers are pure white, which tells us the lighting of the shot.
  const whites = [];
  for (const s of slots) if (s) {
    const st = levelStrokes(s.level); if (st.length < 25) continue;
    st.sort((a, b) => a[0] + a[1] + a[2] - b[0] - b[1] - b[2]);
    const p = st[Math.floor(st.length * .8)]; if (hsv(...p)[1] < .3) whites.push(p);
  }
  if (whites.length >= 5) {
    const gain = [0, 1, 2].map(k => Math.max(.9, Math.min(2.2, 250 / whites.map(p => p[k]).sort((a, b) => a - b)[whites.length >> 1])));
    for (const s of slots) if (s) for (const P of [s.face, s.level]) for (let i = 0; i < P.length; i++) P[i] = Math.min(255, P[i] * gain[i % 3]);
  }
  return slots.map(s => s ? { open: true, ...readSlot(s.face, s.level) } : { open: false, bee: null, gifted: false, mut: '', sure: 1 });
}
