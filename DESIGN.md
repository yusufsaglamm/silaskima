# Design System — Sevgilerimle Sılaşkıma (3D Stargazer Lily v2)

## 1. Aesthetic Direction & Mood
- **Medium**: Real-time generative botanical WebGL point-cloud and luminous filament sculpture (`Lily Point-Lines`) enhanced with cinema-grade selective Bloom glow, touch stardust sparks, felt-piano ambience, and an intimate hidden letter sheet.
- **Atmosphere**: Pure `#000000` obsidian nocturnal gallery. The selective Bloom preserves deep velvet crimson petals and near-black papillae spots while making the electric lavender-white edge whiskers, burnt-orange anthers, and touch stardust trails radiate soft light on AMOLED screens.

## 2. Color Tokens
| Token | Hex / Value | Role |
|---|---|---|
| `--bg-obsidian` | `#000000` | Infinite pure-black canvas ground |
| `--petal-crimson` | `#C8102E` | Primary open lily body tone |
| `--petal-papillae` | `#140308` | Deep burgundy/black raised spots (kept un-bloomed) |
| `--petal-magenta-rim` | `#FF3D9A` | Ruffled outer petal margin & whisker root |
| `--whisker-lavender` | `#F2D6FF` | Luminous radiating edge filament tips (selective bloom target) |
| `--anther-orange` | `#F56516` | Stamen pollen anthers (warm bloom target) |
| `--ink-rose-ivory` | `#F7E8F0` | Dedication & intro title text |
| `--note-backdrop` | `rgba(6, 2, 6, 0.78)` | Frosted obsidian letter sheet surface (`blur(16px)`) |
| `--note-border` | `rgba(255, 168, 212, 0.20)` | Ultra-thin hairline border on letter card |

## 3. UI Layers & Typography
1. **Intro Surprise Curtain (`#intro-overlay`)**:
   - Centered breathing glowing lily-star SVG emblem inside a delicate pulsing halo ring (`64px`).
   - `'Cormorant Garamond'` italic (`1.9rem–2.7rem`): `Sılaşkıma...`
   - `'Outfit'` light micro-prompt (`0.70rem`, uppercase tracked `0.26em`): `açmak için dokun`
   - Dissolves smoothly (`1.1s` opacity + slight scale) on tap, triggering the 3D bloom convergence and starting the soft felt-piano melody.
2. **Discreet Audio Toggle (`#audio-toggle`)**:
   - Top-right `38×38px` circular hairline control (`top: max(1rem, env(safe-area-inset-top) + 0.75rem)`, `right: 1rem`), hidden during intro, gently resting at `opacity: 0.52` once open (`0.95` on hover/focus). Pure SVG speaker/mute icon.
3. **Interactive Dedication (`#dedication` / `#open-note-btn`)**:
   - `'Cormorant Garamond'` italic `Sevgilerimle Sılaşkıma` styled as a clean tappable text button with a subtle rose-lavender glow shift on hover/tap.
   - Whisper micro-hint cycles smoothly once from `dokun ve çevir` to `notu okumak için yazıya dokun`, then fades gracefully out of the way.
4. **Personal Note Sheet (`#note-modal`)**:
   - Centered frosted obsidian card (`max-width: 23.5rem`), generous `2rem 1.75rem` padding, hairline rose border, soft radial rose glow behind card.
   - `'Cormorant Garamond'` italic greeting (`Sılaşkıma,`), warm intimate prose (`1.16rem`, `line-height: 1.7`), and right-aligned signature (`— Sevgilerimle`). Dismissible via `×` button, backdrop tap, or `Escape`.
5. **Reduced Motion**:
   - Respects `prefers-reduced-motion: reduce`: skips swirling intro waiting state and long convergence transitions while still allowing manual exploration and note reading.
