// node test/planner.test.mjs            everything
// node test/planner.test.mjs rank|auto0|auto1   one independent part
import assert from 'node:assert/strict';
import { COMBOS, BEES } from '../src/data.js';
import { idx } from '../src/scan.js';
import * as P from '../src/plan.js';
import { truth } from './my-hive.mjs';

const hive = truth(), on = P.activeCombos(hive);
const replay = (h, steps) => { h = P.copyHive(h); for (const s of steps) {
  if (s.do === 'swap') { assert.equal(h[s.a].bee, s.beeA.bee); assert.equal(h[s.b].bee, s.beeB.bee); [h[s.a], h[s.b]] = [h[s.b], h[s.a]]; }
  if (s.do === 'get') { assert.equal(h[s.at].bee, s.old.bee); h[s.at] = { open: true, bee: s.bee, gifted: false, mut: '' }; }
  if (s.do === 'gift') { assert.ok(!h[s.at].gifted); h[s.at].gifted = true; }
  if (s.do === 'mutate') h[s.at].mut = s.mut;
} return h; };
const count = (h, b) => h.filter(s => s.bee === b).length;

// 1. Every combo, placed exactly as listed, is recognised; mirrored it is not.
for (const c of COMBOS) {
  const h = Array.from({ length: 50 }, () => ({ open: true, bee: 'Basic', gifted: false, mut: '' }));
  c.cells.forEach(([b, x, y, g]) => h[idx(x, y)] = { open: true, bee: b, gifted: !!g, mut: c.mut });
  assert.ok(P.spots(c, h).some(s => s.every((i, k) => h[i].bee === c.cells[k][0])), c.name);
}
{ const h = Array.from({ length: 50 }, () => ({ open: true, bee: 'Basic', gifted: false, mut: '' })); // Battle Momentum is Lion / Ninja / Hasty from the top
  ['Hasty', 'Ninja', 'Lion'].forEach((b, k) => h[idx(3, k + 2)].bee = b); assert.ok(P.activeCombos(h).some(a => a.combo.name === 'Battle Momentum'));
  ['Lion', 'Ninja', 'Hasty'].forEach((b, k) => h[idx(3, k + 2)].bee = b); assert.ok(!P.activeCombos(h).some(a => a.combo.name === 'Battle Momentum')); }

const part = process.argv[2] || 'all', wants = p => part === 'all' || part === p;
// 2. Plans on the real hive: replaying the steps builds the combo, using no more rerolls than bees missing.
let saved = 0, t = Date.now();
if (wants('rank')) {
const rank = P.rankAll(hive, on); const ms = Date.now() - t;
for (const p of rank) {
  const h = replay(hive, p.steps); assert.deepEqual(h, p.after);
  p.cells.forEach((i, k) => { const n = P.need(p.combo, k); assert.equal(h[i].bee, n.bee); if (n.gifted) assert.ok(h[i].gifted, p.combo.name); if (n.mut) assert.equal(h[i].mut, n.mut); });
  const c = {}; p.combo.cells.forEach(([b]) => c[b] = (c[b] || 0) + 1);
  const missing = Object.keys(c).reduce((s, b) => s + Math.max(0, c[b] - count(hive, b)), 0);
  if (!p.targets.some(t => t.combo !== p.combo)) assert.equal(p.gets, missing, p.combo.name); else assert.ok(p.gets >= missing);
  assert.ok(p.swaps <= p.targets.reduce((s, t) => s + t.cells.length, 0));
  if (p.withoutSwaps > p.gets) { saved++; }
}
console.log('active now:', on.map(a => a.combo.name).join(', ') || 'none'); console.log('ranked', rank.length, 'combos in', ms, 'ms; swapping saves rerolls on', saved, 'combos');
}
// 3. Smart search respects limits and never shares a bee.
for (const [n, lim] of [{ swaps: 5, gets: 0, gifts: 0, mutates: 0 }, { swaps: 30, gets: 2, gifts: 1, mutates: 0 }].entries()) {
  if (!wants('auto' + n)) continue;
  t = Date.now(); let best; for (const s of P.autoPlan(hive, lim)) best = s.best;
  const h = replay(hive, best.steps), cells = best.targets.flatMap(t => t.cells);
  assert.equal(new Set(cells).size, cells.length); assert.ok(best.swaps <= lim.swaps && best.gets <= lim.gets && best.gifts <= lim.gifts && best.mutates <= lim.mutates);
  const names = P.activeCombos(h, best.targets).map(a => a.combo.name); best.targets.forEach(t => assert.ok(names.includes(t.combo.name)));
  console.log('limits', JSON.stringify(lim), '->', best.targets.length, 'combos,', best.swaps, 'swaps,', best.gets, 'rerolls', Date.now() - t + 'ms\n  ', names.join(', '));
}
console.log('all checks passed');
