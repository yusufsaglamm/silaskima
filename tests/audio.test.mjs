import test from 'node:test';
import assert from 'node:assert/strict';

import {
  CHORD_PROGRESSION,
  midiToFreq,
  createAmbientPiano,
} from '../src/audio.js';

test('midiToFreq converts A4=69 to 440 Hz and chord notes stay within playable range', () => {
  assert.ok(Math.abs(midiToFreq(69) - 440) < 1e-6);
  assert.ok(Math.abs(midiToFreq(60) - 261.625565) < 1e-3);

  assert.ok(Array.isArray(CHORD_PROGRESSION) && CHORD_PROGRESSION.length >= 4);
  for (const chord of CHORD_PROGRESSION) {
    assert.ok(Array.isArray(chord.pad) && chord.pad.length >= 3);
    assert.ok(Array.isArray(chord.arp) && chord.arp.length >= 4);
    for (const m of [...chord.pad, ...chord.arp]) {
      const freq = midiToFreq(m);
      assert.ok(Number.isFinite(freq) && freq >= 100 && freq <= 1200, `Bad note freq: ${freq}`);
    }
  }
});

test('createAmbientPiano works safely in headless non-WebAudio environments', () => {
  const piano = createAmbientPiano({ masterVolume: 0.99 });
  assert.equal(piano.isMuted(), false);
  assert.equal(piano.start(), false); // no AudioContext in Node -> graceful false
  assert.equal(piano.toggleMute(), true);
  assert.equal(piano.isMuted(), true);
  assert.equal(piano.toggleMute(), false);
  assert.equal(piano.isMuted(), false);
  piano.setPaused(true);
  piano.setPaused(false);
  piano.destroy();
  piano.destroy(); // idempotent
});
