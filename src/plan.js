// Works out the cheapest way to build hive combos: which bees to swap, which to reroll, gift or mutate.
import { BEES, COMBOS } from './data.js';
import { COLS, ROWS, idx, cr, up } from './scan.js';

export const BEE = Object.fromEntries(BEES.map(b => [b.name, b]));
export const COMBO = Object.fromEntries(COMBOS.map(c => [c.id, c]));
const perRarity = {};
for (const b of BEES) perRarity[b.rarity] = (perRarity[b.rarity] || 0) + 1;

// Wiki odds per Royal Jelly, assuming bees of one rarity are equally likely.
const ODDS = { Rare: .70, Epic: .27, Legendary: .03 };
export function howToGet(bee) {
  const r = BEE[bee].rarity;
  if (ODDS[r]) return { by: 'jelly', jellies: Math.round(perRarity[r] / ODDS[r]) };
  return { by: r === 'Common' ? 'basic egg' : r === 'Mythic' ? 'mythic egg' : 'event egg' };
}
const GET = { Common: 150, Rare: 100, Epic: 130, Legendary: 220, Mythic: 900, Event: 1300 };
const GIFT = 250, MUTATE = 200, MOVE = 10;
const LOSE = { Common: 60, Rare: 0, Epic: 6, Legendary: 40, Mythic: 350, Event: 900 };

export const need = (combo, k) => ({ bee: combo.cells[k][0], gifted: !!combo.cells[k][3], mut: combo.mut });
const fits = (s, n) => s.bee === n.bee && (!n.gifted || s.gifted) && (!n.mut || s.mut === n.mut);
export const copyHive = h => h.map(s => ({ open: s.open, bee: s.bee, gifted: s.gifted, mut: s.mut }));

/** Every position of a combo on the open, filled slots. Combos can shift but not turn or flip. */
const spotCache = new Map();
export function spots(combo, hive) {
  let all = spotCache.get(combo.id);
  if (!all) {
    all = [];
    const [, c0, r0] = combo.cells[0], u0 = up(c0, r0);
    for (let c = 1; c <= COLS; c++) for (let r = 1; r <= ROWS; r++) {
      const dc = c - c0, du = up(c, r) - u0, cells = [];
      for (const [, x, y] of combo.cells) {
        const C = x + dc, R = (up(x, y) + du - (C % 2 ? 0 : 1)) / 2;
        if (C < 1 || C > COLS || R < 1 || R > ROWS || R % 1) break;
        cells.push(idx(C, R));
      }
      if (cells.length === combo.cells.length) all.push(cells);
    }
    spotCache.set(combo.id, all);
  }
  return all.filter(cells => cells.every(i => hive[i].open && hive[i].bee));
}

/** Combos lit up right now. Each works once and no bee can be in two. */
export function activeCombos(hive, already = []) {
  const used = new Set(), on = [];
  for (const a of already) if (a.cells.every((i, k) => fits(hive[i], need(a.combo, k)))) { on.push(a); a.cells.forEach(i => used.add(i)); }
  for (const combo of COMBOS) {
    if (on.some(a => a.combo === combo)) continue;
    const cells = spots(combo, hive).find(cells => cells.every((i, k) => !used.has(i) && fits(hive[i], need(combo, k))));
    if (cells) { on.push({ combo, cells }); cells.forEach(i => used.add(i)); }
  }
  return on;
}

/** Minimum-cost matching of rows to columns (rows <= columns). Returns the column of each row. */
function assign(cost) {
  const n = cost.length, m = cost[0].length, u = new Float64Array(n + 1), v = new Float64Array(m + 1), p = new Int32Array(m + 1), way = new Int32Array(m + 1);
  for (let i = 1; i <= n; i++) {
    p[0] = i; let j0 = 0;
    const min = new Float64Array(m + 1).fill(Infinity), used = new Uint8Array(m + 1);
    do {
      used[j0] = 1; const i0 = p[j0]; let d = Infinity, j1 = 0;
      for (let j = 1; j <= m; j++) if (!used[j]) {
        const c = cost[i0 - 1][j - 1] - u[i0] - v[j];
        if (c < min[j]) { min[j] = c; way[j] = j0; }
        if (min[j] < d) { d = min[j]; j1 = j; }
      }
      for (let j = 0; j <= m; j++) if (used[j]) { u[p[j]] += d; v[j] -= d; } else min[j] -= d;
      j0 = j1;
    } while (p[j0]);
    do { const j1 = way[j0]; p[j0] = p[j1]; j0 = j1; } while (j0);
  }
  const out = new Int32Array(n);
  for (let j = 1; j <= m; j++) if (p[j]) out[p[j] - 1] = j - 1;
  return out;
}

function worth(hive, i) {
  const s = hive[i];
  return LOSE[BEE[s.bee].rarity] + (s.gifted ? (hive.some((o, j) => j !== i && o.bee === s.bee && o.gifted) ? 220 : 320) : 0) + (s.mut ? 120 : 0);
}
function fillCost(s, n, value) {
  if (s.bee !== n.bee) return GET[BEE[n.bee].rarity] + value + (n.gifted ? GIFT : 0) + (n.mut ? MUTATE : 0);
  return (n.gifted && !s.gifted ? GIFT : 0) + (n.mut && s.mut !== n.mut ? MUTATE + (s.mut ? 40 : 0) : 0);
}

/** Swaps that bring bee `from[k]` to slot `to[k]`; each swap settles at least one slot. */
function swapList(to, from, order) {
  const at = {}, where = {}, out = [];
  const A = i => at[i] ?? i, W = b => where[b] ?? b;
  for (const k of order) {
    const a = W(from[k]), b = to[k]; if (a === b) continue;
    const x = A(a), y = A(b); out.push([a, b]);
    at[a] = y; at[b] = x; where[x] = b; where[y] = a;
  }
  return out;
}

/** Cheapest exact plan that puts every target ({combo, cells}) in place. */
export function solve(hive, targets, quick) {
  const to = [], needs = [];
  for (const t of targets) t.cells.forEach((i, k) => { to.push(i); needs.push(need(t.combo, k)); });
  const bees = []; hive.forEach((s, i) => { if (s.bee) bees.push(i); });
  const value = bees.map(i => worth(hive, i));
  const cost = to.map((cell, k) => bees.map((b, j) => fillCost(hive[b], needs[k], value[j]) + (b === cell ? 0 : MOVE)));
  const pick = assign(cost), from = [...pick].map(j => bees[j]);
  let total = 0; pick.forEach((j, k) => total += cost[k][j]);
  if (quick) return { total };

  // Bees that are interchangeable can be traded between slots when that saves a swap.
  const order = to.map((_, k) => k);
  let swaps = swapList(to, from, order);
  for (let go = true; go;) {
    go = false;
    for (let a = 0; a < to.length && !go; a++) for (let b = a + 1; b < to.length; b++) {
      const ja = pick[a], jb = pick[b];
      const base = (k, j) => cost[k][j] - (bees[j] === to[k] ? 0 : MOVE);
      if (base(a, jb) + base(b, ja) > base(a, ja) + base(b, jb)) continue;
      [from[a], from[b]] = [from[b], from[a]];
      const alt = swapList(to, from, order);
      if (alt.length < swaps.length) { swaps = alt; pick[a] = jb; pick[b] = ja; go = true; break; }
      [from[a], from[b]] = [from[b], from[a]];
    }
  }

  const before = activeCombos(hive);
  const attempt = order => {
    const steps = [], h = copyHive(hive); let on = before;
    const push = s => { steps.push(s); on = activeCombos(h, on); };
    for (const [a, b] of swapList(to, from, order)) {
      const s = { do: 'swap', a, b, beeA: { ...h[a] }, beeB: { ...h[b] } };
      [h[a], h[b]] = [h[b], h[a]]; push(s);
    }
    for (const k of order) {
      const i = to[k], n = needs[k], s = h[i];
      if (s.bee !== n.bee) { const old = { ...s }; h[i] = { open: true, bee: n.bee, gifted: false, mut: '' }; push({ do: 'get', at: i, bee: n.bee, old, ...howToGet(n.bee) }); }
      if (n.gifted && !h[i].gifted) { h[i].gifted = true; push({ do: 'gift', at: i, bee: n.bee }); }
      if (n.mut && h[i].mut !== n.mut) { const old = h[i].mut; h[i].mut = n.mut; push({ do: 'mutate', at: i, bee: n.bee, mut: n.mut, old }); }
    }
    return { steps, after: h, on };
  };
  const ids = targets.map(t => t.combo.id), blockedIn = r => ids.filter(id => !r.on.some(a => a.combo.id === id));
  let run = attempt(order), miss = blockedIn(run);
  // Another combo can light up halfway and lock a bee; a different order usually avoids that.
  for (let n = 0, seed = 11; miss.length && n < 60; n++) {
    const o = [...order]; for (let i = o.length - 1; i > 0; i--) { seed = seed * 16807 % 2147483647; const j = seed % (i + 1); [o[i], o[j]] = [o[j], o[i]]; }
    const r = attempt(o), m = blockedIn(r); if (m.length < miss.length && r.steps.length <= run.steps.length) { run = r; miss = m; }
  }
  const count = d => run.steps.filter(s => s.do === d).length;
  return {
    total, targets, steps: run.steps, after: run.after,
    swaps: count('swap'), gets: count('get'), gifts: count('gift'), mutates: count('mutate'),
    jellies: run.steps.reduce((s, x) => s + (x.jellies || 0), 0),
    before, end: run.on,
    lost: before.filter(b => !run.on.some(a => a.combo === b.combo)).map(b => b.combo),
    extra: run.on.filter(a => !ids.includes(a.combo.id) && !before.some(b => b.combo === a.combo)).map(a => a.combo),
    blocked: miss.map(id => COMBO[id]),
  };
}

const clash = (cells, used) => cells.some(i => used.has(i));

/** Best way to add one combo, keeping `kept` combos where they are if that costs nothing extra. */
export function planOne(hive, combo, kept = []) {
  const on = kept.find(k => k.combo === combo);
  const rest = kept.filter(k => k !== on), used = new Set(rest.flatMap(k => k.cells)), all = spots(combo, hive);
  if (!all.length) return null;
  const best = (list, base) => {
    let top = null;
    for (const cells of list) {
      const t = [...base, { combo, cells }], q = solve(hive, t, true).total;
      if (!top || q < top.q) top = { q, t };
    }
    return top;
  };
  const safe = best(all.filter(c => !clash(c, used)), rest), free = rest.length ? best(all, []) : null;
  const pick = !safe || free && free.q < safe.q - 60 ? free : safe;
  const plan = solve(hive, pick.t);
  // What it would take without moving anything: the point of swapping first.
  plan.withoutSwaps = Math.min(...all.map(cells => cells.filter((i, k) => hive[i].bee !== combo.cells[k][0]).length));
  plan.combo = combo; plan.cells = pick.t[pick.t.length - 1].cells;
  return plan;
}

export const rankAll = (hive, kept) => COMBOS.map(c => planOne(hive, c, kept)).filter(Boolean).sort((a, b) => a.total - b.total);

/** Several chosen combos at once, with no shared bees. Returns null when they cannot all fit. */
export function planMany(hive, combos, kept = []) {
  const list = [...new Set([...kept.map(k => k.combo), ...combos])].map(combo => ({ combo, all: spots(combo, hive) }));
  if (list.some(l => !l.all.length) || list.reduce((s, l) => s + l.combo.cells.length, 0) > hive.filter(s => s.bee).length) return null;
  list.sort((a, b) => b.combo.cells.length - a.combo.cells.length || a.all.length - b.all.length);
  let beam = [{ used: new Set(), t: [], q: 0 }];
  for (const { combo, all } of list) {
    const next = [], costs = all.map(cells => cells.reduce((s, i, k) => s + (fits(hive[i], need(combo, k)) ? 0 : hive[i].bee === combo.cells[k][0] ? 8 : 10), 0));
    for (const b of beam) all.forEach((cells, k) => { if (!clash(cells, b.used)) next.push({ b, cells, q: b.q + costs[k] }); });
    next.sort((a, b) => a.q - b.q);
    beam = next.slice(0, 500).map(({ b, cells, q }) => ({ used: new Set([...b.used, ...cells]), t: [...b.t, { combo, cells }], q }));
    if (!beam.length) return null;
  }
  let best = null;
  for (const b of beam.slice(0, 40)) { const q = solve(hive, b.t, true).total; if (!best || q < best.q) best = { q, t: b.t }; }
  return solve(hive, best.t);
}

export const FOCUS = {
  any: ['Most combos', null],
  red: ['Red hive', /\bred\b|flame|inferno|rage|strawberr/i],
  blue: ['Blue hive', /\bblue\b|bubble|balloon|tidal|frost|snow/i],
  white: ['White hive', /white|honey|gumm|goo\b|coconut|triangulate|bloom/i],
  attack: ['Attack', /attack|stinger|critical|crit\b/i],
  convert: ['Honey making', /convert|conversion|honey|capacity|nectar/i],
  bombs: ['Bombs & lobs', /bomb|\blob/i],
};
export const matches = (combo, focus) => !FOCUS[focus][1] || FOCUS[focus][1].test(combo.fx.join(' '));

/** Searches for the most valuable set of combos within the limits. Yields the best plan so far. */
export function* autoPlan(hive, limits, { focus = 'any', must = [], avoid = [], rounds = 40, per = 3500, seed = 5 } = {}) {
  const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  const have = {}; for (const s of hive) if (s.bee) { const h = have[s.bee] ||= { n: 0, g: 0, m: {} }; h.n++; if (s.gifted) h.g++; if (s.mut) h.m[s.mut] = (h.m[s.mut] || 0) + 1; }
  const usable = COMBOS.filter(c => !avoid.includes(c)).map(combo => {
    let short = 0, noJelly = 0; const cnt = {};
    for (const [b] of combo.cells) cnt[b] = (cnt[b] || 0) + 1;
    for (const b in cnt) { const s = Math.max(0, cnt[b] - (have[b]?.n || 0)); short += s; if (s && !ODDS[BEE[b].rarity]) noJelly += s; }
    const all = spots(combo, hive).map(cells => ({ combo, cells, off: cells.filter((i, k) => !fits(hive[i], need(combo, k))).length }));
    return { combo, short, noJelly, all, value: (must.includes(combo) ? 50 : 0) + (matches(combo, focus) ? 1 : .3) + .05 * (combo.cells.length - 3) };
  }).filter(u => u.all.length && u.short <= limits.gets && (!u.noJelly || must.includes(u.combo)));
  const val = Object.fromEntries(usable.map(u => [u.combo.id, u.value]));
  let tight = .75; // expected swaps per misplaced bee; varied between rounds
  const score = set => {
    const c = {}; let v = 0, off = 0;
    for (const t of set) { v += val[t.combo.id]; off += t.off; for (const [b, , , g] of t.combo.cells) { const x = c[b] ||= { n: 0, g: 0, m: {} }; x.n++; if (g) x.g++; if (t.combo.mut) x.m[t.combo.mut] = (x.m[t.combo.mut] || 0) + 1; } }
    let gets = 0, gifts = 0, muts = 0;
    for (const b in c) { const h = have[b] || { n: 0, g: 0, m: {} }; gets += Math.max(0, c[b].n - h.n); gifts += Math.max(0, c[b].g - h.g); for (const m in c[b].m) muts += Math.max(0, c[b].m[m] - (h.m[m] || 0)); }
    const over = Math.max(0, gets - limits.gets) + Math.max(0, gifts - limits.gifts) + Math.max(0, muts - limits.mutates) + .35 * Math.max(0, off * tight - limits.swaps);
    return v - 1.6 * over - .012 * off - .1 * gets - .1 * gifts - .1 * muts;
  };
  const start = activeCombos(hive).map(a => usable.find(u => u.combo === a.combo)?.all.find(p => p.cells.join() === a.cells.join())).filter(Boolean);
  let best = null; const seen = new Set();
  const judge = set => {
    const key = set.map(t => t.combo.id + t.cells[0]).sort().join(); if (seen.has(key) || !set.length) return; seen.add(key);
    const p = solve(hive, set);
    if (p.swaps > limits.swaps && set.length > 1) { const w = Math.max(...set.map(t => t.off)); judge(set.filter(t => t !== set.find(t => t.off === w))); return; }
    if (p.swaps > limits.swaps || p.gets > limits.gets || p.gifts > limits.gifts || p.mutates > limits.mutates || p.blocked.length) return;
    p.value = set.reduce((s, t) => s + val[t.combo.id], 0) - .004 * p.swaps - .05 * p.gets - .05 * (p.gifts + p.mutates);
    if (!best || p.value > best.value) best = p;
  };
  judge(start);
  if (usable.length) for (let r = 0; r < rounds; r++) {
    tight = [.65, .75, .85, 1][r % 4];
    let cur = r % 3 ? [] : [...start], s = score(cur); const pool = [];
    for (let i = 0; i < per; i++) {
      const T = .5 * (1 - i / per) + .01; let next;
      if (cur.length && rnd() < .15) { const k = rnd() * cur.length | 0; next = cur.filter((_, j) => j !== k); }
      else {
        const u = usable[rnd() * usable.length | 0]; let p = u.all[rnd() * u.all.length | 0];
        for (let k = 0; k < 2; k++) { const q = u.all[rnd() * u.all.length | 0]; if (q.off < p.off) p = q; }
        next = cur.filter(t => t.combo !== p.combo && !t.cells.some(i => p.cells.includes(i))); next.push(p);
      }
      const n = score(next);
      if (n >= s || rnd() < Math.exp((n - s) / T)) { cur = next; s = n; if (i > per * .5) pool.push([s, cur]); }
    }
    pool.sort((a, b) => b[0] - a[0]); pool.slice(0, 12).forEach(p => judge(p[1]));
    yield { best, done: (r + 1) / rounds };
  }
  return best;
}
