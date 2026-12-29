// Checks that every stored solution lights its room under the game's own rule. Run: node tools/check.mjs
import * as G from '../js/geometry.js';
import { LEVELS, DAILIES } from '../js/levels.js';
let bad = 0;
for (const [name, list] of Object.entries({ LEVELS, DAILIES }))
  list.forEach((l, i) => {
    const e = G.edgesOf(l.shapes), p = G.samplePoints(l.shapes), snaps = G.snapPoints(l.shapes);
    const dark = G.countDark(l.solution.map(([x, y]) => G.litMask(x, y, p, e)), p.length / 2);
    const reachable = l.solution.every(([x, y]) => snaps.some((s) => Math.hypot(s[0] - x, s[1] - y) < 0.02));
    if (dark > G.DARK_ALLOWED || l.solution.length !== l.lamps || !reachable) { bad++; console.log('FAIL', name, i, dark, reachable); }
  });
console.log(`${LEVELS.length} levels and ${DAILIES.length} dailies checked, ${bad} failed`);
process.exit(bad ? 1 : 0);
