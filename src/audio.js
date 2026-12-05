/**
 * Zero-dependency Web Audio API felt-piano & warm shimmer ambience synthesizer.
 * Designed for direct activation on user gesture, smooth mute fades, and clean teardown.
 */

export const CHORD_PROGRESSION = [
  // Fmaj9 -> Dm9 -> Bbmaj7 -> Cadd9 (tender romantic nocturnal progression)
  { pad: [53, 60, 64, 67], arp: [65, 69, 72, 76, 79, 76, 72, 69] },
  { pad: [50, 57, 60, 64], arp: [62, 65, 69, 72, 76, 72, 69, 65] },
  { pad: [46, 53, 57, 62], arp: [58, 62, 65, 69, 74, 69, 65, 62] },
  { pad: [48, 55, 60, 64], arp: [60, 64, 67, 72, 74, 72, 67, 64] },
];

/**
 * Converts a MIDI note number to Hz.
 * @param {number} midi
 * @returns {number}
 */
export function midiToFreq(midi) {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

function clampAudio(x, min, max) {
  return x < min ? min : x > max ? max : x;
}

/**
 * Creates a warm generative felt-piano controller.
 * Safe in headless/non-browser environments where AudioContext is unavailable.
 * @param {{ masterVolume?: number }} [options]
 */
export function createAmbientPiano(options = {}) {
  const targetGain = clampAudio(
    Number.isFinite(options.masterVolume) ? options.masterVolume : 0.13,
    0.0,
    0.25
  );

  let ctx = null;
  let master = null;
  let delayNode = null;
  let feedbackGain = null;
  let padFilter = null;

  let started = false;
  let muted = false;
  let paused = false;
  let destroyed = false;
  let timerId = 0;
  let stepIndex = 0;

  const ensureContext = () => {
    if (ctx) return true;
    const AudioCtx =
      typeof window !== 'undefined'
        ? window.AudioContext || window.webkitAudioContext
        : null;
    if (!AudioCtx) return false;

    try {
      ctx = new AudioCtx();
      master = ctx.createGain();
      master.gain.value = muted || paused ? 0.0 : targetGain;

      // Soft stereo-feel delay echo for spacious felt-piano tail
      delayNode = ctx.createDelay(1.0);
      delayNode.delayTime.value = 0.37;
      feedbackGain = ctx.createGain();
      feedbackGain.gain.value = 0.28;
      const echoFilter = ctx.createBiquadFilter();
      echoFilter.type = 'lowpass';
      echoFilter.frequency.value = 1150;

      padFilter = ctx.createBiquadFilter();
      padFilter.type = 'lowpass';
      padFilter.frequency.value = 1480;
      padFilter.Q.value = 0.6;

      padFilter.connect(master);
      padFilter.connect(delayNode);
      delayNode.connect(echoFilter);
      echoFilter.connect(feedbackGain);
      feedbackGain.connect(delayNode);
      echoFilter.connect(master);
      master.connect(ctx.destination);
      return true;
    } catch (err) {
      console.warn('Web Audio initialization failed:', err);
      ctx = null;
      return false;
    }
  };

  const playNote = (midi, when, duration, velocity) => {
    if (!ctx || !padFilter || destroyed) return;
    const freq = midiToFreq(midi);

    const oscA = ctx.createOscillator();
    const oscB = ctx.createOscillator();
    oscA.type = 'sine';
    oscB.type = 'triangle';
    oscA.frequency.setValueAtTime(freq, when);
    oscB.frequency.setValueAtTime(freq * 1.0018, when);

    const mixB = ctx.createGain();
    mixB.gain.value = 0.18;

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, when);
    // Gentle felt hammer attack + warm decay
    env.gain.linearRampToValueAtTime(velocity, when + 0.045);
    env.gain.exponentialRampToValueAtTime(0.0001, when + duration);

    oscA.connect(env);
    oscB.connect(mixB);
    mixB.connect(env);
    env.connect(padFilter);

    oscA.start(when);
    oscB.start(when);
    oscA.stop(when + duration + 0.08);
    oscB.stop(when + duration + 0.08);
  };

  const scheduleStep = () => {
    if (!ctx || destroyed || paused || muted) return;
    if (ctx.state === 'suspended') return;

    const chord = CHORD_PROGRESSION[Math.floor(stepIndex / 8) % CHORD_PROGRESSION.length];
    const arpIdx = stepIndex % 8;
    const now = ctx.currentTime + 0.04;

    if (arpIdx === 0) {
      for (let i = 0; i < chord.pad.length; i++) {
        playNote(chord.pad[i], now + i * 0.03, 4.8, 0.11);
      }
    }

    const note = chord.arp[arpIdx];
    const vel = arpIdx === 0 || arpIdx === 4 ? 0.24 : 0.16;
    playNote(note, now, 2.35, vel);
    stepIndex = (stepIndex + 1) % (CHORD_PROGRESSION.length * 8);
  };

  const syncGain = () => {
    if (!ctx || !master || destroyed) return;
    const target = muted || paused ? 0.0 : targetGain;
    const now = ctx.currentTime;
    master.gain.cancelScheduledValues(now);
    master.gain.setValueAtTime(master.gain.value, now);
    master.gain.linearRampToValueAtTime(target, now + 0.28);
  };

  return {
    start() {
      if (destroyed) return false;
      if (!ensureContext()) return false;
      if (ctx.state === 'suspended') {
        ctx.resume().catch((err) => {
          console.warn('AudioContext resume failed:', err);
        });
      }
      if (!started) {
        started = true;
        scheduleStep();
        timerId = setInterval(scheduleStep, 620);
      }
      syncGain();
      return true;
    },
    toggleMute() {
      muted = !muted;
      if (!muted && !started) {
        this.start();
      } else {
        syncGain();
      }
      return muted;
    },
    isMuted() {
      return muted;
    },
    setPaused(nextPaused) {
      paused = Boolean(nextPaused);
      if (ctx) {
        if (paused && ctx.state === 'running') {
          ctx.suspend().catch((err) => {
            console.warn('AudioContext suspend failed:', err);
          });
        } else if (!paused && started && !muted && ctx.state === 'suspended') {
          ctx.resume().catch((err) => {
            console.warn('AudioContext resume failed:', err);
          });
        }
        syncGain();
      }
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      if (timerId) {
        clearInterval(timerId);
        timerId = 0;
      }
      if (ctx) {
        ctx.close().catch((err) => {
          console.warn('AudioContext close failed:', err);
        });
        ctx = null;
      }
    },
  };
}
