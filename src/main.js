import { createLilyRenderer } from './renderer.js';
import { createAmbientPiano } from './audio.js';

function boot() {
  const canvas = document.getElementById('gl');
  const intro = document.getElementById('intro-overlay');
  const audioBtn = document.getElementById('audio-toggle');
  const dedication = document.getElementById('dedication');
  const openNoteBtn = document.getElementById('open-note-btn');
  const noteModal = document.getElementById('note-modal');
  const noteClose = document.getElementById('note-close');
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

  const piano = createAmbientPiano({ masterVolume: 0.13 });

  let renderer = null;
  let opened = reducedMotion;
  let hintTimer = 0;
  let hintNoteTimer = 0;
  let dedicationTimer = 0;
  let introHideTimer = 0;
  let noteHideTimer = 0;

  const setHintText = (text) => {
    if (hint) hint.textContent = text;
  };

  const hideHint = () => {
    if (hint) hint.classList.add('is-hidden');
  };

  const syncAudioButton = (muted) => {
    if (!audioBtn) return;
    audioBtn.setAttribute('aria-pressed', muted ? 'true' : 'false');
    audioBtn.setAttribute('aria-label', muted ? 'Müziği aç' : 'Müziği kapat');
  };

  const onFirstDragInteract = () => {
    setHintText('notu okumak için yazıya dokun');
    if (hintNoteTimer) window.clearTimeout(hintNoteTimer);
    hintNoteTimer = window.setTimeout(hideHint, 4200);
  };

  try {
    renderer = createLilyRenderer(canvas, {
      quality: isMobile ? 'mobile' : 'desktop',
      reducedMotion,
      waitForStart: !reducedMotion && Boolean(intro),
      onInteract: onFirstDragInteract,
    });
  } catch (err) {
    console.error('Unable to initialize 3D lily renderer:', err);
    if (intro) intro.style.display = 'none';
    if (fallback) fallback.hidden = false;
    if (dedication) dedication.classList.add('is-visible');
    hideHint();
    return;
  }

  const revealOpenUI = () => {
    if (audioBtn) audioBtn.classList.add('is-visible');
    if (reducedMotion) {
      if (dedication) dedication.classList.add('is-visible');
      setHintText('notu okumak için yazıya dokun');
    } else {
      dedicationTimer = window.setTimeout(() => {
        if (dedication) dedication.classList.add('is-visible');
      }, 1750);

      hintTimer = window.setTimeout(() => {
        setHintText('notu okumak için yazıya dokun');
        hintNoteTimer = window.setTimeout(hideHint, 4500);
      }, 5200);
    }
  };

  const openExperience = (withSound = true) => {
    if (opened) return;
    opened = true;

    if (withSound) {
      piano.start();
      syncAudioButton(piano.isMuted());
    }
    renderer.startBloom();

    if (intro) {
      intro.classList.add('is-dismissed');
      introHideTimer = window.setTimeout(() => {
        intro.hidden = true;
      }, 1100);
    }
    revealOpenUI();
  };

  const openNote = () => {
    if (!noteModal) return;
    if (noteHideTimer) {
      window.clearTimeout(noteHideTimer);
      noteHideTimer = 0;
    }
    hideHint();
    noteModal.hidden = false;
    window.requestAnimationFrame(() => {
      noteModal.classList.add('is-open');
    });
  };

  const closeNote = () => {
    if (!noteModal || noteModal.hidden) return;
    noteModal.classList.remove('is-open');
    noteHideTimer = window.setTimeout(() => {
      noteModal.hidden = true;
    }, 450);
  };

  if (reducedMotion && intro) {
    intro.hidden = true;
    revealOpenUI();
  }

  if (intro) {
    intro.addEventListener('click', () => openExperience(true));
  }

  if (audioBtn) {
    audioBtn.addEventListener('click', () => {
      const muted = piano.toggleMute();
      syncAudioButton(muted);
    });
  }

  if (openNoteBtn) {
    openNoteBtn.addEventListener('click', openNote);
  }

  if (noteClose) {
    noteClose.addEventListener('click', closeNote);
  }

  if (noteModal) {
    noteModal.addEventListener('click', (e) => {
      if (e.target === noteModal) closeNote();
    });
  }

  const onKeyDown = (e) => {
    if (e.key === 'Escape') {
      closeNote();
    }
  };
  window.addEventListener('keydown', onKeyDown);

  const onVisibilityChange = () => {
    piano.setPaused(document.hidden);
  };
  document.addEventListener('visibilitychange', onVisibilityChange);

  // Expose deterministic hooks for automated browser verification
  window.__lilyRenderer = renderer;
  window.__lilyApp = {
    openNow: () => openExperience(false),
    openNote,
    closeNote,
    isAudioMuted: () => piano.isMuted(),
  };

  window.addEventListener(
    'pagehide',
    () => {
      if (dedicationTimer) window.clearTimeout(dedicationTimer);
      if (hintTimer) window.clearTimeout(hintTimer);
      if (hintNoteTimer) window.clearTimeout(hintNoteTimer);
      if (introHideTimer) window.clearTimeout(introHideTimer);
      if (noteHideTimer) window.clearTimeout(noteHideTimer);
      window.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      piano.destroy();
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
