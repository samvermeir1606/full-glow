# Full Glow

A light puzzle for your phone. Drag the lamps into the room so that no part of the floor stays dark. Blocks cast shadows, and lamps can sit on walls and corners.

- **Sleeping cats** must stay in the dark. The striped rug around them needs no light.
- **Colored circles** need light from a lamp of the same color, or of both colors if the ring has two.
- **Mirrors** bounce light once.

50 rooms in five chapters, plus a different one each day. No ads, no accounts, no tracking: progress is stored in your browser.

## Run it locally

    python -m http.server 8000

Then open http://localhost:8000. There is no build step.

## Code

- `js/geometry.js`: line of sight, darkness check, snapping
- `js/game.js`: drawing, dragging, timer, progress
- `js/sound.js`: synthesised sounds and vibration
- `js/thumbs.js`: previews in the room list
- `js/levels.js`: the rooms (format described at the top of `geometry.js`)
- `tools/layouts.mjs`: ten families of room layouts, and the look-alike test
- `tools/solver.mjs`: finds solutions and simulates a player to measure difficulty
- `tools/generate.mjs`: gathers candidate rooms, e.g. `SEED=1 node tools/generate.mjs` (50 seconds per seed; use at least 4 seeds)
- `tools/pick.mjs`: picks varied rooms along a difficulty curve and writes `js/levels.js`
- `tools/check.mjs`: re-checks every stored room
- `tools/checkdraw.mjs`: checks that the light on screen matches the light the rules count

When you change files in `js/` or `style.css`, raise the `?v=` numbers in `index.html` and `js/game.js` so phones load the new version.
