# Design System — Sevgilerimle Sılaşkıma (3D Stargazer Lily)

## 1. Aesthetic Direction & Mood
- **Medium**: Real-time generative botanical WebGL point-cloud and luminous filament sculpture (`Lily Point-Lines`).
- **Atmosphere**: Intimate nocturnal botanical gallery on infinite obsidian black (`#000000`). The bouquet floats weightlessly with velvety crimson Stargazer lilies, dark wine papillae spots, chartreuse nectar throats, warm burnt-orange anthers, a soft cream-blush lower bloom, a golden-olive top bud, emerald leaves, and signature electric lavender-white radiating contour whiskers.
- **Anti-Slop Guardrails**: Zero floating UI chrome, zero glassmorphic cards, zero neon button clutter, zero generic gradients. Pure black void + luminous botanical sculpture + restrained editorial serif dedication.

## 2. Color Tokens
| Token | Hex | RGB (0..1) | Role |
|---|---|---|---|
| `--bg-obsidian` | `#000000` | `0.00, 0.00, 0.00` | Infinite pure-black canvas ground |
| `--petal-crimson` | `#C8102E` | `0.78, 0.06, 0.18` | Primary open lily body tone |
| `--petal-ruby` | `#6E071B` | `0.43, 0.03, 0.11` | Shaded petal folds & depth |
| `--petal-papillae` | `#140308` | `0.08, 0.01, 0.03` | Deep burgundy/black raised spots |
| `--petal-magenta-rim` | `#FF3D9A` | `1.00, 0.24, 0.60` | Ruffled outer petal margin & whisker root |
| `--whisker-lavender` | `#F2D6FF` | `0.95, 0.84, 1.00` | Luminous radiating edge filament tips |
| `--thread-violet` | `#B89EFF` | `0.72, 0.62, 1.00` | Subtle horizontal spectral background threads |
| `--throat-chartreuse` | `#B4CE38` | `0.71, 0.81, 0.22` | Nectar center & inner midrib |
| `--anther-orange` | `#F56516` | `0.96, 0.40, 0.09` | Stamen pollen anthers |
| `--cream-blush` | `#E8C4A8` | `0.91, 0.77, 0.66` | Lower-right drooping pale bloom |
| `--bud-olive` | `#7D9630` | `0.49, 0.59, 0.19` | Top-right closed lily bud & stems |
| `--ink-rose-ivory` | `#F7E8F0` | — | Dedication heading (`Sevgilerimle Sılaşkıma`) |
| `--ink-hint` | `rgba(242, 214, 255, 0.48)` | — | Subtle auto-fading interaction whisper |

## 3. Typography
- **Display Dedication**: `'Cormorant Garamond', 'Playfair Display', Georgia, serif` (with `latin-ext` subset for crisp Turkish `Ş`, `ş`, `ı`, `İ`)
  - Style: `italic`, weight `400`, `clamp(1.65rem, 5.2vw, 2.65rem)`, letter-spacing `0.04em`, line-height `1.2`, subtle multi-layered luminescence (`text-shadow: 0 0 28px rgba(255, 77, 158, 0.28), 0 2px 14px rgba(0, 0, 0, 0.9)`).
- **Micro Interaction Whisper**: `'Outfit', system-ui, -apple-system, sans-serif`
  - Size `0.70rem`, weight `300`, uppercase, letter-spacing `0.24em`, auto-fades out smoothly after first interaction or `7s`.

## 4. Motion Choreography
- **Bloom-In Opening (`0.0s -> 3.2s`)**: Particles start dispersed in a gentle luminous stardust spiral and converge smoothly (cubic ease-out staggered by `aSeed`) into the crisp 3D lily bouquet.
- **Dedication Reveal (`2.1s -> 3.4s`)**: Hairline rule and `Sevgilerimle Sılaşkıma` rise 10px and fade in softly once the bouquet takes form.
- **Continuous Alive Drift**: Subtle breathing oscillation (`yaw` gentle sway + slight organic breeze on petal tips & whisker filaments).
- **Touch & Mouse Physics**: Single-finger/mouse drag rotates with silky inertia (`0.93` damping) before gently blending back to slow drift; pinch/wheel zooms `[0.55, 2.1]`; double-tap/double-click sends a soft rose-lavender shimmer pulse (`uPulse`) outward from the floral core and eases camera back to the hero framing.
- **Reduced Motion (`prefers-reduced-motion: reduce`)**: Skips bloom-in convergence and continuous sway; renders final resting frame immediately with dedication visible.

## 5. Responsive Framing
- **Desktop (`1440x900`)**: Bouquet occupies ~80% of viewport height (`cameraZ` scaled by aspect), dedication centered near bottom (`bottom: 2.4rem`).
- **Mobile Portrait (`390x844`)**: Automatic aspect-aware camera pullback keeps all 5 botanical elements + bottom leaf comfortably inside horizontal bounds and shifts target `Y` slightly upward so `Sevgilerimle Sılaşkıma` sits cleanly in the dark lower margin above `env(safe-area-inset-bottom)`.
