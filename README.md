# Cosmic Origins — Stylized Solar System (Three.js)

A stylized WebGL2 solar system inspired by the retro-futuristic Moebius illustration aesthetic of [The Monolith Project](https://themonolithproject.net/).

## Visual Effects Implemented
- **Deferred 3-Target MRT Pipeline (`WebGLRenderTarget` with `count: 3` + Depth):**
  - Quantized cel/toon lighting radiating from the Sun
  - Animated hand-drawn wobbly colored Laplacian ink outlines (`depth` + `normal` edge detection using per-object outline colors)
  - Optional toggleable **Monolith Hatch** cross-hatching ink mode
  - Spectral barrel chromatic aberration, HSV saturation boost, and subtle paper grain
- **Solar System Elements:**
  - Displaced glowing **Sun** with warm Fresnel rim, pulsing radial corona halo, and rising coral-pink GPU ember particles
  - **5 Stylized Planets** including a hero Terra world (procedural continents, animated ripple ocean, drifting toon clouds, and rotating 4-point geometric lensflare), a Giant with an animated sketchy orbital ribbon, and a Ringed outer planet
  - **~255 Instanced Faceted Asteroids** tumbling continuously along a tilted orbital belt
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
