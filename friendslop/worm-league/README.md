# Worm League

A browser-playable, original-code cube-clearance puzzle for the Moai Heads Pages site. It's a PSX-era grid puzzle homage with a friendslop wrapper: local two-player duel, chatty crew, stage campaign, 100-cube survival attack, puzzle editor, score table, synth sound, keyboard/touch controls, and shareable seeded runs.

No borrowed game art, music, fonts-as-assets, or source code. The playfield is rendered as actual 3D geometry through a dependency-free WebGL renderer: perspective camera, depth-tested runway tiles and rails, individually modeled cubes, a low-poly operator, animated floor effects, and atmospheric distance fog. The flat-shaded palette keeps the PSX-era look without faking depth in a 2D canvas. Audio is generated in-browser with Web Audio oscillators. The Google Fonts import is optional; system fallbacks work offline.

## Play

Open `index.html` or serve this directory as static files. No build step or dependencies.

- **Move:** arrow keys, or WASD in solo.
- **Mark / activate:** Space marks the tile under you; press Space again to activate that single marked tile and clear any cubes currently on it. The mark stays in place while you move.
- **Advantage blast:** E while standing on a green tile. Clears the 3×3 area; forbidden cubes survive.
- **Pause:** P or Esc. **Mute:** M.
- **Duel:** P1 arrows / Space / right Shift; P2 WASD / Q / E.
- Touch D-pad/actions appear on small screens.

Run seeds are deterministic and can be shared by URL. Scores are stored locally in the browser.
