# Animation Style Solar System

## Live Demo → [solar.lociom.com](https://solar.lociom.com/)

A stylized WebGL2 solar system inspired by the retro-futuristic Moebius illustration aesthetic of [The Monolith Project](https://themonolithproject.net/).

![Animation Style Solar System Demo](docs/media/solar-system-demo.gif)

## Screenshots

| Overview (Ink Outlines) | Monolith Hatch Mode |
| --- | --- |
| ![Overview](docs/media/overview.png) | ![Monolith Hatch](docs/media/monolith-hatch.png) |

| Saturn & Rings | Earth, Moon & Lensflare |
| --- | --- |
| ![Saturn Close-up](docs/media/saturn-closeup.png) | ![Earth Close-up](docs/media/earth-closeup.png) |

## Visual Effects Implemented
- **Deferred 3-Target MRT Pipeline (`WebGLRenderTarget` with `count: 3` + Depth):**
  - Quantized cel/toon lighting radiating from the Sun
  - Animated hand-drawn wobbly colored Laplacian ink outlines (`depth` + `normal` edge detection using per-object outline colors)
  - Optional toggleable **Monolith Hatch** cross-hatching ink mode
  - Spectral barrel chromatic aberration, HSV saturation boost, and subtle paper grain
- **Solar System Elements:**
  - Displaced glowing **Sun** with warm Fresnel rim, pulsing radial corona halo, and rising ember particles
  - **All 8 Planets (+ Earth's Moon & Pluto)** scaled proportionally in size and authentic colors:
    - **Mercury:** Cratered slate-grey inner rocky world
    - **Venus:** Golden-cream sulfuric clouds with V-chevron super-rotation bands and retrograde spin
    - **Earth & Moon:** Cobalt ocean with shore ripples, green/ochre continents, polar ice caps, drifting clouds, geometric lensflare, and orbiting cratered Moon
    - **Mars:** Rusty iron-oxide plains, basalt regions, craters, and white polar ice caps
    - **Jupiter:** Oblate spheroid with turbulent horizontal belts/zones and the Great Red Spot vortex
    - **Saturn:** Oblate butterscotch-gold giant with multi-zone rings (C ring, B ring, Cassini Division, A ring, Encke gap)
    - **Uranus:** Cyan-aquamarine ice giant tilted 97.8° on its side with a faint vertical ring
    - **Neptune:** Deep cobalt-azure ice giant with methane cirrus streaks and dark storm
    - **Pluto:** Eccentric 17.1°-inclined dwarf planet with icy nitrogen-tan plains, Cthulhu Macula tholin band, and heart-shaped Tombaugh Regio
  - **~285 Main Belt Asteroids** (between Mars and Jupiter) tumbling continuously in 3 faceted rock variants
  - **Easter Egg:** A retro disk UFO that occasionally drops in to inspect a planet and pops a `?` bubble before zipping off
  - **Silver-slate atmospheric sky dome**, **3,200 twinkling ink-blue stars**, and a looping **cel comet**
  - **Procedural Space-Organ BGM (Web Audio API):** Original zero-asset ambient synth (`Am9 → Fmaj7#11 → C/E → G6sus4`) with detuned pipe-organ choir pads, shimmer arpeggio, stereo delay, and synthetic 3.8s reverb (`BGM` toggle in the top HUD; fades in gently on first interaction)

## Local Development (`127.0.0.1`)
No build step or Node installation is required. **Three.js r181** (MIT) is vendored locally in `vendor/three/` (`three.module.min.js`, `three.core.min.js`, and `OrbitControls.js`) and resolved directly by the browser via `<script type="importmap">` in `index.html`.

```bash
python3 -m http.server 8080 --bind 127.0.0.1
```

Then open **http://127.0.0.1:8080** in a WebGL2-capable browser.

### URL Parameters
You can pass optional query parameters to jump directly to a target body or simulation timestamp on load:

| Parameter | Values | Description |
| --- | --- | --- |
| `focus` | `overview`, `sun`, `mercury`, `venus`, `earth`, `mars`, `jupiter`, `saturn`, `uranus`, `neptune`, `pluto` | Snaps the initial camera onto the selected body or overview |
| `t` | Number (seconds), e.g. `12` | Sets the starting simulation timestamp (`simTime`) on load |

Example:

```text
http://127.0.0.1:8080/?focus=saturn&t=12
```

## Render Architecture
The renderer runs a 4-pass WebGL2 (`THREE.GLSL3`) deferred pipeline orchestrated in `src/main.js`:

1. **Pass 1 — G-Buffer (`opaqueScene` → 3-target MRT `gBuffer` + `DepthTexture`):**
   - `gColor` (`textures[0]`): procedural base surface color
   - `gNormal` (`textures[1]`): encoded world-space normal + `receivesLight` mask
   - `gOutline` (`textures[2]`): per-object ink outline color + edge strength
   - `depthTexture`: scene depth buffer shared with later passes
2. **Pass 2 — Deferred Cel Lighting & Ink Outlines (`compositeScene` → `postTarget`):**
   - Reconstructs world position from `depthTexture`, computes quantized 3-band half-Lambert lighting from the Sun, draws 5 fps stepped wobbly 3×3 Laplacian depth/normal outlines (`src/shaders/deferredComposite.js`), and optionally applies **Monolith Hatch** cross-hatching.
3. **Pass 3 — Depth-Occluded Overlays (`overlayScene` → `postTarget`):**
   - Renders additive/transparent overlays (3,200 stars, Sun corona halo, 650 solar embers, and Earth's 4-point lensflare), manually testing fragment depth against `depthTexture` so foreground planets cleanly occlude halos and stars.
4. **Pass 4 — Final Film Post-Processing (`finalScene` → Screen):**
   - Applies 5-tap spectral barrel chromatic aberration, HSV saturation boost, subtle animated paper/film grain, edge vignette, and linear-to-sRGB encoding.

### Repository Layout
- `index.html` — Entry HTML, native import map for Three.js r181, inline SVG favicon, HUD controls, and WebGL2 fallback banner
- `src/main.js` — WebGL2 initialization guard, 4-pass render loop, OrbitControls camera presets, and URL param / HUD state handling
- `src/style.css` — Retro-futuristic HUD and error-banner styling
- `src/shaders/` — Procedural GLSL noise utilities (`noise.js`), planet/cel G-buffer shaders (`celMaterials.js`), and deferred composite/post passes (`deferredComposite.js`)
- `src/scene/` — Modular scene builders (`createSun.js`, `createPlanets.js`, `createAsteroids.js`, `createBackdrop.js`, `createUfo.js`)
- `src/audio/` — Procedural Web Audio API space-organ synthesizer (`createAmbientBgm.js`)
- `vendor/three/` — Vendored **Three.js r181** ES module build (`three.module.min.js`, `three.core.min.js`, `OrbitControls.js`, and `LICENSE`)
- `docs/media/` — Demo GIF and screenshots for `README.md`
- `wrangler.jsonc` — Cloudflare Workers Static Assets configuration

## Public Deployment (Cloudflare Workers Static Assets)
A `wrangler.jsonc` config is already included:
1. Push this directory to a GitHub repository (public or private).
2. In the **Cloudflare Dashboard**, go to **Workers & Pages → Create → Import a repository** and select the repo (no build command needed; asset directory `./`).
3. Attach your custom domain (e.g. `solar.example.com`) in **Settings → Domains & Routes**.

## License
- Project source code is licensed under the [MIT License](LICENSE).
- Vendored Three.js r181 files under `vendor/three/` are licensed under the [Three.js MIT License](vendor/three/LICENSE).

## Acknowledgments
- Built with **Gemini 4 Hydrogen (Extra High)** using **Antigravity CLI**.
- Visual aesthetic inspired by [The Monolith Project](https://themonolithproject.net/).
