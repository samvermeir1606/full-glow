// Light and room geometry, shared by the game and the level generator.
// The room is a ROOM x ROOM square. A shape is a flat list [x0,y0,x1,y1,...].
//
// Level format:
//   lamps    colour of each lamp: 0 plain, 1 teal, 2 violet
//   shapes   blocks that stop light
//   mirrors  [x1,y1,x2,y2] on the face of a block or wall; light bounces once
//   rugs     [x,y,w,h] floor that needs no light
//   cats     [x,y,r] circles that must stay dark
//   patches  [x,y,r,[colours]] circles that need light of every listed colour
//   solution one lamp position per lamp
export const ROOM = 1000;
export const LIFT = 3;          // how far a lamp sits off a wall or corner
export const DARK_ALLOWED = 2;  // sample points that may stay dark on a win
const STEP = 8;                 // spacing of the points used to measure light

export function pointInShape(x, y, s) {
  let inside = false;
  for (let i = 0, j = s.length - 2; i < s.length; j = i, i += 2) {
    const yi = s[i + 1], yj = s[j + 1];
    if (yi > y !== yj > y && x < ((s[j] - s[i]) * (y - yi)) / (yj - yi) + s[i]) inside = !inside;
  }
  return inside;
}

// all block edges in one flat array: x1,y1,x2,y2,...
export function edgesOf(shapes) {
  const out = [];
  for (const s of shapes)
    for (let i = 0; i < s.length; i += 2) {
      const j = (i + 2) % s.length;
      out.push(s[i], s[i + 1], s[j], s[j + 1]);
    }
  return Float64Array.from(out);
}

export function isFree(x, y, shapes) {
  return x >= LIFT && y >= LIFT && x <= ROOM - LIFT && y <= ROOM - LIFT &&
    !shapes.some((s) => pointInShape(x, y, s));
}

export function samplePoints(shapes, step = STEP) {
  const pts = [];
  for (let y = step / 2; y < ROOM; y += step)
    for (let x = step / 2; x < ROOM; x += step)
      if (!shapes.some((s) => pointInShape(x, y, s))) pts.push(x, y);
  return Float64Array.from(pts);
}

export function canSee(ax, ay, bx, by, e) {
  const ux = bx - ax, uy = by - ay;
  for (let i = 0; i < e.length; i += 4) {
    const cx = e[i], cy = e[i + 1], dx = e[i + 2], dy = e[i + 3];
    if (ux * (cy - ay) - uy * (cx - ax) > 0 === ux * (dy - ay) - uy * (dx - ax) > 0) continue;
    const vx = dx - cx, vy = dy - cy;
    if (vx * (ay - cy) - vy * (ax - cx) > 0 !== vx * (by - cy) - vy * (bx - cx) > 0) return false;
  }
  return true;
}

// Work out which side of each mirror faces the room.
export function readyMirrors(mirrors, shapes) {
  return mirrors.map(([ax, ay, bx, by]) => {
    const len = Math.hypot(bx - ax, by - ay);
    let nx = -(by - ay) / len, ny = (bx - ax) / len;
    if (!isFree((ax + bx) / 2 + nx * 5, (ay + by) / 2 + ny * 5, shapes)) { nx = -nx; ny = -ny; }
    return { ax, ay, bx, by, nx, ny, len };
  });
}
const front = (m, x, y) => (x - m.ax) * m.nx + (y - m.ay) * m.ny;

const NEAR = 1e-4;

export function seesVia(lx, ly, px, py, m, e) {
  const dl = front(m, lx, ly), dp = front(m, px, py);
  if (dl <= 0.01 || dp <= 0.01) return false;
  const ix = lx - 2 * dl * m.nx, iy = ly - 2 * dl * m.ny, t = dl / (dl + dp);
  const qx = ix + (px - ix) * t, qy = iy + (py - iy) * t;
  const u = ((qx - m.ax) * (m.bx - m.ax) + (qy - m.ay) * (m.by - m.ay)) / (m.len * m.len);
  if (u <= 0 || u >= 1) return false;
  // both legs stop just short of the mirror, along their own line, so its own face never blocks them
  return canSee(lx, ly, qx + (lx - qx) * NEAR, qy + (ly - qy) * NEAR, e) &&
    canSee(qx + (px - qx) * NEAR, qy + (py - qy) * NEAR, px, py, e);
}

// 1 for every sample point the lamp lights, directly or off one mirror
export function litMask(x, y, pts, edges, mirrors = []) {
  const mask = new Uint8Array(pts.length / 2);
  for (let i = 0; i < mask.length; i++) {
    const px = pts[2 * i], py = pts[2 * i + 1];
    mask[i] = canSee(x, y, px, py, edges) || mirrors.some((m) => seesVia(x, y, px, py, m, edges)) ? 1 : 0;
  }
  return mask;
}

const inRug = (x, y, [rx, ry, w, h]) => x > rx && x < rx + w && y > ry && y < ry + h;
const inDisc = (x, y, [cx, cy, r]) => Math.hypot(x - cx, y - cy) < r;

// What each sample point asks for: 0 nothing, 1 any light, 2 teal, 4 violet, 6 both, 8 darkness
export function needsOf(level, pts) {
  const out = new Uint8Array(pts.length / 2);
  for (let i = 0; i < out.length; i++) {
    const x = pts[2 * i], y = pts[2 * i + 1];
    const patch = level.patches.find((p) => inDisc(x, y, p));
    out[i] = level.cats.some((c) => inDisc(x, y, c)) ? 8
      : patch ? patch[3].reduce((a, c) => a | (1 << c), 0)
      : level.rugs.some((r) => inRug(x, y, r)) ? 0 : 1;
  }
  return out;
}

// masks and colours are parallel lists, one entry per placed lamp
export function judge(needs, masks, colours) {
  let dark = 0, tint = 0, woken = 0, total = 0, spot = -1;
  for (let i = 0; i < needs.length; i++) {
    const n = needs[i];
    if (!n) continue;
    let got = 0;
    for (let k = 0; k < masks.length; k++) if (masks[k][i]) got |= 1 | (1 << colours[k]);
    if (n === 8) { if (got) woken++; continue; }
    total++;
    if ((got & n) !== n) { if (n === 1) { dark++; spot = i; } else tint++; }
  }
  return { dark, tint, woken, total, spot, solved: dark + tint <= DARK_ALLOWED && woken === 0 };
}

const WALLS = [0, 0, ROOM, 0, ROOM, 0, ROOM, ROOM, ROOM, ROOM, 0, ROOM, 0, ROOM, 0, 0];
function castRay(x, y, dx, dy, all) {
  let best = 2 * ROOM;
  for (let i = 0; i < all.length; i += 4) {
    const cx = all[i], cy = all[i + 1], sx = all[i + 2] - cx, sy = all[i + 3] - cy;
    const den = dx * sy - dy * sx;
    if (Math.abs(den) < 1e-12) continue;
    const t = ((cx - x) * sy - (cy - y) * sx) / den, u = ((cx - x) * dy - (cy - y) * dx) / den;
    if (t > 0 && t < best && u >= -1e-9 && u <= 1 + 1e-9) best = t;
  }
  return best;
}

// Every point where a shadow can begin: ends of edges, and places where overlapping blocks cross.
const cornerCache = new WeakMap();
function cornersOf(edges, all) {
  let out = cornerCache.get(edges);
  if (out) return out;
  out = [];
  for (let i = 0; i < all.length; i += 4) {
    out.push(all[i], all[i + 1]);
    const ax = all[i], ay = all[i + 1], ux = all[i + 2] - ax, uy = all[i + 3] - ay;
    for (let j = i + 4; j < all.length; j += 4) {
      const vx = all[j + 2] - all[j], vy = all[j + 3] - all[j + 1], den = ux * vy - uy * vx;
      if (Math.abs(den) < 1e-9) continue;
      const t = ((all[j] - ax) * vy - (all[j + 1] - ay) * vx) / den, w = ((all[j] - ax) * uy - (all[j + 1] - ay) * ux) / den;
      if (t > 0 && t < 1 && w > 0 && w < 1) out.push(ax + ux * t, ay + uy * t);
    }
  }
  cornerCache.set(edges, out);
  return out;
}

// Outlines of everything a lamp lights, for drawing: direct light first, then each reflection.
export function lightPolygons(x, y, edges, mirrors = []) {
  const all = Float64Array.from([...edges, ...WALLS]);
  const corners = cornersOf(edges, all), angles = [];
  for (let i = 0; i < corners.length; i += 2) {
    const a = Math.atan2(corners[i + 1] - y, corners[i] - x);
    angles.push(a - 1e-4, a + 1e-4);
  }
  angles.sort((p, q) => p - q);
  const out = [angles.map((a) => {
    const dx = Math.cos(a), dy = Math.sin(a), t = castRay(x, y, dx, dy, all);
    return [x + dx * t, y + dy * t];
  })];
  for (const m of mirrors) {
    const d = front(m, x, y);
    if (d <= 0.01) continue;
    const ix = x - 2 * d * m.nx, iy = y - 2 * d * m.ny; // the lamp's image behind the mirror
    // u: how far along the mirror a ray leaves it
    const cuts = [0, 1];
    const along = (px, py) => ((px - m.ax) * (m.bx - m.ax) + (py - m.ay) * (m.by - m.ay)) / (m.len * m.len);
    for (let i = 0; i < corners.length; i += 2) {
      const vx = corners[i], vy = corners[i + 1], f = front(m, vx, vy);
      if (Math.abs(f) <= 0.01) cuts.push(along(vx, vy)); // a block meets the mirror here
      if (f <= 0.01) continue;
      const t = d / (d + f);
      cuts.push(along(ix + (vx - ix) * t, iy + (vy - iy) * t));
      if (f < d) { const s = d / (d - f); cuts.push(along(x + (vx - x) * s, y + (vy - y) * s)); }
    }
    const us = cuts.filter((u) => u >= 0 && u <= 1).flatMap((u) => [u - 1e-5, u + 1e-5]).filter((u) => u > 0 && u < 1).sort((p, q) => p - q);
    let near = [], far = [];
    const flush = () => { if (near.length > 1) out.push([...near, ...far.reverse()]); near = []; far = []; };
    for (const u of us) {
      const qx = m.ax + (m.bx - m.ax) * u, qy = m.ay + (m.by - m.ay) * u;
      if (!canSee(x, y, qx + (x - qx) * NEAR, qy + (y - qy) * NEAR, edges)) { flush(); continue; }
      const len = Math.hypot(qx - ix, qy - iy), dx = (qx - ix) / len, dy = (qy - iy) / len;
      const sx = qx + dx * 0.01, sy = qy + dy * 0.01, t = castRay(sx, sy, dx, dy, all);
      near.push([qx, qy]); far.push([sx + dx * t, sy + dy * t]);
    }
    flush();
  }
  return out;
}

// Spots a lamp clicks onto: the room's corners and every block's corners.
export function snapPoints(shapes) {
  const L = LIFT, F = ROOM - LIFT;
  const out = [[L, L], [F, L], [F, F], [L, F]].filter(([x, y]) => isFree(x, y, shapes));
  for (const s of shapes) {
    const n = s.length;
    for (let i = 0; i < n; i += 2) {
      const x = s[i], y = s[i + 1];
      if (x < 0 || y < 0 || x > ROOM || y > ROOM) continue;
      const unit = (k) => {
        const dx = s[k] - x, dy = s[k + 1] - y, d = Math.hypot(dx, dy);
        return [dx / d, dy / d];
      };
      const [ax, ay] = unit((i + n - 2) % n), [bx, by] = unit((i + 2) % n);
      const base = Math.atan2(-(ay + by), -(ax + bx));
      for (let k = 0; k < 16; k++) {
        const a = base + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * (Math.PI / 8);
        const px = Math.min(F, Math.max(L, x + Math.cos(a) * L * 1.5));
        const py = Math.min(F, Math.max(L, y + Math.sin(a) * L * 1.5));
        if (isFree(px, py, shapes)) { out.push([px, py]); break; }
      }
    }
  }
  return out;
}

// Closest legal lamp position: inside the room and outside every block.
export function nearestFree(x, y, shapes) {
  const clamp = (v) => Math.min(ROOM - LIFT, Math.max(LIFT, v));
  x = clamp(x); y = clamp(y);
  if (isFree(x, y, shapes)) return [x, y];
  let best = null, bestD = Infinity;
  const e = edgesOf(shapes);
  for (let i = 0; i < e.length; i += 4) {
    const dx = e[i + 2] - e[i], dy = e[i + 3] - e[i + 1], len = Math.hypot(dx, dy);
    const t = Math.min(1, Math.max(0, ((x - e[i]) * dx + (y - e[i + 1]) * dy) / (len * len)));
    for (const side of [1, -1]) {
      const px = e[i] + dx * t - (dy / len) * LIFT * side;
      const py = e[i + 1] + dy * t + (dx / len) * LIFT * side;
      const d = Math.hypot(px - x, py - y);
      if (d < bestD && isFree(px, py, shapes)) { best = [px, py]; bestD = d; }
    }
  }
  return best;
}
