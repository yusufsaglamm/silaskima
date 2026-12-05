# Architecture — 3D WebGL Stargazer Lily Bouquet (`silaskima` v2)

## 1. Overview
A zero-dependency, static client-side WebGL 1.0 generative botanical experience rendering a 3D Stargazer Lily bouquet (`GL_POINTS` + `GL_LINES`) with multi-pass Bloom post-processing, 3D touch stardust trails, a "Tap to Bloom" intro curtain, generative Web Audio felt-piano accompaniment, passive gyroscope parallax, and an editorial dedication note modal (`Sevgilerimle Sılaşkıma`).

## 2. Folder Structure
```text
lily-3d/
├── ARCHITECTURE.md            # Rendering pipeline, Bloom FBOs, audio lifecycle, bounds & security
├── DESIGN.md                  # Visual tokens, bloom behavior, intro curtain, note sheet & motion
├── index.html                 # Web entry point (intro curtain, audio toggle, note modal, OG tags)
├── lily.html                  # Generated single-file offline standalone bundle
├── public/
│   └── images/
│       └── og-preview.png     # 1200x630 live-rendered Open Graph preview for WhatsApp/social sharing
├── src/
│   ├── geometry.js            # Deterministic LCG PRNG, vector math, procedural 3D bouquet buffers
│   ├── shaders.js             # GLSL shaders: points, lines, touch trail, bright-extract, Gaussian blur, composite
│   ├── audio.js               # Zero-dependency Web Audio felt-piano arpeggio synthesizer + echo pad
│   ├── renderer.js            # Multi-pass WebGL 1.0 engine, Bloom FBOs, touch stardust ring buffer, camera & gyro
│   └── main.js                # State machine (intro -> blooming -> open), audio & note modal wiring
├── tests/
│   ├── geometry.test.mjs      # Geometry determinism, caps, finite float checks, shader contract checks
│   └── audio.test.mjs         # Piano frequencies, chord progression bounds, non-browser safety & mute lifecycle
└── scripts/
    ├── build-standalone.mjs   # Bundles geometry, shaders, audio, renderer, main & index.html into lily.html
    └── verify-visual.py       # Local HTTP server + Playwright full-journey verification & OG capture
```

## 3. Multi-Pass WebGL 1.0 Bloom Pipeline
1. **Scene FBO (`sceneFbo`)**: Full viewport resolution (`width × height`) `gl.RGBA / gl.UNSIGNED_BYTE` color attachment (`CLAMP_TO_EDGE`, `LINEAR`) paired with a `gl.DEPTH_COMPONENT16` renderbuffer.
   - **Pass 1 (`GL_POINTS`)**: `DEPTH_TEST` ON, `depthMask(true)`, normal alpha blending (`SRC_ALPHA, ONE_MINUS_SRC_ALPHA`) for crisp occlusion and deep crimson/black papillae richness.
   - **Pass 2 (`GL_LINES`)**: `DEPTH_TEST` ON, `depthMask(false)`, additive blending (`SRC_ALPHA, ONE`) for edge whiskers, veins, and subtle background spectral threads.
   - **Pass 3 (Touch Stardust Trail `GL_POINTS`)**: `DEPTH_TEST` ON, `depthMask(false)`, additive blending over a fixed 160-vertex ring buffer (`MAX_TRAIL_POINTS = 160`).
2. **Bright-Extract (`bloomFboA`)**: Half-resolution (`halfW × halfH`) pass extracting high-luminance and saturated magenta/lavender/amber highlights above `uThreshold` while keeping deep crimson and `#000000` shadows clean.
3. **Separable Gaussian Blur (`bloomFboB` <-> `bloomFboA`)**: 2 horizontal + vertical 9-tap separable Gaussian passes (`uDir`) creating a silky, wide halo without washing out detail.
4. **Screen Composite (`null` FBO)**: Combines `uScene + uBloom * uStrength` with a gentle soft-knee highlight curve so AMOLED blacks remain `#000000`.
5. **Graceful Direct-Screen Fallback**: Every FBO checks `gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE`. If unsupported, FBOs are freed and rendering automatically falls back to direct default-framebuffer drawing.

## 4. Generative Web Audio (`src/audio.js`)
- **Zero External Audio Files**: Synthesizes a tender felt-piano arpeggio (`Fmaj9 -> Dm9 -> Bbmaj7 -> Cadd9`) using detuned sine oscillators, soft harmonic partials, a `1550 Hz` warm low-pass filter, exponential envelopes, and a gentle feedback stereo echo + whisper pad.
- **Autoplay Compliance & Resource Bounds**: `AudioContext` is created/resumed strictly inside a direct user gesture (`intro-overlay` tap or `audio-toggle` click). Uses a single `setInterval` scheduler, clamps master volume to `[0, 0.25]`, ramps gain smoothly on mute/unmute (no clicks), pauses on `visibilitychange` when hidden, and closes completely on `pagehide` / `destroy()`.

## 5. Interactive State Machine & Hard Bounds
- **States**: `intro` (alive swirling stardust constellation at `progress = 0.06`) -> `blooming` (`startBloom()` converges particles `0.06 -> 1.0` over `3.2s` + finishing shimmer pulse) -> `open` (full 3D drag/pinch/gyro/double-tap + dedication + note modal toggle).
- **Resource & Input Bounds**: `MAX_POINTS = 150000`, `MAX_SEGMENT_VERTS = 80000`, `MAX_TRAIL_POINTS = 160`, `DPR <= 2`, pitch clamped `[-0.95, 0.95]`, zoom clamped `[0.55, 2.05]`, gyro offset clamped `[-0.11, 0.11]` rad, old FBOs deleted on resize/context loss/destroy, zero silent `catch {}`.
