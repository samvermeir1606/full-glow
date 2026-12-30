// Checks every stored room with the game's own rule. Run: node tools/check.mjs
import * as G from '../js/geometry.js';
import { LEVELS, DAILIES, CHAPTERS } from '../js/levels.js';
let bad = CHAPTERS.reduce((a, c) => a + c.size, 0) === LEVELS.length ? 0 : 1;
for (const [name, list] of Object.entries({ LEVELS, DAILIES }))
  list.forEach((l, i) => {
    const e = G.edgesOf(l.shapes), p = G.samplePoints(l.shapes), needs = G.needsOf(l, p);
    const lit = (ms) => l.solution.map(([x, y]) => G.litMask(x, y, p, e, ms));
    const full = lit(G.readyMirrors(l.mirrors, l.shapes));
    const j = G.judge(needs, full, l.lamps), works = j.solved && j.dark + j.tint === 0;
    const spare = l.lamps.some((_, k) => G.judge(needs, full.filter((_, j) => j !== k), l.lamps.filter((_, j) => j !== k)).solved);
    const idle = l.mirrors.length > 0 && G.judge(needs, lit([]), l.lamps).solved;
    if (!works || spare || idle || l.solution.length !== l.lamps.length) { bad++; console.log('FAIL', name, i + 1, { works, spare, idle }); }
  });
console.log(`${LEVELS.length} levels and ${DAILIES.length} dailies checked, ${bad} failed`);
process.exit(bad ? 1 : 0);
