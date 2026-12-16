# Worm League

A browser-playable, original-code cube-clearance puzzle for the Moai Heads Pages site. It's a PSX-era grid puzzle homage with a friendslop wrapper: local two-player duel, chatty crew, stage campaign, 100-cube survival attack, puzzle editor, score table, synth sound, keyboard/touch controls, and shareable seeded runs.

No borrowed game art, music, fonts-as-assets, or source code. The playfield is rendered as actual 3D geometry through a dependency-free WebGL renderer: a smooth player-follow camera with 22-degree yaw and downward tilt, depth-tested runway tiles and rails, individually modeled, edge-pivoting cubes that roll 90 degrees per row, a low-poly operator, falling runway rows, and atmospheric distance fog. The flat-shaded palette keeps the PSX-era look without faking depth in a 2D canvas. Audio is generated in-browser with Web Audio oscillators. The Google Fonts import is optional; system fallbacks work offline.

## Play

Open `index.html` or serve this directory as static files. No build step or dependencies.

- **Move:** arrow keys or IJKL. A cube only hits you when its 90° roll finishes at your tile, so you can dodge while it is moving.
- **Mark / activate:** Q marks the tile under you when no mark exists; press Q again to activate that marked tile and clear cubes currently on it. The mark stays in place while you move. Space remains a mark-only alternate. In duel, P1 uses Q to mark/activate; P2 uses U to mark and O to activate.
- **Advantage blast:** E detonates a green tile under you, clearing its eight neighboring cells. W detonates and consumes all green marks, even if they hit no cubes; overlapping blasts only score each cube once. Black boxes can be destroyed by a mark or green splash; each one drops the next complete runway row from the distant entrance. Holes are impassable.
- **Pause:** P or Esc. **Mute:** M.
- **Duel:** P1 arrows / Q / Shift; P2 IJKL / U / O / E. W triggers P1's green burst; Y triggers P2's.
- Touch D-pad and separate mark, activate, blast, and green-burst buttons appear on small screens.

Run seeds are deterministic and can be shared by URL. Scores are stored locally in the browser.
