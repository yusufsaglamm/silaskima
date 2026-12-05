import { createLilyRenderer } from './renderer.js';

function boot() {
  const canvas = document.getElementById('gl');
  const dedication = document.getElementById('dedication');
  const hint = document.getElementById('touch-hint');
  const fallback = document.getElementById('webgl-fallback');

  if (!canvas) {
    console.error('Canvas #gl not found in document.');
    return;
  }

  const reducedMotion = Boolean(
    window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
  const isMobile =
    window.innerWidth < 768 ||
    (window.matchMedia && window.matchMedia('(pointer: coarse)').matches);

  let renderer = null;
  let hintTimer = 0;
  let dedicationTimer = 0;

  const hideHint = () => {
    if (hint) {
      hint.classList.add('is-hidden');
    }
  };

  try {
    renderer = createLilyRenderer(canvas, {
      quality: isMobile ? 'mobile' : 'desktop',
      reducedMotion,
      onInteract: hideHint,
    });
  } catch (err) {
    console.error('Unable to initialize 3D lily renderer:', err);
    if (fallback) {
      fallback.hidden = false;
    }
    if (dedication) {
      dedication.classList.add('is-visible');
    }
    hideHint();
    return;
  }

  // Expose minimal deterministic debug handle for automated browser verification
  window.__lilyRenderer = renderer;

  if (reducedMotion) {
    if (dedication) dedication.classList.add('is-visible');
    hideHint();
  } else {
    dedicationTimer = window.setTimeout(() => {
      if (dedication) dedication.classList.add('is-visible');
    }, 1850);

    hintTimer = window.setTimeout(hideHint, 7200);
  }

  window.addEventListener(
    'pagehide',
    () => {
      if (dedicationTimer) window.clearTimeout(dedicationTimer);
      if (hintTimer) window.clearTimeout(hintTimer);
      if (renderer) renderer.destroy();
    },
    { once: true }
  );
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', boot, { once: true });
} else {
  boot();
}
