import { BEES, COMBOS, FACE_SIZE } from './data.js';
import { findGrid, readHive, gridFrom, cr, idx, facePixel, center } from './scan.js';
import { activeCombos, rankAll, planMany, autoPlan, FOCUS, matches } from './plan.js';
import { drawOverlay, geometry, rarityHex, MUT_HEX, TINTS } from './overlay.js';

const $ = s => document.querySelector(s), el = (t, props = {}, ...kids) => { const e = Object.assign(document.createElement(t), props); e.append(...kids.filter(k => k != null)); return e; };
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const many = (n, a, b = a + 's') => `${n} ${n === 1 ? a : b}`;
const STORE = 'hive-combo-helper';
const S = { img: null, url: '', grid: null, photo: null, hive: null, kept: [], rank: [], picks: [], plan: null, step: null, tab: 'check', editing: null, corners: false, open: null, best: null, busy: 0 };

/* ---- faces ---- */
const INK = { red: '#f3492d', blue: '#3b8ed1', dark: '#141417' }, faceUrl = {};
function face(name) {
  if (faceUrl[name]) return faceUrl[name];
  const b = BEES.findIndex(x => x.name === name), c = el('canvas', { width: FACE_SIZE, height: FACE_SIZE }), x = c.getContext('2d'), d = x.createImageData(FACE_SIZE, FACE_SIZE);
  const ink = [1, 3, 5].map(k => parseInt(INK[BEES[b].ink].slice(k, k + 2), 16)), two = name === 'Looker' || name === 'Carpenter';
  for (let v = 0; v < FACE_SIZE; v++) for (let u = 0; u < FACE_SIZE; u++) {
    const p = facePixel(b, u, v), o = (v * FACE_SIZE + u) * 4, l = (p & 15) / 15;
    for (let k = 0; k < 3; k++) d.data[o + k] = two ? l * 255 : ink[k];
    d.data[o + 3] = (p >> 4) * 17;
  }
  x.putImageData(d, 0, 0);
  return faceUrl[name] = c.toDataURL();
}
const HEX = '50,3 97,3 120,43 97,83 50,83 27,43';
const token = (bee, gifted, mut) => `<svg class="token" viewBox="25 0 97 86" aria-hidden="true"><polygon points="${HEX}" fill="${gifted ? '#fdff3c' : '#b87a1b'}"/><polygon points="54,10 93,10 112,43 93,76 54,76 35,43" fill="${rarityHex(bee)}"/><image href="${face(bee)}" x="42" y="12" width="63" height="63"/>${mut ? `<circle cx="38" cy="43" r="9" fill="${MUT_HEX[mut]}" stroke="#0b1d22" stroke-width="3"/>` : ''}</svg>`;

function shape(combo) {
  const pts = combo.cells.map(([, c, r]) => center(c, r)), xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
  const x0 = Math.min(...xs) - 1.05, y0 = Math.min(...ys) - .92, w = Math.max(...xs) - x0 + 1.05, h = Math.max(...ys) - y0 + .92;
  const hex = (x, y, s) => [0, 1, 2, 3, 4, 5].map(k => `${(x + Math.cos(k * Math.PI / 3) * s).toFixed(2)},${(y + Math.sin(k * Math.PI / 3) * s).toFixed(2)}`).join(' ');
  return `<svg class="shape" viewBox="${x0} ${y0} ${w} ${h}" style="aspect-ratio:${w}/${h}" aria-hidden="true">${combo.cells.map(([b, , , g], i) => { const [x, y] = pts[i];
    return `<polygon points="${hex(x, y, .97)}" fill="${g ? '#fdff3c' : '#b87a1b'}"/><polygon points="${hex(x, y, .8)}" fill="${rarityHex(b)}"/><image href="${face(b)}" x="${x - .66}" y="${y - .63}" width="1.36" height="1.36"/>${combo.mut ? `<circle cx="${x - .68}" cy="${y}" r=".2" fill="${MUT_HEX[combo.mut]}" stroke="#0b1d22" stroke-width=".07"/>` : ''}`; }).join('')}</svg>`;
}

/** Plain words for gifted / mutated / normal. */
function rule(combo) {
  const n = combo.cells.length, g = combo.cells.filter(c => c[3]), names = [...new Set(g.map(c => c[0]))];
  const out = [];
  if (g.length === n) out.push(`All ${n} must be gifted`);
  else if (g.length) out.push(`${names.join(' and ')} must be gifted, the rest can be normal`);
  if (combo.mut) out.push(`${g.length ? 'and all' : 'All'} ${n} need the ${combo.mut} mutation`);
  if (!out.length) return 'Normal, gifted or mutated all work';
  if (!g.length) out.push('normal or gifted both work');
  return out.join(', ');
}
function costText(p) {
  if (S.kept.some(k => k.combo === p.combo)) return ['Active now'];
  const o = [];
  if (p.swaps) o.push(many(p.swaps, 'swap'));
  if (p.gets) o.push(many(p.gets, 'new bee'));
  if (p.gifts) o.push(`${p.gifts} to gift`);
  if (p.mutates) o.push(`${p.mutates} to mutate`);
  return o.length ? o : ['Ready'];
}
const where = i => { const [c, r] = cr(i); let top = 0; for (let k = 1; k <= 10; k++) if (S.hive[idx(c, k)].open) top = k; const n = top - r + 1; return `column ${c}, ${n}${n % 10 === 1 && n !== 11 ? 'st' : n % 10 === 2 && n !== 12 ? 'nd' : n % 10 === 3 && n !== 13 ? 'rd' : 'th'} from top`; };
const label = s => (s.gifted ? 'gifted ' : '') + s.bee;

function stepText(s) {
  if (s.do === 'swap') return [`Swap ${label(s.beeA)} with ${label(s.beeB)}`, `${where(s.a)} and ${where(s.b)}`];
  if (s.do === 'gift') return [`Make this ${s.bee} gifted`, `${where(s.at)}. A Star Treat does it.`];
  if (s.do === 'mutate') return [`Give this ${s.bee} the ${s.mut} mutation`, `${where(s.at)}.${s.old ? ` It has ${s.old} now, which would be replaced.` : ''}`];
  if (s.by === 'jelly') return [`Royal Jelly the ${label(s.old)} until it is ${s.bee}`, `${where(s.at)}. About ${s.jellies} jellies on average.`];
  return [`Replace the ${label(s.old)} with ${s.bee}`, `${where(s.at)}. Needs ${s.by === 'event egg' ? `a ${s.bee} Bee egg; Royal Jelly can't make event bees` : s.by === 'mythic egg' ? 'a Mythic Egg; Royal Jelly almost never gives mythics' : 'a Basic Egg; Royal Jelly never gives Basic Bee'}.`];
}

/* ---- picture and overlay ---- */
function box() {
  const H = gridFrom(S.grid.corners, S.grid.rows), G = geometry(H), xs = [], ys = [];
  S.grid.slots.forEach((o, i) => { if (o) for (let k = 0; k < 6; k++) { const p = G.corner(i, k); xs.push(p[0]); ys.push(p[1]); } });
  const m = G.size(0) * (S.corners ? 2.4 : 1.1), x0 = Math.max(0, Math.min(...xs) - m), y0 = Math.max(0, Math.min(...ys) - m);
  return [x0, y0, Math.min(S.img.w, Math.max(...xs) + m) - x0, Math.min(S.img.h, Math.max(...ys) + m) - y0];
}
function overlapsOf(plan) {
  if (!plan || !plan.combo || !$('#overlap').checked) return [];
  const mine = new Set(plan.cells);
  return S.rank.filter(p => p.combo !== plan.combo && p.cells.some(i => mine.has(i)) && !p.gets && !p.gifts && !p.mutates).slice(0, 2);
}
function svgMarkup() {
  const b = box(), H = gridFrom(S.grid.corners, S.grid.rows);
  return { b, inner: `<image href="${S.url}" x="0" y="0" width="${S.img.w}" height="${S.img.h}"/>` + drawOverlay(H, { photo: S.photo, hive: S.hive, plan: S.tab === 'check' ? null : S.plan, step: S.step, box: b, face, names: S.tab === 'check', active: S.kept, overlaps: overlapsOf(S.plan) }) };
}
function drawStage() {
  if (!S.grid) return;
  const { b, inner } = svgMarkup(), H = gridFrom(S.grid.corners, S.grid.rows), G = geometry(H), R = G.size(0);
  let extra = '';
  if (S.corners) extra = S.grid.corners.map((p, k) => `<circle class="grip" data-k="${k}" cx="${p[0]}" cy="${p[1]}" r="${R * .42}" fill="#ff4fa3" stroke="#fff" stroke-width="${R * .1}"/>`).join('') + S.grid.slots.map((o, i) => o ? `<polygon points="${G.hex(i)}" fill="none" stroke="#fff" stroke-width="${R * .06}" pointer-events="none"/>` : '').join('');
  else if (S.tab === 'check') extra = S.hive.map((s, i) => s.open ? `<polygon class="hit" data-i="${i}" tabindex="0" role="button" aria-label="${s.bee || 'Empty'}, ${where(i)}. Edit" points="${G.hex(i)}"/>` : '').join('');
  $('#stage').innerHTML = `<svg viewBox="${b.join(' ')}" xmlns="http://www.w3.org/2000/svg">${inner}${extra}</svg>`;
}

function player() {
  const p = S.plan, n = p ? p.steps.length : 0, box = $('#player');
  box.hidden = !p || S.tab === 'check' || !n; if (box.hidden) return;
  $('#where').textContent = S.step === null ? 'Whole plan' : S.step >= n ? 'Finished hive' : `Step ${S.step + 1} of ${n}`;
  $('#prev').disabled = S.step === null; $('#next').disabled = S.step !== null && S.step >= n;
}
function go(step) { S.step = step; drawStage(); player(); document.querySelectorAll('.step').forEach((e, k) => e.classList.toggle('on', k === step)); document.querySelector('.step.on')?.scrollIntoView({ block: 'nearest' }); }

/* ---- side panel ---- */
function stepsList(p) {
  const ol = el('ol', { className: 'steps' });
  p.steps.forEach((s, k) => {
    const [a, b] = stepText(s), btn = el('button', { className: 'step' + (S.step === k ? ' on' : ''), type: 'button', onclick: () => go(S.step === k ? null : k) }, el('b', { textContent: k + 1 }), el('span', {}, el('strong', { textContent: a }), el('small', { textContent: b[0].toUpperCase() + b.slice(1) })));
    ol.append(el('li', {}, btn));
  });
  return ol;
}
function planNotes(p) {
  const out = [], say = (t, warn) => out.push(el('p', { className: warn ? 'note warn' : 'note', textContent: t }));
  if (p.combo && p.withoutSwaps > p.gets && p.withoutSwaps > 1) say(p.gets ? `Swapping first means only ${many(p.gets, 'bee')} to replace instead of ${p.withoutSwaps}.` : `You already own every bee. Without swapping you would have to replace ${p.withoutSwaps}.`);
  const g = p.steps.find(s => s.do === 'get');
  const prized = p.steps.filter(s => s.do === 'get' && (s.old.gifted || s.old.mut)).map(s => label(s.old));
  if (prized.length) say(`You would lose your ${prized.join(' and ')}.`, true);
  else if (g && p.combo && p.gets === 1 && p.withoutSwaps === 1 && p.swaps) say(`The ${label(g.old)} gets replaced because it is your cheapest bee to lose.`);
  if (p.lost.length) say(`This breaks ${p.lost.map(c => c.name).join(', ')}, which you have now.`, true);
  if (p.blocked.length) say(`Another combo may grab a bee first and block ${p.blocked.map(c => c.name).join(', ')}. If it doesn't light up, move the other combo's bee away and back.`, true);
  if (p.extra.length) say(`Also lights up ${p.extra.map(c => c.name).join(', ')}.`);
  if (p.combo) {
    const mine = new Set(p.cells), o = S.rank.filter(q => q.combo !== p.combo && !q.gets && !q.gifts && !q.mutates && q.cells.some(i => mine.has(i))).slice(0, 3);
    if (o.length) say(`Uses the same slots as ${o.map(q => q.combo.name).join(', ')}. A bee counts for one combo only, so add both to your plan and they get separate slots.`);
  }
  return out;
}
const doneButton = p => el('button', { className: 'quiet', type: 'button', textContent: "I've done these steps", onclick: () => { S.hive = p.after.map(s => ({ ...s, sure: 1 })); S.picks = []; S.best = null; recompute(); toast('Hive updated. The next plan starts from here.'); } });

function comboCard(p) {
  const c = p.combo, on = S.open === c.id, cost = costText(p), active = cost[0] === 'Active now';
  const card = el('article', { className: 'card' + (on ? ' on' : '') });
  const head = el('button', { className: 'head', type: 'button', onclick: () => { S.open = on ? null : c.id; S.plan = on ? null : p; S.step = firstView(S.plan); renderPanel(); drawStage(); player(); } });
  head.setAttribute('aria-expanded', on);
  head.innerHTML = `${shape(c)}<span class="txt"><strong>${esc(c.name)}</strong><small>${esc(rule(c))}</small><span class="cost${active ? ' live' : !p.gets && !p.gifts && !p.mutates ? ' easy' : ''}">${cost.map(esc).join(', ')}</span></span>`;
  card.append(head);
  if (on) {
    const picked = S.picks.includes(c);
    card.append(el('div', { className: 'body' }, el('p', { className: 'fx', textContent: c.fx.join('. ') + '.' }), ...planNotes(p), p.steps.length ? stepsList(p) : null,
      el('div', { className: 'row' }, active ? null : el('button', { type: 'button', textContent: picked ? 'Remove from my plan' : 'Add to my plan', onclick: () => { S.picks = picked ? S.picks.filter(x => x !== c) : [...S.picks, c]; save(); renderPanel(); toast(picked ? 'Removed from your plan' : 'Added to your plan'); } }), p.steps.length ? doneButton(p) : null)));
  }
  return card;
}

const filter = { q: '', cost: 'all', focus: 'any' };
function combosPanel(root) {
  const bar = el('div', { className: 'filters' });
  const q = el('input', { type: 'search', placeholder: 'Combo or bee name', value: filter.q, oninput: e => { filter.q = e.target.value; list(); } }); q.setAttribute('aria-label', 'Search combos');
  const sel = (opts, key, name) => { const s = el('select', { onchange: e => { filter[key] = e.target.value; list(); } }, ...opts.map(([v, t]) => el('option', { value: v, textContent: t, selected: filter[key] === v }))); s.setAttribute('aria-label', name); return s; };
  bar.append(q, sel([['all', 'Any cost'], ['swap', 'Swaps only'], ['one', 'Up to 1 new bee'], ['nogift', 'No gifting or mutating']], 'cost', 'Cost'), sel(Object.entries(FOCUS).map(([k, v]) => [k, k === 'any' ? 'Any bonus' : v[0]]), 'focus', 'Bonus type'));
  const holder = el('div', { className: 'cards' });
  const list = () => {
    const w = filter.q.trim().toLowerCase();
    const hits = S.rank.filter(p => (!w || p.combo.name.toLowerCase().includes(w) || p.combo.cells.some(c => c[0].toLowerCase().includes(w))) && matches(p.combo, filter.focus)
      && (filter.cost === 'all' || (filter.cost === 'nogift' ? !p.gifts && !p.mutates : filter.cost === 'swap' ? !p.gets && !p.gifts && !p.mutates : p.gets <= 1 && !p.gifts && !p.mutates)));
    holder.replaceChildren(...(hits.length ? hits.map(comboCard) : [el('p', { className: 'note', textContent: 'No combo matches. Try a different cost or bonus.' })]));
  };
  root.append(bar, holder); list();
}

const limits = { swaps: 12, gets: 1, gifts: 0, mutates: 0 }; let focus = 'any';
function planPanel(root) {
  const slider = (key, max, name) => { const o = el('output', { textContent: limits[key] }); return el('label', { className: 'slider' }, el('span', { textContent: name }), o, el('input', { type: 'range', min: 0, max, value: limits[key], oninput: e => { limits[key] = +e.target.value; o.textContent = e.target.value; } })); };
  root.append(el('p', { className: 'lead', textContent: 'Set what you can spend and get the best set of combos that fit together.' }), slider('swaps', 45, 'Slot-Swappers'), slider('gets', 8, 'Bees to replace (Royal Jelly)'), slider('gifts', 8, 'Bees to make gifted'), slider('mutates', 12, 'Bees to mutate'));
  const f = el('select', { onchange: e => focus = e.target.value }, ...Object.entries(FOCUS).map(([k, v]) => el('option', { value: k, textContent: v[0], selected: focus === k })));
  root.append(el('label', { className: 'pick' }, el('span', { textContent: 'Prefer' }), f));
  if (S.picks.length) root.append(el('div', { className: 'chips' }, ...S.picks.map(c => el('button', { type: 'button', title: 'Remove', textContent: c.name + ' ×', onclick: () => { S.picks = S.picks.filter(x => x !== c); save(); renderPanel(); } }))));
  root.append(el('div', { className: 'row' }, el('button', { type: 'button', id: 'find', className: 'main', textContent: 'Find the best plan', onclick: search }), S.picks.length ? el('button', { type: 'button', textContent: `Only my ${many(S.picks.length, 'pick')}`, onclick: () => {
    const p = planMany(S.hive, S.picks, S.kept) || planMany(S.hive, S.picks);
    if (!p) return toast("Those combos can't all fit in your hive at once. Remove one.");
    S.best = p; showBest();
  } }) : null));
  const p = S.best; if (!p) return;
  root.append(el('h2', { textContent: `${many(p.targets.length, 'combo')}: ${[many(p.swaps, 'swap'), p.gets && many(p.gets, 'new bee'), p.gifts && p.gifts + ' to gift', p.mutates && p.mutates + ' to mutate'].filter(Boolean).join(', ')}` }));
  root.append(el('ul', { className: 'result' }, ...p.targets.map((t, k) => { const li = el('li'); li.innerHTML = `<i style="background:${TINTS[k % TINTS.length]}"></i><span><strong>${esc(t.combo.name)}</strong><small>${esc(t.combo.fx.join('. '))}</small><small>${esc(rule(t.combo))}</small></span>`; return li; })), ...planNotes(p), p.steps.length ? stepsList(p) : '', p.steps.length ? doneButton(p) : '');
}
// Long plans open on step 1, since every arrow at once is unreadable.
const firstView = p => p && p.steps.length > 6 ? 0 : null;
const showBest = () => { S.plan = S.best; S.step = firstView(S.plan); renderPanel(); drawStage(); player(); };
function search() {
  const mine = ++S.busy, b = $('#find'), must = [...S.picks]; b.disabled = true;
  const it = autoPlan(S.hive, limits, { focus, must, seed: 1 + Math.floor(Math.random() * 1e6) });
  const tick = () => {
    if (mine !== S.busy) return;
    const r = it.next();
    if (!r.done) { b.textContent = `Searching ${Math.round(r.value.done * 100)}%`; return setTimeout(tick); }
    S.best = r.value; b.disabled = false; b.textContent = 'Find the best plan';
    if (!S.best || !S.best.targets.length) return toast('Nothing fits those limits. Allow a few more swaps.');
    const missed = must.filter(c => !S.best.targets.some(t => t.combo === c));
    if (missed.length) toast(`No room within your limits for ${missed.map(c => c.name).join(', ')}.`);
    showBest();
  };
  b.textContent = 'Searching 0%'; setTimeout(tick);
}

function checkPanel(root) {
  const bees = S.hive.filter(s => s.bee), odd = S.hive.map((s, i) => [s, i]).filter(([s]) => s.open && s.sure < .2);
  root.append(el('h2', { textContent: `I read ${many(bees.length, 'bee')}, ${bees.filter(s => s.gifted).length} gifted and ${bees.filter(s => s.mut).length} mutated` }));
  root.append(el('p', { className: 'lead', textContent: 'Check the names on the picture. ★ means gifted and a coloured dot is a mutation. Click any slot to fix it.' }));
  if (odd.length) root.append(el('p', { className: 'note warn', textContent: `Not sure about ${odd.length === 1 ? 'this one' : 'these'}, outlined in pink:` }), el('div', { className: 'chips' }, ...odd.map(([s, i]) => el('button', { type: 'button', textContent: `${s.bee || 'Empty'}, ${where(i)}`, onclick: () => edit(i) }))));
  root.append(el('div', { className: 'row' }, el('button', { type: 'button', className: 'main', textContent: 'Looks right, show combos', onclick: () => tab('combos') }), el('button', { type: 'button', className: 'quiet', textContent: S.corners ? 'Done moving the grid' : 'Names are on the wrong slots', onclick: () => { S.corners = !S.corners; renderPanel(); drawStage(); } })));
  if (S.corners) {
    root.append(el('p', { className: 'note', textContent: 'Drag the pink dots onto the middle of the four corner slots: columns 1 and 5, top row and bottom row. Set how many rows the tallest column 1 to 5 grid has.' }));
    const s = el('select', { onchange: e => { S.grid.rows = +e.target.value; reread(true); } }, ...[5, 6, 7, 8, 9, 10].map(n => el('option', { value: n, textContent: n + ' rows', selected: n === S.grid.rows }))); s.setAttribute('aria-label', 'Rows'); root.append(s);
  }
  if (S.editing !== null) {
    const i = S.editing, h = S.hive[i], box = el('section', { className: 'editor' });
    const set = o => { const was = S.hive[i], sync = was.bee === S.photo[i].bee && was.gifted === S.photo[i].gifted && was.mut === S.photo[i].mut; S.hive[i] = { ...was, ...o, sure: 1 }; if (sync) S.photo[i] = { ...S.hive[i] }; recompute(); };
    const gift = el('input', { type: 'checkbox', checked: h.gifted, disabled: !h.bee, onchange: e => set({ gifted: e.target.checked }) });
    const mut = el('select', { disabled: !h.bee, onchange: e => set({ mut: e.target.value }) }, el('option', { value: '', textContent: 'No mutation (white number)' }), ...Object.keys(MUT_HEX).map(m => el('option', { value: m, textContent: m, selected: h.mut === m }))); mut.setAttribute('aria-label', 'Mutation');
    box.append(el('h3', { textContent: `${h.bee || 'Empty'}, ${where(i)}` }), el('div', { className: 'row' }, el('label', { className: 'tick' }, gift, 'Gifted'), mut, el('button', { type: 'button', className: 'quiet', textContent: 'Empty slot', onclick: () => set({ bee: null, gifted: false, mut: '' }) })));
    const grid = el('div', { className: 'bees' });
    for (const b of BEES) { const t = el('button', { type: 'button', className: b.name === h.bee ? 'on' : '', onclick: () => set({ bee: b.name, open: true }) }); t.innerHTML = token(b.name, h.gifted) + `<span>${b.name}</span>`; grid.append(t); }
    box.append(grid); root.append(box);
  }
}
function edit(i) { S.editing = i; S.corners = false; renderPanel(); drawStage(); $('.editor')?.scrollIntoView({ block: 'start', behavior: 'smooth' }); }

function renderPanel() {
  document.querySelectorAll('[data-tab]').forEach(b => b.setAttribute('aria-selected', b.dataset.tab === S.tab));
  $('#planCount').textContent = S.picks.length || '';
  const root = $('#panel'), top = root.scrollTop; root.replaceChildren();
  ({ check: checkPanel, combos: combosPanel, plan: planPanel })[S.tab](root); root.scrollTop = top;
  $('#overlapWrap').hidden = S.tab !== 'combos';
}
function tab(t) { S.tab = t; S.step = null; S.corners = false; if (t !== 'check') S.editing = null; S.plan = t === 'plan' ? S.best : t === 'combos' ? S.rank.find(p => p.combo.id === S.open) || null : null; S.step = firstView(S.plan); renderPanel(); $('#panel').scrollTop = 0; drawStage(); player(); }

/* ---- hive state ---- */
function recompute() {
  S.kept = activeCombos(S.hive); S.rank = rankAll(S.hive, S.kept); S.busy++;
  S.plan = S.tab === 'combos' ? S.rank.find(p => p.combo.id === S.open) || null : null; S.best = null; S.step = null;
  renderPanel(); drawStage(); player(); save();
}
function save() {
  try { localStorage.setItem(STORE, JSON.stringify({ url: S.url, w: S.img.w, h: S.img.h, grid: S.grid, photo: S.photo, hive: S.hive, picks: S.picks.map(c => c.id) })); } catch { /* storage full or off: the page still works, it just won't remember */ }
}
function toast(t) { const e = $('#toast'); e.textContent = t; e.classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(() => e.classList.remove('on'), 4500); }

function reread(manual) {
  if (manual) { const H = gridFrom(S.grid.corners, S.grid.rows); if (!H) return; S.grid.slots = Array.from({ length: 50 }, (_, i) => cr(i)[1] <= S.grid.rows && (cr(i)[1] <= 5 || S.grid.slots[i] || S.grid.manual)); S.grid.manual = true; }
  const read = readHive(S.img, S.grid).map(s => ({ open: s.open, bee: s.bee, gifted: s.gifted, mut: s.mut, sure: s.sure }));
  S.photo = read; S.hive = read.map(s => ({ ...s })); recompute();
}

async function load(src) {
  $('#drop').classList.add('busy'); $('#dropMsg').textContent = 'Reading your hive…';
  try {
    const im = new Image(); im.src = src; await im.decode(); await new Promise(r => setTimeout(r, 30));
    const k = Math.min(1, 2200 / Math.max(im.naturalWidth, im.naturalHeight)), c = el('canvas', { width: Math.round(im.naturalWidth * k), height: Math.round(im.naturalHeight * k) }), x = c.getContext('2d', { willReadFrequently: true });
    x.drawImage(im, 0, 0, c.width, c.height);
    const img = { w: c.width, h: c.height, d: x.getImageData(0, 0, c.width, c.height).data };
    let grid = findGrid(img); const found = !!grid && grid.quality > .5;
    if (!grid) { const w = img.w, h = img.h; grid = { corners: [[w * .3, h * .2], [w * .7, h * .2], [w * .3, h * .8], [w * .7, h * .8]], rows: 10, slots: Array(50).fill(true), manual: true }; }
    Object.assign(S, { img, url: c.toDataURL('image/jpeg', .92), grid, picks: [], open: null, editing: null, tab: 'check', corners: !found });
    document.body.classList.add('ready'); reread();
    if (!found) toast("Couldn't find the hive. Drag the pink dots onto its corner slots.");
  } catch { toast("Couldn't open that file. Use a PNG or JPG screenshot."); }
  $('#drop').classList.remove('busy'); $('#dropMsg').textContent = 'Drop a hive screenshot here';
}
const take = file => { if (!file || !file.type.startsWith('image/')) return toast('That is not a picture. Use a PNG or JPG screenshot.'); const r = new FileReader(); r.onload = () => load(r.result); r.readAsDataURL(file); };

async function picture() {
  const { b, inner } = svgMarkup(), k = Math.max(2, Math.min(4, 1600 / b[3]));
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${b.join(' ')}" width="${Math.round(b[2] * k)}" height="${Math.round(b[3] * k)}">${inner}</svg>`;
  const im = new Image(); im.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  try { await im.decode(); const c = el('canvas', { width: im.width, height: im.height }); c.getContext('2d').drawImage(im, 0, 0); el('a', { download: 'hive-plan.png', href: c.toDataURL('image/png') }).click(); toast('Picture saved'); } catch { toast("Couldn't save the picture. Take a screenshot instead."); }
}

/* ---- wiring ---- */
$('#file').onchange = e => { take(e.target.files[0]); e.target.value = ''; };
document.querySelectorAll('.browse').forEach(b => b.onclick = () => $('#file').click());
addEventListener('paste', e => { const f = [...e.clipboardData.files][0]; if (f) take(f); });
addEventListener('dragover', e => { e.preventDefault(); document.body.classList.add('drag'); });
addEventListener('dragleave', e => { if (!e.relatedTarget) document.body.classList.remove('drag'); });
addEventListener('drop', e => { e.preventDefault(); document.body.classList.remove('drag'); if (e.dataTransfer.files[0]) take(e.dataTransfer.files[0]); });
document.querySelectorAll('[data-tab]').forEach(b => b.onclick = () => tab(b.dataset.tab));
$('#next').onclick = () => go(S.step === null ? 0 : S.step + 1);
$('#prev').onclick = () => go(S.step ? S.step - 1 : null);
$('#result').onclick = () => go(S.step === S.plan.steps.length ? null : S.plan.steps.length);
$('#save').onclick = picture;
$('#overlap').onchange = drawStage;
addEventListener('keydown', e => { if ($('#player').hidden || /INPUT|SELECT/.test(e.target.tagName)) return; if (e.key === 'ArrowRight' && !$('#next').disabled) $('#next').click(); if (e.key === 'ArrowLeft' && !$('#prev').disabled) $('#prev').click(); });
$('#stage').onclick = e => { const i = e.target.dataset?.i; if (i !== undefined) edit(+i); };
$('#stage').onkeydown = e => { const i = e.target.dataset?.i; if (i !== undefined && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); edit(+i); } };
$('#stage').onpointerdown = e => {
  const k = e.target.dataset?.k; if (k === undefined) return; e.preventDefault();
  const svg = $('#stage svg'), m = svg.getScreenCTM().inverse();
  const move = v => { const p = new DOMPoint(v.clientX, v.clientY).matrixTransform(m); S.grid.corners[k] = [p.x, p.y]; const g = svg.querySelector(`[data-k="${k}"]`); g.setAttribute('cx', p.x); g.setAttribute('cy', p.y); };
  const stop = () => { removeEventListener('pointermove', move); removeEventListener('pointerup', stop); reread(true); };
  addEventListener('pointermove', move); addEventListener('pointerup', stop);
};

// Pick up where you left off.
(async () => {
  try {
    const o = JSON.parse(localStorage.getItem(STORE)); if (!o) return;
    const im = new Image(); im.src = o.url; await im.decode();
    const c = el('canvas', { width: o.w, height: o.h }), x = c.getContext('2d'); x.drawImage(im, 0, 0);
    Object.assign(S, { url: o.url, img: { w: o.w, h: o.h, d: x.getImageData(0, 0, o.w, o.h).data }, grid: o.grid, photo: o.photo, hive: o.hive, picks: o.picks.map(id => COMBOS.find(k => k.id === id)).filter(Boolean), tab: 'combos' });
    document.body.classList.add('ready'); recompute();
  } catch { /* nothing saved yet */ }
})();
