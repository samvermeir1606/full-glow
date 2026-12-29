# Full Glow

A light puzzle for your phone. Drag the lamps into the room so that no part of the floor stays dark. Blocks cast shadows, and lamps can sit on walls and corners.

60 rooms, plus a different one each day. No ads, no accounts, no tracking: progress is stored in your browser.

## Run it locally

    python -m http.server 8000

Then open http://localhost:8000. There is no build step.

## Code

- `js/geometry.js`: line of sight, darkness check, snapping
- `js/game.js`: drawing, dragging, timer, progress
- `js/levels.js`: generated rooms (`lamps`, `shapes`, one `solution`)
- `tools/generate.mjs`: makes new rooms and keeps only those a solver can finish (replaces the existing set)
- `tools/check.mjs`: re-checks every stored solution
