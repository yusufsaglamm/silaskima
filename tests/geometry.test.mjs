import test from 'node:test';
import assert from 'node:assert/strict';

import {
  MAX_POINTS,
  MAX_SEGMENT_VERTS,
  createRng,
  norm,
  dot,
  frame,
  buildBouquetGeometry,
} from '../src/geometry.js';
import {
  POINT_VS,
  POINT_FS,
  LINE_VS,
  LINE_FS,
  TRAIL_VS,
  TRAIL_FS,
  QUAD_VS,
  BRIGHT_FS,
  BLUR_FS,
  COMPOSITE_FS,
} from '../src/shaders.js';

test('createRng produces deterministic sequence in [0, 1)', () => {
  const rngA = createRng(20261110);
  const rngB = createRng(20261110);
  const seqA = Array.from({ length: 32 }, () => rngA());
  const seqB = Array.from({ length: 32 }, () => rngB());

  assert.deepEqual(seqA, seqB);
  for (const v of seqA) {
    assert.equal(typeof v, 'number');
    assert.ok(Number.isFinite(v));
    assert.ok(v >= 0 && v < 1, `value ${v} out of [0, 1)`);
  }
});

test('frame builds orthonormal right-handed basis including vertical poles', () => {
  const dirs = [
    [0.28, 0.08, 0.95],
    [0, 1, 0],
    [0, -1, 0],
    [-0.35, 0.55, 0.78],
  ];

  for (const dir of dirs) {
    const f = frame([0, 0, 0], dir);
    const lx = Math.hypot(...f.X);
    const ly = Math.hypot(...f.Y);
    const lz = Math.hypot(...f.Z);

    assert.ok(Math.abs(lx - 1) < 1e-6, `|X|=${lx}`);
    assert.ok(Math.abs(ly - 1) < 1e-6, `|Y|=${ly}`);
    assert.ok(Math.abs(lz - 1) < 1e-6, `|Z|=${lz}`);
    assert.ok(Math.abs(dot(f.X, f.Y)) < 1e-6);
    assert.ok(Math.abs(dot(f.Y, f.Z)) < 1e-6);
    assert.ok(Math.abs(dot(f.X, f.Z)) < 1e-6);
  }
});

test('buildBouquetGeometry produces valid, finite, deterministic desktop & mobile buffers', () => {
  const desktopA = buildBouquetGeometry({ quality: 'desktop' });
  const desktopB = buildBouquetGeometry({ quality: 'desktop' });
  const mobile = buildBouquetGeometry({ quality: 'mobile' });

  // Deterministic output
  assert.deepEqual(desktopA.points, desktopB.points);
  assert.deepEqual(desktopA.segments, desktopB.segments);

  // Stride and cap checks
  assert.equal(desktopA.points.length, desktopA.pointCount * 9);
  assert.equal(desktopA.segments.length, desktopA.segmentVertexCount * 8);
  assert.equal(desktopA.segmentVertexCount % 2, 0);

  assert.ok(desktopA.pointCount >= 55000 && desktopA.pointCount <= MAX_POINTS);
  assert.ok(desktopA.segmentVertexCount >= 20000 && desktopA.segmentVertexCount <= MAX_SEGMENT_VERTS);

  assert.equal(mobile.points.length, mobile.pointCount * 9);
  assert.equal(mobile.segments.length, mobile.segmentVertexCount * 8);
  assert.equal(mobile.segmentVertexCount % 2, 0);
  assert.ok(mobile.pointCount >= 35000 && mobile.pointCount < desktopA.pointCount);
  assert.ok(mobile.segmentVertexCount <= MAX_SEGMENT_VERTS);

  // Zero NaN or Infinity
  for (const buf of [desktopA.points, desktopA.segments, mobile.points, mobile.segments]) {
    for (let i = 0; i < buf.length; i++) {
      assert.ok(Number.isFinite(buf[i]), `Non-finite float at index ${i}: ${buf[i]}`);
    }
  }

  // Botanical completeness
  assert.equal(desktopA.metadata.flowers, 4);
  assert.equal(desktopA.metadata.buds, 1);
  assert.ok(desktopA.metadata.leaves >= 4);
  assert.equal(desktopA.metadata.hasBackgroundThreads, true);
  assert.equal(desktopA.metadata.hasMotes, true);

  // Bounding box sanity
  const { min, max } = desktopA.bounds;
  assert.ok(min[0] >= -1.6 && max[0] <= 1.6, `X bounds [${min[0]}, ${max[0]}]`);
  assert.ok(min[1] >= -2.0 && max[1] <= 1.7, `Y bounds [${min[1]}, ${max[1]}]`);
  assert.ok(min[2] >= -1.2 && max[2] <= 1.2, `Z bounds [${min[2]}, ${max[2]}]`);
  assert.ok(max[0] - min[0] > 1.0);
  assert.ok(max[1] - min[1] > 1.4);
  assert.ok(max[2] - min[2] > 0.5);
});

test('buildBouquetGeometry safely clamps absurd options without throwing or exceeding caps', () => {
  const clamped = buildBouquetGeometry({ quality: 'ultra-999', densityScale: 9999 });
  assert.ok(clamped.pointCount <= MAX_POINTS);
  assert.ok(clamped.segmentVertexCount <= MAX_SEGMENT_VERTS);
  assert.ok(clamped.pointCount > 0);

  const tiny = buildBouquetGeometry({ quality: 'mobile', densityScale: -5 });
  assert.ok(tiny.pointCount > 5000);
  assert.ok(tiny.segmentVertexCount > 1000);
});

test('shaders export valid GLSL strings with required attributes and uniforms', () => {
  for (const src of [POINT_VS, POINT_FS, LINE_VS, LINE_FS]) {
    assert.equal(typeof src, 'string');
    assert.ok(src.length > 80);
  }
  for (const token of ['aPos', 'aCol', 'aSize', 'aSeed', 'aFlag', 'uMVP', 'uTime', 'uProgress', 'uPulse', 'uPointScale']) {
    assert.ok(POINT_VS.includes(token), `POINT_VS missing ${token}`);
  }
  for (const token of ['aPos', 'aCol', 'aSeed', 'aFlag', 'uMVP', 'uTime', 'uProgress', 'uPulse']) {
    assert.ok(LINE_VS.includes(token), `LINE_VS missing ${token}`);
  }
  assert.ok(POINT_FS.includes('gl_PointCoord'));
  assert.ok(LINE_FS.includes('gl_FragColor'));

  // v2 Bloom & Touch Stardust Trail shaders
  for (const src of [TRAIL_VS, TRAIL_FS, QUAD_VS, BRIGHT_FS, BLUR_FS, COMPOSITE_FS]) {
    assert.equal(typeof src, 'string');
    assert.ok(src.length > 60);
  }
  for (const token of ['aPos', 'aCol', 'aLife', 'aSize', 'uMVP', 'uPointScale']) {
    assert.ok(TRAIL_VS.includes(token), `TRAIL_VS missing ${token}`);
  }
  assert.ok(TRAIL_FS.includes('gl_PointCoord'));
  assert.ok(QUAD_VS.includes('vUv'));
  assert.ok(BRIGHT_FS.includes('uTex') && BRIGHT_FS.includes('uThreshold'));
  assert.ok(BLUR_FS.includes('uTex') && BLUR_FS.includes('uDir'));
  assert.ok(COMPOSITE_FS.includes('uScene') && COMPOSITE_FS.includes('uBloom') && COMPOSITE_FS.includes('uStrength'));
});
