# Black-Hole--3D

Interactive 3D black hole in your browser

**[Open the site](https://naghash-claude.github.io/Black-Hole--3D/)**

[![A spinning black hole with a glowing accretion disk](img/poster.jpg)](https://naghash-claude.github.io/Black-Hole--3D/)

Every frame is ray traced on the GPU. Light is followed backwards in time through the Kerr metric, the curved space around a spinning black hole, so the shadow, the photon ring and the arc of the disk above it come out of the equations and are not drawn by hand.

The screen stays black and white, so the only colour comes from the black hole itself. Buttons fade out when you stop moving, and settings live in one menu. The interface is in Russian.

## What you can do

- Orbit the black hole, zoom in, and look through a telescope at up to ×200
- Fall through the event horizon
- Switch between eight views, including jets, the photon ring and an M 87* style radio image
- Change the spin, the disk temperature and size, the Doppler effect, the stars and more
- Pick one of four real black holes, from Cygnus X-1 to TON 618, and see distances and times at its scale
- Save a high quality PNG

## Controls

| Action | Mouse or touch | Keyboard |
| --- | --- | --- |
| Rotate | Drag | Arrow keys |
| Zoom | Wheel or pinch | `+` `-` |
| Telescope | Double click or double tap | |
| Views | Buttons at the bottom | `1` to `8` |
| Pause time | Button at the top | `Space` |
| Labels, sound, screenshot | Menu | `L` `M` `S` |
| Full screen, hide the interface | Menu | `F` `H` |
| Sky grid | Menu | `G` |

## Run it locally

There is no build step and there are no dependencies. The page loads its data with `fetch`, so open it through a local server and not as a file:

```
python3 -m http.server 8000
```

Then open http://localhost:8000. You need a browser with WebGL 2.

## Files

- `index.html`, `css/`: the page and its styles
- `js/physics.js`: orbits and light rays in the Kerr metric
- `js/shaders.js`, `js/shaders-sky.js`: the GPU code for the black hole, the disk and the sky
- `js/renderer.js`: the WebGL 2 pipeline
- `js/app.js`: camera, controls, labels, sound and screenshots
- `data/stars.json`: 117,930 real stars

## Credits

- Stars: [HYG 4.1 catalogue](https://codeberg.org/astronexus/hyg) by David Nash, [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). `data/stars.json` is a repacked copy of it.
- Milky Way: NASA/Goddard Space Flight Center Scientific Visualization Studio, [Deep Star Maps 2020](https://svs.gsfc.nasa.gov/4851). Gaia DR2 data: ESA/Gaia/DPAC.
- Font: [Jost](https://github.com/indestructible-type/Jost), copyright 2020 The Jost Project Authors, under the [SIL Open Font License 1.1](https://scripts.sil.org/OFL).
