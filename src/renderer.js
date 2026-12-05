import { buildBouquetGeometry, POINT_STRIDE, SEGMENT_STRIDE, clamp } from './geometry.js';
import { POINT_VS, POINT_FS, LINE_VS, LINE_FS } from './shaders.js';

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

  // Camera rotates around (0, targetY, 0)
  // View = Translate(0, 0, -dist) * RotX(pitch) * RotY(yaw) * Translate(0, -targetY, 0)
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

/**
 * Creates and mounts the two-pass 3D Stargazer Lily WebGL renderer.
 * @param {HTMLCanvasElement} canvas
 * @param {{ quality?: 'desktop' | 'mobile', reducedMotion?: boolean, onInteract?: () => void }} [options]
 */
export function createLilyRenderer(canvas, options = {}) {
  const reducedMotion = Boolean(options.reducedMotion);
  const quality = options.quality === 'desktop' ? 'desktop' : 'mobile';
  const onInteract = typeof options.onInteract === 'function' ? options.onInteract : null;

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
  let ptBuf = null;
  let lnBuf = null;
  let ptLocs = null;
  let lnLocs = null;

  const initResources = () => {
    ptProg = createProgram(gl, POINT_VS, POINT_FS);
    lnProg = createProgram(gl, LINE_VS, LINE_FS);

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

    ptBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, ptBuf);
    gl.bufferData(gl.ARRAY_BUFFER, geometry.points, gl.STATIC_DRAW);

    lnBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, lnBuf);
    gl.bufferData(gl.ARRAY_BUFFER, geometry.segments, gl.STATIC_DRAW);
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
  let zoom = 1.0;
  let targetZoom = 1.0;
  let progress = reducedMotion ? 1.0 : 0.0;
  let pulse = 0.0;
  let lastTapTime = 0;
  let interacted = false;

  const activePointers = new Map();
  let prevPinchDist = null;
  let isDragging = false;

  const notifyInteract = () => {
    if (!interacted) {
      interacted = true;
      if (onInteract) onInteract();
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
      const now = performance.now();
      if (now - lastTapTime < 320) {
        triggerPulse();
        // Ease camera gently back toward hero framing on double-tap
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
    if (!Number.isFinite(e.deltaY)) return;
    e.preventDefault();
    notifyInteract();
    targetZoom = clamp(targetZoom + clamp(e.deltaY, -120, 120) * 0.0011, 0.55, 2.05);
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
  canvas.addEventListener('webglcontextlost', onContextLost);
  canvas.addEventListener('webglcontextrestored', onContextRestored);
  window.addEventListener('resize', resize);

  const drawFrame = (timeSec, forcedProgress) => {
    if (destroyed || contextLost) return;

    const pVal = forcedProgress !== undefined ? forcedProgress : progress;
    const aspect = width / Math.max(1, height);

    // Responsive distance & vertical center so the full bouquet sits cleanly with comfortable margins
    const isPortrait = aspect < 0.85;
    const baseDist = isPortrait ? 4.30 / Math.max(0.45, Math.min(aspect, 0.78)) * 0.62 : 3.65;
    const camDist = clamp(baseDist, 3.45, 5.9) * zoom;
    const targetY = isPortrait ? -0.34 : -0.22;

    const proj = createPerspectiveMatrix((44 * Math.PI) / 180, aspect, 0.1, 30.0);
    const view = buildViewMatrix(yaw, pitch, camDist, targetY);
    const mvp = multiplyMat4(proj, view);

    gl.clearColor(0.0, 0.0, 0.0, 1.0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);

    // Pass 1: GL_POINTS (normal alpha blending + depth write so dark spots & front petals hold richness)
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

    // Pass 2: GL_LINES (additive glow for edge whiskers & subtle background threads)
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
    gl.depthMask(true);
  };

  let startTime = performance.now();
  let lastTime = startTime;

  const tick = (now) => {
    if (destroyed) return;
    const dt = Math.min(0.05, (now - lastTime) / 1000);
    lastTime = now;
    const elapsed = (now - startTime) / 1000;

    if (!reducedMotion && progress < 1.0) {
      progress = Math.min(1.0, elapsed / 3.1);
    }

    if (pulse > 0.0) {
      pulse += dt * 0.72;
      if (pulse >= 1.0) pulse = 0.0;
    }

    zoom += (targetZoom - zoom) * Math.min(1, dt * 10);

    if (!isDragging && activePointers.size === 0) {
      yaw += velYaw;
      pitch = clamp(pitch + velPitch, -0.95, 0.95);
      velYaw *= 0.93;
      velPitch *= 0.93;

      if (!reducedMotion) {
        // Gentle hypnotic showcase drift matching the video
        yaw += dt * 0.14 * Math.cos(elapsed * 0.25);
        pitch += (0.05 + Math.sin(elapsed * 0.42) * 0.045 - pitch) * Math.min(1, dt * 0.8);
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
    renderStaticSnapshot(customProgress = 1.0) {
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
      canvas.removeEventListener('webglcontextlost', onContextLost);
      canvas.removeEventListener('webglcontextrestored', onContextRestored);
      window.removeEventListener('resize', resize);

      if (ptBuf) gl.deleteBuffer(ptBuf);
      if (lnBuf) gl.deleteBuffer(lnBuf);
      if (ptProg) gl.deleteProgram(ptProg);
      if (lnProg) gl.deleteProgram(lnProg);
    },
  };
}
