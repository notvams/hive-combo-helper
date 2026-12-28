// Draws the plan on top of the screenshot as SVG. Pure string building, no DOM.
import { center, project, cr } from './scan.js';
import { BEE } from './plan.js';

const S3 = Math.sqrt(3), f = n => (Math.round(n * 10) / 10).toString();
export const TINTS = ['#ff4fa3', '#ffffff', '#ff7a1a', '#39e6ff', '#b6ff3c', '#b18cff', '#ff5252', '#ffe14d', '#5b9dff', '#3dffb0', '#ff9ee5', '#d8c3a5'];
const RIMS = { Common: '#c68c3c', Rare: '#ebecf2', Epic: '#fcdc19', Legendary: '#50ebe6', Mythic: '#c8acf6', Event: '#a5e86e' };
export const MUT_HEX = { 'Ability Rate': '#b8a5ed', 'Attack': '#e83a36', 'Convert Rate': '#feca41', 'Critical Chance': '#47cf72', 'Energy': '#ac8c58', 'Gather Amount': '#ceff80', 'Instant Conversion': '#f3fe1e', 'Movespeed': '#4fb8f0' };
export const rarityHex = bee => RIMS[BEE[bee].rarity];
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

export function geometry(H) {
  const at = i => project(H, ...center(...cr(i)));
  const corner = (i, k, s = 1) => { const [x, y] = center(...cr(i)), a = k * Math.PI / 3; return project(H, x + Math.cos(a) * s, y + Math.sin(a) * s); };
  const size = i => { const [a] = corner(i, 0), [b] = corner(i, 3); return Math.abs(a - b) / 2; };
  const hex = (i, s = 1) => [0, 1, 2, 3, 4, 5].map(k => corner(i, k, s).map(f).join(',')).join(' ');
  return { at, corner, size, hex };
}

function outline(G, cells, s = 1) {
  // Only the edges not shared by two slots of the same combo.
  const key = (i, k) => { const [x, y] = center(...cr(i)), a = k * Math.PI / 3; return Math.round((x + Math.cos(a)) * 50) + '_' + Math.round((y + Math.sin(a)) * 50); };
  const edges = new Map();
  for (const i of cells) for (let k = 0; k < 6; k++) { const e = [key(i, k), key(i, (k + 1) % 6)].sort().join('|'); edges.set(e, edges.has(e) ? null : [i, k]); }
  return [...edges.values()].filter(Boolean).map(([i, k]) => { const a = G.corner(i, k, s), b = G.corner(i, (k + 1) % 6, s); return `M${f(a[0])} ${f(a[1])}L${f(b[0])} ${f(b[1])}`; }).join('');
}

function pill(x, y, text, size, fill, ink) {
  const w = text.length * size * .58 + size * .9, h = size * 1.45;
  return `<rect x="${f(x - w / 2)}" y="${f(y - h / 2)}" width="${f(w)}" height="${f(h)}" rx="${f(h / 2)}" fill="${fill}"/><text x="${f(x)}" y="${f(y + size * .35)}" font-size="${f(size)}" fill="${ink}" text-anchor="middle">${esc(text)}</text>`;
}
const disc = (x, y, r, text, fill, ink) => `<circle cx="${f(x)}" cy="${f(y)}" r="${f(r)}" fill="${fill}" stroke="#0b1d22" stroke-width="${f(r * .18)}"/><text x="${f(x)}" y="${f(y + r * .42)}" font-size="${f(r * 1.2)}" fill="${ink}" text-anchor="middle">${text}</text>`;

/** A slot redrawn with a different bee than the photo shows. */
function drawBee(G, i, s, face) {
  const [x, y] = G.at(i), R = G.size(i), w = R * 1.36;
  return `<polygon points="${G.hex(i, .97)}" fill="#e39a1c"/><polygon points="${G.hex(i, .86)}" fill="${s.gifted ? '#fdff3c' : '#a86c14'}"/><polygon points="${G.hex(i, .74)}" fill="${rarityHex(s.bee)}"/>` +
    `<image href="${face(s.bee)}" x="${f(x - w / 2 + R * .03)}" y="${f(y - w / 2 + R * .05)}" width="${f(w)}" height="${f(w)}"/>` +
    (s.mut ? `<circle cx="${f(x - R * .58)}" cy="${f(y)}" r="${f(R * .17)}" fill="${MUT_HEX[s.mut]}" stroke="#0b1d22" stroke-width="${f(R * .05)}"/>` : '');
}

function arrow(G, a, b, n, strong, badges) {
  const [x0, y0] = G.at(a), [x1, y1] = G.at(b), R = Math.min(G.size(a), G.size(b)), L = Math.hypot(x1 - x0, y1 - y0) || 1;
  const nx = -(y1 - y0) / L, ny = (x1 - x0) / L, side = nx > 0 ? 1 : -1, bend = Math.max(R * 1.7, Math.min(L * .28, R * 2.2)) * side;
  const mx = (x0 + x1) / 2 + nx * bend, my = (y0 + y1) / 2 + ny * bend;
  const pull = (x, y, d) => { const l = Math.hypot(mx - x, my - y) || 1; return [x + (mx - x) / l * d, y + (my - y) / l * d]; };
  const A = pull(x0, y0, R * .42), B = pull(x1, y1, R * .42);
  const head = (p, q) => { // arrowhead at p, pointing toward q
    const l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1, ux = (q[0] - p[0]) / l, uy = (q[1] - p[1]) / l, h = R * .44;
    return `${f(p[0] + ux * h * .5)},${f(p[1] + uy * h * .5)} ${f(p[0] - ux * h * .6 - uy * h * .62)},${f(p[1] - uy * h * .6 + ux * h * .62)} ${f(p[0] - ux * h * .6 + uy * h * .62)},${f(p[1] - uy * h * .6 - ux * h * .62)}`;
  };
  const d = `M${f(A[0])} ${f(A[1])}Q${f(mx)} ${f(my)} ${f(B[0])} ${f(B[1])}`, heads = [head(A, [x0, y0]), head(B, [x1, y1])];
  // Slide the number along the curve until it is clear of the other numbers.
  const on = t => [0, 1].map(k => A[k] * (1 - t) ** 2 + 2 * t * (1 - t) * [mx, my][k] + B[k] * t * t);
  const [cx, cy] = [.5, .38, .62, .27, .73].map(on).find(p => badges.every(q => Math.hypot(p[0] - q[0], p[1] - q[1]) > R * .85)) || on(.5);
  badges.push([cx, cy]);
  return `<g opacity="${strong ? 1 : .9}"><path d="${d}" fill="none" stroke="#0b1d22" stroke-width="${f(R * .3)}" stroke-linecap="round"/>` +
    heads.map(p => `<polygon points="${p}" fill="#0b1d22" stroke="#0b1d22" stroke-width="${f(R * .2)}" stroke-linejoin="round"/>`).join('') +
    `<path d="${d}" fill="none" stroke="#fff" stroke-width="${f(R * .15)}" stroke-linecap="round"/>` + heads.map(p => `<polygon points="${p}" fill="#fff"/>`).join('') +
    disc(cx, cy, R * .36, n, '#ffc53d', '#0b1d22') + '</g>';
}

/** Slots after the first `n` steps. */
export function hiveAt(hive, steps, n) {
  const h = hive.map(s => ({ ...s }));
  for (const s of steps.slice(0, n)) {
    if (s.do === 'swap') [h[s.a], h[s.b]] = [h[s.b], h[s.a]];
    else if (s.do === 'get') h[s.at] = { open: true, bee: s.bee, gifted: false, mut: '' };
    else if (s.do === 'gift') h[s.at].gifted = true;
    else h[s.at].mut = s.mut;
  }
  return h;
}
const same = (a, b) => a.bee === b.bee && a.gifted === b.gifted && a.mut === b.mut;
const WORD = { get: s => (s.by === 'jelly' ? 'Jelly: ' : 'Get: ') + s.bee, gift: () => 'Make gifted', mutate: s => s.mut };

/**
 * view: { photo, hive, plan, step (null = whole plan, k = that step only, steps.length = result), box, face, names, active, overlaps }
 */
export function drawOverlay(H, view) {
  const { photo, hive, plan, step = null, box, face, names, active = [], overlaps = [] } = view;
  const G = geometry(H), out = [], steps = plan ? plan.steps : [];
  const shown = plan && step !== null ? hiveAt(hive, steps, step) : hive;
  shown.forEach((s, i) => { if (s.open && s.bee && !same(s, photo[i])) out.push(drawBee(G, i, s, face)); });

  if (plan) {
    const done = step !== null && step >= steps.length, live = step === null ? steps : done ? [] : [steps[step]];
    const bright = new Set(plan.targets.flatMap(t => t.cells));
    for (const s of done ? steps : live) if (s.do === 'swap') { bright.add(s.a); bright.add(s.b); } else bright.add(s.at);
    const [x, y, w, h] = box;
    out.push(`<path fill-rule="evenodd" fill="#06161b" fill-opacity=".62" d="M${f(x)} ${f(y)}h${f(w)}v${f(h)}h${f(-w)}z${[...bright].map(i => 'M' + G.hex(i, 1.02).split(' ').join('L') + 'z').join('')}"/>`);
    for (const [k, o] of overlaps.entries()) out.push(`<path d="${outline(G, o.cells, 1.02)}" fill="none" stroke="${TINTS[(k + 3) % TINTS.length]}" stroke-width="${f(G.size(o.cells[0]) * .12)}" stroke-dasharray="${f(G.size(o.cells[0]) * .3)} ${f(G.size(o.cells[0]) * .22)}" stroke-linecap="round"/>`);
    plan.targets.forEach((t, k) => {
      const d = outline(G, t.cells, .98), R = G.size(t.cells[0]);
      out.push(`<path d="${d}" fill="none" stroke="#0b1d22" stroke-width="${f(R * .26)}" stroke-linecap="round"/><path d="${d}" fill="none" stroke="${TINTS[k % TINTS.length]}" stroke-width="${f(R * .15)}" stroke-linecap="round"/>`);
    });
    // What each slot has to end up as.
    plan.targets.forEach((t, k) => t.cells.forEach((i, j) => {
      const [px, py] = G.at(i), R = G.size(i);
      out.push(pill(px, py + R * .66, t.combo.cells[j][0] + (t.combo.cells[j][3] ? ' ★' : ''), R * .33, TINTS[k % TINTS.length], '#0b1d22'));
    }));
    // With long plans every arrow at once is a mess, so only a short plan shows them all.
    const crowd = step === null && steps.length > 6, badges = [];
    if (!crowd) live.forEach(s => { if (s.do === 'swap') out.push(arrow(G, s.a, s.b, steps.indexOf(s) + 1, step !== null, badges)); });
    const stack = {};
    live.forEach(s => {
      if (s.do === 'swap') return;
      const [px, py] = G.at(s.at), R = G.size(s.at), n = stack[s.at] = (stack[s.at] || 0) + 1;
      out.push(pill(px, py - R * (.72 - (n - 1) * .48), WORD[s.do](s), R * .32, s.do === 'mutate' ? MUT_HEX[s.mut] : s.do === 'gift' ? '#fdff3c' : '#ffc53d', '#0b1d22'));
    });
  } else {
    active.forEach((a, k) => out.push(`<path d="${outline(G, a.cells)}" fill="none" stroke="${TINTS[k % TINTS.length]}" stroke-width="${f(G.size(a.cells[0]) * .15)}" stroke-linecap="round"/>`));
    if (names) hive.forEach((s, i) => {
      if (!s.open) return; const [x, y] = G.at(i), R = G.size(i);
      if (s.sure < .2) out.push(`<polygon points="${G.hex(i, .92)}" fill="none" stroke="#ff4fa3" stroke-width="${f(R * .14)}"/>`);
      out.push(pill(x, y + R * .62, (s.bee || 'Empty') + (s.gifted ? ' ★' : ''), R * .31, '#0b1d22', s.sure < .2 ? '#ff9fcb' : '#fff'));
      if (s.mut) out.push(`<circle cx="${f(x + R * .6)}" cy="${f(y - R * .3)}" r="${f(R * .16)}" fill="${MUT_HEX[s.mut]}" stroke="#0b1d22" stroke-width="${f(R * .06)}"/>`);
    });
  }
  return `<g font-family="'Segoe UI', system-ui, sans-serif" font-weight="700">${out.join('')}</g>`;
}
