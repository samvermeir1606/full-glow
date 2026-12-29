// Room geometry shared by the game and the level generator.
// The room is a ROOM x ROOM square. A shape is a flat list [x0,y0,x1,y1,...].
export const ROOM = 1000;
export const LIFT = 3;        // how far a lamp sits off a wall or corner
const STEP = 8;               // spacing of the points used to measure darkness
export const DARK_ALLOWED = 5; // sample points that may stay dark on a win

export function pointInShape(x, y, s) {
  let inside = false;
  for (let i = 0, j = s.length - 2; i < s.length; j = i, i += 2) {
    const yi = s[i + 1], yj = s[j + 1];
    if (yi > y !== yj > y && x < ((s[j] - s[i]) * (y - yi)) / (yj - yi) + s[i]) inside = !inside;
  }
  return inside;
}

export function edgesOf(shapes) {
  const out = [];
  for (const s of shapes)
    for (let i = 0; i < s.length; i += 2) {
      const j = (i + 2) % s.length;
      out.push([s[i], s[i + 1], s[j], s[j + 1]]);
    }
  return out;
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

export function canSee(ax, ay, bx, by, edges) {
  for (const [cx, cy, dx, dy] of edges) {
    const a = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
    const b = (bx - ax) * (dy - ay) - (by - ay) * (dx - ax);
    if (a > 0 === b > 0) continue;
    const c = (dx - cx) * (ay - cy) - (dy - cy) * (ax - cx);
    const d = (dx - cx) * (by - cy) - (dy - cy) * (bx - cx);
    if (c > 0 !== d > 0) return false;
  }
  return true;
}

export function litMask(x, y, pts, edges) {
  const mask = new Uint8Array(pts.length / 2);
  for (let i = 0; i < mask.length; i++) mask[i] = canSee(x, y, pts[2 * i], pts[2 * i + 1], edges) ? 1 : 0;
  return mask;
}

export function countDark(masks, n) {
  let dark = 0;
  for (let i = 0; i < n; i++) if (!masks.some((m) => m[i])) dark++;
  return dark;
}

// Outline of everything a lamp can see, for drawing.
export function lightPolygon(x, y, edges) {
  const R = ROOM;
  const all = [...edges, [0, 0, R, 0], [R, 0, R, R], [R, R, 0, R], [0, R, 0, 0]];
  const angles = [];
  for (const [ex, ey] of all) {
    const a = Math.atan2(ey - y, ex - x);
    angles.push(a - 1e-4, a + 1e-4);
  }
  angles.sort((p, q) => p - q);
  return angles.map((a) => {
    const dx = Math.cos(a), dy = Math.sin(a);
    let best = 2 * R;
    for (const [cx, cy, ex, ey] of all) {
      const sx = ex - cx, sy = ey - cy;
      const den = dx * sy - dy * sx;
      if (Math.abs(den) < 1e-12) continue;
      const t = ((cx - x) * sy - (cy - y) * sx) / den;
      const u = ((cx - x) * dy - (cy - y) * dx) / den;
      if (t > 0 && t < best && u >= -1e-9 && u <= 1 + 1e-9) best = t;
    }
    return [x + dx * best, y + dy * best];
  });
}

// Spots a lamp clicks onto: the room's corners and every block's corners.
export function snapPoints(shapes) {
  const L = LIFT, F = ROOM - LIFT;
  const out = [[L, L], [F, L], [F, F], [L, F]].filter(([x, y]) => isFree(x, y, shapes));
  for (const s of shapes) {
    const n = s.length;
    for (let i = 0; i < n; i += 2) {
      const x = s[i], y = s[i + 1];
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
  for (const [ax, ay, bx, by] of edgesOf(shapes)) {
    const dx = bx - ax, dy = by - ay, len = Math.hypot(dx, dy);
    const t = Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / (len * len)));
    for (const side of [1, -1]) {
      const px = ax + dx * t - (dy / len) * LIFT * side;
      const py = ay + dy * t + (dx / len) * LIFT * side;
      const d = Math.hypot(px - x, py - y);
      if (d < bestD && isFree(px, py, shapes)) { best = [px, py]; bestD = d; }
    }
  }
  return best;
}
