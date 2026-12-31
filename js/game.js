import * as G from './geometry.js?v=4';
import { LEVELS, DAILIES, CHAPTERS } from './levels.js?v=4';
import { play, wake, buzz, setMuted } from './sound.js?v=4';
import { thumb } from './thumbs.js?v=4';

const $ = (id) => document.getElementById(id);
const canvas = $('room'), ctx = canvas.getContext('2d');
const FLOOR = '#2b1322';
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
setMuted(!!memory.muted);
const save = () => { try { localStorage.setItem('full-glow-2', JSON.stringify(memory)); } catch {} };

// ---- which puzzle ----
const today = () => { const d = new Date(); return Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 864e5); };
let day = today();
const dailyLevel = () => DAILIES[day % DAILIES.length];
const clockText = (ms) => { const s = Math.floor(ms / 1000); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };

let id, level, edges, points, needs, catAt, mirrors, snaps, lamps, drag, won, wonAt, started, elapsed, usedHint, hintSpot;
const SIDE = 18;          // gap between the room and the screen edge
let size = 300, dpr = 1;
const pad = 46;           // canvas around the room, wide enough for a lamp's halo (style.css pulls it back)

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
  const c = isDaily ? -1 : STARTS.findLastIndex((s) => s <= id);
  $('chapter').textContent = isDaily ? new Date().toLocaleDateString('en', { weekday: 'long', month: 'long', day: 'numeric' }) : CHAPTERS[c].name;
  $('levels').hidden = true;
  lamps = null;
  prepare();
  restart();
  canvas.classList.remove('enter'); void canvas.offsetWidth; canvas.classList.add('enter');
}

function restart() {
  if (lamps) sendHome();
  else lamps = level.lamps.map((colour) => ({ colour, x: 0, y: 0, placed: false, power: 0 }));
  drag = null; won = false; started = 0; elapsed = 0; usedHint = false; hintSpot = null; missed = null;
  document.body.classList.remove('lit');
  $('won').hidden = true; $('tools').hidden = false; $('clock').textContent = '0:00';
  say(intro());
  redraw();
}
// What to know before starting: the first room of each chapter explains its twist.
const STARTS = CHAPTERS.map((_, i) => CHAPTERS.slice(0, i).reduce((a, c) => a + c.size, 0));
const LESSONS = [
  'Drag the lamps into the room. Light every part of the floor.',
  'Keep the cat in the dark. Rugs can be light or dark, it makes no difference.',
  'Each colored circle needs light from a lamp of its own color.',
  'Light bounces once off a mirror.',
  'Cats, colors and mirrors together.',
];
function intro() {
  const c = STARTS.indexOf(id);
  if (c >= 0) return LESSONS[c];
  if (id === 1) return 'Lamps can also sit on walls and corners.';
  if (level.rugs.some(([x, y, w, h]) => !level.cats.some(([a, b]) => a > x && a < x + w && b > y && b < y + h)))
    return 'A rug without a cat can be light or dark.';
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
  if (near < SNAP && lamp.snap !== spot) { play.click(); buzz(6); }
  lamp.snap = near < SNAP ? spot : null;
  [lamp.x, lamp.y] = spot;
  if (!lamp.placed) { lamp.power = calm ? 1 : 0.15; play.light(lamps.indexOf(lamp)); }
  lamp.placed = true;
  shine(lamp);
}
// lamps glide back to the shelf
function sendHome() {
  lamps.forEach((l) => {
    if (l.placed && !calm) l.fly = { x: toPx(l.x), y: toPx(l.y), t: performance.now() };
    l.placed = false; l.snap = null;
  });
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
  if (j.woken) { play.cat(); buzz([20, 40, 20]); }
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
  $('clock').textContent = '';
  $('time').textContent = clockText(elapsed);
  $('verdict').textContent = usedHint ? 'Fully lit, with a hint'
    : best > 0 && best !== true ? (elapsed < best ? `New best, was ${clockText(best)}` : `Fully lit. Your best is ${clockText(best)}`)
    : 'Fully lit';
  play.win(); buzz([12, 60, 25]);
  document.body.classList.add('lit');
  $('tools').hidden = true; $('won').hidden = false;
  $('next').textContent = id === 'daily' ? 'More rooms' : id + 1 < LEVELS.length ? 'Next room' : 'All rooms';
  redraw();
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
function ball(x, y, r, fill) { ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fillStyle = fill; ctx.fill(); }
function bulb(x, y, colour, lit, held) { // a glass globe in a brass ring
  const h = HUES[colour], r = (lit ? 9 : 13) + (held ? 2 : 0);
  if (lit) {
    const R = held ? 44 : 34, g = ctx.createRadialGradient(x, y, 2, x, y, R);
    g.addColorStop(0, `rgba(${h.near},.95)`); g.addColorStop(.4, `rgba(${h.near},.35)`); g.addColorStop(1, `rgba(${h.near},0)`);
    ball(x, y, R, g);
  }
  ctx.save();
  ctx.shadowColor = 'rgba(30,8,22,.5)'; ctx.shadowBlur = 7 * dpr; ctx.shadowOffsetY = 3 * dpr;
  const brass = ctx.createLinearGradient(x - r, y - r, x + r, y + r);
  brass.addColorStop(0, '#fff0c4'); brass.addColorStop(.45, '#c8923f'); brass.addColorStop(1, '#6e4218');
  ball(x, y, r + 2.6, brass);
  ctx.restore();
  const glass = ctx.createRadialGradient(x - r * .3, y - r * .4, r * .1, x, y, r);
  if (lit) { glass.addColorStop(0, '#fff'); glass.addColorStop(.55, colour ? h.bulb : '#fff6dc'); glass.addColorStop(1, colour ? h.edge : '#ffcf73'); }
  else { glass.addColorStop(0, '#fffaf0'); glass.addColorStop(.35, h.bulb); glass.addColorStop(1, colour ? h.edge : '#c98d3c'); }
  ball(x, y, r, glass);
  if (!lit) { ctx.beginPath(); ctx.ellipse(x - r * .3, y - r * .5, r * .38, r * .2, -.6, 0, 7); ctx.fillStyle = 'rgba(255,255,255,.75)'; ctx.fill(); }
  if (colour) { mark(colour, x, y + (lit ? 0 : 1), lit ? 4 : 5.5); ctx.fillStyle = FLOOR; ctx.fill(); }
}
function lightFrom(l, fill) { ctx.fillStyle = fill; for (const p of l.polys) { path(p); ctx.fill(); } }
function disc([x, y, r]) { ctx.beginPath(); ctx.arc(toPx(x), toPx(y), (r / G.ROOM) * size, 0, 7); }

function drawRug([x, y, w, h]) { // see-through, so it shows whether light falls on it
  const k = size / G.ROOM, X = toPx(x), Y = toPx(y), W = w * k, H = h * k;
  ctx.save();
  ctx.beginPath(); ctx.rect(X, Y, W, H); ctx.clip();
  ctx.fillStyle = 'rgba(140,98,108,.6)'; ctx.fillRect(X, Y, W, H);
  ctx.strokeStyle = 'rgba(60,30,45,.13)'; ctx.lineWidth = 1; // weave
  ctx.beginPath();
  for (let d = 3; d < H; d += 3.5) { ctx.moveTo(X, Y + d); ctx.lineTo(X + W, Y + d); }
  ctx.stroke();
  ctx.strokeStyle = 'rgba(244,218,200,.5)'; ctx.lineWidth = 1.6; // woven border
  ctx.strokeRect(X + 4.5, Y + 4.5, W - 9, H - 9);
  if (W > 44 && H > 44) { ctx.lineWidth = 1; ctx.strokeRect(X + 8.5, Y + 8.5, W - 17, H - 17); }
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
function trace(c, s) { c.beginPath(); for (let i = 0; i < s.length; i += 2) c.lineTo(toPx(s[i]), toPx(s[i + 1])); c.closePath(); }

// Things that stay put while playing are painted once: the shadows walls throw, and their lit edges.
let shade = null, edging = null;
function prepare() {
  const fresh = () => {
    const c = document.createElement('canvas'); c.width = canvas.width; c.height = canvas.height;
    const g = c.getContext('2d'); g.scale(dpr, dpr); return [c, g];
  };
  let g;
  [shade, g] = fresh();
  g.save();
  g.beginPath(); g.rect(pad, pad, size, size); g.clip();
  g.strokeStyle = 'rgba(96,40,24,.13)'; g.lineWidth = 1; // floorboards
  const board = size / 11;
  g.beginPath();
  for (let i = 1; i < 11; i++) { g.moveTo(pad + i * board, pad); g.lineTo(pad + i * board, pad + size); }
  for (let i = 0; i < 11; i++) for (let y = ((i * 0.37) % 0.5) * size; y < size; y += size * 0.5) { g.moveTo(pad + i * board, pad + y); g.lineTo(pad + (i + 1) * board, pad + y); }
  g.stroke();
  for (const [blur, drop, dark] of [[16, 7, .42], [4, 2, .4]]) {
    g.shadowColor = `rgba(30,8,22,${dark})`; g.shadowBlur = blur * dpr; g.shadowOffsetY = drop * dpr;
    g.fillStyle = '#000';
    g.beginPath(); g.rect(pad - 60, pad - 60, size + 120, size + 120); g.rect(pad, pad, size, size); g.fill('evenodd');
    for (const s of level.shapes) { trace(g, s); g.fill(); }
  }
  g.restore();
  g.globalCompositeOperation = 'destination-out';
  for (const s of level.shapes) { trace(g, s); g.fill(); }

  [edging, g] = fresh();
  const bevel = (ax, ay, bx, by, nx, ny) => { // edges facing up-left catch light, the others fall away
    const f = (-nx * .5 - ny * .87);
    g.strokeStyle = f > 0 ? `rgba(255,222,190,${.75 * f})` : `rgba(90,26,30,${-.5 * f})`;
    g.beginPath(); g.moveTo(toPx(ax), toPx(ay)); g.lineTo(toPx(bx), toPx(by)); g.stroke();
  };
  g.lineWidth = 3;
  for (const s of level.shapes) {
    g.save(); trace(g, s); g.clip();
    for (let i = 0; i < s.length; i += 2) {
      const j = (i + 2) % s.length, ax = s[i], ay = s[i + 1], bx = s[j], by = s[j + 1], len = Math.hypot(bx - ax, by - ay);
      let nx = (by - ay) / len, ny = -(bx - ax) / len;
      const mx = (ax + bx) / 2, my = (ay + by) / 2;
      if (G.pointInShape(mx + nx * 2, my + ny * 2, s)) { nx = -nx; ny = -ny; }
      if (G.isFree(mx + nx * 6, my + ny * 6, level.shapes)) bevel(ax, ay, bx, by, nx, ny);
    }
    g.restore();
  }
}
const overlay = (layer) => { ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.drawImage(layer, 0, 0); ctx.restore(); };
function shelf() {
  const w = level.lamps.length * 62 + 8, x = pad + size / 2 - w / 2, y = trayY() - 29, h = 58, r = h / 2;
  ctx.beginPath(); ctx.arc(x + r, y + r, r, Math.PI / 2, -Math.PI / 2); ctx.arc(x + w - r, y + r, r, -Math.PI / 2, Math.PI / 2); ctx.closePath();
  const g = ctx.createLinearGradient(0, y, 0, y + h);
  g.addColorStop(0, 'rgba(43,19,34,.26)'); g.addColorStop(1, 'rgba(43,19,34,.12)');
  ctx.fillStyle = g; ctx.fill();
}

function draw() {
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, size + 2 * pad, pad + size + TRAY + SIDE);
  ctx.save();
  ctx.beginPath(); ctx.rect(pad, pad, size, size); ctx.clip();
  ctx.fillStyle = FLOOR; ctx.fillRect(pad, pad, size, size);
  for (const l of lamps) {
    if (!l.placed) continue;
    ctx.globalAlpha = l.power;
    const h = HUES[l.colour], g = ctx.createRadialGradient(toPx(l.x), toPx(l.y), 0, toPx(l.x), toPx(l.y), size * 1.1);
    g.addColorStop(0, `rgba(${h.near},.97)`); g.addColorStop(.35, `rgba(${h.far},.93)`); g.addColorStop(1, `rgba(${h.far},.88)`);
    lightFrom(l, g);
  }
  ctx.globalAlpha = 1;
  if (won) { // light rolls out from the last lamp
    const t = calm ? 1 : Math.min(1, (performance.now() - wonAt) / WAVE), ease = 1 - (1 - t) ** 3;
    const x = toPx(lastLamp.x), y = toPx(lastLamp.y), R = ease * size * 1.5 + 1;
    const g = ctx.createRadialGradient(x, y, 0, x, y, R);
    g.addColorStop(0, 'rgba(255,240,205,.62)'); g.addColorStop(.8, 'rgba(255,240,205,.55)');
    g.addColorStop(.94, `rgba(255,252,238,${.55 + .4 * (1 - t)})`); g.addColorStop(1, `rgba(255,240,205,${t < 1 ? 0 : .5})`);
    ctx.fillStyle = g; ctx.fillRect(pad, pad, size, size);
  }
  level.rugs.forEach(drawRug);
  level.patches.forEach(drawPatch);
  overlay(shade);
  ctx.restore();
  // cut the blocks out of the floor, so the wall behind shows through and always matches
  ctx.globalCompositeOperation = 'destination-out';
  for (const s of level.shapes) { trace(ctx, s); ctx.fillStyle = '#000'; ctx.fill(); }
  ctx.globalCompositeOperation = 'source-over';
  overlay(edging);

  level.patches.forEach(drawWants);
  for (const m of mirrors) for (const [w, c] of [[7.5, 'rgba(43,19,34,.85)'], [4.5, '#a9d6ea'], [1.8, '#fff']]) {
    ctx.beginPath(); ctx.moveTo(toPx(m.ax), toPx(m.ay)); ctx.lineTo(toPx(m.bx), toPx(m.by));
    ctx.lineCap = 'butt'; ctx.lineWidth = w; ctx.strokeStyle = c; ctx.stroke();
  }
  const on = lamps.filter((l) => l.placed);
  level.cats.forEach((c, i) => drawCat(c, on.some((l) => l.mask.some((v, k) => v && needs[k] === 8 && catAt[k] === i))));
  if (missed && !drag) ring(missed, '#ff5a3c');
  if (hintSpot) ring(hintSpot, HUES[hintSpot[2]].bulb);
  if (!won) shelf();
  lamps.forEach((l, i) => {
    if (l.placed) return;
    const x = trayX(i), y = trayY();
    ball(x, y, 19, 'rgba(43,19,34,.2)');
    if (drag?.lamp === l && drag.moved) return;
    if (!l.fly) return bulb(x, y, l.colour, false);
    const t = Math.min(1, (performance.now() - l.fly.t) / FLIGHT), e = 1 - (1 - t) ** 3;
    if (t === 1) l.fly = null;
    bulb((l.fly?.x ?? x) * (1 - e) + x * e, (l.fly?.y ?? y) * (1 - e) + y * e, l.colour, false);
  });
  for (const l of lamps) if (l.placed) bulb(toPx(l.x), toPx(l.y), l.colour, true, drag?.lamp === l);
  if (drag?.moved && !drag.lamp.placed) bulb(drag.x, drag.y, drag.lamp.colour, false, true);
}

const WAVE = 1100, FLIGHT = 380;
let lastLamp = null, queued = false, frameAt = 0;
function frame(now) {
  queued = false;
  const dt = Math.min(50, now - frameAt); frameAt = now;
  for (const l of lamps) if (l.placed && l.power < 1) l.power = Math.min(1, l.power + dt / 220);
  draw();
  // keep going only while something moves, to spare the battery
  if (lamps.some((l) => l.fly || (l.placed && l.power < 1)) || (won && !calm && performance.now() - wonAt < WAVE + 60)) redraw();
}
function redraw() { if (!queued) { queued = true; requestAnimationFrame(frame); } }

function fit() {
  const width = Math.min(innerWidth, 560), chrome = 262 + TRAY;
  size = Math.max(200, Math.floor(Math.min(width - 2 * SIDE, innerHeight - chrome)));
  dpr = Math.min(3, devicePixelRatio || 1);
  const w = size + 2 * pad, h = pad + size + TRAY + SIDE;
  canvas.width = w * dpr; canvas.height = h * dpr;
  canvas.style.width = w + 'px'; canvas.style.height = h + 'px';
  if (level) { prepare(); draw(); }
}

// ---- dragging ----
const at = (e) => { const r = canvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
canvas.addEventListener('pointerdown', (e) => {
  wake();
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
  best.fly = null; lastLamp = best;
  play.press(); buzz(8);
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
  if (drag.y > pad + size + 24) {
    if (drag.lamp.placed) play.off();
    drag.lamp.placed = false; drag.lamp.snap = null;
  }
  else putLamp(drag.lamp, ux, uy);
  redraw();
});
const drop = (e) => {
  if (!drag || e.pointerId !== drag.pointer) return;
  const moved = drag.moved;
  if (moved && !drag.lamp.placed && !calm) drag.lamp.fly = { x: drag.x, y: drag.y, t: performance.now() };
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
    wake(); play.press();
    act();
  });
  el.addEventListener('click', () => { if (performance.now() - tappedAt > 500) act(); }); // keyboard
}
// keeps the browser from treating a drag as the start of its own gesture
canvas.addEventListener('touchstart', (e) => e.preventDefault(), { passive: false });

onTap($('reset'), () => { if (lamps.some((l) => l.placed)) play.off(); sendHome(); hintSpot = missed = null; say(intro()); redraw(); });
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

const showSound = () => { $('sound').classList.toggle('muted', !!memory.muted); $('sound').setAttribute('aria-label', memory.muted ? 'Sound is off' : 'Sound is on'); };
onTap($('sound'), () => {
  memory.muted = !memory.muted; save(); setMuted(memory.muted); showSound();
  wake(); play.light(1);
});

function showLevels() {
  const el = (tag, text, cls) => { const e = document.createElement(tag); if (text !== undefined) e.textContent = text; if (cls) e.className = cls; return e; };
  const preview = (l, solved, px) => { const c = thumb(l, solved, px); c.className = 'thumb'; return c; };
  const solvedIn = (from, n) => Array.from({ length: n }, (_, k) => memory['r' + (from + k)]).filter(Boolean).length;
  day = today();
  const done = memory['d' + day], words = el('div');
  words.append(el('b', "Today's room"), el('span', done ? (done === true ? 'Solved with a hint' : 'Lit in ' + clockText(done)) : 'A new one every day'));
  $('daily').replaceChildren(preview(dailyLevel(), done, 84), words);
  $('total').textContent = `${solvedIn(0, LEVELS.length)} of ${LEVELS.length} rooms lit`;
  let here = null;
  $('grid').replaceChildren(...CHAPTERS.flatMap((chapter, c) => {
    const h = el('h2', chapter.name);
    h.append(el('span', `${solvedIn(STARTS[c], chapter.size)}/${chapter.size}`));
    return [h, ...LEVELS.slice(STARTS[c], STARTS[c] + chapter.size).map((l, k) => {
      const i = STARTS[c] + k, b = el('button'), best = memory['r' + i];
      b.append(preview(l, best, 90), el('span', i + 1));
      if (best) { b.className = 'done'; b.append(el('span', best === true ? 'hint' : clockText(best))); }
      if (i === id) { b.classList.add('here'); here = b; }
      b.setAttribute('aria-label', `Room ${i + 1}${best ? ', solved' : ''}`);
      b.onclick = () => { if (performance.now() - tappedAt > 500) { wake(); play.press(); load(i); } };
      return b;
    })];
  }));
  showSound();
  $('levels').hidden = false;
  here?.scrollIntoView({ block: 'center' });
}

addEventListener('resize', fit);
fit();
load(Math.min(LEVELS.length - 1, memory.last || 0));
