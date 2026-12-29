import * as G from './geometry.js';
import { LEVELS, DAILIES } from './levels.js';

const $ = (id) => document.getElementById(id);
const canvas = $('room'), ctx = canvas.getContext('2d');
const CLAY = '#d9805f', FLOOR = '#2b1322';
const TINTS = ['255,200,96', '255,214,150', '255,226,120', '255,206,130'];
const TRAY = 84;          // height of the lamp tray under the room, in px
const FINGER = 46;        // on touch, the lamp floats this far above the finger
const SNAP = 26;          // room units
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;

// ---- saved progress ----
let memory = {};
try { memory = JSON.parse(localStorage.getItem('full-glow')) || {}; } catch {}
const save = () => { try { localStorage.setItem('full-glow', JSON.stringify(memory)); } catch {} };

// ---- which puzzle ----
const today = () => { const d = new Date(); return Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 864e5); };
let day = today();
const dailyLevel = () => DAILIES[day % DAILIES.length];
const clockText = (ms) => { const s = Math.floor(ms / 1000); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };

let id, level, edges, points, snaps, lamps, drag, won, wonAt, started, elapsed, usedHint, hintSpot;
let size = 300, pad = 18, dpr = 1;

function load(next) {
  id = next;
  const isDaily = id === 'daily';
  if (isDaily) day = today();
  level = isDaily ? dailyLevel() : LEVELS[id];
  edges = G.edgesOf(level.shapes);
  points = G.samplePoints(level.shapes);
  snaps = G.snapPoints(level.shapes);
  $('name').textContent = isDaily ? 'Today' : 'Room ' + (id + 1);
  if (!isDaily) { memory.last = id; save(); }
  $('levels').hidden = true;
  restart();
}

function restart() {
  lamps = Array.from({ length: level.lamps }, () => ({ x: 0, y: 0, placed: false }));
  drag = null; won = false; started = 0; elapsed = 0; usedHint = false; hintSpot = null;
  $('won').hidden = true; $('tools').hidden = false; $('clock').textContent = '0:00';
  say(id === 0 ? 'Drag the lamp into the room. Light every part of the floor.'
    : id === 1 ? 'Lamps can sit on walls and corners.' : '');
  draw();
}
const say = (t) => { $('note').textContent = t; };
const key = () => (id === 'daily' ? 'd' + day : 'r' + id);

// ---- lamps ----
function shine(lamp) {
  lamp.mask = G.litMask(lamp.x, lamp.y, points, edges);
  lamp.poly = G.lightPolygon(lamp.x, lamp.y, edges);
}
function putLamp(lamp, x, y) {
  let spot = null, near = SNAP;
  for (const [sx, sy] of snaps) {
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
const darkLeft = () => G.countDark(lamps.filter((l) => l.placed).map((l) => l.mask), points.length / 2);

function settle() {
  const dark = darkLeft(), total = points.length / 2;
  if (dark <= G.DARK_ALLOWED) return win();
  if (lamps.every((l) => l.placed)) say(Math.min(99, Math.floor(100 * (1 - dark / total))) + '% lit');
  else say('');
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
const trayX = (i) => pad + size / 2 + (i - (level.lamps - 1) / 2) * 62;
const trayY = () => pad + size + TRAY / 2 + 6;

function path(list) { // [[x,y],...] in room units
  ctx.beginPath();
  list.forEach(([x, y], i) => ctx[i ? 'lineTo' : 'moveTo'](toPx(x), toPx(y)));
  ctx.closePath();
}
function bulb(x, y, lit, held) {
  if (lit) {
    const r = held ? 30 : 20, g = ctx.createRadialGradient(x, y, 2, x, y, r);
    g.addColorStop(0, 'rgba(255,214,120,.95)'); g.addColorStop(1, 'rgba(255,190,90,0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill();
  }
  ctx.beginPath(); ctx.arc(x, y, lit ? 7 : 12, 0, 7);
  ctx.fillStyle = lit ? '#fffaf0' : '#ffe0a0'; ctx.fill();
  ctx.lineWidth = 2.5; ctx.strokeStyle = lit ? '#c4622f' : FLOOR; ctx.stroke();
}

function draw() {
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, size + 2 * pad, size + 2 * pad + TRAY);
  ctx.save();
  ctx.beginPath(); ctx.rect(pad, pad, size, size); ctx.clip();
  ctx.fillStyle = FLOOR; ctx.fillRect(pad, pad, size, size);

  lamps.forEach((l, i) => {
    if (!l.placed) return;
    path(l.poly);
    const g = ctx.createRadialGradient(toPx(l.x), toPx(l.y), 0, toPx(l.x), toPx(l.y), size * 1.1);
    g.addColorStop(0, `rgba(${TINTS[i]},.97)`);
    g.addColorStop(.35, 'rgba(255,230,176,.93)');
    g.addColorStop(1, 'rgba(255,234,200,.88)');
    ctx.fillStyle = g; ctx.fill();
  });
  if (won) {
    const t = calm ? 1 : Math.min(1, (performance.now() - wonAt) / 700);
    ctx.fillStyle = `rgba(255,240,205,${.75 * t})`; ctx.fillRect(pad, pad, size, size);
  }

  // blocks, with a shadow that falls onto the floor
  ctx.shadowColor = 'rgba(30,8,22,.55)'; ctx.shadowBlur = 9 * dpr; ctx.shadowOffsetY = 3 * dpr;
  ctx.fillStyle = CLAY;
  for (const s of level.shapes) {
    const pts = []; for (let i = 0; i < s.length; i += 2) pts.push([s[i], s[i + 1]]);
    path(pts); ctx.fill();
  }
  ctx.restore();
  // repaint without the shadow, so blocks built onto a wall show no seam
  ctx.fillStyle = CLAY;
  for (const s of level.shapes) {
    const pts = []; for (let i = 0; i < s.length; i += 2) pts.push([s[i], s[i + 1]]);
    path(pts); ctx.fill();
  }

  if (hintSpot) {
    ctx.beginPath(); ctx.arc(toPx(hintSpot[0]), toPx(hintSpot[1]), 15, 0, 7);
    ctx.lineWidth = 6; ctx.strokeStyle = FLOOR; ctx.stroke();
    ctx.lineWidth = 3; ctx.strokeStyle = '#fff6df'; ctx.stroke();
  }
  lamps.forEach((l, i) => {
    if (l.placed) return bulb(toPx(l.x), toPx(l.y), true, drag?.lamp === l);
    ctx.beginPath(); ctx.arc(trayX(i), trayY(), 21, 0, 7); ctx.fillStyle = 'rgba(43,19,34,.14)'; ctx.fill();
    if (drag?.lamp === l && drag.moved) bulb(drag.x, drag.y, false);
    else bulb(trayX(i), trayY(), false);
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
$('reset').onclick = () => { for (const l of lamps) l.placed = false; hintSpot = null; say(''); draw(); };
$('hint').onclick = () => {
  const open = level.solution.filter(([x, y]) => !lamps.some((l) => l.placed && Math.hypot(l.x - x, l.y - y) < 1));
  if (!open.length) return;
  if (!started) started = Date.now();
  usedHint = true; hintSpot = open[0];
  say('A lamp on the ring is part of one solution.');
  draw();
};
$('again').onclick = restart;
$('next').onclick = () => (id !== 'daily' && id + 1 < LEVELS.length ? load(id + 1) : showLevels());
$('openLevels').onclick = showLevels;
$('closeLevels').onclick = () => { $('levels').hidden = true; };
$('daily').onclick = () => load('daily');

function showLevels() {
  const now = today(), done = memory['d' + now];
  $('daily').textContent = "Today's room" + (done ? (done === true ? ', solved' : ', lit in ' + clockText(done)) : '');
  $('grid').replaceChildren(...LEVELS.map((_, i) => {
    const b = document.createElement('button'), best = memory['r' + i];
    b.textContent = i + 1;
    if (best) {
      b.className = 'done';
      const t = document.createElement('small');
      t.textContent = best === true ? 'hint' : clockText(best);
      b.append(t);
    }
    b.setAttribute('aria-label', `Room ${i + 1}${best ? ', solved' : ''}`);
    b.onclick = () => load(i);
    return b;
  }));
  $('levels').hidden = false;
}

addEventListener('resize', fit);
fit();
load(Math.min(LEVELS.length - 1, memory.last || 0));
