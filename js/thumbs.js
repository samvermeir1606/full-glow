// Small previews for the room list. They never show where the lamps go.
export function thumb(level, solved, px) {
  const c = document.createElement('canvas'), k = Math.min(3, devicePixelRatio || 1), g = c.getContext('2d');
  c.width = c.height = px * k;
  g.scale((px * k) / 1000, (px * k) / 1000);
  if (solved) {
    const l = g.createRadialGradient(300, 250, 0, 500, 500, 800);
    l.addColorStop(0, '#ffdf94'); l.addColorStop(1, '#fbe9cf'); g.fillStyle = l;
  } else g.fillStyle = '#2b1322';
  g.fillRect(0, 0, 1000, 1000);
  g.fillStyle = solved ? 'rgba(140,98,108,.5)' : '#5f434f';
  for (const r of level.rugs) g.fillRect(...r);
  g.lineWidth = 26;
  for (const [x, y, r, wants] of level.patches) wants.forEach((w, i) => {
    g.beginPath(); g.arc(x, y, r - 10, (i * 2 * Math.PI) / wants.length, ((i + 1) * 2 * Math.PI) / wants.length);
    g.strokeStyle = w === 1 ? '#25b5a2' : '#9477f7'; g.stroke();
  });
  g.fillStyle = '#cf9d88';
  for (const s of level.shapes) {
    g.beginPath();
    for (let i = 0; i < s.length; i += 2) g.lineTo(s[i], s[i + 1]);
    g.fill();
  }
  g.lineWidth = 28; g.strokeStyle = '#d8f3ff';
  for (const [a, b, x, y] of level.mirrors) { g.beginPath(); g.moveTo(a, b); g.lineTo(x, y); g.stroke(); }
  g.fillStyle = '#b9b4c6';
  for (const [x, y, r] of level.cats) { g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); }
  return c;
}
