/**
 * Procedural 3D Stargazer Lily bouquet generator ("Lily Point-Lines").
 * Produces deterministic interleaved Float32Arrays for two-pass WebGL rendering:
 * - Pass 1 (GL_POINTS): petals, spots, stamens, anthers, bud, stems, leaves, motes
 * - Pass 2 (GL_LINES): luminous radiating edge whiskers, petal veins, background threads
 */

export const MAX_POINTS = 150000;
export const MAX_SEGMENT_VERTS = 80000;
export const POINT_STRIDE = 9; // x, y, z, r, g, b, size, seed, flag
export const SEGMENT_STRIDE = 8; // x, y, z, r, g, b, seed, flag

/**
 * Deterministic 32-bit LCG pseudo-random generator matching the reference seed.
 * @param {number} [seed=20261110]
 * @returns {() => number}
 */
export function createRng(seed = 20261110) {
  let s = (Number.isFinite(seed) ? seed : 20261110) >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export const clamp = (x, a = 0, b = 1) => (x < a ? a : x > b ? b : x);
export const smooth = (a, b, x) => {
  const t = clamp((x - a) / (b - a || 1), 0, 1);
  return t * t * (3 - 2 * t);
};
export const mix = (a, b, t) => a + (b - a) * t;
export const mix3 = (c1, c2, t) => [
  mix(c1[0], c2[0], t),
  mix(c1[1], c2[1], t),
  mix(c1[2], c2[2], t),
];
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a, b) => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
export const norm = (v) => {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
};

export const LIGHT = norm([-0.35, 0.55, 0.78]);

/**
 * Builds an orthonormal local coordinate frame aligned along dir.
 * @param {number[]} center
 * @param {number[]} dir
 */
export function frame(center, dir) {
  const Z = norm(dir);
  let X = cross([0, 1, 0], Z);
  if (Math.hypot(X[0], X[1], X[2]) < 1e-3) {
    X = cross([1, 0, 0], Z);
  }
  X = norm(X);
  const Y = norm(cross(Z, X));
  return {
    C: center,
    X,
    Y,
    Z,
    pt(x, y, z) {
      return [
        center[0] + X[0] * x + Y[0] * y + Z[0] * z,
        center[1] + X[1] * x + Y[1] * y + Z[1] * z,
        center[2] + X[2] * x + Y[2] * y + Z[2] * z,
      ];
    },
    dir(x, y, z) {
      return [
        X[0] * x + Y[0] * y + Z[0] * z,
        X[1] * x + Y[1] * y + Z[1] * z,
        X[2] * x + Y[2] * y + Z[2] * z,
      ];
    },
  };
}

/**
 * Evaluates a pointed, gracefully reflexed Stargazer lily petal surface in local coordinates.
 */
function createPetalSurface(O, rng) {
  const N = 140;
  const M = new Float32Array(N + 1);
  const Zt = new Float32Array(N + 1);
  const PM = new Float32Array(N + 1);

  const length = O.len;
  const width = O.wid;
  const cup = O.cup ?? 0.24;
  const recurve = O.recurve ?? 0.52;
  const tilt = O.tilt ?? 0.78;
  const ruffleAmp = O.ruffle ?? 0.026;
  const ruffleFreq = O.ruffleFreq ?? 13.0;
  const phase = O.phase ?? rng() * 6.283;
  const droop = O.droop ?? 0.0;

  for (let i = 0; i <= N; i++) {
    const u = i / N;
    // Lanceolate lily silhouette: swells near u=0.42, then tapers gracefully to a pointed tip
    const swell = Math.sin(Math.pow(u, 0.78) * Math.PI);
    const pointTip = Math.pow(clamp(1 - u, 0.008, 1), 0.34);
    PM[i] = width * (0.10 + 1.05 * swell) * pointTip;

    // Trumpet base flaring outward and reflexing elegantly back at the tip
    const r = length * (0.04 + 0.96 * Math.sin(u * 1.15)) + recurve * 0.03 * u * u;
    const zLift =
      length *
      (tilt * Math.pow(u, 0.80) -
        recurve * Math.pow(Math.max(0, u - 0.24), 1.68) -
        droop * u * u * 0.32);

    M[i] = r;
    Zt[i] = zLift;
  }

  function evalLocal(u, v) {
    const uc = clamp(u, 0, 1);
    const f = uc * N;
    const i0 = Math.min(N - 1, Math.floor(f));
    const t = f - i0;

    const r = mix(M[i0], M[i0 + 1], t);
    const z = mix(Zt[i0], Zt[i0 + 1], t);
    const hw = mix(PM[i0], PM[i0 + 1], t);

    const av = Math.abs(v);
    const y = v * hw;
    // Midrib groove + cupped side curves + delicate wavy lily edge
    const crease = -0.026 * (1 - smooth(0, 0.36, av)) * (1 - 0.5 * uc);
    const cupLift = cup * hw * av * av * (0.75 + 0.35 * uc);
    const edgeMask = smooth(0.42, 1.0, av) * smooth(0.08, 0.28, uc) * (1 - 0.55 * smooth(0.84, 1.0, uc));
    const ruffle = ruffleAmp * edgeMask * Math.sin(uc * ruffleFreq + phase + v * 2.0);

    return [r, y, z + crease + cupLift + ruffle];
  }

  return { evalLocal };
}

/**
 * Generates the full procedural 3D Stargazer Lily bouquet geometry.
 * @param {{ quality?: 'desktop' | 'mobile', densityScale?: number, seed?: number }} [options]
 */
export function buildBouquetGeometry(options = {}) {
  const quality = options.quality === 'desktop' ? 'desktop' : 'mobile';
  const baseScale = quality === 'desktop' ? 1.0 : 0.76;
  const userScale = Number.isFinite(options.densityScale) ? clamp(options.densityScale, 0.25, 1.25) : 1.0;
  const density = baseScale * userScale;
  const seed = Number.isFinite(options.seed) ? options.seed : 20261110;
  const rng = createRng(seed);
  const rand = (a, b) => a + rng() * (b - a);

  const pts = [];
  const segs = [];
  let minX = Infinity;
  let minY = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let maxZ = -Infinity;

  const trackBounds = (x, y, z) => {
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (z < minZ) minZ = z;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
    if (z > maxZ) maxZ = z;
  };

  const addPt = (p, col, size, flag = 0) => {
    if (pts.length / POINT_STRIDE >= MAX_POINTS) return false;
    const x = Number.isFinite(p[0]) ? p[0] : 0;
    const y = Number.isFinite(p[1]) ? p[1] : 0;
    const z = Number.isFinite(p[2]) ? p[2] : 0;
    pts.push(
      x,
      y,
      z,
      clamp(col[0], 0, 1.4),
      clamp(col[1], 0, 1.4),
      clamp(col[2], 0, 1.4),
      clamp(size, 0.5, 12.0),
      rng(),
      flag
    );
    if (flag !== 4) {
      trackBounds(x, y, z);
    }
    return true;
  };

  const addSeg = (p1, c1, p2, c2, flag = 1) => {
    if (segs.length / SEGMENT_STRIDE + 2 > MAX_SEGMENT_VERTS) return false;
    const s = rng();
    segs.push(
      Number.isFinite(p1[0]) ? p1[0] : 0,
      Number.isFinite(p1[1]) ? p1[1] : 0,
      Number.isFinite(p1[2]) ? p1[2] : 0,
      clamp(c1[0], 0, 1.4),
      clamp(c1[1], 0, 1.4),
      clamp(c1[2], 0, 1.4),
      s,
      flag,
      Number.isFinite(p2[0]) ? p2[0] : 0,
      Number.isFinite(p2[1]) ? p2[1] : 0,
      Number.isFinite(p2[2]) ? p2[2] : 0,
      clamp(c2[0], 0, 1.4),
      clamp(c2[1], 0, 1.4),
      clamp(c2[2], 0, 1.4),
      s,
      flag
    );
    return true;
  };

  function buildPetal(flowerFrame, angle, opts) {
    const ca = Math.cos(angle);
    const sa = Math.sin(angle);
    const toWorld = (lp) => {
      const rx = lp[0] * ca - lp[1] * sa;
      const ry = lp[0] * sa + lp[1] * ca;
      return flowerFrame.pt(rx, ry, lp[2] + (opts.zOffset ?? 0));
    };

    const surf = createPetalSurface(opts, rng);

    // Pre-generate deterministic dark Stargazer papillae spots
    const spotCount = opts.spotCount ?? 40;
    const spots = [];
    for (let i = 0; i < spotCount; i++) {
      const su = rand(0.14, 0.72);
      const svSpread = 0.65 * (1 - 0.35 * su);
      const sv = rand(-svSpread, svSpread);
      spots.push({
        u: su,
        v: sv,
        ru: rand(0.014, 0.029),
        rv: rand(0.036, 0.068),
      });
    }

    const sampleColorAndNormal = (u, v) => {
      const p0 = surf.evalLocal(u, v);
      const pu = surf.evalLocal(Math.min(1, u + 0.015), v);
      const pv = surf.evalLocal(u, clamp(v + 0.025, -1, 1));
      const du = [pu[0] - p0[0], pu[1] - p0[1], pu[2] - p0[2]];
      const dv = [pv[0] - p0[0], pv[1] - p0[1], pv[2] - p0[2]];
      const ln = norm(cross(du, dv));
      const rx = ln[0] * ca - ln[1] * sa;
      const ry = ln[0] * sa + ln[1] * ca;
      const wn = norm(flowerFrame.dir(rx, ry, ln[2]));
      const ndl = Math.abs(dot(wn, LIGHT));
      // Luminous velvety shading that keeps crimson richly saturated
      const shade = 0.74 + 0.42 * ndl;

      const av = Math.abs(v);
      let col;

      if (opts.variant === 'cream') {
        const throat = [0.76, 0.84, 0.26];
        const body = [0.94, 0.76, 0.64];
        const blush = [0.98, 0.48, 0.70];
        const rim = [1.0, 0.88, 0.98];
        const tThroat = smooth(0.06, 0.30, u);
        col = mix3(throat, body, tThroat);
        col = mix3(col, blush, smooth(0.58, 0.96, u) * 0.72);
        col = mix3(col, rim, smooth(0.80, 1.0, av) * 0.75);
      } else {
        // Rich Stargazer scarlet-crimson with chartreuse throat and glowing hot-pink margin
        const throat = [0.72, 0.88, 0.22];
        const deepRuby = [0.58, 0.04, 0.14];
        const crimson = [0.98, 0.09, 0.22];
        const scarletLift = [1.0, 0.18, 0.34];
        const hotPink = [1.0, 0.30, 0.64];
        const rimGlow = [1.0, 0.64, 0.88];

        const tThroat = smooth(0.06, 0.25, u) * smooth(0.04, 0.42, av + u * 0.7);
        col = mix3(throat, crimson, clamp(tThroat, 0, 1));
        col = mix3(col, scarletLift, smooth(0.25, 0.75, u) * 0.42);
        const veinCenter = 1 - smooth(0.0, 0.22, av);
        col = mix3(col, deepRuby, veinCenter * smooth(0.18, 0.55, u) * 0.35);
        col = mix3(col, hotPink, smooth(0.62, 0.93, av) * 0.86);
        col = mix3(col, rimGlow, smooth(0.89, 1.0, av) * 0.74);
      }

      col = [col[0] * shade, col[1] * shade, col[2] * shade];

      let isSpot = false;
      let spotStrength = 0;
      for (let i = 0; i < spots.length; i++) {
        const sp = spots[i];
        const duS = (u - sp.u) / sp.ru;
        const dvS = (v - sp.v) / sp.rv;
        const d2 = duS * duS + dvS * dvS;
        if (d2 < 1.0) {
          isSpot = true;
          spotStrength = Math.max(spotStrength, 1.0 - d2);
        }
      }

      if (isSpot) {
        const spotCol = opts.variant === 'cream' ? [0.20, 0.03, 0.07] : [0.04, 0.005, 0.018];
        col = mix3(col, spotCol, 0.82 + 0.18 * spotStrength);
      }

      return { p0, wn, col, isSpot, av };
    };

    // Dense velvety surface sampling
    const uSteps = Math.round((opts.uSteps ?? 92) * Math.sqrt(density));
    const vSteps = Math.round((opts.vSteps ?? 42) * Math.sqrt(density));

    for (let iu = 0; iu <= uSteps; iu++) {
      for (let iv = 0; iv <= vSteps; iv++) {
        const u = clamp((iu + rand(-0.42, 0.42)) / uSteps, 0.01, 0.995);
        let vRaw = (iv + rand(-0.42, 0.42)) / vSteps;
        vRaw = vRaw * 2 - 1;
        const v = Math.sign(vRaw) * Math.pow(Math.abs(vRaw), 0.86);

        const { p0, col, isSpot, av } = sampleColorAndNormal(u, v);
        const wp = toWorld(p0);
        const ptSize = isSpot ? rand(3.3, 4.8) : av > 0.88 ? rand(2.8, 3.9) : rand(3.0, 4.3);
        addPt(wp, col, ptSize, 0);
      }
    }

    // Crisp rim highlight dots along the ruffled edge
    const accentCount = Math.round(130 * density);
    for (let i = 0; i < accentCount; i++) {
      const side = i % 2 === 0 ? 1 : -1;
      const u = rand(0.08, 0.98);
      const v = side * rand(0.92, 0.998);
      const { p0 } = sampleColorAndNormal(u, v);
      const wp = toWorld(p0);
      const edgeCol =
        opts.variant === 'cream'
          ? [1.0, 0.90, 0.98]
          : [1.0, rand(0.50, 0.78), rand(0.86, 1.0)];
      addPt(wp, edgeCol, rand(2.2, 3.2), 0);
    }

    // Dense silky radiating lavender-white edge whiskers ("fur" halo signature)
    const whiskerCount = Math.round((opts.whiskerCount ?? 380) * density);
    for (let i = 0; i < whiskerCount; i++) {
      const side = i % 2 === 0 ? 1 : -1;
      const u = clamp((i / whiskerCount) * 0.94 + rand(0.02, 0.05), 0.04, 0.995);
      const v = side * rand(0.93, 1.0);
      const pEdge = surf.evalLocal(u, v);
      const pInner = surf.evalLocal(u, v - side * 0.09);
      const wpEdge = toWorld(pEdge);
      const wpInner = toWorld(pInner);

      const outDir = norm([
        wpEdge[0] - wpInner[0] + rand(-0.04, 0.04),
        wpEdge[1] - wpInner[1] + rand(-0.04, 0.04),
        wpEdge[2] - wpInner[2] + rand(-0.03, 0.04),
      ]);

      // Silky uniform-tufted fringe length (slightly tighter than before so it glows like velvet fur)
      const tuftEnv = smooth(0.04, 0.20, u) * (0.72 + 0.28 * Math.sin(u * 34.0 + i * 0.25));
      const wLen = opts.scale * rand(0.038, 0.098) * tuftEnv;
      const wpTip = [
        wpEdge[0] + outDir[0] * wLen,
        wpEdge[1] + outDir[1] * wLen,
        wpEdge[2] + outDir[2] * wLen,
      ];

      const rootCol = opts.variant === 'cream' ? [0.98, 0.80, 0.94] : [1.0, 0.42, 0.82];
      const tipCol = [0.95, 0.88, 1.0];
      addSeg(wpEdge, rootCol, wpTip, tipCol, 1);
    }

    // Subtle longitudinal midrib and lateral veins
    const veinSamples = Math.round(34 * density);
    for (const vLine of [0, -0.36, 0.36]) {
      let prev = toWorld(surf.evalLocal(0.06, vLine));
      for (let k = 1; k <= veinSamples; k++) {
        const u = mix(0.06, 0.94, k / veinSamples);
        const cur = toWorld(surf.evalLocal(u, vLine));
        const vc = opts.variant === 'cream' ? [0.78, 0.58, 0.54] : [0.98, 0.28, 0.48];
        addSeg(prev, vc, cur, vc, 3);
        prev = cur;
      }
    }
  }

  function buildStamens(flowerFrame, scale, variant) {
    const count = 6;
    for (let i = 0; i < count; i++) {
      const ang = (i / count) * Math.PI * 2 + rand(-0.09, 0.09);
      const ca = Math.cos(ang);
      const sa = Math.sin(ang);
      const spread = scale * rand(0.19, 0.27);
      const reach = scale * rand(0.50, 0.64);

      const filSteps = Math.round(44 * density);
      let prevPt = null;
      let tipPt = null;
      let tipTan = null;

      for (let s = 0; s <= filSteps; s++) {
        const t = s / filSteps;
        const r = spread * Math.pow(t, 1.35) + 0.03 * scale * Math.sin(t * 2.1);
        const z = reach * t;
        const lx = r * ca;
        const ly = r * sa - 0.03 * scale * t * t;
        const wp = flowerFrame.pt(lx, ly, z);
        const col = mix3([0.66, 0.86, 0.28], [0.96, 0.60, 0.74], smooth(0.35, 1.0, t));
        addPt(wp, col, rand(1.8, 2.6), 0);

        if (prevPt) {
          addSeg(prevPt, col, wp, col, 3);
        }
        if (s === filSteps - 1) tipTan = wp;
        prevPt = wp;
        tipPt = wp;
      }

      // Compact, well-defined burnt-orange / amber pollen anther
      const tan = tipTan
        ? norm([tipPt[0] - tipTan[0], tipPt[1] - tipTan[1], tipPt[2] - tipTan[2]])
        : flowerFrame.Z;
      const side = norm(cross(tan, flowerFrame.X));
      const antherLen = scale * 0.068;
      const antherPts = Math.round(48 * density);
      for (let a = 0; a < antherPts; a++) {
        const u = rand(-1, 1);
        const jitter = rand(-0.008, 0.008) * scale;
        const ap = [
          tipPt[0] + side[0] * u * antherLen + tan[0] * jitter + rand(-0.005, 0.005) * scale,
          tipPt[1] + side[1] * u * antherLen + tan[1] * jitter + rand(-0.005, 0.005) * scale,
          tipPt[2] + side[2] * u * antherLen + tan[2] * jitter + rand(-0.005, 0.005) * scale,
        ];
        const aCol = mix3([0.98, 0.34, 0.05], [1.0, 0.66, 0.14], Math.abs(u) * 0.65 + rng() * 0.35);
        addPt(ap, aCol, rand(2.4, 3.6), 0);
      }
    }

    // Central pistil + 3-lobed stigma
    const pSteps = Math.round(44 * density);
    const pReach = scale * 0.66;
    let stigmaCenter = flowerFrame.pt(0, 0, pReach);
    for (let s = 0; s <= pSteps; s++) {
      const t = s / pSteps;
      const wp = flowerFrame.pt(0.018 * scale * Math.sin(t * 2.4), -0.015 * scale * t, pReach * t);
      const pCol = mix3([0.54, 0.80, 0.24], [0.90, 0.78, 0.84], smooth(0.65, 1.0, t));
      addPt(wp, pCol, rand(2.0, 2.8), 0);
      stigmaCenter = wp;
    }

    for (let l = 0; l < 3; l++) {
      const a = (l / 3) * Math.PI * 2;
      for (let k = 0; k < Math.round(18 * density); k++) {
        const r = rand(0, 0.030 * scale);
        const lp = [
          stigmaCenter[0] + flowerFrame.X[0] * Math.cos(a) * r + flowerFrame.Y[0] * Math.sin(a) * r,
          stigmaCenter[1] + flowerFrame.X[1] * Math.cos(a) * r + flowerFrame.Y[1] * Math.sin(a) * r,
          stigmaCenter[2] + flowerFrame.X[2] * Math.cos(a) * r + flowerFrame.Y[2] * Math.sin(a) * r,
        ];
        addPt(lp, variant === 'cream' ? [0.92, 0.82, 0.64] : [0.88, 0.28, 0.48], rand(2.4, 3.3), 0);
      }
    }
  }

  function buildFlower(cfg) {
    const f = frame(cfg.center, cfg.dir);
    const s = cfg.scale;
    const rotOffset = cfg.rotOffset ?? 0;

    for (let k = 0; k < 3; k++) {
      const innerAng = rotOffset + (k * Math.PI * 2) / 3;
      buildPetal(f, innerAng, {
        len: 0.78 * s,
        wid: 0.25 * s,
        cup: 0.24,
        recurve: cfg.variant === 'cream' ? 0.36 : 0.52,
        tilt: cfg.variant === 'cream' ? 0.64 : 0.78,
        ruffle: 0.026 * s,
        uSteps: 92,
        vSteps: 42,
        whiskerCount: 420,
        spotCount: cfg.variant === 'cream' ? 24 : 40,
        scale: s,
        variant: cfg.variant,
        zOffset: 0.015 * s,
      });

      const outerAng = innerAng + Math.PI / 3;
      buildPetal(f, outerAng, {
        len: 0.75 * s,
        wid: 0.21 * s,
        cup: 0.20,
        recurve: cfg.variant === 'cream' ? 0.40 : 0.56,
        tilt: cfg.variant === 'cream' ? 0.58 : 0.72,
        ruffle: 0.022 * s,
        uSteps: 82,
        vSteps: 38,
        whiskerCount: 370,
        spotCount: cfg.variant === 'cream' ? 20 : 34,
        scale: s,
        variant: cfg.variant,
        zOffset: -0.024 * s,
      });
    }

    buildStamens(f, s, cfg.variant);
  }

  function buildBud(center, dir, scale) {
    const bf = frame(center, dir);
    const len = 0.66 * scale;
    const maxR = 0.135 * scale;
    const uSteps = Math.round(80 * density);
    const thetaSteps = Math.round(46 * density);

    for (let iu = 0; iu <= uSteps; iu++) {
      for (let it = 0; it < thetaSteps; it++) {
        const u = clamp((iu + rand(-0.4, 0.4)) / uSteps, 0.01, 0.995);
        const th = ((it + rand(-0.4, 0.4)) / thetaSteps) * Math.PI * 2;
        const rib = 1 + 0.14 * Math.cos(3 * th);
        const env = Math.sin(Math.pow(u, 0.76) * Math.PI) * Math.pow(1 - 0.15 * u, 0.6);
        const r = maxR * env * rib;
        const lx = r * Math.cos(th);
        const ly = r * Math.sin(th);
        const lz = len * u;
        const wp = bf.pt(lx, ly, lz);

        const wn = norm(bf.dir(Math.cos(th), Math.sin(th), 0.22));
        const shade = 0.62 + 0.48 * Math.abs(dot(wn, LIGHT));

        const baseGreen = [0.42, 0.62, 0.16];
        const midGold = [0.80, 0.82, 0.26];
        const tipBlush = [0.88, 0.46, 0.44];
        let col = mix3(baseGreen, midGold, smooth(0.18, 0.78, u));
        col = mix3(col, tipBlush, smooth(0.76, 1.0, u) * 0.44);
        col = mix3(col, [0.90, 0.92, 0.54], smooth(0.6, 1.0, Math.cos(3 * th)) * 0.24);
        col = [col[0] * shade, col[1] * shade, col[2] * shade];

        addPt(wp, col, rand(2.1, 3.1), 0);
      }
    }

    const budWhiskers = Math.round(360 * density);
    for (let i = 0; i < budWhiskers; i++) {
      const u = rand(0.08, 0.97);
      const th = rand(0, Math.PI * 2);
      const rib = 1 + 0.14 * Math.cos(3 * th);
      const env = Math.sin(Math.pow(u, 0.76) * Math.PI) * Math.pow(1 - 0.15 * u, 0.6);
      const r = maxR * env * rib;
      const pEdge = bf.pt(r * Math.cos(th), r * Math.sin(th), len * u);
      const out = norm(bf.dir(Math.cos(th), Math.sin(th), 0.35));
      const wLen = scale * rand(0.036, 0.088) * (0.5 + 0.5 * env);
      const pTip = [pEdge[0] + out[0] * wLen, pEdge[1] + out[1] * wLen, pEdge[2] + out[2] * wLen];
      addSeg(pEdge, [0.80, 0.86, 0.52], pTip, [0.95, 0.88, 1.0], 1);
    }
  }

  function buildStem(pStart, pCtrl, pEnd, radiusStart, radiusEnd) {
    const steps = Math.round(95 * density);
    const ring = Math.round(9 * Math.sqrt(density));
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const omt = 1 - t;
      const cx = omt * omt * pStart[0] + 2 * omt * t * pCtrl[0] + t * t * pEnd[0];
      const cy = omt * omt * pStart[1] + 2 * omt * t * pCtrl[1] + t * t * pEnd[1];
      const cz = omt * omt * pStart[2] + 2 * omt * t * pCtrl[2] + t * t * pEnd[2];
      const rad = mix(radiusStart, radiusEnd, t);

      for (let j = 0; j < ring; j++) {
        const a = (j / ring) * Math.PI * 2 + rand(-0.2, 0.2);
        const wp = [cx + Math.cos(a) * rad, cy + rand(-0.008, 0.008), cz + Math.sin(a) * rad];
        const shade = 0.62 + 0.42 * clamp(Math.cos(a) * -0.4 + 0.6, 0, 1);
        const col = [0.24 * shade, 0.56 * shade, 0.16 * shade];
        addPt(wp, col, rand(2.0, 2.9), 0);
      }
    }
  }

  function buildLeaf(base, dir, length, width, droopAmt) {
    const lf = frame(base, dir);
    const uSteps = Math.round(58 * density);
    const vSteps = Math.round(16 * Math.sqrt(density));
    const evalLeaf = (u, v) => {
      const r = length * u;
      const hw = width * Math.sin(Math.pow(u, 0.62) * Math.PI) * (1 - 0.15 * u);
      const y = v * hw;
      const z = -droopAmt * u * u + 0.04 * hw * v * v;
      return lf.pt(r, y, z);
    };

    for (let iu = 0; iu <= uSteps; iu++) {
      for (let iv = 0; iv <= vSteps; iv++) {
        const u = clamp((iu + rand(-0.4, 0.4)) / uSteps, 0.01, 0.99);
        const v = ((iv + rand(-0.4, 0.4)) / vSteps) * 2 - 1;
        const wp = evalLeaf(u, v);
        const shade = 0.54 + 0.48 * (1 - Math.abs(v) * 0.4);
        const baseCol = mix3([0.16, 0.42, 0.12], [0.48, 0.68, 0.20], smooth(0.3, 1.0, u) * 0.65);
        addPt(wp, [baseCol[0] * shade, baseCol[1] * shade, baseCol[2] * shade], rand(2.0, 2.8), 0);
      }
    }

    const rimWhiskers = Math.round(75 * density);
    for (let i = 0; i < rimWhiskers; i++) {
      const side = i % 2 === 0 ? 1 : -1;
      const u = rand(0.12, 0.95);
      const pEdge = evalLeaf(u, side);
      const pIn = evalLeaf(u, side * 0.72);
      const out = norm([pEdge[0] - pIn[0], pEdge[1] - pIn[1], pEdge[2] - pIn[2]]);
      const lenW = rand(0.012, 0.030);
      const pTip = [pEdge[0] + out[0] * lenW, pEdge[1] + out[1] * lenW, pEdge[2] + out[2] * lenW];
      addSeg(pEdge, [0.22, 0.48, 0.14], pTip, [0.46, 0.68, 0.34], 1);
    }
  }

  // 1. Exact 4 flowers + 1 elevated top-right bud layout matching the video composition
  const flowers = [
    {
      // Top-left open crimson lily
      center: [-0.36, 0.52, -0.05],
      dir: norm([-0.24, 0.22, 0.94]),
      scale: 0.94,
      rotOffset: 0.35,
      variant: 'crimson',
    },
    {
      // Center-right hero crimson lily
      center: [0.36, 0.10, 0.22],
      dir: norm([0.28, 0.05, 0.95]),
      scale: 1.04,
      rotOffset: 0.88,
      variant: 'crimson',
    },
    {
      // Bottom-left open crimson lily
      center: [-0.46, -0.44, 0.08],
      dir: norm([-0.38, -0.18, 0.91]),
      scale: 0.88,
      rotOffset: 0.18,
      variant: 'crimson',
    },
    {
      // Bottom-right drooping pale cream-blush lily
      center: [0.38, -0.72, 0.04],
      dir: norm([0.14, -0.92, 0.36]),
      scale: 0.72,
      rotOffset: 0.52,
      variant: 'cream',
    },
  ];

  for (const fl of flowers) {
    buildFlower(fl);
  }

  // Top-right tall closed bud peeking cleanly above the hero lily
  buildBud([0.22, 0.82, -0.12], norm([0.22, 0.96, 0.16]), 0.72);

  // 2. Stems converging downward
  const stemRoot = [-0.04, -1.28, -0.14];
  buildStem([-0.36, 0.48, -0.08], [-0.18, -0.35, -0.15], stemRoot, 0.018, 0.026);
  buildStem([0.34, 0.08, 0.16], [0.15, -0.48, -0.05], stemRoot, 0.020, 0.026);
  buildStem([-0.42, -0.46, 0.04], [-0.22, -0.86, -0.08], stemRoot, 0.018, 0.024);
  buildStem([0.34, -0.68, 0.02], [0.16, -1.00, -0.08], stemRoot, 0.015, 0.022);
  buildStem([0.22, 0.82, -0.12], [0.08, -0.12, -0.18], stemRoot, 0.017, 0.025);

  // 3. Slender lanceolate lily leaves
  const leaves = [
    { base: [-0.04, -0.94, -0.08], dir: norm([-0.08, -0.96, 0.24]), len: 0.58, wid: 0.105, droop: 0.14 },
    { base: [0.06, -0.70, -0.10], dir: norm([0.62, -0.74, 0.25]), len: 0.56, wid: 0.10, droop: 0.16 },
    { base: [-0.08, -0.60, -0.12], dir: norm([-0.72, -0.65, 0.22]), len: 0.54, wid: 0.095, droop: 0.15 },
    { base: [0.12, 0.24, -0.18], dir: norm([0.32, 0.92, -0.12]), len: 0.62, wid: 0.09, droop: 0.12 },
    { base: [-0.14, 0.14, -0.18], dir: norm([-0.55, 0.82, -0.10]), len: 0.52, wid: 0.085, droop: 0.13 },
    { base: [0.02, -1.04, -0.12], dir: norm([-0.34, -0.92, 0.12]), len: 0.46, wid: 0.085, droop: 0.11 },
  ];

  for (const lf of leaves) {
    buildLeaf(lf.base, lf.dir, lf.len, lf.wid, lf.droop);
  }

  // 4. Delicate horizontal spectral background threads
  const threadCount = Math.round(135 * density);
  for (let i = 0; i < threadCount; i++) {
    const y = rand(-1.30, 1.35);
    const span = mix(0.45, 1.12, Math.cos(y * 1.1) * 0.5 + 0.5);
    const x1 = rand(-span, -0.15);
    const x2 = rand(0.15, span);
    const z = rand(-0.48, -0.18);
    const tiltY = rand(-0.022, 0.022);
    const c = [0.78, 0.66, 1.0];
    addSeg([x1, y, z], c, [x2, y + tiltY, z + rand(-0.04, 0.04)], c, 2);
  }

  // 5. Ambient drifting stardust motes around the bouquet (flag = 4)
  const moteCount = Math.round(240 * density);
  for (let i = 0; i < moteCount; i++) {
    const a = rand(0, Math.PI * 2);
    const r = rand(0.55, 1.75);
    const p = [Math.cos(a) * r * 0.85, rand(-1.45, 1.50), Math.sin(a) * r * 0.65];
    const c = rng() > 0.45 ? [0.96, 0.78, 0.98] : [1.0, 0.56, 0.82];
    addPt(p, c, rand(1.4, 3.0), 4);
  }

  return {
    points: new Float32Array(pts),
    segments: new Float32Array(segs),
    pointCount: pts.length / POINT_STRIDE,
    segmentVertexCount: segs.length / SEGMENT_STRIDE,
    bounds: {
      min: [minX, minY, minZ],
      max: [maxX, maxY, maxZ],
    },
    metadata: {
      quality,
      flowers: flowers.length,
      buds: 1,
      leaves: leaves.length,
      hasBackgroundThreads: threadCount > 0,
      hasMotes: moteCount > 0,
    },
  };
}
