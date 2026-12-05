import { buildBouquetGeometry, POINT_STRIDE, SEGMENT_STRIDE, clamp } from './geometry.js';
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
} from './shaders.js';

const MAX_TRAIL_POINTS = 160;
const TRAIL_STRIDE = 8; // x, y, z, r, g, b, life, size
const FOVY_RAD = (44 * Math.PI) / 180;

function createPerspectiveMatrix(fovyRad, aspect, near, far) {
  const f = 1.0 / Math.tan(fovyRad * 0.5);
  const nf = 1.0 / (near - far);
  return new Float32Array([
    f / aspect, 0, 0, 0,
    0, f, 0, 0,
    0, 0, (far + near) * nf, -1,
    0, 0, 2 * far * near * nf, 0,
  ]);
}

function multiplyMat4(a, b) {
  const out = new Float32Array(16);
  for (let col = 0; col < 4; col++) {
    const b0 = b[col * 4];
    const b1 = b[col * 4 + 1];
    const b2 = b[col * 4 + 2];
    const b3 = b[col * 4 + 3];
    out[col * 4] = a[0] * b0 + a[4] * b1 + a[8] * b2 + a[12] * b3;
    out[col * 4 + 1] = a[1] * b0 + a[5] * b1 + a[9] * b2 + a[13] * b3;
    out[col * 4 + 2] = a[2] * b0 + a[6] * b1 + a[10] * b2 + a[14] * b3;
    out[col * 4 + 3] = a[3] * b0 + a[7] * b1 + a[11] * b2 + a[15] * b3;
  }
  return out;
}

function buildViewMatrix(yaw, pitch, dist, targetY) {
  const cy = Math.cos(yaw);
  const sy = Math.sin(yaw);
  const cp = Math.cos(pitch);
  const sp = Math.sin(pitch);

  const m00 = cy;
  const m01 = sy * sp;
  const m02 = sy * cp;

  const m10 = 0;
  const m11 = cp;
  const m12 = -sp;

  const m20 = -sy;
  const m21 = cy * sp;
  const m22 = cy * cp;

  const tx = -m10 * targetY;
  const ty = -m11 * targetY;
  const tz = -m12 * targetY - dist;

  return new Float32Array([
    m00, m01, m02, 0,
    m10, m11, m12, 0,
    m20, m21, m22, 0,
    tx, ty, tz, 1,
  ]);
}

function compileShader(gl, type, source) {
  const shader = gl.createShader(type);
  if (!shader) {
    throw new Error('WebGL shader object could not be created');
  }
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const info = gl.getShaderInfoLog(shader) || 'Unknown shader compile error';
    gl.deleteShader(shader);
    throw new Error(`Shader compilation failed: ${info}`);
  }
  return shader;
}

function createProgram(gl, vsSource, fsSource) {
  const vs = compileShader(gl, gl.VERTEX_SHADER, vsSource);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, fsSource);
  const prog = gl.createProgram();
  if (!prog) {
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    throw new Error('WebGL program object could not be created');
  }
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  gl.deleteShader(vs);
  gl.deleteShader(fs);

  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    const info = gl.getProgramInfoLog(prog) || 'Unknown program link error';
    gl.deleteProgram(prog);
    throw new Error(`Program link failed: ${info}`);
  }
  return prog;
}

function createRenderTarget(gl, w, h, withDepth) {
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);

  const fbo = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);

  let depthRb = null;
  if (withDepth) {
    depthRb = gl.createRenderbuffer();
    gl.bindRenderbuffer(gl.RENDERBUFFER, depthRb);
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT16, w, h);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depthRb);
  }

  const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.bindTexture(gl.TEXTURE_2D, null);
  gl.bindRenderbuffer(gl.RENDERBUFFER, null);

  if (status !== gl.FRAMEBUFFER_COMPLETE) {
    if (fbo) gl.deleteFramebuffer(fbo);
    if (tex) gl.deleteTexture(tex);
    if (depthRb) gl.deleteRenderbuffer(depthRb);
    return null;
  }

  return { fbo, tex, depthRb, w, h };
}

function deleteRenderTarget(gl, rt) {
  if (!rt) return;
  if (rt.fbo) gl.deleteFramebuffer(rt.fbo);
  if (rt.tex) gl.deleteTexture(rt.tex);
  if (rt.depthRb) gl.deleteRenderbuffer(rt.depthRb);
}

/**
 * Creates and mounts the multi-pass 3D Stargazer Lily WebGL renderer with Bloom & Touch Trails.
 * @param {HTMLCanvasElement} canvas
 * @param {{
 *   quality?: 'desktop' | 'mobile',
 *   reducedMotion?: boolean,
 *   waitForStart?: boolean,
 *   onInteract?: () => void,
 *   onBloomComplete?: () => void,
 * }} [options]
 */
export function createLilyRenderer(canvas, options = {}) {
  const reducedMotion = Boolean(options.reducedMotion);
  const quality = options.quality === 'desktop' ? 'desktop' : 'mobile';
  const waitForStart = Boolean(options.waitForStart) && !reducedMotion;
  const onInteract = typeof options.onInteract === 'function' ? options.onInteract : null;
  const onBloomComplete =
    typeof options.onBloomComplete === 'function' ? options.onBloomComplete : null;

  const gl =
    canvas.getContext('webgl', {
      antialias: true,
      alpha: false,
      preserveDrawingBuffer: true,
      powerPreference: 'high-performance',
    }) ||
    canvas.getContext('experimental-webgl', {
      antialias: true,
      alpha: false,
      preserveDrawingBuffer: true,
    });

  if (!gl) {
    throw new Error('WebGL context is unavailable on this browser/device');
  }

  const geometry = buildBouquetGeometry({ quality });

  let ptProg = null;
  let lnProg = null;
  let trProg = null;
  let brightProg = null;
  let blurProg = null;
  let compProg = null;

  let ptBuf = null;
  let lnBuf = null;
  let trBuf = null;
  let quadBuf = null;

  let ptLocs = null;
  let lnLocs = null;
  let trLocs = null;
  let brightLocs = null;
  let blurLocs = null;
  let compLocs = null;

  let sceneRt = null;
  let bloomRtA = null;
  let bloomRtB = null;
  let bloomEnabled = false;

  // Fixed-size ring buffer for 3D touch stardust sparks
  const trailData = new Float32Array(MAX_TRAIL_POINTS * TRAIL_STRIDE);
  const trailVel = new Float32Array(MAX_TRAIL_POINTS * 3);
  let trailHead = 0;

  const initResources = () => {
    ptProg = createProgram(gl, POINT_VS, POINT_FS);
    lnProg = createProgram(gl, LINE_VS, LINE_FS);
    trProg = createProgram(gl, TRAIL_VS, TRAIL_FS);
    brightProg = createProgram(gl, QUAD_VS, BRIGHT_FS);
    blurProg = createProgram(gl, QUAD_VS, BLUR_FS);
    compProg = createProgram(gl, QUAD_VS, COMPOSITE_FS);

    ptLocs = {
      aPos: gl.getAttribLocation(ptProg, 'aPos'),
      aCol: gl.getAttribLocation(ptProg, 'aCol'),
      aSize: gl.getAttribLocation(ptProg, 'aSize'),
      aSeed: gl.getAttribLocation(ptProg, 'aSeed'),
      aFlag: gl.getAttribLocation(ptProg, 'aFlag'),
      uMVP: gl.getUniformLocation(ptProg, 'uMVP'),
      uTime: gl.getUniformLocation(ptProg, 'uTime'),
      uProgress: gl.getUniformLocation(ptProg, 'uProgress'),
      uPulse: gl.getUniformLocation(ptProg, 'uPulse'),
      uPointScale: gl.getUniformLocation(ptProg, 'uPointScale'),
    };

    lnLocs = {
      aPos: gl.getAttribLocation(lnProg, 'aPos'),
      aCol: gl.getAttribLocation(lnProg, 'aCol'),
      aSeed: gl.getAttribLocation(lnProg, 'aSeed'),
      aFlag: gl.getAttribLocation(lnProg, 'aFlag'),
      uMVP: gl.getUniformLocation(lnProg, 'uMVP'),
      uTime: gl.getUniformLocation(lnProg, 'uTime'),
      uProgress: gl.getUniformLocation(lnProg, 'uProgress'),
      uPulse: gl.getUniformLocation(lnProg, 'uPulse'),
    };

    trLocs = {
      aPos: gl.getAttribLocation(trProg, 'aPos'),
      aCol: gl.getAttribLocation(trProg, 'aCol'),
      aLife: gl.getAttribLocation(trProg, 'aLife'),
      aSize: gl.getAttribLocation(trProg, 'aSize'),
      uMVP: gl.getUniformLocation(trProg, 'uMVP'),
      uPointScale: gl.getUniformLocation(trProg, 'uPointScale'),
    };

    brightLocs = {
      aPos: gl.getAttribLocation(brightProg, 'aPos'),
      uTex: gl.getUniformLocation(brightProg, 'uTex'),
      uThreshold: gl.getUniformLocation(brightProg, 'uThreshold'),
    };

    blurLocs = {
      aPos: gl.getAttribLocation(blurProg, 'aPos'),
      uTex: gl.getUniformLocation(blurProg, 'uTex'),
      uDir: gl.getUniformLocation(blurProg, 'uDir'),
    };

    compLocs = {
      aPos: gl.getAttribLocation(compProg, 'aPos'),
      uScene: gl.getUniformLocation(compProg, 'uScene'),
      uBloom: gl.getUniformLocation(compProg, 'uBloom'),
      uStrength: gl.getUniformLocation(compProg, 'uStrength'),
    };

    ptBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, ptBuf);
    gl.bufferData(gl.ARRAY_BUFFER, geometry.points, gl.STATIC_DRAW);

    lnBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, lnBuf);
    gl.bufferData(gl.ARRAY_BUFFER, geometry.segments, gl.STATIC_DRAW);

    trBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, trBuf);
    gl.bufferData(gl.ARRAY_BUFFER, trailData, gl.DYNAMIC_DRAW);

    quadBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  };

  initResources();

  let width = 1;
  let height = 1;
  let dpr = 1;
  let destroyed = false;
  let contextLost = false;
  let rafId = 0;

  // Interactive camera & animation state
  let yaw = 0.04;
  let pitch = 0.06;
  let velYaw = 0;
  let velPitch = 0;
  let gyroYaw = 0;
  let gyroPitch = 0;
  let targetGyroYaw = 0;
  let targetGyroPitch = 0;
  let zoom = 1.0;
  let targetZoom = 1.0;

  let bloomStarted = !waitForStart;
  let bloomStartTime = performance.now();
  let bloomNotified = reducedMotion;
  let progress = reducedMotion ? 1.0 : waitForStart ? 0.06 : 0.0;
  let pulse = 0.0;
  let lastTapTime = 0;
  let interacted = false;

  const activePointers = new Map();
  let prevPinchDist = null;
  let isDragging = false;

  const rebuildBloomTargets = () => {
    deleteRenderTarget(gl, sceneRt);
    deleteRenderTarget(gl, bloomRtA);
    deleteRenderTarget(gl, bloomRtB);
    sceneRt = null;
    bloomRtA = null;
    bloomRtB = null;
    bloomEnabled = false;

    const halfW = Math.max(2, Math.floor(width * 0.5));
    const halfH = Math.max(2, Math.floor(height * 0.5));

    const sRt = createRenderTarget(gl, width, height, true);
    const bA = sRt ? createRenderTarget(gl, halfW, halfH, false) : null;
    const bB = bA ? createRenderTarget(gl, halfW, halfH, false) : null;

    if (sRt && bA && bB) {
      sceneRt = sRt;
      bloomRtA = bA;
      bloomRtB = bB;
      bloomEnabled = true;
    } else {
      deleteRenderTarget(gl, sRt);
      deleteRenderTarget(gl, bA);
      deleteRenderTarget(gl, bB);
      console.warn('Bloom FBOs unavailable on this GPU; falling back to direct rendering.');
    }
  };

  const notifyInteract = () => {
    if (!interacted) {
      interacted = true;
      if (onInteract) onInteract();
    }
  };

  const getCameraParams = () => {
    const aspect = width / Math.max(1, height);
    const isPortrait = aspect < 0.85;
    const baseDist = isPortrait ? (4.30 / Math.max(0.45, Math.min(aspect, 0.78))) * 0.62 : 3.65;
    const camDist = clamp(baseDist, 3.45, 5.9) * zoom;
    const targetY = isPortrait ? -0.34 : -0.22;
    return { aspect, isPortrait, camDist, targetY };
  };

  const spawnTrailSpark = (clientX, clientY) => {
    if (!bloomStarted || reducedMotion) return;
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;

    const ndcX = ((clientX - rect.left) / rect.width) * 2 - 1;
    const ndcY = 1 - ((clientY - rect.top) / rect.height) * 2;

    const { aspect, camDist, targetY } = getCameraParams();
    const halfH = camDist * Math.tan(FOVY_RAD * 0.5);
    const halfW = halfH * aspect;
    const vx = ndcX * halfW;
    const vy = ndcY * halfH;

    const effYaw = yaw + gyroYaw;
    const effPitch = clamp(pitch + gyroPitch, -0.95, 0.95);
    const view = buildViewMatrix(effYaw, effPitch, camDist, targetY);

    // Transpose of orthonormal 3x3 view rotation maps view-plane offset back to world space
    const wx = view[0] * vx + view[1] * vy;
    const wy = view[4] * vx + view[5] * vy + targetY;
    const wz = view[8] * vx + view[9] * vy;

    for (let k = 0; k < 2; k++) {
      const idx = trailHead;
      trailHead = (trailHead + 1) % MAX_TRAIL_POINTS;
      const off = idx * TRAIL_STRIDE;
      const vOff = idx * 3;

      const jx = (Math.random() - 0.5) * 0.06;
      const jy = (Math.random() - 0.5) * 0.06;
      const jz = (Math.random() - 0.5) * 0.06;

      trailData[off] = wx + jx;
      trailData[off + 1] = wy + jy;
      trailData[off + 2] = wz + jz;

      // Alternate luminous pink-rose and soft lavender-white sparks
      if (idx % 2 === 0) {
        trailData[off + 3] = 1.0;
        trailData[off + 4] = 0.44;
        trailData[off + 5] = 0.82;
      } else {
        trailData[off + 3] = 0.96;
        trailData[off + 4] = 0.86;
        trailData[off + 5] = 1.0;
      }
      trailData[off + 6] = 1.0;
      trailData[off + 7] = 3.2 + Math.random() * 2.8;

      trailVel[vOff] = (Math.random() - 0.5) * 0.14;
      trailVel[vOff + 1] = 0.08 + Math.random() * 0.18;
      trailVel[vOff + 2] = (Math.random() - 0.5) * 0.14;
    }
  };

  const resize = () => {
    const rect = canvas.getBoundingClientRect();
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    width = Math.max(1, Math.round((rect.width || window.innerWidth) * dpr));
    height = Math.max(1, Math.round((rect.height || window.innerHeight) * dpr));
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    rebuildBloomTargets();
    gl.viewport(0, 0, width, height);
  };

  resize();

  const triggerPulse = () => {
    pulse = 0.002;
    if (reducedMotion) {
      drawFrame(0, 1.0);
    }
  };

  const onPointerDown = (e) => {
    if (!Number.isFinite(e.clientX) || !Number.isFinite(e.clientY)) return;
    if (!bloomStarted) return;
    notifyInteract();
    if (canvas.setPointerCapture) {
      try {
        canvas.setPointerCapture(e.pointerId);
      } catch (err) {
        console.warn('Pointer capture skipped:', err);
      }
    }
    activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (activePointers.size === 1) {
      isDragging = true;
      prevPinchDist = null;
      spawnTrailSpark(e.clientX, e.clientY);
      const now = performance.now();
      if (now - lastTapTime < 320) {
        triggerPulse();
        velYaw = (0.04 - yaw) * 0.08;
        velPitch = (0.06 - pitch) * 0.08;
        targetZoom = 1.0;
      }
      lastTapTime = now;
    } else if (activePointers.size === 2) {
      isDragging = false;
      const pts = Array.from(activePointers.values());
      prevPinchDist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
    }
  };

  const onPointerMove = (e) => {
    if (!activePointers.has(e.pointerId)) return;
    if (!Number.isFinite(e.clientX) || !Number.isFinite(e.clientY)) return;

    const prev = activePointers.get(e.pointerId);
    const dx = clamp(e.clientX - prev.x, -80, 80);
    const dy = clamp(e.clientY - prev.y, -80, 80);
    activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (activePointers.size === 1 && isDragging) {
      const sens = 0.0058;
      yaw += dx * sens;
      pitch = clamp(pitch + dy * sens, -0.95, 0.95);
      velYaw = dx * sens * 0.65;
      velPitch = dy * sens * 0.65;
      if (Math.hypot(dx, dy) > 1.5) {
        spawnTrailSpark(e.clientX, e.clientY);
      }
    } else if (activePointers.size === 2) {
      const pts = Array.from(activePointers.values());
      const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      if (prevPinchDist && dist > 10) {
        const scale = prevPinchDist / dist;
        targetZoom = clamp(targetZoom * scale, 0.55, 2.05);
      }
      prevPinchDist = dist;
    }
  };

  const onPointerUp = (e) => {
    activePointers.delete(e.pointerId);
    if (activePointers.size < 2) prevPinchDist = null;
    if (activePointers.size === 0) isDragging = false;
  };

  const onWheel = (e) => {
    if (!Number.isFinite(e.deltaY) || !bloomStarted) return;
    e.preventDefault();
    notifyInteract();
    targetZoom = clamp(targetZoom + clamp(e.deltaY, -120, 120) * 0.0011, 0.55, 2.05);
  };

  let baseBeta = null;
  let baseGamma = null;
  const onDeviceOrientation = (e) => {
    if (reducedMotion || !bloomStarted) return;
    if (!Number.isFinite(e.beta) || !Number.isFinite(e.gamma)) return;
    if (baseBeta === null) {
      baseBeta = e.beta;
      baseGamma = e.gamma;
    }
    const dGamma = clamp((e.gamma - baseGamma) * (Math.PI / 180) * 0.35, -0.11, 0.11);
    const dBeta = clamp((e.beta - baseBeta) * (Math.PI / 180) * 0.25, -0.09, 0.09);
    targetGyroYaw = dGamma;
    targetGyroPitch = dBeta;
  };

  const onContextLost = (e) => {
    e.preventDefault();
    contextLost = true;
    console.warn('WebGL context lost; pausing render loop.');
  };

  const onContextRestored = () => {
    contextLost = false;
    try {
      initResources();
      resize();
    } catch (err) {
      console.error('Failed to restore WebGL context:', err);
    }
  };

  canvas.addEventListener('pointerdown', onPointerDown);
  window.addEventListener('pointermove', onPointerMove);
  window.addEventListener('pointerup', onPointerUp);
  window.addEventListener('pointercancel', onPointerUp);
  canvas.addEventListener('wheel', onWheel, { passive: false });
  window.addEventListener('deviceorientation', onDeviceOrientation);
  canvas.addEventListener('webglcontextlost', onContextLost);
  canvas.addEventListener('webglcontextrestored', onContextRestored);
  window.addEventListener('resize', resize);

  const drawQuad = (posLoc) => {
    gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf);
    gl.enableVertexAttribArray(posLoc);
    gl.vertexAttribPointer(posLoc, 2, gl.FLOAT, false, 0, 0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  };

  const renderScenePass = (timeSec, pVal) => {
    const { aspect, isPortrait, camDist, targetY } = getCameraParams();
    const effYaw = yaw + gyroYaw;
    const effPitch = clamp(pitch + gyroPitch, -0.95, 0.95);

    const proj = createPerspectiveMatrix(FOVY_RAD, aspect, 0.1, 30.0);
    const view = buildViewMatrix(effYaw, effPitch, camDist, targetY);
    const mvp = multiplyMat4(proj, view);

    gl.viewport(0, 0, width, height);
    gl.clearColor(0.0, 0.0, 0.0, 1.0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);

    // Pass 1: GL_POINTS (normal alpha + depth write)
    gl.depthMask(true);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.useProgram(ptProg);
    gl.bindBuffer(gl.ARRAY_BUFFER, ptBuf);

    const ptBytes = POINT_STRIDE * 4;
    gl.enableVertexAttribArray(ptLocs.aPos);
    gl.vertexAttribPointer(ptLocs.aPos, 3, gl.FLOAT, false, ptBytes, 0);
    gl.enableVertexAttribArray(ptLocs.aCol);
    gl.vertexAttribPointer(ptLocs.aCol, 3, gl.FLOAT, false, ptBytes, 12);
    gl.enableVertexAttribArray(ptLocs.aSize);
    gl.vertexAttribPointer(ptLocs.aSize, 1, gl.FLOAT, false, ptBytes, 24);
    gl.enableVertexAttribArray(ptLocs.aSeed);
    gl.vertexAttribPointer(ptLocs.aSeed, 1, gl.FLOAT, false, ptBytes, 28);
    gl.enableVertexAttribArray(ptLocs.aFlag);
    gl.vertexAttribPointer(ptLocs.aFlag, 1, gl.FLOAT, false, ptBytes, 32);

    const pointScale = dpr * (isPortrait ? 1.05 : 1.15);
    gl.uniformMatrix4fv(ptLocs.uMVP, false, mvp);
    gl.uniform1f(ptLocs.uTime, timeSec);
    gl.uniform1f(ptLocs.uProgress, pVal);
    gl.uniform1f(ptLocs.uPulse, pulse);
    gl.uniform1f(ptLocs.uPointScale, pointScale);
    gl.drawArrays(gl.POINTS, 0, geometry.pointCount);

    // Pass 2: GL_LINES (additive luminous edge whiskers & spectral threads)
    gl.depthMask(false);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
    gl.useProgram(lnProg);
    gl.bindBuffer(gl.ARRAY_BUFFER, lnBuf);

    const lnBytes = SEGMENT_STRIDE * 4;
    gl.enableVertexAttribArray(lnLocs.aPos);
    gl.vertexAttribPointer(lnLocs.aPos, 3, gl.FLOAT, false, lnBytes, 0);
    gl.enableVertexAttribArray(lnLocs.aCol);
    gl.vertexAttribPointer(lnLocs.aCol, 3, gl.FLOAT, false, lnBytes, 12);
    gl.enableVertexAttribArray(lnLocs.aSeed);
    gl.vertexAttribPointer(lnLocs.aSeed, 1, gl.FLOAT, false, lnBytes, 24);
    gl.enableVertexAttribArray(lnLocs.aFlag);
    gl.vertexAttribPointer(lnLocs.aFlag, 1, gl.FLOAT, false, lnBytes, 28);

    gl.uniformMatrix4fv(lnLocs.uMVP, false, mvp);
    gl.uniform1f(lnLocs.uTime, timeSec);
    gl.uniform1f(lnLocs.uProgress, pVal);
    gl.uniform1f(lnLocs.uPulse, pulse);
    gl.drawArrays(gl.LINES, 0, geometry.segmentVertexCount);

    // Pass 3: Touch Stardust Trail sparks
    gl.useProgram(trProg);
    gl.bindBuffer(gl.ARRAY_BUFFER, trBuf);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, trailData);

    const trBytes = TRAIL_STRIDE * 4;
    gl.enableVertexAttribArray(trLocs.aPos);
    gl.vertexAttribPointer(trLocs.aPos, 3, gl.FLOAT, false, trBytes, 0);
    gl.enableVertexAttribArray(trLocs.aCol);
    gl.vertexAttribPointer(trLocs.aCol, 3, gl.FLOAT, false, trBytes, 12);
    gl.enableVertexAttribArray(trLocs.aLife);
    gl.vertexAttribPointer(trLocs.aLife, 1, gl.FLOAT, false, trBytes, 24);
    gl.enableVertexAttribArray(trLocs.aSize);
    gl.vertexAttribPointer(trLocs.aSize, 1, gl.FLOAT, false, trBytes, 28);

    gl.uniformMatrix4fv(trLocs.uMVP, false, mvp);
    gl.uniform1f(trLocs.uPointScale, pointScale);
    gl.drawArrays(gl.POINTS, 0, MAX_TRAIL_POINTS);

    gl.depthMask(true);
  };

  const drawFrame = (timeSec, forcedProgress) => {
    if (destroyed || contextLost) return;
    const pVal = forcedProgress !== undefined ? forcedProgress : progress;

    if (!bloomEnabled || !sceneRt || !bloomRtA || !bloomRtB) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      renderScenePass(timeSec, pVal);
      return;
    }

    // 1. Render full scene into sceneRt
    gl.bindFramebuffer(gl.FRAMEBUFFER, sceneRt.fbo);
    renderScenePass(timeSec, pVal);

    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);

    // 2. Bright extract -> bloomRtA (half-res)
    gl.bindFramebuffer(gl.FRAMEBUFFER, bloomRtA.fbo);
    gl.viewport(0, 0, bloomRtA.w, bloomRtA.h);
    gl.useProgram(brightProg);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, sceneRt.tex);
    gl.uniform1i(brightLocs.uTex, 0);
    gl.uniform1f(brightLocs.uThreshold, 0.50);
    drawQuad(brightLocs.aPos);

    // 3. Two separable Gaussian blur passes for creamy wide glow
    gl.useProgram(blurProg);
    const texelX = 1.0 / bloomRtA.w;
    const texelY = 1.0 / bloomRtA.h;

    for (let pass = 0; pass < 2; pass++) {
      const spread = pass === 0 ? 1.0 : 1.75;
      gl.bindFramebuffer(gl.FRAMEBUFFER, bloomRtB.fbo);
      gl.bindTexture(gl.TEXTURE_2D, bloomRtA.tex);
      gl.uniform1i(blurLocs.uTex, 0);
      gl.uniform2f(blurLocs.uDir, texelX * spread, 0.0);
      drawQuad(blurLocs.aPos);

      gl.bindFramebuffer(gl.FRAMEBUFFER, bloomRtA.fbo);
      gl.bindTexture(gl.TEXTURE_2D, bloomRtB.tex);
      gl.uniform2f(blurLocs.uDir, 0.0, texelY * spread);
      drawQuad(blurLocs.aPos);
    }

    // 4. Composite scene + bloom onto default framebuffer
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, width, height);
    gl.useProgram(compProg);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, sceneRt.tex);
    gl.uniform1i(compLocs.uScene, 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, bloomRtA.tex);
    gl.uniform1i(compLocs.uBloom, 1);
    gl.uniform1f(compLocs.uStrength, 0.56);
    drawQuad(compLocs.aPos);

    gl.activeTexture(gl.TEXTURE0);
  };

  let initTime = performance.now();
  let lastTime = initTime;

  const tick = (now) => {
    if (destroyed) return;
    const dt = Math.min(0.05, (now - lastTime) / 1000);
    lastTime = now;
    const elapsed = (now - initTime) / 1000;

    if (!reducedMotion && bloomStarted && progress < 1.0) {
      const bloomElapsed = (now - bloomStartTime) / 1000;
      progress = Math.min(1.0, 0.06 + (bloomElapsed / 3.1) * 0.94);
      if (progress >= 1.0 && !bloomNotified) {
        bloomNotified = true;
        pulse = 0.002;
        if (onBloomComplete) onBloomComplete();
      }
    }

    if (pulse > 0.0) {
      pulse += dt * 0.72;
      if (pulse >= 1.0) pulse = 0.0;
    }

    // Decay and drift touch stardust trail sparks
    for (let i = 0; i < MAX_TRAIL_POINTS; i++) {
      const off = i * TRAIL_STRIDE;
      if (trailData[off + 6] > 0.0) {
        const vOff = i * 3;
        trailData[off] += trailVel[vOff] * dt;
        trailData[off + 1] += trailVel[vOff + 1] * dt;
        trailData[off + 2] += trailVel[vOff + 2] * dt;
        trailData[off + 6] = Math.max(0.0, trailData[off + 6] - dt * 0.9);
      }
    }

    zoom += (targetZoom - zoom) * Math.min(1, dt * 10);
    gyroYaw += (targetGyroYaw - gyroYaw) * Math.min(1, dt * 4.5);
    gyroPitch += (targetGyroPitch - gyroPitch) * Math.min(1, dt * 4.5);

    if (!isDragging && activePointers.size === 0) {
      yaw += velYaw;
      pitch = clamp(pitch + velPitch, -0.95, 0.95);
      velYaw *= 0.93;
      velPitch *= 0.93;

      if (!reducedMotion) {
        if (!bloomStarted) {
          yaw += dt * 0.22;
        } else {
          yaw += dt * 0.14 * Math.cos(elapsed * 0.25);
          pitch += (0.05 + Math.sin(elapsed * 0.42) * 0.045 - pitch) * Math.min(1, dt * 0.8);
        }
      }
    }

    drawFrame(reducedMotion ? 0 : elapsed);
    rafId = window.requestAnimationFrame(tick);
  };

  if (reducedMotion) {
    drawFrame(0, 1.0);
  } else {
    rafId = window.requestAnimationFrame(tick);
  }

  return {
    geometryMetadata: geometry.metadata,
    getBloomEnabled() {
      return bloomEnabled;
    },
    startBloom() {
      if (bloomStarted) return;
      bloomStarted = true;
      bloomStartTime = performance.now();
      if (reducedMotion) {
        progress = 1.0;
        drawFrame(0, 1.0);
      }
    },
    renderStaticSnapshot(customProgress = 1.0) {
      bloomStarted = true;
      progress = clamp(customProgress, 0, 1);
      drawFrame(1.2, progress);
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      if (rafId) window.cancelAnimationFrame(rafId);

      canvas.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerUp);
      canvas.removeEventListener('wheel', onWheel);
      window.removeEventListener('deviceorientation', onDeviceOrientation);
      canvas.removeEventListener('webglcontextlost', onContextLost);
      canvas.removeEventListener('webglcontextrestored', onContextRestored);
      window.removeEventListener('resize', resize);

      deleteRenderTarget(gl, sceneRt);
      deleteRenderTarget(gl, bloomRtA);
      deleteRenderTarget(gl, bloomRtB);

      if (ptBuf) gl.deleteBuffer(ptBuf);
      if (lnBuf) gl.deleteBuffer(lnBuf);
      if (trBuf) gl.deleteBuffer(trBuf);
      if (quadBuf) gl.deleteBuffer(quadBuf);
      if (ptProg) gl.deleteProgram(ptProg);
      if (lnProg) gl.deleteProgram(lnProg);
      if (trProg) gl.deleteProgram(trProg);
      if (brightProg) gl.deleteProgram(brightProg);
      if (blurProg) gl.deleteProgram(blurProg);
      if (compProg) gl.deleteProgram(compProg);
    },
  };
}
