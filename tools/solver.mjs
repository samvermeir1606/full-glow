// Finds solutions, and measures how hard a room is by simulating a player.
import * as G from '../js/geometry.js';

export const bits = (v) => { v -= (v >>> 1) & 0x55555555; v = (v & 0x33333333) + ((v >>> 2) & 0x33333333); return Math.imul((v + (v >>> 4)) & 0x0f0f0f0f, 0x01010101) >>> 24; };
const STEP = 22;

export function survey(shapes) { // sample points and candidate lamp spots of a layout
  const pts = G.samplePoints(shapes, STEP), snaps = G.snapPoints(shapes), spots = [...snaps];
  const add = (x, y) => { if (G.isFree(x, y, shapes) && spots.every((s) => Math.hypot(s[0] - x, s[1] - y) > 30)) spots.push([x, y]); };
  for (let v = 100; v < 1000; v += 100) { add(v, G.LIFT); add(v, 1000 - G.LIFT); add(G.LIFT, v); add(1000 - G.LIFT, v); }
  for (let y = 50; y < 1000; y += 90) for (let x = 50; x < 1000; x += 90) add(x, y);
  return { shapes, edges: G.edgesOf(shapes), pts, spots, snaps: snaps.length, words: Math.ceil(pts.length / 64) };
}
export function pack(mask, words) {
  const p = new Uint32Array(words);
  for (let i = 0; i < mask.length; i++) if (mask[i]) p[i >> 5] |= 1 << (i & 31);
  return p;
}

// raw: one packed mask per spot. needs: from G.needsOf on the survey points.
export function puzzle(sv, raw, needs, lamps) {
  const W = sv.words, coloured = needs.some((n) => n & 6), S = coloured ? 3 : 1;
  const full = new Uint32Array(W * S), cat = new Uint32Array(W);
  needs.forEach((n, i) => {
    const w = i >> 5, b = 1 << (i & 31);
    if (n === 8) cat[w] |= b;
    if (n === 1) full[w] |= b;
    if (n & 2) full[W + w] |= b;
    if (n & 4) full[2 * W + w] |= b;
  });
  const kinds = [...new Set(lamps)];
  const cands = [];
  raw.forEach((m, s) => {
    for (let w = 0; w < W; w++) if (m[w] & cat[w]) return; // this spot wakes a cat
    for (const c of kinds) {
      const v = new Uint32Array(W * S);
      let n = 0;
      for (let w = 0; w < W; w++) {
        n += bits(v[w] = m[w] & full[w]);
        if (S > 1 && c) n += bits(v[c * W + w] = m[w] & full[c * W + w]);
      }
      if (n) cands.push({ s, c, v, n });
    }
  });
  // for searching, a spot that lights no more than another of its colour can be skipped
  cands.sort((a, b) => b.n - a.n);
  const strong = [];
  for (const c of cands)
    if (!strong.some((d) => d.c === c.c && c.v.every((w, i) => !(w & ~d.v[i])))) strong.push(c);
  return { full, cands, strong, lamps };
}
const count = (v) => { let n = 0; for (let i = 0; i < v.length; i++) n += bits(v[i]); return n; };

// All ways to finish the puzzle, up to a cap. null means it was too big to search.
export function solve(p, { limit = 6000, cap = 300 } = {}) {
  const L = p.full.length, rare = new Uint16Array(L * 32), widest = {};
  for (const c of p.strong) {
    widest[c.c] = Math.max(widest[c.c] || 0, c.n);
    for (let w = 0; w < L; w++) for (let v = c.v[w]; v; v &= v - 1) rare[w * 32 + 31 - Math.clz32(v & -v)]++;
  }
  const found = new Map();
  let steps = 0;
  const search = (chosen, dark, left) => {
    if (steps > limit || found.size >= cap) return;
    steps++;
    let hole = -1, best = 1e9, total = 0;
    for (let w = 0; w < L; w++) for (let v = dark[w]; v; v &= v - 1) {
      const b = w * 32 + 31 - Math.clz32(v & -v);
      total++;
      if (rare[b] < best) { best = rare[b]; hole = b; }
    }
    if (hole < 0) {
      if (left.length) { found.set('spare', null); return; }
      const set = [...chosen].sort((a, b) => a.c - b.c || a.s - b.s);
      found.set(set.map((c) => c.c + ':' + c.s).join(), set);
      return;
    }
    if (!best || total > left.reduce((a, c) => a + (widest[c] || 0), 0)) return;
    const w = hole >> 5, b = 1 << (hole & 31);
    for (const c of p.strong) {
      if (!(c.v[w] & b)) continue;
      const at = left.indexOf(c.c);
      if (at < 0) continue;
      const next = new Uint32Array(L);
      for (let i = 0; i < L; i++) next[i] = dark[i] & ~c.v[i];
      search([...chosen, c], next, left.filter((_, i) => i !== at));
    }
  };
  search([], p.full, p.lamps);
  if (steps > limit) return null;
  const spare = found.delete('spare');
  return { sets: [...found.values()], spare };
}

// A player who keeps moving one lamp at a time to wherever the room gets brightest.
// Returns the share of attempts that end with the room solved.
export function luck(p, { rnd, int }, tries = 60) {
  const pools = p.lamps.map((c) => p.cands.filter((k) => k.c === c)), L = p.full.length;
  if (pools.some((q) => !q.length)) return 0;
  let wins = 0;
  for (let t = 0; t < tries; t++) {
    const at = pools.map((q) => q[int(0, q.length - 1)]);
    let last = -1;
    for (let round = 0; round < 8; round++) {
      let score = 0;
      for (const k of at.keys()) {
        const rest = p.full.slice();
        at.forEach((c, j) => { if (j !== k) for (let i = 0; i < L; i++) rest[i] &= ~c.v[i]; });
        let best = -1;
        const from = int(0, pools[k].length - 1);
        for (let q = 0; q < pools[k].length; q++) {
          const c = pools[k][(from + q) % pools[k].length];
          let n = 0;
          for (let i = 0; i < L; i++) n += bits(rest[i] & c.v[i]);
          if (n > best) { best = n; at[k] = c; }
        }
        score = count(rest) - best;
      }
      if (!score) { wins++; break; }
      if (score === last) break;
      last = score;
    }
  }
  return wins / tries;
}

// Solutions that differ by more than a nudge.
export function distinct(sets, spots) {
  const keep = [];
  for (const s of sets)
    if (!keep.some((k) => k.every((c) => s.some((d) => d.c === c.c && Math.hypot(spots[c.s][0] - spots[d.s][0], spots[c.s][1] - spots[d.s][1]) < 130)))) keep.push(s);
  return keep.length;
}

// Checks a solution with the game's own rule, and that lamps off the snap points have some slack.
export function confirm(level, set, sv) {
  const pts = G.samplePoints(level.shapes), needs = G.needsOf(level, pts), mirrors = G.readyMirrors(level.mirrors, level.shapes);
  const colours = set.map((c) => c.c), mask = ([x, y]) => G.litMask(x, y, pts, sv.edges, mirrors);
  const masks = set.map((c) => mask(sv.spots[c.s]));
  const j = G.judge(needs, masks, colours);
  if (!j.solved || j.dark + j.tint) return false; // stored solutions leave nothing dark at all
  return set.every((c, k) => {
    if (c.s < sv.snaps) return true;
    const [x, y] = sv.spots[c.s];
    let ok = 0;
    for (const [dx, dy] of [[9, 0], [-9, 0], [0, 9], [0, -9]]) {
      const q = G.nearestFree(x + dx, y + dy, level.shapes);
      if (q && G.judge(needs, masks.map((m, j) => (j === k ? mask(q) : m)), colours).solved) ok++;
    }
    return ok >= 2;
  });
}
