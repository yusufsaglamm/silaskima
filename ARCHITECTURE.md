# Architecture — 3D WebGL Stargazer Lily Bouquet (`silaskima`)

## 1. Overview
A zero-dependency, static client-side WebGL 1.0 generative botanical experience rendering a 3D Stargazer Lily bouquet (`GL_POINTS` + `GL_LINES`) with mobile touch controls, desktop mouse orbit, bloom-in convergence animation, and an editorial dedication overlay (`Sevgilerimle Sılaşkıma`).

## 2. Folder Structure
```text
lily-3d/
├── ARCHITECTURE.md            # System architecture, validation, security & lifecycle rules
├── DESIGN.md                  # Visual tokens, typography, color palette, motion choreography
├── index.html                 # Web entry point (OG tags, responsive layout, ES module mount)
├── lily.html                  # Generated single-file offline standalone bundle
├── public/
│   └── images/
│       └── og-preview.png     # 1200x630 live-rendered Open Graph preview for WhatsApp/social sharing
├── src/
│   ├── geometry.js            # Deterministic LCG PRNG, vector math, procedural 3D bouquet buffers
│   ├── shaders.js             # GLSL vertex/fragment shaders for points and luminous lines
│   ├── renderer.js            # Two-pass WebGL 1.0 engine, camera orbit/pinch, context lifecycle
│   └── main.js                # Entry wiring, reduced-motion detection, dedication & hint UX
├── tests/
│   └── geometry.test.mjs      # Node.js built-in test suite (determinism, bounds, NaN checks, shaders)
└── scripts/
    ├── build-standalone.mjs   # Bundles modular src/ + index.html into standalone lily.html
    └── verify-visual.py       # Local HTTP server + Playwright WebGL verification & OG screenshot
```

## 3. Rendering Pipeline (Two-Pass WebGL 1.0)
- **Single GPU Upload (`STATIC_DRAW`)**: Geometry buffers are generated once deterministically and uploaded into two interleaved VBOs:
  - `points` (`Float32Array`, stride 9 floats = 36 bytes/vertex): `[x, y, z, r, g, b, size, seed, flag]`
  - `segments` (`Float32Array`, stride 8 floats = 32 bytes/vertex): `[x, y, z, r, g, b, seed, flag]`
- **Pass 1 (`gl.POINTS`)**: `DEPTH_TEST` enabled, `depthMask(true)`, standard alpha blending (`SRC_ALPHA, ONE_MINUS_SRC_ALPHA`). Front petals naturally occlude rear petals and dark papillae spots stay velvety without additive blow-out.
- **Pass 2 (`gl.LINES`)**: `DEPTH_TEST` enabled, `depthMask(false)`, additive blending (`SRC_ALPHA, ONE`). Edge whiskers (`flag = 1`), background horizontal spectral threads (`flag = 2`), and petal veins (`flag = 3`) glow with electric lavender-white luminescence while respecting depth occlusion.

## 4. Input Validation, Resource Bounds & Responsive Framing
- **Strict Vertex Caps**: `MAX_POINTS = 150000` and `MAX_SEGMENT_VERTS = 80000` enforced inside `geometry.js` to prevent OOM on low-memory mobile GPUs.
- **Input Clamping**:
  - `quality` option validated against `'desktop' | 'mobile'`; unknown values fall back safely to `'mobile'` or clamped density multiplier `[0.25, 1.25]`.
  - Camera pitch clamped to `[-1.05, 1.05]` rad, zoom clamped to `[0.55, 2.1]`, pointer deltas sanitized with `Number.isFinite` and capped per frame.
  - `window.devicePixelRatio` capped at `2.0` (`Math.min(window.devicePixelRatio || 1, 2)`).
- **Zero Non-Finite Floats**: Every vertex position, color, and size is validated/computed from finite math; unit tests verify zero `NaN` or `Infinity` across every float.
- **Database / Query Policy**: Pure static frontend with zero backend database, zero SQL/NoSQL queries, and zero user-supplied persistence.

## 5. Security & `.env` Policy
- **No Secrets / No `.env`**: Zero API keys, tokens, or credentials exist in the client bundle or repository.
- **External Resources**: Only Google Fonts stylesheet (`fonts.googleapis.com` / `fonts.gstatic.com`) with `crossorigin` and system serif/sans fallbacks so offline or restricted networks remain fully functional.
- **Safe DOM Updates**: No `innerHTML` with dynamic data; static semantic HTML + CSS class toggles only.

## 6. Lifecycle, Error Handling & Clean Teardown
- **No Silent Catches**: All WebGL initialization, shader compilation, program linking, and canvas operations log structured diagnostics (`console.error` / explicit thrown errors) and surface a graceful Turkish fallback UI when WebGL is unavailable.
- **Context & Event Teardown**: `renderer.js` listens for `webglcontextlost` (`e.preventDefault()`, pauses animation loop) and `webglcontextrestored` (recompiles shaders and re-uploads buffers). `destroy()` cancels `requestAnimationFrame`, removes all window/canvas listeners, and deletes GL buffers and programs; wired to `pagehide`.
