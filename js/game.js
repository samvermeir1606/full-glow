import * as G from './geometry.js?v=2';
import { LEVELS, DAILIES, CHAPTERS } from './levels.js?v=2';

const $ = (id) => document.getElementById(id);
const canvas = $('room'), ctx = canvas.getContext('2d');
const CLAY = '#d9805f', FLOOR = '#2b1322';
// lamp colours: plain, teal, violet. near/far tint the floor, solid fills patches.
const HUES = [
  { near: '255,206,104', far: '255,234,200', bulb: '#ffe0a0', edge: '#c4622f' },
  { near: '88,214,196', far: '206,240,226', bulb: '#4fd6c2', edge: '#0b6b60', solid: '31,184,165', name: 'teal' },
  { near: '176,146,255', far: '226,214,250', bulb: '#a88bff', edge: '#4c2fb0', solid: '124,88,240', name: 'violet' },
];
const TRAY = 84;          // height of the lamp tray under the room, in px
const FINGER = 46;        // on touch, the lamp floats this far above the finger
const SNAP = 26;          // room units
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;

// ---- saved progress ----
let memory = {};
try { memory = JSON.parse(localStorage.getItem('full-glow-2')) || {}; } catch {}
const save = () => { try { localStorage.setItem('full-glow-2', JSON.stringify(memory)); } catch {} };

// ---- which puzzle ----
const today = () => { const d = new Date(); return Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 864e5); };
let day = today();
const dailyLevel = () => DAILIES[day % DAILIES.length];
const clockText = (ms) => { const s = Math.floor(ms / 1000); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };

let id, level, edges, points, needs, catAt, mirrors, snaps, lamps, drag, won, wonAt, started, elapsed, usedHint, hintSpot;
let size = 300, pad = 18, dpr = 1;

function load(next) {
  id = next;
  const isDaily = id === 'daily';
  if (isDaily) day = today();
  level = isDaily ? dailyLevel() : LEVELS[id];
  edges = G.edgesOf(level.shapes);
  points = G.samplePoints(level.shapes);
  needs = G.needsOf(level, points);
  catAt = needs.map((n, k) => (n === 8 ? level.cats.findIndex(([x, y, r]) => Math.hypot(points[2 * k] - x, points[2 * k + 1] - y) < r) : 0));
  mirrors = G.readyMirrors(level.mirrors, level.shapes);
  snaps = G.snapPoints(level.shapes);
  $('name').textContent = isDaily ? 'Today' : 'Room ' + (id + 1);
  if (!isDaily) { memory.last = id; save(); }
  $('levels').hidden = true;
  restart();
}

function restart() {
  lamps = level.lamps.map((colour) => ({ colour, x: 0, y: 0, placed: false }));
  drag = null; won = false; started = 0; elapsed = 0; usedHint = false; hintSpot = null; missed = null;
  $('won').hidden = true; $('tools').hidden = false; $('clock').textContent = '0:00';
  say(intro());
  draw();
}
// What to know before starting: the first room of each chapter explains its twist.
const STARTS = CHAPTERS.map((_, i) => CHAPTERS.slice(0, i).reduce((a, c) => a + c.size, 0));
const LESSONS = [
  'Drag the lamps into the room. Light every part of the floor.',
  'Keep the cat in the dark. The striped rug needs no light.',
  'Each colored circle needs light from a lamp of its own color.',
  'Light bounces once off a mirror.',
  'Cats, colors and mirrors together.',
];
function intro() {
  const c = STARTS.indexOf(id);
  if (c >= 0) return LESSONS[c];
  if (id === 1) return 'Lamps can also sit on walls and corners.';
  if (level.patches.some((p) => p[3].length > 1)) return 'A two-color circle needs both colors at once.';
  return '';
}
const say = (t) => { $('note').textContent = t; };
const key = () => (id === 'daily' ? 'd' + day : 'r' + id);

// ---- lamps ----
function shine(lamp) {
  lamp.mask = G.litMask(lamp.x, lamp.y, points, edges, mirrors);
  lamp.polys = G.lightPolygons(lamp.x, lamp.y, edges, mirrors);
}
function putLamp(lamp, x, y) {
  let spot = null, near = SNAP;
  for (const [sx, sy] of hintSpot ? [...snaps, hintSpot] : snaps) {
    const d = Math.hypot(sx - x, sy - y);
    if (d < near) { near = d; spot = [sx, sy]; }
  }
  spot ||= G.nearestFree(x, y, level.shapes);
  if (!spot) return;
  if (lamp.placed && lamp.x === spot[0] && lamp.y === spot[1]) return;
  [lamp.x, lamp.y] = spot;
  lamp.placed = true;
  shine(lamp);
}
const judge = () => {
  const on = lamps.filter((l) => l.placed);
  return G.judge(needs, on.map((l) => l.mask), on.map((l) => l.colour));
};
let missed = null; // the last small dark spot, circled so it can be found
function settle() {
  const j = judge();
  missed = null;
  if (j.solved && lamps.every((l) => l.placed)) return win();
  if (j.woken) return say('The cat is awake. Move that light away.');
  if (!lamps.every((l) => l.placed)) return say('');
  if (!j.dark && j.tint) return say('The floor is lit, but a circle is missing its color.');
  if (j.dark < 40 && j.spot >= 0) missed = [points[2 * j.spot], points[2 * j.spot + 1]];
  say(Math.min(99, Math.floor(100 * (1 - (j.dark + j.tint) / j.total))) + '% lit');
}
function win() {
  won = true; wonAt = performance.now(); hintSpot = null;
  elapsed = Date.now() - started;
  const best = memory[key()];
  if (!usedHint && (!best || best === true || elapsed < best)) memory[key()] = elapsed;
  else if (!best) memory[key()] = true; // solved with a hint: counts, but sets no time
  save();
  $('clock').textContent = clockText(elapsed);
  say(usedHint ? 'Fully lit, with a hint.'
    : best > 0 && best !== true && elapsed >= best ? `Fully lit in ${clockText(elapsed)}. Your best is ${clockText(best)}.`
    : `Fully lit in ${clockText(elapsed)}.`);
  $('tools').hidden = true; $('won').hidden = false;
  $('next').textContent = id === 'daily' ? 'More rooms' : id + 1 < LEVELS.length ? 'Next room' : 'All rooms';
  animate();
}
setInterval(() => { if (started && !won) $('clock').textContent = clockText(Date.now() - started); }, 250);

// ---- drawing ----
const toPx = (v) => pad + (v / G.ROOM) * size;
const trayX = (i) => pad + size / 2 + (i - (level.lamps.length - 1) / 2) * 62;
const trayY = () => pad + size + TRAY / 2 + 6;

function path(list) { // [[x,y],...] in room units
  ctx.beginPath();
  list.forEach(([x, y], i) => ctx[i ? 'lineTo' : 'moveTo'](toPx(x), toPx(y)));
  ctx.closePath();
}
function mark(colour, x, y, r) { // teal is a triangle, violet a square, so colour is never the only cue
  ctx.beginPath();
  if (colour === 1) { ctx.moveTo(x, y - r); ctx.lineTo(x + r, y + r * .8); ctx.lineTo(x - r, y + r * .8); ctx.closePath(); }
  else ctx.rect(x - r * .8, y - r * .8, r * 1.6, r * 1.6);
}
function bulb(x, y, colour, lit, held) {
  const h = HUES[colour];
  if (lit) {
    const r = held ? 30 : 20, g = ctx.createRadialGradient(x, y, 2, x, y, r);
    g.addColorStop(0, `rgba(${h.near},.95)`); g.addColorStop(1, `rgba(${h.near},0)`);
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill();
  }
  ctx.beginPath(); ctx.arc(x, y, lit ? 8 : 13, 0, 7);
  ctx.fillStyle = lit && !colour ? '#fffaf0' : h.bulb; ctx.fill();
  ctx.lineWidth = 2.5; ctx.strokeStyle = lit ? h.edge : FLOOR; ctx.stroke();
  if (colour) { mark(colour, x, y, lit ? 4 : 6); ctx.fillStyle = FLOOR; ctx.fill(); }
}
function lightFrom(l, fill) { ctx.fillStyle = fill; for (const p of l.polys) { path(p); ctx.fill(); } }
function disc([x, y, r]) { ctx.beginPath(); ctx.arc(toPx(x), toPx(y), (r / G.ROOM) * size, 0, 7); }

function drawRug([x, y, w, h]) {
  const k = size / G.ROOM;
  ctx.save();
  ctx.beginPath(); ctx.rect(toPx(x), toPx(y), w * k, h * k); ctx.clip();
  ctx.fillStyle = 'rgba(126,52,74,.62)'; ctx.fillRect(toPx(x), toPx(y), w * k, h * k);
  ctx.strokeStyle = 'rgba(232,150,140,.38)'; ctx.lineWidth = 3;
  ctx.beginPath();
  for (let d = 0; d < (w + h) * k; d += 11) { ctx.moveTo(toPx(x) + d, toPx(y)); ctx.lineTo(toPx(x) + d - h * k, toPx(y) + h * k); }
  ctx.stroke();
  ctx.restore();
}
function drawCat([x, y, r], awake) {
  const s = (r / G.ROOM) * size / 20; // drawn on a 40 x 40 square
  ctx.save();
  ctx.translate(toPx(x), toPx(y)); ctx.scale(s, s);
  ctx.beginPath(); ctx.arc(0, 0, 20, 0, 7);
  ctx.fillStyle = awake ? '#ff5a3c' : 'rgba(24,10,28,.8)'; ctx.fill();
  ctx.fillStyle = '#b9b4c6';
  ctx.beginPath(); ctx.ellipse(1, 3, 14, 10.5, 0, 0, 7); ctx.fill();       // body
  ctx.beginPath(); ctx.arc(-6, 0, 7.5, 0, 7); ctx.fill();                   // head
  ctx.beginPath(); ctx.moveTo(-13, -2); ctx.lineTo(-12, -11); ctx.lineTo(-6, -6); ctx.lineTo(-1, -11); ctx.lineTo(0, -2); ctx.fill();
  ctx.strokeStyle = '#8d879e'; ctx.lineWidth = 3; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.arc(1, 3, 11, .1, 2.3); ctx.stroke();                // tail
  ctx.strokeStyle = ctx.fillStyle = '#23122a'; ctx.lineWidth = 1.5;
  for (const ex of [-9, -3]) {
    ctx.beginPath();
    if (awake) { ctx.arc(ex, -.5, 1.9, 0, 7); ctx.fill(); } else { ctx.arc(ex, -1, 1.8, .3, 2.84); ctx.stroke(); }
  }
  ctx.restore();
}
function drawPatch(p) {
  const [x, y, r, wants] = p, k = size / G.ROOM;
  ctx.save();
  disc(p); ctx.clip();
  ctx.fillStyle = '#3a2440'; ctx.fillRect(toPx(x - r), toPx(y - r), 2 * r * k, 2 * r * k);
  if (wants.length > 1) ctx.globalCompositeOperation = 'lighter';
  for (const l of lamps) if (l.placed && wants.includes(l.colour)) lightFrom(l, `rgb(${HUES[l.colour].solid})`);
  ctx.globalCompositeOperation = 'source-over';
  ctx.restore();
  wants.forEach((c, i) => { // outline: one arc per colour asked for
    const a = -Math.PI / 2 + (i * 2 * Math.PI) / wants.length;
    ctx.beginPath(); ctx.arc(toPx(x), toPx(y), r * k - 2, a, a + (2 * Math.PI) / wants.length);
    ctx.lineWidth = 4; ctx.strokeStyle = HUES[c].bulb; ctx.stroke();
  });
}
function drawWants([x, y, , wants]) { // drawn over the blocks so it can always be read
  wants.forEach((c, i) => {
    mark(c, toPx(x) + (wants.length > 1 ? (i ? -9 : 9) : 0), toPx(y), 6);
    ctx.fillStyle = '#fff'; ctx.fill(); ctx.lineWidth = 1.5; ctx.strokeStyle = FLOOR; ctx.stroke();
  });
}
function ring([x, y], colour) {
  ctx.beginPath(); ctx.arc(toPx(x), toPx(y), 15, 0, 7);
  ctx.lineWidth = 6; ctx.strokeStyle = FLOOR; ctx.stroke();
  ctx.lineWidth = 3; ctx.strokeStyle = colour; ctx.stroke();
}
function blocks() {
  ctx.fillStyle = CLAY;
  for (const s of level.shapes) {
    const pts = []; for (let i = 0; i < s.length; i += 2) pts.push([s[i], s[i + 1]]);
    path(pts); ctx.fill();
  }
}

function draw() {
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, size + 2 * pad, size + 2 * pad + TRAY);
  ctx.save();
  ctx.beginPath(); ctx.rect(pad, pad, size, size); ctx.clip();
  ctx.fillStyle = FLOOR; ctx.fillRect(pad, pad, size, size);
  for (const l of lamps) {
    if (!l.placed) continue;
    const h = HUES[l.colour], g = ctx.createRadialGradient(toPx(l.x), toPx(l.y), 0, toPx(l.x), toPx(l.y), size * 1.1);
    g.addColorStop(0, `rgba(${h.near},.97)`); g.addColorStop(.35, `rgba(${h.far},.93)`); g.addColorStop(1, `rgba(${h.far},.88)`);
    lightFrom(l, g);
  }
  if (won) {
    const t = calm ? 1 : Math.min(1, (performance.now() - wonAt) / 700);
    ctx.fillStyle = `rgba(255,240,205,${.6 * t})`; ctx.fillRect(pad, pad, size, size);
  }
  level.rugs.forEach(drawRug);
  level.patches.forEach(drawPatch);
  ctx.save();
  ctx.shadowColor = 'rgba(30,8,22,.55)'; ctx.shadowBlur = 9 * dpr; ctx.shadowOffsetY = 3 * dpr;
  blocks();
  ctx.restore();
  ctx.restore();
  blocks(); // again without the shadow, so blocks built onto a wall show no seam

  level.patches.forEach(drawWants);
  for (const m of mirrors) for (const [w, c] of [[8, FLOOR], [4.5, '#d8f3ff']]) {
    ctx.beginPath(); ctx.moveTo(toPx(m.ax), toPx(m.ay)); ctx.lineTo(toPx(m.bx), toPx(m.by));
    ctx.lineCap = 'butt'; ctx.lineWidth = w; ctx.strokeStyle = c; ctx.stroke();
  }
  const on = lamps.filter((l) => l.placed);
  level.cats.forEach((c, i) => drawCat(c, on.some((l) => l.mask.some((v, k) => v && needs[k] === 8 && catAt[k] === i))));
  if (missed && !drag) ring(missed, '#ff5a3c');
  if (hintSpot) ring(hintSpot, HUES[hintSpot[2]].bulb);
  lamps.forEach((l, i) => {
    if (l.placed) return bulb(toPx(l.x), toPx(l.y), l.colour, true, drag?.lamp === l);
    ctx.beginPath(); ctx.arc(trayX(i), trayY(), 21, 0, 7); ctx.fillStyle = 'rgba(43,19,34,.14)'; ctx.fill();
    if (drag?.lamp === l && drag.moved) bulb(drag.x, drag.y, l.colour, false);
    else bulb(trayX(i), trayY(), l.colour, false);
  });
}
function animate() {
  draw();
  if (won && !calm && performance.now() - wonAt < 750) requestAnimationFrame(animate);
}
let queued = false;
const redraw = () => { if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; draw(); }); } };

function fit() {
  const width = Math.min(innerWidth, 560), chrome = 230 + TRAY;
  size = Math.max(200, Math.floor(Math.min(width - 2 * pad, innerHeight - chrome)));
  dpr = Math.min(3, devicePixelRatio || 1);
  const w = size + 2 * pad, h = size + 2 * pad + TRAY;
  canvas.width = w * dpr; canvas.height = h * dpr;
  canvas.style.width = w + 'px'; canvas.style.height = h + 'px';
  if (level) draw();
}

// ---- dragging ----
const at = (e) => { const r = canvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
canvas.addEventListener('pointerdown', (e) => {
  if (won || drag) return;
  const [px, py] = at(e);
  let best = null, near = 44;
  lamps.forEach((l, i) => {
    const d = l.placed ? Math.hypot(toPx(l.x) - px, toPx(l.y) - py) : Math.hypot(trayX(i) - px, trayY() - py);
    if (d < near) { near = d; best = l; }
  });
  if (!best) return;
  try { canvas.setPointerCapture(e.pointerId); } catch {}
  drag = { lamp: best, pointer: e.pointerId, sx: px, sy: py, moved: false, lift: e.pointerType === 'mouse' ? 0 : FINGER };
  if (!started) started = Date.now();
});
canvas.addEventListener('pointermove', (e) => {
  if (!drag || e.pointerId !== drag.pointer) return;
  const [px, py] = at(e);
  const travelled = Math.hypot(px - drag.sx, py - drag.sy);
  if (!drag.moved && travelled < 5) return;
  drag.moved = true;
  drag.reach = Math.max(drag.reach || 0, travelled);
  // ease the lamp out from under the finger instead of jumping
  drag.x = px; drag.y = py - drag.lift * Math.min(1, drag.reach / 40);
  const ux = ((drag.x - pad) / size) * G.ROOM, uy = ((drag.y - pad) / size) * G.ROOM;
  if (drag.y > pad + size + 24) drag.lamp.placed = false;
  else putLamp(drag.lamp, ux, uy);
  redraw();
});
const drop = (e) => {
  if (!drag || e.pointerId !== drag.pointer) return;
  const moved = drag.moved;
  if (moved && hintSpot && drag.lamp.placed && Math.hypot(drag.lamp.x - hintSpot[0], drag.lamp.y - hintSpot[1]) < 1) hintSpot = null;
  drag = null;
  if (moved) settle();
  redraw();
};
canvas.addEventListener('pointerup', drop);
canvas.addEventListener('pointercancel', drop);

// ---- buttons ----
// Act when the finger lifts instead of waiting for "click": some phones swallow the first click
// after a drag. The click that may follow is ignored, since another button can be there by then.
let tappedAt = 0;
function onTap(el, act) {
  let down = null;
  el.addEventListener('pointerdown', (e) => { down = e.pointerId; });
  el.addEventListener('pointercancel', () => { down = null; });
  el.addEventListener('pointerup', (e) => {
    if (down !== e.pointerId) return;
    down = null;
    const r = el.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) return;
    tappedAt = performance.now();
    act();
  });
  el.addEventListener('click', () => { if (performance.now() - tappedAt > 500) act(); }); // keyboard
}
// keeps the browser from treating a drag as the start of its own gesture
canvas.addEventListener('touchstart', (e) => e.preventDefault(), { passive: false });

onTap($('reset'), () => { for (const l of lamps) l.placed = false; hintSpot = missed = null; say(intro()); draw(); });
onTap($('hint'), () => {
  const open = level.solution.map(([x, y], i) => [x, y, level.lamps[i]])
    .filter(([x, y, c]) => !lamps.some((l) => l.placed && l.colour === c && Math.hypot(l.x - x, l.y - y) < 1));
  if (!open.length) return;
  if (!started) started = Date.now();
  usedHint = true; hintSpot = open[0]; missed = null;
  const c = HUES[hintSpot[2]].name;
  say(`${c ? `A ${c}` : level.lamps.some(Boolean) ? 'A plain' : 'A'} lamp on the ring is part of one solution.`);
  draw();
});
onTap($('again'), restart);
onTap($('next'), () => (id !== 'daily' && id + 1 < LEVELS.length ? load(id + 1) : showLevels()));
onTap($('openLevels'), showLevels);
onTap($('closeLevels'), () => { $('levels').hidden = true; });
onTap($('daily'), () => load('daily'));

function showLevels() {
  const now = today(), done = memory['d' + now];
  $('daily').textContent = "Today's room" + (done ? (done === true ? ', solved' : ', lit in ' + clockText(done)) : '');
  $('grid').replaceChildren(...CHAPTERS.flatMap((chapter, c) => {
    const h = document.createElement('h2');
    h.textContent = chapter.name;
    return [h, ...LEVELS.slice(STARTS[c], STARTS[c] + chapter.size).map((_, k) => {
      const i = STARTS[c] + k, b = document.createElement('button'), best = memory['r' + i];
      b.textContent = i + 1;
      if (best) {
        b.className = 'done';
        const t = document.createElement('small');
        t.textContent = best === true ? 'hint' : clockText(best);
        b.append(t);
      }
      b.setAttribute('aria-label', `Room ${i + 1}${best ? ', solved' : ''}`);
      b.onclick = () => { if (performance.now() - tappedAt > 500) load(i); };
      return b;
    })];
  }));
  $('levels').hidden = false;
}

addEventListener('resize', fit);
fit();
load(Math.min(LEVELS.length - 1, memory.last || 0));
