// Room layouts for the generator: ten families that look and play differently.
import * as G from '../js/geometry.js';

export function makeRandom(seed) {
  const rnd = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (a, b) => a + Math.floor(rnd() * (b - a + 1));
  return { rnd, int, pick: (a) => a[int(0, a.length - 1)] };
}
export const area = (s) => {
  let a = 0;
  for (let i = 0; i < s.length; i += 2) { const j = (i + 2) % s.length; a += s[i] * s[j + 1] - s[j] * s[i + 1]; }
  return Math.abs(a / 2);
};
function clip(s, nx, ny, c) { // keep the part where nx*x + ny*y <= c
  const out = [];
  for (let i = 0; i < s.length; i += 2) {
    const j = (i + 2) % s.length;
    const a = nx * s[i] + ny * s[i + 1] - c, b = nx * s[j] + ny * s[j + 1] - c;
    if (a <= 0) out.push(s[i], s[i + 1]);
    if (a < 0 !== b < 0 && a !== b) { const t = a / (a - b); out.push(s[i] + (s[j] - s[i]) * t, s[i + 1] + (s[j + 1] - s[i + 1]) * t); }
  }
  return out;
}
const rect = (x, y, w, h) => [x, y, x + w, y, x + w, y + h, x, y + h];
const turn = (s, cx, cy, a) => { // rotate about a point
  const c = Math.cos(a), n = Math.sin(a), out = [];
  for (let i = 0; i < s.length; i += 2) out.push(cx + (s[i] - cx) * c - (s[i + 1] - cy) * n, cy + (s[i] - cx) * n + (s[i + 1] - cy) * c);
  return out;
};
const ngon = (x, y, r, n, a) => Array.from({ length: n }, (_, i) => [x + r * Math.cos(a + (i * 2 * Math.PI) / n), y + r * Math.sin(a + (i * 2 * Math.PI) / n)]).flat();
const inRoom = (s, m) => s.every((v) => v >= m && v <= 1000 - m);
function gap(a, b) {
  let d = Infinity;
  for (const [p, q] of [[a, b], [b, a]]) {
    const e = G.edgesOf([q]);
    for (let i = 0; i < p.length; i += 2) {
      if (G.pointInShape(p[i], p[i + 1], q)) return 0;
      for (let k = 0; k < e.length; k += 4) {
        const dx = e[k + 2] - e[k], dy = e[k + 3] - e[k + 1];
        const t = Math.min(1, Math.max(0, ((p[i] - e[k]) * dx + (p[i + 1] - e[k + 1]) * dy) / (dx * dx + dy * dy)));
        d = Math.min(d, Math.hypot(e[k] + dx * t - p[i], e[k + 1] + dy * t - p[i + 1]));
      }
    }
  }
  const ea = G.edgesOf([a]), eb = G.edgesOf([b]);
  for (let k = 0; k < ea.length; k += 4) if (!G.canSee(ea[k], ea[k + 1], ea[k + 2], ea[k + 3], eb)) return 0;
  return d;
}

export function families({ rnd, int, pick }) {
  const apart = (want, make, space = 60, margin = 55) => { // drop shapes that keep their distance
    const out = [];
    for (let t = 0; t < 80 && out.length < want; t++) {
      const s = make();
      if (inRoom(s, margin) && out.every((o) => gap(o, s) >= space)) out.push(s);
    }
    return out;
  };
  return {
    // one big block cut up by slanted corridors
    sliced() {
      const m = int(3, 6) * 20;
      let parts = [rect(m, m, 1000 - 2 * m, 1000 - 2 * m)];
      for (let k = int(2, 3); k--;) {
        const a = pick([15, 30, 45, 60, 75, 105, 120, 135, 150, 165]) * Math.PI / 180;
        const nx = Math.cos(a), ny = Math.sin(a), w = int(25, 45), c = nx * int(300, 700) + ny * int(300, 700);
        parts = parts.flatMap((p) => rnd() < 0.2 ? [p] : [clip(p, nx, ny, c - w), clip(p, -nx, -ny, -c - w)]);
      }
      return parts.filter((p) => p.length >= 6 && area(p) > 9000);
    },
    // an apartment: thin walls with doorways
    flat() {
      const T = 36, walls = [];
      const split = (x, y, w, h, depth) => {
        if (!depth || Math.max(w, h) < 420) return;
        const tall = h > w, L = tall ? h : w, S = tall ? w : h;
        const at = Math.round(L * (0.35 + rnd() * 0.3)), door = int(110, 160), d = int(0, 3) ? int(50, Math.max(51, S - door - 50)) : 0;
        const add = (from, len) => { if (len > 20) walls.push(tall ? rect(x + from, y + at, len, T) : rect(x + at, y + from, T, len)); };
        add(d ? -10 : 0, d ? d + 10 : 0); add(d + door, S - d - door + 10);
        if (tall) { split(x, y, w, at, depth - 1); split(x, y + at + T, w, h - at - T, depth - 1); }
        else { split(x, y, at, h, depth - 1); split(x + at + T, y, w - at - T, h, depth - 1); }
      };
      split(0, 0, 1000, 1000, int(2, 3));
      return walls.map((s) => s.map((v) => Math.min(1000, Math.max(0, v))));
    },
    // a hall of columns
    columns() {
      const nx = int(2, 3), ny = int(2, 3), sides = pick([3, 4, 4, 6, 8]), out = [];
      for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) {
        if (rnd() < 0.15) continue;
        const r = int(65, nx + ny > 5 ? 105 : 150);
        out.push(ngon(1000 * (i + 0.5) / nx + int(-35, 35), 1000 * (j + 0.5) / ny + int(-35, 35), r, sides, rnd() * 6));
      }
      return out.every((s) => inRoom(s, 25)) ? out : [];
    },
    // walls reaching in from alternate sides
    fins() {
      const n = int(2, 4), out = [], slant = int(-90, 90);
      for (let i = 0; i < n; i++) {
        const y = Math.round(1000 * (i + 1) / (n + 1)) + int(-40, 40), len = int(380, 760), t = int(28, 60);
        out.push(i % 2 ? [1000, y, 1000 - len, y + slant, 1000 - len, y + slant + t, 1000, y + t] : [0, y, len, y + slant, len, y + slant + t, 0, y + t]);
      }
      return rnd() < 0.5 ? out : out.map((s) => s.map((_, i) => s[i ^ 1]));
    },
    // four arms turning around a middle
    pinwheel() {
      const a = int(120, 230), len = int(230, 330), t = int(60, 130), tilt = rnd() < 0.5 ? 0 : (int(-20, 20) * Math.PI) / 180;
      const arm = turn(rect(500 - a, 500 - a - t, len, t), 500, 500, tilt);
      const out = [0, 1, 2, 3].map((k) => turn(arm, 500, 500, (k * Math.PI) / 2));
      if (rnd() < 0.4) out.splice(int(0, 3), 1);
      if (a > 190 && rnd() < 0.6) out.push(ngon(500, 500, int(55, 85), pick([3, 4, 6]), rnd() * 6));
      return out.every((s) => inRoom(s, 40)) ? out : [];
    },
    // wedges around an open centre
    star() {
      const n = int(4, 6), hub = int(90, 170), out = [], start = rnd() * 6, half = int(24, 38);
      const outer = int(400, 460);
      for (let i = 0; i < n; i++) {
        const a0 = start + (i * 2 * Math.PI) / n, a1 = start + ((i + 1) * 2 * Math.PI) / n;
        let s = rect(500 - outer, 500 - outer, 2 * outer, 2 * outer);
        s = clip(s, Math.sin(a0), -Math.cos(a0), Math.sin(a0) * 500 - Math.cos(a0) * 500 - half);
        s = clip(s, -Math.sin(a1), Math.cos(a1), -Math.sin(a1) * 500 + Math.cos(a1) * 500 - half);
        const am = (a0 + a1) / 2;
        s = clip(s, -Math.cos(am), -Math.sin(am), -(Math.cos(am) * 500 + Math.sin(am) * 500) - hub);
        if (s.length >= 6 && area(s) > 8000 && rnd() > 0.12) out.push(s);
      }
      return out;
    },
    // a broken ring with something inside
    ring() {
      const o = int(300, 400), t = int(40, 70), g = int(90, 170), out = [], tilt = (int(0, 3) * 15 * Math.PI) / 180 * (o < 340 ? 1 : 0);
      for (let k = 0; k < 4; k++) {
        const cut = int(-o + 60, o - 60 - g);
        const a = [500 - o, 500 - o, 500 + cut, 500 - o, 500 + cut, 500 - o + t, 500 - o, 500 - o + t];
        const b = [500 + cut + g, 500 - o, 500 + o - t + 10, 500 - o, 500 + o - t + 10, 500 - o + t, 500 + cut + g, 500 - o + t];
        const whole = rnd() < 0.45;
        const side = whole ? [rect(500 - o, 500 - o, 2 * o - t + 10, t)] : [a, b].filter((s) => s[2] - s[0] > 45);
        out.push(...side.map((s) => turn(s, 500, 500, (k * Math.PI) / 2 + tilt)));
      }
      if (rnd() < 0.7) out.push(ngon(500 + int(-60, 60), 500 + int(-60, 60), int(60, 120), pick([3, 4, 6]), rnd() * 6));
      return out.every((s) => inRoom(s, 25)) ? out : [];
    },
    // slanted bars
    bars() {
      const a = (pick([20, 30, 45, 60, 120, 135, 150]) * Math.PI) / 180;
      return apart(int(4, 6), () => { const l = int(240, 520), t = int(36, 70), x = int(200, 800), y = int(200, 800); return turn(rect(x - l / 2, y - t / 2, l, t), x, y, rnd() < 0.75 ? a : a + Math.PI / 2); }, 75, 40);
    },
    // L, T and plus pieces
    furniture() {
      return apart(int(3, 5), () => {
        const x = int(80, 700), y = int(80, 700), u = int(60, 95);
        const p = pick([
          [0, 0, 1, 0, 1, 2, 3, 2, 3, 3, 0, 3], [0, 0, 3, 0, 3, 1, 2, 1, 2, 3, 1, 3, 1, 1, 0, 1],
          [1, 0, 2, 0, 2, 1, 3, 1, 3, 2, 2, 2, 2, 3, 1, 3, 1, 2, 0, 2, 0, 1, 1, 1], [0, 0, 1, 0, 1, 2, 2, 2, 2, 0, 3, 0, 3, 3, 0, 3],
          [0, 0, 2, 0, 2, 2, 3, 2, 3, 3, 1, 3, 1, 1, 0, 1]]).map((v, i) => v * u + (i % 2 ? y : x));
        return turn(p, x + 1.5 * u, y + 1.5 * u, int(0, 3) * Math.PI / 2 + (rnd() < 0.3 ? Math.PI / 4 : 0));
      });
    },
    // loose shards
    shards() {
      return apart(int(4, 6), () => {
        const x = int(150, 850), y = int(150, 850), r = int(110, 230), n = int(3, 4), a = rnd() * 6;
        return Array.from({ length: n }, (_, i) => { const b = a + ((i + rnd() * 0.5) * 2 * Math.PI) / n; return [x + r * Math.cos(b), y + r * Math.sin(b)]; }).flat();
      }, 65, 45);
    },
  };
}

// How alike two layouts look, 0..1, whichever way round they are turned or flipped.
const N = 24;
export function fingerprint(shapes) {
  const f = new Uint8Array(N * N);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++)
    f[j * N + i] = shapes.some((s) => G.pointInShape(((i + 0.5) * 1000) / N, ((j + 0.5) * 1000) / N, s)) ? 1 : 0;
  return f;
}
export function likeness(a, b) {
  let best = 0;
  for (let t = 0; t < 8; t++) {
    let both = 0, na = 0, nb = 0;
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      let x = t & 1 ? N - 1 - i : i, y = t & 2 ? N - 1 - j : j;
      if (t & 4) [x, y] = [y, x];
      const p = a[j * N + i], q = b[y * N + x];
      both += p & q; na += p; nb += q;
    }
    const pa = na / (N * N), pb = nb / (N * N);
    best = Math.max(best, (both / (N * N) - pa * pb) / (Math.sqrt(pa * (1 - pa) * pb * (1 - pb)) || 1));
  }
  return best;
}
