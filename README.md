# Cosmic Origins — Stylized Solar System (Three.js)

A stylized WebGL2 solar system inspired by the retro-futuristic Moebius illustration aesthetic of [The Monolith Project](https://themonolithproject.net/).

## Visual Effects Implemented
- **Deferred 3-Target MRT Pipeline (`WebGLRenderTarget` with `count: 3` + Depth):**
  - Quantized cel/toon lighting radiating from the Sun
  - Animated hand-drawn wobbly colored Laplacian ink outlines (`depth` + `normal` edge detection using per-object outline colors)
  - Optional toggleable **Monolith Hatch** cross-hatching ink mode
  - Spectral barrel chromatic aberration, HSV saturation boost, and subtle paper grain
- **Solar System Elements:**
  - Displaced glowing **Sun** with warm Fresnel rim, pulsing radial corona halo, and rising ember particles
  - **All 8 Real Planets (+ Earth's Moon)** scaled proportionally in size and authentic colors:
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

## Local Development (`127.0.0.1`)
No build step or Node installation is required—Three.js is vendored locally in `vendor/three/`.

```bash
python3 -m http.server 8080 --bind 127.0.0.1
```

Then open **http://127.0.0.1:8080** in your browser.

## Public Deployment (Cloudflare Workers Static Assets)
A `wrangler.jsonc` config is already included:
1. Push this directory to a GitHub repository (public or private).
2. In the **Cloudflare Dashboard**, go to **Workers & Pages → Create → Import a repository** and select the repo (no build command needed; asset directory `./`).
3. Attach your custom domain (e.g. `3d.lociom.com`) in **Settings → Domains & Routes**.
