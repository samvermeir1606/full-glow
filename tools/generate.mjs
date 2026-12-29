// Builds js/levels.js. Run: node tools/generate.mjs
// Every level is kept only if a solver finds a solution with lamps on snap points,
// and checks it with the same rule the game uses.
// Work is shared between worker threads and stops after SECONDS, or once there are enough levels.
import { writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import * as G from '../js/geometry.js';

const SECONDS = 45;
const THREADS = Math.max(1, Math.min(12, availableParallelism() - 2));
let seed = 20261229 + (isMainThread ? 0 : workerData * 7919);
const rnd = () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const int = (a, b) => a + Math.floor(rnd() * (b - a + 1));
const pick = (a) => a[int(0, a.length - 1)];

// --- shapes -----------------------------------------------------------
const area = (s) => {
  let a = 0;
  for (let i = 0; i < s.length; i += 2) { const j = (i + 2) % s.length; a += s[i] * s[j + 1] - s[j] * s[i + 1]; }
  return Math.abs(a / 2);
};
// keep the part of a polygon where nx*x + ny*y <= c
function clip(s, nx, ny, c) {
  const out = [];
  for (let i = 0; i < s.length; i += 2) {
    const j = (i + 2) % s.length;
    const a = nx * s[i] + ny * s[i + 1] - c, b = nx * s[j] + ny * s[j + 1] - c;
    if (a <= 0) out.push(s[i], s[i + 1]);
    if (a < 0 !== b < 0 && a !== b) { const t = a / (a - b); out.push(s[i] + (s[j] - s[i]) * t, s[i + 1] + (s[j + 1] - s[i + 1]) * t); }
  }
  return out;
}
// one big block sliced by straight corridors
function sliced() {
  const m = int(3, 6) * 20, M = 1000 - m;
  let parts = [[m, m, M, m, M, M, m, M]];
  for (let k = int(2, 3); k--;) {
    const a = pick([0, 45, 90, 135, 30, 60, 120, 150]) * Math.PI / 180;
    const nx = Math.cos(a), ny = Math.sin(a), w = int(25, 50);
    const c = nx * int(320, 680) + ny * int(320, 680);
    parts = parts.flatMap((p) => rnd() < 0.25 ? [p] : [clip(p, nx, ny, c - w), clip(p, -nx, -ny, -c - w)]);
  }
  parts = parts.filter((p) => p.length >= 6 && area(p) > 9000);
  while (parts.length > 3 && rnd() < 0.5) parts.splice(int(0, parts.length - 1), 1);
  return parts;
}
const kinds = {
  tri: (w, h) => pick([[0, 0, w, 0, 0, h], [0, 0, w, 0, w, h], [w, 0, w, h, 0, h], [0, 0, w, h, 0, h]]),
  rect: (w, h) => [0, 0, w, 0, w, h, 0, h],
  diamond: (w, h) => [w / 2, 0, w, h / 2, w / 2, h, 0, h / 2],
  para: (w, h) => rnd() < 0.5 ? [w * 0.4, 0, w, 0, w * 0.6, h, 0, h] : [0, 0, w * 0.6, 0, w, h, w * 0.4, h],
  ell: (w, h) => pick([[0, 0, w, 0, w, h * 0.4, w * 0.4, h * 0.4, w * 0.4, h, 0, h], [0, h, 0, h * 0.6, w * 0.6, h * 0.6, w * 0.6, 0, w, 0, w, h]]),
};
function gap(a, b) {
  let d = Infinity;
  for (const [p, q] of [[a, b], [b, a]])
    for (let i = 0; i < p.length; i += 2) {
      if (G.pointInShape(p[i], p[i + 1], q)) return 0;
      for (const [x1, y1, x2, y2] of G.edgesOf([q])) {
        const dx = x2 - x1, dy = y2 - y1;
        const t = Math.min(1, Math.max(0, ((p[i] - x1) * dx + (p[i + 1] - y1) * dy) / (dx * dx + dy * dy)));
        d = Math.min(d, Math.hypot(x1 + dx * t - p[i], y1 + dy * t - p[i + 1]));
      }
    }
  for (const e of G.edgesOf([a])) if (!G.canSee(...e, G.edgesOf([b]))) return 0;
  return d;
}
function scattered(max) {
  const shapes = [], want = int(1, max);
  for (let tries = 0; shapes.length < want && tries < 60; tries++) {
    const w = int(8, 22) * 20, h = int(8, 22) * 20;
    const kind = pick(Object.keys(kinds));
    // blocks either stand free or are built flush against a wall
    const flush = (kind === 'rect' || kind === 'ell' || kind === 'tri') && rnd() < 0.35;
    let x = int(3, (940 - w) / 20) * 20, y = int(3, (940 - h) / 20) * 20;
    if (flush) { if (rnd() < 0.5) x = pick([0, 1000 - w]); else y = pick([0, 1000 - h]); }
    const s = kinds[kind](w, h).map((v, i) => v + (i % 2 ? y : x));
    if (shapes.every((o) => gap(o, s) >= 60)) shapes.push(s);
  }
  return shapes;
}

// --- solver -----------------------------------------------------------
const bits = (v) => { v -= (v >>> 1) & 0x55555555; v = (v & 0x33333333) + ((v >>> 2) & 0x33333333); return Math.imul((v + (v >>> 4)) & 0x0f0f0f0f, 0x01010101) >>> 24; };
const LIMIT = 8000; // search steps before a layout is given up on
function solve(shapes) {
  const edges = G.edgesOf(shapes);
  const coarse = G.samplePoints(shapes, 30), n = coarse.length / 2, words = Math.ceil(n / 32);
  const snaps = G.snapPoints(shapes);
  const spots = [...snaps];
  for (let y = 60; y < 1000; y += 146) for (let x = 60; x < 1000; x += 146) if (G.isFree(x, y, shapes)) spots.push([x, y]);
  const masks = spots.map(([x, y]) => G.litMask(x, y, coarse, edges));
  const covers = Array.from({ length: n }, (_, i) => masks.flatMap((m, k) => (m[i] ? [k] : [])));
  if (covers.some((c) => !c.length)) return null;
  // number the points hardest-to-light first, so the first unlit bit is the best one to branch on
  const order = [...covers.keys()].sort((a, b) => covers[a].length - covers[b].length);
  const packed = masks.map((m) => { const p = new Uint32Array(words); order.forEach((o, i) => { if (m[o]) p[i >> 5] |= 1 << (i & 31); }); return p; });
  const widest = Math.max(...packed.map((p) => p.reduce((t, w) => t + bits(w), 0)));
  const full = new Uint32Array(words); for (let i = 0; i < n; i++) full[i >> 5] |= 1 << (i & 31);
  let found, steps;
  const search = (chosen, dark, left) => {
    if (++steps > LIMIT) return;
    let first = -1, total = 0;
    for (let w = 0; w < words; w++) if (dark[w]) { if (first < 0) first = w * 32 + 31 - Math.clz32(dark[w] & -dark[w]); total += bits(dark[w]); }
    if (first < 0) { const set = [...chosen].sort((a, b) => a - b); found.set(set.join(), set); return; }
    if (total > left * widest) return;
    for (const k of covers[order[first]]) search([...chosen, k], dark.map((w, i) => w & ~packed[k][i]), left - 1);
  };
  for (let k = 1; k <= 4; k++) {
    found = new Map(); steps = 0;
    search([], full, k);
    if (steps > LIMIT) return null;
    if (!found.size) continue;
    const fine = G.samplePoints(shapes);
    for (const set of found.values()) {
      if (set.some((i) => i >= snaps.length)) continue;
      const m = set.map((i) => G.litMask(...spots[i], fine, edges));
      if (G.countDark(m, fine.length / 2) === 0)
        return { lamps: k, ease: found.size / spots.length ** k, solution: set.map((i) => spots[i].map((v) => +v.toFixed(2))) };
    }
    return null;
  }
  return null;
}

// --- collect ----------------------------------------------------------
// one-lamp rooms are rare by chance, so the two opening levels are drawn by hand
const tutorial = [[[0, 0, 560, 0, 560, 520, 0, 520]], [[260, 1000, 500, 480, 740, 1000]]].map((shapes) => ({ shapes, ...solve(shapes) }));
const need = { 2: 80, 3: 200, 4: 70 };
const pools = { 1: tutorial, 2: [], 3: [], 4: [] };
if (!isMainThread) {
  for (;;) {
    const shapes = (rnd() < 0.5 ? sliced() : scattered(5)).map((s) => s.map(Math.round));
    if (!shapes.length) continue;
    const cover = shapes.reduce((a, s) => a + area(s), 0) / 1e6;
    if (cover < 0.12 || cover > 0.72) continue;
    const r = solve(shapes);
    if (r && r.lamps > 1) parentPort.postMessage({ shapes, ...r });
  }
}
await new Promise((done) => {
  const crew = Array.from({ length: THREADS }, (_, i) => new Worker(new URL(import.meta.url), { workerData: i + 1 }));
  const stop = () => { clearTimeout(timer); Promise.all(crew.map((w) => w.terminate())).then(done); };
  const timer = setTimeout(stop, SECONDS * 1000);
  for (const w of crew) {
    w.on('error', (e) => { throw e; });
    w.on('message', (r) => {
      if (pools[r.lamps].length < need[r.lamps]) pools[r.lamps].push(r);
      if (Object.keys(need).every((k) => pools[k].length >= need[k])) stop();
    });
  }
});
console.log(Object.entries(pools).map(([k, v]) => k + ' lamps: ' + v.length).join(', '));
if (pools[1].length < 2 || pools[2].length < 14 || pools[3].length < 28 || pools[4].length < 16)
  throw new Error('Not enough levels found; raise SECONDS and run again.');

for (const p of Object.values(pools)) p.sort((a, b) => b.ease - a.ease);
const spread = (pool, count) => { // evenly spaced from easy to hard, removed from the pool
  const idx = Array.from({ length: count }, (_, i) => Math.round((i * (pool.length - 1)) / Math.max(1, count - 1)));
  const got = idx.map((i) => pool[i]);
  for (const g of got) pool.splice(pool.indexOf(g), 1);
  return got;
};
const pack = [...spread(pools[1], 2), ...spread(pools[2], 14), ...spread(pools[3], 28), ...spread(pools[4], 16)];
const rest = [...pools[2], ...pools[3], ...pools[4]];
for (let i = rest.length - 1; i > 0; i--) { const j = int(0, i); [rest[i], rest[j]] = [rest[j], rest[i]]; }
const strip = ({ lamps, shapes, solution }) => JSON.stringify({ lamps, shapes, solution });
const block = (name, list) => `export const ${name} = [\n${list.map(strip).join(',\n')}\n];\n`;
writeFileSync(new URL('../js/levels.js', import.meta.url),
  '// Generated by tools/generate.mjs\n' + block('LEVELS', pack) + block('DAILIES', rest));
console.log('levels', pack.length, 'dailies', rest.length);
