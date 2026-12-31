// Small synthesised sounds, so there are no audio files to load. Off when the player mutes them.
let ac = null, out = null, muted = false;
export const setMuted = (m) => { muted = m; };

// Phones only allow sound after a touch, so this is called on every press.
export function wake() {
  if (muted) return;
  try {
    if (!ac) {
      ac = new (window.AudioContext || window.webkitAudioContext)();
      out = ac.createGain(); out.gain.value = 0.5; out.connect(ac.destination);
      // a short echo gives the notes the size of a room
      const echo = ac.createDelay(1), back = ac.createGain(), soft = ac.createBiquadFilter();
      echo.delayTime.value = 0.19; back.gain.value = 0.28; soft.type = 'lowpass'; soft.frequency.value = 1800;
      out.connect(soft); soft.connect(echo); echo.connect(back); back.connect(ac.destination); back.connect(echo);
    }
    if (ac.state !== 'running') ac.resume();
  } catch { ac = null; }
}
function note(freq, { at = 0, long = 0.5, loud = 0.2, type = 'sine', slide = 0 } = {}) {
  if (muted || !ac) return;
  const t = ac.currentTime + at, o = ac.createOscillator(), g = ac.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t);
  if (slide) o.frequency.exponentialRampToValueAtTime(slide, t + long);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(loud, t + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0001, t + long);
  o.connect(g); g.connect(out); o.start(t); o.stop(t + long + 0.05);
}
const bell = (f, o = {}) => { note(f, o); note(f * 2.76, { ...o, long: (o.long || 0.5) * 0.4, loud: (o.loud || 0.2) * 0.18 }); };
const SCALE = [392, 493.88, 587.33, 739.99];

export const play = {
  click: () => note(1500, { long: 0.03, loud: 0.05, type: 'triangle' }),
  press: () => note(420, { long: 0.07, loud: 0.09, type: 'triangle' }),
  light: (i) => bell(SCALE[i % 4], { long: 0.7, loud: 0.16 }),
  off: () => note(300, { long: 0.18, loud: 0.1, slide: 190 }),
  cat: () => { note(520, { long: 0.16, loud: 0.09, type: 'triangle', slide: 760 }); note(760, { at: 0.14, long: 0.3, loud: 0.09, type: 'triangle', slide: 380 }); },
  win: () => [392, 493.88, 587.33, 783.99, 987.77].forEach((f, i) => bell(f, { at: i * 0.1, long: 1.8, loud: 0.15 })),
};
export const buzz = (ms) => { try { if (!muted) navigator.vibrate?.(ms); } catch {} };
