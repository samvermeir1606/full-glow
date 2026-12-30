// Step 1 of 2: invent rooms. Run: SEED=1 node tools/generate.mjs (then tools/pick.mjs)
// Workers make layouts, dress them with twists, and keep those that have a solution and need every
// lamp and every mirror. Each room is scored by how often a simulated player gets it right.
// Results go to pool/<seed>.json, so several seeds can be gathered before picking.
import { mkdirSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import * as G from '../js/geometry.js';
import * as S from './solver.mjs';
import { makeRandom, families, area } from './layouts.mjs';

const SECONDS = +process.env.SECONDS || 50;
const SEED = +process.env.SEED || 1;
const THREADS = Math.max(1, Math.min(16, availableParallelism() - 4));

if (!isMainThread) work(makeRandom(workerData * 7919 + SEED * 1000003));
else await main();

function work(R) {
  const { rnd, int, pick } = R, make = families(R), names = Object.keys(make);
  const mixes = ['plain', 'cat', 'cat', 'colour', 'mirror', 'mirror', 'cat+colour', 'cat+colour', ...Array(4).fill('cat+mirror'), ...Array(4).fill('colour+mirror'), ...Array(5).fill('cat+colour+mirror')];
  const why = {}; let clock = performance.now(), shown = clock;
  const no = (mix, reason) => { const k = mix + ' ' + reason; why[k] = (why[k] || 0) + 1; return null; };
  const spent = (what) => { const now = performance.now(); why['ms ' + what] = (why['ms ' + what] || 0) + now - clock; clock = now; if (now - shown > 3000) { shown = now; parentPort.postMessage({ why: { ...why } }); } };
  for (;;) {
    const family = pick(names);
    if (family === 'fins' && rnd() < 0.8) continue; // these pass easily and crowd out the rest
    const shapes = make[family]().map((s) => s.map(Math.round));
    const cover = shapes.reduce((a, s) => a + area(s), 0) / 1e6;
    if (shapes.length < 2 || cover < 0.08 || cover > 0.75) continue;
    const sv = S.survey(shapes);
    spent('layout');
    const plain = sv.spots.map(([x, y]) => S.pack(G.litMask(x, y, sv.pts, sv.edges), sv.words));
    spent('light');
    for (const mix of [pick(mixes), pick(mixes), pick(mixes)]) {
      let best = null;
      const base = {};
      const mirrors = mix.includes('mirror') ? hang(shapes, sv) : [];
      if (mix.includes('mirror') && !mirrors.length) continue;
      const raw = mirrors.length ? sv.spots.map(([x, y]) => S.pack(G.litMask(x, y, sv.pts, sv.edges, G.readyMirrors(mirrors, shapes)), sv.words)) : plain;
      spent('mirror light');
      for (let t = 0; t < (mix.includes('cat') ? 14 : 8); t++) {
        const got = dress(mix, sv, raw, plain, mirrors, t, base);
        if (got && (!best || got.luck < best.luck)) best = got;
      }
      spent('dress');
      if (best) parentPort.postMessage({ ...best, family, mix });
    }
  }

  function hang(shapes, sv) { // mirrors on long faces of blocks and on stretches of wall
    const faces = [], e = sv.edges;
    for (let i = 0; i < e.length; i += 4) {
      const [ax, ay, bx, by] = e.slice(i, i + 4), len = Math.hypot(bx - ax, by - ay);
      if (len < 130) continue;
      const mx = (ax + bx) / 2, my = (ay + by) / 2, nx = -(by - ay) / len, ny = (bx - ax) / len;
      const a = G.isFree(mx + nx * 12, my + ny * 12, shapes), b = G.isFree(mx - nx * 12, my - ny * 12, shapes);
      if (a === b) continue;
      const k = a ? 1 : -1;
      // the whole face has to be open, not covered by a neighbouring block
      if (![0.06, 0.3, 0.7, 0.94].every((t) => G.isFree(ax + (bx - ax) * t + nx * k * 8, ay + (by - ay) * t + ny * k * 8, shapes))) continue;
      faces.push([ax, ay, bx, by].map(Math.round));
    }
    for (let k = 0; k < 4; k++) {
      const a = int(1, 5) * 100, b = a + int(2, 4) * 100, w = pick([0, 1000]);
      const m = rnd() < 0.5 ? [a, w, b, w] : [w, a, w, b], off = w ? -8 : 8;
      if ([0.03, 0.25, 0.5, 0.75, 0.97].every((t) => { const x = m[0] + (m[2] - m[0]) * t, y = m[1] + (m[3] - m[1]) * t; return G.isFree(m[1] === m[3] ? x : x + off, m[1] === m[3] ? y + off : y, shapes); })) faces.push(m);
    }
    const out = [];
    for (let k = int(1, 3); k-- && faces.length;) out.push(...faces.splice(int(0, faces.length - 1), 1));
    return out;
  }

  function dress(mix, sv, raw, plain, mirrors, t, base) {
    const level = { lamps: [], shapes: sv.shapes, mirrors, rugs: [], cats: [], patches: [] };
    const n = sv.pts.length / 2, has = (m, i) => (m[i >> 5] >>> (i & 31)) & 1;
    if (!base.count) { // fewest lamps that light this room with no cats or colours
      const needs = new Uint8Array(n).fill(1);
      for (let k = 1; k <= 4 && !base.count; k++) {
        const s = S.solve(S.puzzle(sv, raw, needs, Array(k).fill(0)), { cap: 60, limit: 2500 });
        if (!s) { base.count = -1; no(mix, 'too open'); } else if (s.sets.length) { base.count = k; base.sets = s.sets; }
      }
      base.count ||= 5;
    }
    if (base.count < 2) return null;
    const cat = mix.includes('cat');
    if (!cat && (base.count > 4 || ((mix === 'plain' || mix === 'mirror') && t))) return null;
    const count = cat ? (base.count < 3 ? 2 : base.count - (rnd() < 0.8 ? 1 : 0)) : base.count;
    level.lamps = Array(Math.min(4, count)).fill(0);
    let set = null;
    if (mix.includes('cat')) {
      // let a player light most of the room, then put the cat where the shadow falls
      const spots = Array.from({ length: level.lamps.length }, () => int(0, sv.spots.length - 1));
      for (let round = int(1, 2); round--;) for (let k = 0; k < spots.length; k++) {
        const rest = new Uint32Array(sv.words).fill(-1);
        spots.forEach((s, j) => { if (j !== k) for (let w = 0; w < sv.words; w++) rest[w] &= ~raw[s][w]; });
        let top = -1;
        for (let s = 0; s < raw.length; s++) {
          let c = 0;
          for (let w = 0; w < sv.words; w++) c += S.bits(rest[w] & raw[s][w]);
          if (c > top) { top = c; spots[k] = s; }
        }
      }
      const dark = [];
      for (let i = 0; i < n; i++) if (!spots.some((s) => has(raw[s], i))) dark.push([sv.pts[2 * i], sv.pts[2 * i + 1]]);
      if (dark.length < 12) return no(mix, 'no shadow');
      const groups = [];
      for (const d of dark) {
        const near = groups.filter((g) => g.some((q) => Math.abs(q[0] - d[0]) <= 45 && Math.abs(q[1] - d[1]) <= 45));
        for (const g of near) groups.splice(groups.indexOf(g), 1);
        groups.push([d, ...near.flat()]);
      }
      if (groups.length > 2) return no(mix, 'many shadows');
      let floor = 0;
      for (const g of groups) {
        const xs = g.map((q) => q[0]), ys = g.map((q) => q[1]);
        const x0 = Math.max(0, Math.min(...xs) - 25), y0 = Math.max(0, Math.min(...ys) - 25), x1 = Math.min(1000, Math.max(...xs) + 25), y1 = Math.min(1000, Math.max(...ys) + 25);
        if (x1 - x0 > 420 || y1 - y0 > 420) return no(mix, 'big shadow');
        floor += (x1 - x0) * (y1 - y0);
        const R0 = 42;
        const beds = g.filter(([x, y]) => x > R0 && y > R0 && x < 1000 - R0 && y < 1000 - R0 && [0, 1, 2, 3, 4, 5, 6, 7].every((k) => {
          const px = x + (R0 + 6) * Math.cos(k * Math.PI / 4), py = y + (R0 + 6) * Math.sin(k * Math.PI / 4);
          return G.isFree(px, py, sv.shapes) && g.some((q) => Math.hypot(q[0] - px, q[1] - py) < 20);
        }));
        level.rugs.push([x0, y0, x1 - x0, y1 - y0].map(Math.round));
        if (beds.length) { const b = pick(beds); level.cats.push([Math.round(b[0]), Math.round(b[1]), R0]); }
      }
      if (!level.cats.length || floor > 2.2e5) return no(mix, 'no bed');
      set = spots;
    }
    if (mix.includes('colour')) {
      if (!set) {
        set = pick(base.sets).map((c) => c.s);
      }
      const palette = pick(count === 2 ? [[0, 1], [1, 2]] : count === 3 ? [[0, 1, 2], [0, 1, 1], [1, 1, 2]] : [[0, 0, 1, 2], [0, 1, 1, 2], [1, 1, 2, 2]]);
      for (let i = palette.length - 1; i > 0; i--) { const j = int(0, i); [palette[i], palette[j]] = [palette[j], palette[i]]; }
      const order = set.map((s, i) => [palette[i], s]).sort((a, b) => a[0] - b[0]);
      level.lamps = order.map((o) => o[0]); set = order.map((o) => o[1]);
      for (let want = int(2, 4), k = 0; k < 40 && level.patches.length < want; k++) {
        let i = int(0, n - 1);
        // with mirrors about, favour spots that only a reflection reaches
        if (mirrors.length && !level.patches.length) for (let q = 0; q < 300; q++) {
          const j = int(0, n - 1), l = set.findIndex((s, a) => level.lamps[a] && has(raw[s], j));
          if (l >= 0 && !set.some((s, a) => level.lamps[a] && has(plain[s], j))) { i = j; break; }
        }
        const x = Math.round(sv.pts[2 * i]), y = Math.round(sv.pts[2 * i + 1]), r = int(48, 80);
        if (x < r || y < r || x > 1000 - r || y > 1000 - r) continue;
        if (level.patches.some((p) => Math.hypot(p[0] - x, p[1] - y) < p[2] + r + 40)) continue;
        if (level.cats.some((p) => Math.hypot(p[0] - x, p[1] - y) < p[2] + r + 20)) continue;
        if (level.rugs.some(([a, b, w, h]) => x + r > a && x - r < a + w && y + r > b && y - r < b + h)) continue;
        const inside = [];
        for (let q = 0; q < n; q++) if (Math.hypot(sv.pts[2 * q] - x, sv.pts[2 * q + 1] - y) < r + 6) inside.push(q);
        if (inside.length * 484 < 0.6 * Math.PI * r * r) continue; // mostly under a block
        const by = [1, 2].filter((c) => inside.every((q) => set.some((s, j) => level.lamps[j] === c && has(raw[s], q))));
        if (by.length) level.patches.push([x, y, r, by.length === 2 && rnd() < 0.4 ? [pick(by)] : by]);
      }
      const used = new Set(level.patches.flatMap((p) => p[3]));
      if (level.patches.length < 2 || [1, 2].some((c) => level.lamps.includes(c) && !used.has(c))) return no(mix, 'patches');
    }
    const needs = G.needsOf(level, sv.pts), p = S.puzzle(sv, raw, needs, level.lamps);
    const s = S.solve(p);
    if (!s || s.spare || !s.sets.length) return no(mix, !s ? 'limit' : s.spare ? 'spare' : 'unsolvable');
    // every lamp has to earn its place
    for (const c of new Set(level.lamps)) {
      const fewer = [...level.lamps]; fewer.splice(fewer.indexOf(c), 1);
      const q = S.solve({ ...p, lamps: fewer }, { cap: 1 });
      if (!q || q.spare || q.sets.length) return no(mix, q ? 'lamp unneeded' : 'limit2');
    }
    // mirrors have to matter
    if (mirrors.length) {
      const q = S.solve(S.puzzle(sv, plain, needs, level.lamps), { cap: 1 });
      if (!q || q.spare || q.sets.length) return no(mix, q ? 'mirror unneeded' : 'limit3');
    }
    const good = s.sets.slice(0, 200).sort(() => rnd() - 0.5).slice(0, 10).find((q) => S.confirm(level, q, sv));
    if (!good) return no(mix, 'not exact');
    level.lamps = good.map((c) => c.c);
    level.solution = good.map((c) => sv.spots[c.s].map((v) => +v.toFixed(2)));
    return { level, luck: S.luck(p, R), ways: S.distinct(s.sets, sv.spots), offCorner: good.some((c) => c.s >= sv.snaps) };
  }
}

async function main() {
  const all = [], reasons = [];
  const crew = Array.from({ length: THREADS }, (_, i) => new Worker(new URL(import.meta.url), { workerData: i + 1 }));
  for (const w of crew) { w.on('error', (e) => { throw e; }); w.on('message', (m) => (m.why ? (reasons[m.why && crew.indexOf(w)] = m.why) : all.push(m))); }
  await new Promise((r) => setTimeout(r, SECONDS * 1000));
  await Promise.all(crew.map((w) => w.terminate()));
  const sum = {};
  for (const w of reasons.filter(Boolean)) for (const [k, v] of Object.entries(w)) sum[k] = Math.round((sum[k] || 0) + v);
  if (process.env.WHY) console.log(sum);
  const table = {};
  for (const r of all) {
    const t = (table[r.mix] ||= { rooms: 0, 'luck<.5': 0, 'luck<.2': 0, 'luck<.08': 0, k2: 0, k3: 0, k4: 0 });
    t.rooms++; t['k' + r.level.lamps.length]++;
    for (const x of [.5, .2, .08]) if (r.luck < x) t['luck<' + String(x).slice(1)]++;
  }
  console.table(table);
  const fam = {}; for (const r of all) if (r.luck < .2) fam[r.family] = (fam[r.family] || 0) + 1;
  console.log('hard rooms by family', fam);
  mkdirSync(new URL('../pool/', import.meta.url), { recursive: true });
  writeFileSync(new URL(`../pool/${SEED}.json`, import.meta.url), JSON.stringify(all));
}
