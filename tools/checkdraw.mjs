// Checks that the light drawn on screen matches the light the rules count. Run: node tools/checkdraw.mjs
import * as G from '../js/geometry.js';
import { LEVELS, DAILIES } from '../js/levels.js';
let bad = 0, lamps = 0;
for (const [name, list] of Object.entries({ LEVELS, DAILIES }))
  list.forEach((l, i) => {
    const e = G.edgesOf(l.shapes), p = G.samplePoints(l.shapes, 16), ms = G.readyMirrors(l.mirrors, l.shapes);
    // stored spots, plus a few others a player might try
    const spots = [...l.solution, ...G.snapPoints(l.shapes).filter((_, k) => k % 4 === 0), [333, 418], [710, 645]].filter(([x, y]) => G.isFree(x, y, l.shapes));
    spots.forEach(([x, y], k) => {
      const mask = G.litMask(x, y, p, e, ms), polys = G.lightPolygons(x, y, e, ms).map((q) => q.flat());
      let hidden = 0, extra = 0;
      for (let s = 0; s < mask.length; s++) {
        const shown = polys.some((q) => G.pointInShape(p[2 * s], p[2 * s + 1], q));
        // Points exactly on a wall's face, or on a line that grazes a corner, have no area around
        // them. A real gap also has neighbours that are lit but not drawn.
        const gap = ([dx, dy]) => {
          const q = [p[2 * s] + dx, p[2 * s + 1] + dy];
          return !l.shapes.some((b) => G.pointInShape(...q, b)) && G.litMask(x, y, q, e, ms)[0] && !polys.some((o) => G.pointInShape(...q, o));
        };
        if (mask[s] && !shown && [[1, .3], [-.3, 1], [-1, -.3], [.3, -1]].filter(gap).length >= 2) hidden++;
        if (!mask[s] && shown) extra++;
      }
      lamps++;
      if (hidden + extra > 3) { bad++; if (bad < 15) console.log('MISMATCH', name, i + 1, 'spot', k, [x, y], { hidden, extra, mirrors: ms.length }); }
    });
  });
console.log(`${lamps} lamp positions compared, ${bad} mismatched`);
process.exit(bad ? 1 : 0);
