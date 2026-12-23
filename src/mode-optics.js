(function () {
  'use strict';

  window.CHRONOS_MODES = window.CHRONOS_MODES || {};

  // Canonical virtual optical bench dimensions (16:9 aspect, centered at 0,0)
  const WORLD_W = 1.6;
  const WORLD_H = 0.9;
  const EPS = 1e-4;
  const MAX_SEGMENTS = 2200;
  const MAX_HITS = 520;
  const DUST_COUNT = 92;

  // 13 vivid spectral bands from 405nm (violet) to 680nm (deep red)
  const SPECTRUM = [
    { nm: 405, r: 145, g: 52,  b: 255 },
    { nm: 425, r: 112, g: 68,  b: 255 },
    { nm: 445, r: 66,  g: 98,  b: 255 },
    { nm: 465, r: 30,  g: 152, b: 255 },
    { nm: 485, r: 16,  g: 212, b: 255 },
    { nm: 505, r: 18,  g: 245, b: 200 },
    { nm: 525, r: 46,  g: 255, b: 120 },
    { nm: 545, r: 130, g: 255, b: 56  },
    { nm: 570, r: 224, g: 248, b: 36  },
    { nm: 595, r: 255, g: 196, b: 24  },
    { nm: 620, r: 255, g: 122, b: 24  },
    { nm: 650, r: 255, g: 62,  b: 48  },
    { nm: 680, r: 235, g: 26,  b: 66  }
  ];
  const SPEC_COUNT = SPECTRUM.length;
  const WHITE_BAND = SPEC_COUNT;
  const TOTAL_BANDS = SPEC_COUNT + 1;

  // Precompute Cauchy dispersion offset term per wavelength anchored at 550nm
  const LAMBDA0_INV2 = 1 / (0.55 * 0.55);
  const CAUCHY_TERM = SPECTRUM.map(function (band) {
    const lum = band.nm / 1000;
    return (1 / (lum * lum)) - LAMBDA0_INV2;
  });

  // Precompute CSS rgb strings per band (plus white) for fast Canvas2D stroking
  const BAND_RGB = SPECTRUM.map(function (band) {
    return band.r + ',' + band.g + ',' + band.b;
  });
  BAND_RGB.push('240,245,255');

  const BAND_CORE_RGB = SPECTRUM.map(function (band) {
    const r = Math.min(255, Math.round(band.r * 0.82 + 255 * 0.18));
    const g = Math.min(255, Math.round(band.g * 0.82 + 255 * 0.18));
    const b = Math.min(255, Math.round(band.b * 0.82 + 255 * 0.18));
    return r + ',' + g + ',' + b;
  });
  BAND_CORE_RGB.push('248,250,255');

  // Precompute alpha buckets (4 discrete opacity tiers) for batched additive draws
  const ALPHA_BUCKETS = 4;
  const ALPHA_LEVELS = [0.22, 0.45, 0.72, 1.0];

  const PRESETS = [
    { id: 'prism', label: "Newton's Cathedral" },
    { id: 'kaleidoscope', label: 'Hall of Mirrors' },
    { id: 'caustics', label: 'Lens Garden' },
    { id: 'diamond', label: 'Dispersion Diamond' }
  ];

  const TOOLS = [
    {
      id: 'move',
      label: 'Move / Rotate',
      hint: 'Drag to move · Drag handle or Shift+drag to rotate · Double-click emitter · Right-click deletes'
    },
    {
      id: 'prism',
      label: 'Prism',
      hint: 'Click & drag to place and orient a glass prism'
    },
    {
      id: 'mirror',
      label: 'Mirror',
      hint: 'Click & drag from start to end to place a mirror segment'
    },
    {
      id: 'emitter',
      label: 'Emitter',
      hint: 'Click & drag to place and aim a new light emitter'
    }
  ];

  const DEFAULT_CONTROLS = [
    { id: 'dispersion', label: 'Dispersion', min: 0.2, max: 2.5, step: 0.05, value: 1.25, format: 'x' },
    { id: 'bounces', label: 'Max Bounces', min: 2, max: 12, step: 1, value: 8, format: 'int' },
    { id: 'intensity', label: 'Intensity', min: 0.3, max: 1.8, step: 0.05, value: 1.0, format: 'x' },
    { id: 'spread', label: 'Beam Spread', min: 0.0, max: 1.0, step: 0.05, value: 0.25, format: '%' }
  ];

  // Live module state
  let canvasRef = null;
  let audioRef = null;
  let viewW = 1280;
  let viewH = 720;
  let viewDpr = 1;
  let benchScale = 768;
  let benchCx = 640;
  let benchCy = 360;

  let activePreset = 'prism';
  let activeTool = 'move';
  let params = {
    dispersion: 1.25,
    bounces: 8,
    intensity: 1.0,
    spread: 0.25
  };

  let elements = [];
  let nextElId = 1;
  let simTime = 0;

  // Pooled ray segments (zero per-frame object allocation)
  const segX1 = new Float32Array(MAX_SEGMENTS);
  const segY1 = new Float32Array(MAX_SEGMENTS);
  const segX2 = new Float32Array(MAX_SEGMENTS);
  const segY2 = new Float32Array(MAX_SEGMENTS);
  const segEnergy = new Float32Array(MAX_SEGMENTS);
  const segBand = new Uint8Array(MAX_SEGMENTS);
  const segWidth = new Float32Array(MAX_SEGMENTS);
  let segCount = 0;

  // Pooled hit / caustic spark buffer
  const hitX = new Float32Array(MAX_HITS);
  const hitY = new Float32Array(MAX_HITS);
  const hitEnergy = new Float32Array(MAX_HITS);
  const hitBand = new Uint8Array(MAX_HITS);
  let hitCount = 0;

  // Reusable bucket index arrays for fast batched rendering
  const buckets = [];
  for (let i = 0; i < TOTAL_BANDS * ALPHA_BUCKETS; i++) {
    buckets.push([]);
  }

  // Reusable ray queue (iterative BFS/DFS stack prevents call-stack blowup)
  const RAY_STACK_MAX = 1400;
  const rOx = new Float64Array(RAY_STACK_MAX);
  const rOy = new Float64Array(RAY_STACK_MAX);
  const rDx = new Float64Array(RAY_STACK_MAX);
  const rDy = new Float64Array(RAY_STACK_MAX);
  const rEnergy = new Float64Array(RAY_STACK_MAX);
  const rBand = new Int8Array(RAY_STACK_MAX); // WHITE_BAND or 0..SPEC_COUNT-1
  const rDepth = new Uint8Array(RAY_STACK_MAX);
  const rWidth = new Float32Array(RAY_STACK_MAX);
  const rBundled = new Uint8Array(RAY_STACK_MAX);

  // Atmospheric dust motes
  const dust = [];

  // Interaction state
  let hoverElId = null;
  let hoverHandle = false;
  let selectedElId = null;
  let dragMode = null; // 'move' | 'rotate' | 'create-prism' | 'create-mirror' | 'create-emitter'
  let dragStartWx = 0;
  let dragStartWy = 0;
  let dragOffsetWx = 0;
  let dragOffsetWy = 0;
  let dragOrigAngle = 0;
  let dragOrigX = 0;
  let dragOrigY = 0;
  let dragPointerWx = 0;
  let dragPointerWy = 0;
  let dragTargetEl = null;
  let lastClickTime = 0;
  let lastClickElId = null;

  // Telemetry & audio throttling
  let lastHitTotal = 0;
  let lastRayTotal = 0;
  let prevAudioHitCount = 0;
  let lastNoteTime = 0;
  let lastAmbientTime = 0;
  let userInteracted = false;

  // Reusable polygon vertex cache per element
  function initDust() {
    dust.length = 0;
    for (let i = 0; i < DUST_COUNT; i++) {
      // Deterministic-feeling spread across the optical bench
      const s = (Math.sin(i * 12.9898) * 43758.5453) % 1;
      const t = (Math.sin(i * 78.233) * 43758.5453) % 1;
      const u = (Math.sin(i * 39.425) * 43758.5453) % 1;
      const r1 = s < 0 ? s + 1 : s;
      const r2 = t < 0 ? t + 1 : t;
      const r3 = u < 0 ? u + 1 : u;
      dust.push({
        x: (r1 - 0.5) * WORLD_W * 1.12,
        y: (r2 - 0.5) * WORLD_H * 1.15,
        vx: (r3 - 0.5) * 0.012,
        vy: ((Math.cos(i * 4.1) * 0.5) * 0.008) - 0.002,
        size: 0.9 + r3 * 1.7,
        phase: i * 1.37,
        glow: 0,
        r: 200,
        g: 210,
        b: 255
      });
    }
  }

  function clamp(v, lo, hi) {
    return v < lo ? lo : (v > hi ? hi : v);
  }

  function updateTransform() {
    benchCx = viewW * 0.5;
    benchCy = viewH * 0.5;
    const sx = viewW / WORLD_W;
    const sy = viewH / WORLD_H;
    benchScale = Math.min(sx, sy) * 0.96;
    if (!isFinite(benchScale) || benchScale < 60) {
      benchScale = 300;
    }
  }

  function wToSx(wx) {
    return benchCx + wx * benchScale;
  }

  function wToSy(wy) {
    return benchCy + wy * benchScale;
  }

  function sToWx(sx) {
    return (sx - benchCx) / benchScale;
  }

  function sToWy(sy) {
    return (sy - benchCy) / benchScale;
  }

  // Element builders
  function makeEmitter(x, y, angle, opts) {
    opts = opts || {};
    return {
      id: nextElId++,
      type: 'emitter',
      x: x,
      y: y,
      angle: angle,
      mode: opts.mode || 'white', // 'white' | 'fan' | 'spectral'
      energy: opts.energy !== undefined ? opts.energy : 1.0,
      width: opts.width !== undefined ? opts.width : 1.0,
      rayCount: opts.rayCount !== undefined ? opts.rayCount : 1,
      fanAngle: opts.fanAngle !== undefined ? opts.fanAngle : 0.16,
      driftAmp: opts.driftAmp !== undefined ? opts.driftAmp : 0,
      driftFreq: opts.driftFreq !== undefined ? opts.driftFreq : 0.35,
      driftPhase: opts.driftPhase !== undefined ? opts.driftPhase : 0,
      baseAngle: angle
    };
  }

  function makeMirror(x1, y1, x2, y2, opts) {
    opts = opts || {};
    const mx = (x1 + x2) * 0.5;
    const my = (y1 + y2) * 0.5;
    const len = Math.hypot(x2 - x1, y2 - y1);
    const angle = Math.atan2(y2 - y1, x2 - x1);
    return {
      id: nextElId++,
      type: 'mirror',
      x: mx,
      y: my,
      angle: angle,
      halfLen: Math.max(0.03, len * 0.5),
      reflectivity: opts.reflectivity !== undefined ? opts.reflectivity : 0.94,
      driftAmp: opts.driftAmp !== undefined ? opts.driftAmp : 0,
      driftFreq: opts.driftFreq !== undefined ? opts.driftFreq : 0.3,
      driftPhase: opts.driftPhase !== undefined ? opts.driftPhase : 0,
      baseAngle: angle,
      x1: x1,
      y1: y1,
      x2: x2,
      y2: y2
    };
  }

  function makePrism(x, y, radius, angle, opts) {
    opts = opts || {};
    const sides = opts.sides || 3;
    const shape = opts.shape || 'regular'; // 'regular' | 'diamond' | 'wedge'
    const verts = [];
    for (let i = 0; i < (shape === 'diamond' ? 4 : sides); i++) {
      verts.push({ x: 0, y: 0 });
    }
    const el = {
      id: nextElId++,
      type: 'prism',
      x: x,
      y: y,
      radius: radius,
      angle: angle,
      baseAngle: angle,
      sides: shape === 'diamond' ? 4 : sides,
      shape: shape,
      aspect: opts.aspect !== undefined ? opts.aspect : 1.0,
      nBase: opts.nBase !== undefined ? opts.nBase : 1.56,
      dispersionMul: opts.dispersionMul !== undefined ? opts.dispersionMul : 1.0,
      tint: opts.tint || 'rgba(170, 195, 255, 0.085)',
      driftAmp: opts.driftAmp !== undefined ? opts.driftAmp : 0,
      driftFreq: opts.driftFreq !== undefined ? opts.driftFreq : 0.28,
      driftPhase: opts.driftPhase !== undefined ? opts.driftPhase : 0,
      verts: verts
    };
    syncElementGeometry(el);
    return el;
  }

  function makeLens(x, y, radius, opts) {
    opts = opts || {};
    return {
      id: nextElId++,
      type: 'lens',
      x: x,
      y: y,
      radius: radius,
      angle: 0,
      baseAngle: 0,
      nBase: opts.nBase !== undefined ? opts.nBase : 1.52,
      dispersionMul: opts.dispersionMul !== undefined ? opts.dispersionMul : 0.72,
      tint: opts.tint || 'rgba(155, 215, 255, 0.09)'
    };
  }

  function syncElementGeometry(el) {
    if (el.type === 'mirror') {
      const ca = Math.cos(el.angle);
      const sa = Math.sin(el.angle);
      el.x1 = el.x - ca * el.halfLen;
      el.y1 = el.y - sa * el.halfLen;
      el.x2 = el.x + ca * el.halfLen;
      el.y2 = el.y + sa * el.halfLen;
    } else if (el.type === 'prism') {
      const ca = Math.cos(el.angle);
      const sa = Math.sin(el.angle);
      if (el.shape === 'diamond') {
        const rx = el.radius * (el.aspect || 1.38);
        const ry = el.radius * 0.76;
        const pts = [
          [rx, 0],
          [0, ry],
          [-rx, 0],
          [0, -ry]
        ];
        for (let i = 0; i < 4; i++) {
          const lx = pts[i][0];
          const ly = pts[i][1];
          el.verts[i].x = el.x + lx * ca - ly * sa;
          el.verts[i].y = el.y + lx * sa + ly * ca;
        }
      } else {
        const n = el.sides;
        for (let i = 0; i < n; i++) {
          const a = el.angle + (i * Math.PI * 2) / n - Math.PI * 0.5;
          el.verts[i].x = el.x + Math.cos(a) * el.radius;
          el.verts[i].y = el.y + Math.sin(a) * el.radius;
        }
      }
    }
  }

  function loadPreset(id) {
    activePreset = id;
    elements = [];
    selectedElId = null;
    hoverElId = null;
    dragMode = null;
    dragTargetEl = null;

    if (id === 'prism') {
      // Newton's Prism Cathedral:
      // Iconic upright equilateral flint prism with hero white beam entering slightly upward
      // near minimum deviation so ALL 13 spectral wavelengths fan cleanly across the bench,
      // passing through a crystal lens and sweeping off dielectric mirrors into a secondary prism.
      elements.push(
        makeEmitter(-0.62, 0.20, -0.375, {
          mode: 'white',
          energy: 1.28,
          width: 1.25,
          driftAmp: 0.015,
          driftFreq: 0.32,
          driftPhase: 0.0
        }),
        makeEmitter(-0.60, -0.17, 0.22, {
          mode: 'white',
          energy: 0.62,
          width: 0.85,
          driftAmp: 0.012,
          driftFreq: 0.24,
          driftPhase: 1.6
        }),
        makePrism(-0.15, 0.03, 0.195, 0.0, {
          nBase: 1.48,
          dispersionMul: 1.15,
          driftAmp: 0.02,
          driftFreq: 0.22,
          driftPhase: 0.3
        }),
        makeLens(0.25, 0.07, 0.115, {
          nBase: 1.52,
          dispersionMul: 0.85
        }),
        makePrism(0.16, -0.23, 0.092, 0.28, {
          nBase: 1.58,
          dispersionMul: 1.16,
          driftAmp: 0.022,
          driftFreq: 0.29,
          driftPhase: 2.1
        }),
        makeMirror(0.50, 0.30, 0.64, -0.14, {
          reflectivity: 0.94
        }),
        makeMirror(0.34, -0.32, 0.58, -0.15, {
          reflectivity: 0.93
        }),
        makeMirror(-0.28, -0.34, 0.08, -0.37, {
          reflectivity: 0.88
        })
      );
    } else if (id === 'kaleidoscope') {
      // Laser Hall of Mirrors:
      // Hexagonal chamber with gleaming dielectric facets, 3 corner prisms & a central crystal lens
      // turning dual beams into hypnotic overlapping geometric rainbow stars.
      const rChamber = 0.39;
      const gap = 0.06;
      const sides = 6;
      for (let i = 0; i < sides; i++) {
        const a1 = (i * Math.PI * 2) / sides + 0.08;
        const a2 = ((i + 1) * Math.PI * 2) / sides + 0.08;
        const p1x = Math.cos(a1) * rChamber;
        const p1y = Math.sin(a1) * rChamber;
        const p2x = Math.cos(a2) * rChamber;
        const p2y = Math.sin(a2) * rChamber;
        // Shrink each mirror slightly so corners stay clean & open
        const mx = (p1x + p2x) * 0.5;
        const my = (p1y + p2y) * 0.5;
        const shrink = 1.0 - gap;
        const sx1 = mx + (p1x - mx) * shrink;
        const sy1 = my + (p1y - my) * shrink;
        const sx2 = mx + (p2x - mx) * shrink;
        const sy2 = my + (p2y - my) * shrink;
        elements.push(makeMirror(sx1, sy1, sx2, sy2, { reflectivity: 0.91 }));
      }
      // Corner dispersion prisms
      elements.push(
        makePrism(0.21, -0.11, 0.082, 0.42, {
          nBase: 1.58,
          dispersionMul: 1.05,
          driftAmp: 0.03,
          driftFreq: 0.25,
          driftPhase: 0.0
        }),
        makePrism(-0.18, 0.14, 0.078, -0.52, {
          nBase: 1.58,
          dispersionMul: 1.05,
          driftAmp: 0.025,
          driftFreq: 0.29,
          driftPhase: 1.9
        }),
        makeLens(0.0, 0.0, 0.075, {
          nBase: 1.52,
          dispersionMul: 0.82
        }),
        makeEmitter(-0.27, -0.18, 0.44, {
          mode: 'fan',
          energy: 0.72,
          width: 0.9,
          rayCount: 3,
          fanAngle: 0.18,
          driftAmp: 0.035,
          driftFreq: 0.22,
          driftPhase: 0.5
        }),
        makeEmitter(0.26, 0.18, Math.PI + 0.38, {
          mode: 'white',
          energy: 0.72,
          width: 0.9,
          driftAmp: 0.03,
          driftFreq: 0.19,
          driftPhase: 2.6
        })
      );
    } else if (id === 'caustics') {
      // Crystal Lens Garden:
      // Wide light fans sweeping through 5 crystal lenses + 2 prisms creating luminous caustic cusps.
      elements.push(
        makeEmitter(-0.66, -0.10, 0.06, {
          mode: 'fan',
          energy: 0.68,
          width: 0.88,
          rayCount: 5,
          fanAngle: 0.26,
          driftAmp: 0.02,
          driftFreq: 0.28,
          driftPhase: 0.0
        }),
        makeEmitter(-0.66, 0.14, -0.10, {
          mode: 'fan',
          energy: 0.64,
          width: 0.85,
          rayCount: 5,
          fanAngle: 0.24,
          driftAmp: 0.022,
          driftFreq: 0.24,
          driftPhase: 1.8
        }),
        makeLens(-0.22, -0.05, 0.132, { nBase: 1.54, dispersionMul: 0.9 }),
        makeLens(0.06, -0.16, 0.095, { nBase: 1.58, dispersionMul: 1.0 }),
        makeLens(0.08, 0.15, 0.112, { nBase: 1.56, dispersionMul: 0.95 }),
        makeLens(0.32, 0.01, 0.118, { nBase: 1.62, dispersionMul: 0.85 }),
        makeLens(-0.20, 0.23, 0.068, { nBase: 1.55, dispersionMul: 0.85 }),
        makePrism(0.46, -0.24, 0.078, 0.45, {
          nBase: 1.62,
          dispersionMul: 1.12,
          driftAmp: 0.024,
          driftFreq: 0.3,
          driftPhase: 0.7
        }),
        makeMirror(0.56, 0.28, 0.64, -0.08, { reflectivity: 0.90 })
      );
    } else {
      // 'diamond' — Dispersion Diamond:
      // Symmetric faceted jewel prism cluster splitting opposing white beams into a radiant spectral burst.
      elements.push(
        makeEmitter(-0.63, 0.0, 0.0, {
          mode: 'fan',
          energy: 0.78,
          width: 0.95,
          rayCount: 3,
          fanAngle: 0.14,
          driftAmp: 0.012,
          driftFreq: 0.26,
          driftPhase: 0.0
        }),
        makeEmitter(0.63, 0.0, Math.PI, {
          mode: 'fan',
          energy: 0.78,
          width: 0.95,
          rayCount: 3,
          fanAngle: 0.14,
          driftAmp: 0.012,
          driftFreq: 0.26,
          driftPhase: Math.PI
        }),
        makePrism(0.0, 0.0, 0.15, 0.0, {
          shape: 'diamond',
          aspect: 1.35,
          nBase: 1.72,
          dispersionMul: 1.28,
          tint: 'rgba(195, 210, 255, 0.11)',
          driftAmp: 0.028,
          driftFreq: 0.22,
          driftPhase: 0.0
        }),
        makePrism(-0.24, -0.17, 0.082, 0.55, {
          nBase: 1.64,
          dispersionMul: 1.18,
          driftAmp: 0.018,
          driftFreq: 0.32,
          driftPhase: 0.8
        }),
        makePrism(0.24, -0.17, 0.082, -0.55, {
          nBase: 1.64,
          dispersionMul: 1.18,
          driftAmp: 0.018,
          driftFreq: 0.32,
          driftPhase: 2.3
        }),
        makePrism(-0.24, 0.17, 0.082, Math.PI - 0.55, {
          nBase: 1.64,
          dispersionMul: 1.18,
          driftAmp: 0.018,
          driftFreq: 0.32,
          driftPhase: 3.1
        }),
        makePrism(0.24, 0.17, 0.082, Math.PI + 0.55, {
          nBase: 1.64,
          dispersionMul: 1.18,
          driftAmp: 0.018,
          driftFreq: 0.32,
          driftPhase: 1.5
        }),
        makeLens(0.0, -0.27, 0.068, { nBase: 1.62, dispersionMul: 0.9 }),
        makeLens(0.0, 0.27, 0.068, { nBase: 1.62, dispersionMul: 0.9 }),
        makeMirror(-0.42, -0.35, 0.42, -0.35, { reflectivity: 0.88 }),
        makeMirror(-0.42, 0.35, 0.42, 0.35, { reflectivity: 0.88 })
      );
    }

    prevAudioHitCount = 0;
  }

  // Refractive index of a glass element for a given wavelength band index
  function getRefractiveIndex(el, bandIdx) {
    if (bandIdx === WHITE_BAND) {
      return el.nBase;
    }
    const dn = CAUCHY_TERM[bandIdx] * 0.044 * params.dispersion * (el.dispersionMul || 1.0);
    return clamp(el.nBase + dn, 1.08, 2.48);
  }

  function pointInPolygon(px, py, verts) {
    let inside = false;
    const n = verts.length;
    for (let i = 0, j = n - 1; i < n; j = i++) {
      const xi = verts[i].x;
      const yi = verts[i].y;
      const xj = verts[j].x;
      const yj = verts[j].y;
      const intersect = ((yi > py) !== (yj > py)) &&
        (px < ((xj - xi) * (py - yi)) / (yj - yi + 1e-12) + xi);
      if (intersect) inside = !inside;
    }
    return inside;
  }

  // Exact medium refractive index sample at (px, py)
  function sampleMediumN(px, py, bandIdx) {
    let nVal = 1.0;
    for (let i = 0; i < elements.length; i++) {
      const el = elements[i];
      if (el.type === 'lens') {
        const dx = px - el.x;
        const dy = py - el.y;
        if (dx * dx + dy * dy < el.radius * el.radius) {
          const ni = getRefractiveIndex(el, bandIdx);
          if (ni > nVal) nVal = ni;
        }
      } else if (el.type === 'prism') {
        if (pointInPolygon(px, py, el.verts)) {
          const ni = getRefractiveIndex(el, bandIdx);
          if (ni > nVal) nVal = ni;
        }
      }
    }
    return nVal;
  }

  function intersectSegment(ox, oy, dx, dy, x1, y1, x2, y2) {
    const sx = x2 - x1;
    const sy = y2 - y1;
    const denom = dx * sy - dy * sx;
    if (Math.abs(denom) < 1e-10) return -1;
    const qpx = x1 - ox;
    const qpy = y1 - oy;
    const t = (qpx * sy - qpy * sx) / denom;
    if (t <= EPS) return -1;
    const u = (qpx * dy - qpy * dx) / denom;
    if (u < -1e-6 || u > 1 + 1e-6) return -1;
    return t;
  }

  function pushRay(ox, oy, dx, dy, energy, band, depth, width, stackTop, bundled) {
    if (stackTop >= RAY_STACK_MAX || energy < 0.022 || depth > params.bounces) {
      return stackTop;
    }
    rOx[stackTop] = ox;
    rOy[stackTop] = oy;
    rDx[stackTop] = dx;
    rDy[stackTop] = dy;
    rEnergy[stackTop] = energy;
    rBand[stackTop] = band;
    rDepth[stackTop] = depth;
    rWidth[stackTop] = width;
    rBundled[stackTop] = bundled ? 1 : 0;
    return stackTop + 1;
  }

  function pushSegment(x1, y1, x2, y2, energy, band, width) {
    if (segCount >= MAX_SEGMENTS) return;
    segX1[segCount] = x1;
    segY1[segCount] = y1;
    segX2[segCount] = x2;
    segY2[segCount] = y2;
    segEnergy[segCount] = energy;
    segBand[segCount] = band;
    segWidth[segCount] = width;
    segCount++;
  }

  function pushHit(x, y, energy, band) {
    if (hitCount >= MAX_HITS || energy < 0.05) return;
    hitX[hitCount] = x;
    hitY[hitCount] = y;
    hitEnergy[hitCount] = energy;
    hitBand[hitCount] = band;
    hitCount++;
  }

  function traceScene() {
    segCount = 0;
    hitCount = 0;

    let stackTop = 0;
    const maxRayDist = Math.hypot(viewW, viewH) * 1.45 / benchScale;
    const spreadCtrl = params.spread;

    // Seed rays from all emitters
    for (let i = 0; i < elements.length; i++) {
      const el = elements[i];
      if (el.type !== 'emitter') continue;

      const ox = el.x + Math.cos(el.angle) * 0.042;
      const oy = el.y + Math.sin(el.angle) * 0.042;
      const eBase = el.energy;
      const wBase = el.width;

      if (el.mode === 'spectral') {
        const cone = 0.08 + spreadCtrl * 0.62;
        for (let b = 0; b < SPEC_COUNT; b++) {
          const frac = (b / (SPEC_COUNT - 1)) - 0.5;
          const a = el.angle + frac * cone;
          stackTop = pushRay(ox, oy, Math.cos(a), Math.sin(a), eBase * 0.72, b, 0, wBase * 1.0, stackTop);
        }
      } else if (el.mode === 'fan') {
        const n = el.rayCount > 1 ? el.rayCount : 3;
        const cone = el.fanAngle * (0.28 + spreadCtrl * 1.65);
        for (let k = 0; k < n; k++) {
          const frac = n === 1 ? 0 : (k / (n - 1)) - 0.5;
          const a = el.angle + frac * cone;
          const falloff = 1.0 - Math.abs(frac) * 0.28;
          stackTop = pushRay(ox, oy, Math.cos(a), Math.sin(a), eBase * falloff * 0.85, WHITE_BAND, 0, wBase * 0.92, stackTop);
        }
      } else {
        // 'white' beam: razor core, optionally accompanied by subtle fanned shoulder beams as spread increases
        stackTop = pushRay(ox, oy, Math.cos(el.angle), Math.sin(el.angle), eBase, WHITE_BAND, 0, wBase * 1.15, stackTop);
        if (spreadCtrl > 0.14) {
          const sOff = (spreadCtrl - 0.14) * 0.19;
          const sEnergy = eBase * Math.min(0.62, (spreadCtrl - 0.1) * 0.75);
          stackTop = pushRay(ox, oy, Math.cos(el.angle + sOff), Math.sin(el.angle + sOff), sEnergy, WHITE_BAND, 0, wBase * 0.72, stackTop);
          stackTop = pushRay(ox, oy, Math.cos(el.angle - sOff), Math.sin(el.angle - sOff), sEnergy, WHITE_BAND, 0, wBase * 0.72, stackTop);
        }
      }
    }

    const maxDepth = Math.round(params.bounces);
    const elLen = elements.length;

    while (stackTop > 0 && segCount < MAX_SEGMENTS) {
      stackTop--;
      const ox = rOx[stackTop];
      const oy = rOy[stackTop];
      const dx = rDx[stackTop];
      const dy = rDy[stackTop];
      const energy = rEnergy[stackTop];
      const band = rBand[stackTop];
      const depth = rDepth[stackTop];
      const width = rWidth[stackTop];
      const bundled = rBundled[stackTop];

      if (depth > maxDepth || energy < 0.022) continue;

      let bestT = maxRayDist;
      let bestEl = null;
      let bestNx = 0;
      let bestNy = 0;

      for (let i = 0; i < elLen; i++) {
        const el = elements[i];
        if (el.type === 'mirror') {
          const t = intersectSegment(ox, oy, dx, dy, el.x1, el.y1, el.x2, el.y2);
          if (t > EPS && t < bestT) {
            bestT = t;
            bestEl = el;
            const sx = el.x2 - el.x1;
            const sy = el.y2 - el.y1;
            const sl = Math.hypot(sx, sy) || 1;
            let nx = -sy / sl;
            let ny = sx / sl;
            if (dx * nx + dy * ny > 0) {
              nx = -nx;
              ny = -ny;
            }
            bestNx = nx;
            bestNy = ny;
          }
        } else if (el.type === 'lens') {
          const fx = ox - el.x;
          const fy = oy - el.y;
          const b = fx * dx + fy * dy;
          const c = fx * fx + fy * fy - el.radius * el.radius;
          const disc = b * b - c;
          if (disc >= 0) {
            const sqrtD = Math.sqrt(disc);
            let t = -b - sqrtD;
            if (t <= EPS) {
              t = -b + sqrtD;
            }
            if (t > EPS && t < bestT) {
              bestT = t;
              bestEl = el;
              const hx = ox + dx * t;
              const hy = oy + dy * t;
              bestNx = (hx - el.x) / el.radius;
              bestNy = (hy - el.y) / el.radius;
            }
          }
        } else if (el.type === 'prism') {
          const verts = el.verts;
          const vn = verts.length;
          for (let j = 0; j < vn; j++) {
            const v1 = verts[j];
            const v2 = verts[(j + 1) % vn];
            const t = intersectSegment(ox, oy, dx, dy, v1.x, v1.y, v2.x, v2.y);
            if (t > EPS && t < bestT) {
              bestT = t;
              bestEl = el;
              const ex = v2.x - v1.x;
              const ey = v2.y - v1.y;
              const eln = Math.hypot(ex, ey) || 1;
              // Outward edge normal for CCW/CW polygon
              let nx = ey / eln;
              let ny = -ex / eln;
              // Verify outward relative to polygon center
              const mx = (v1.x + v2.x) * 0.5 - el.x;
              const my = (v1.y + v2.y) * 0.5 - el.y;
              if (mx * nx + my * ny < 0) {
                nx = -nx;
                ny = -ny;
              }
              bestNx = nx;
              bestNy = ny;
            }
          }
        }
      }

      const hx = ox + dx * bestT;
      const hy = oy + dy * bestT;
      pushSegment(ox, oy, hx, hy, bundled ? energy * 0.24 : energy, band, width);

      if (!bestEl || depth >= maxDepth) continue;

      pushHit(hx, hy, bundled ? energy * 0.26 : energy * 0.72, band);

      if (bestEl.type === 'mirror') {
        const dot = dx * bestNx + dy * bestNy;
        const rdx = dx - 2 * dot * bestNx;
        const rdy = dy - 2 * dot * bestNy;
        const reflE = energy * bestEl.reflectivity;
        stackTop = pushRay(hx + bestNx * EPS * 3, hy + bestNy * EPS * 3, rdx, rdy, reflE, band, depth + 1, width * 0.96, stackTop);
      } else {
        // Glass refraction (prism or circular lens) with Fresnel reflection & chromatic dispersion
        const entering = (dx * bestNx + dy * bestNy) < 0;
        const fnx = entering ? bestNx : -bestNx;
        const fny = entering ? bestNy : -bestNy;
        const cosI = clamp(-(dx * fnx + dy * fny), 0, 1);

        // Compute reflected ray direction once (independent of wavelength)
        const rdx = dx + 2 * cosI * fnx;
        const rdy = dy + 2 * cosI * fny;

        // If this is a white beam hitting dispersive glass, split into 13 spectral bands!
        if (band === WHITE_BAND) {
          // Subtle white Fresnel glint off the front surface
          const nAvg = getRefractiveIndex(bestEl, 6);
          const nBefore = entering ? 1.0 : sampleMediumN(hx + fnx * 0.0015, hy + fny * 0.0015, 6);
          const nAfter = entering ? nAvg : sampleMediumN(hx - fnx * 0.0015, hy - fny * 0.0015, 6);
          const r0 = Math.pow((nBefore - nAfter) / (nBefore + nAfter), 2);
          const fresnelAvg = r0 + (1 - r0) * Math.pow(1 - cosI, 5);
          const surfaceRefl = Math.max(fresnelAvg, 0.075);
          if (energy * surfaceRefl > 0.045) {
            stackTop = pushRay(
              hx + fnx * EPS * 3,
              hy + fny * EPS * 3,
              rdx,
              rdy,
              energy * Math.min(0.45, surfaceRefl * 1.45),
              WHITE_BAND,
              depth + 1,
              width * 0.85,
              stackTop
            );
          }

          // Dispersed refracted spectrum (flagged bundled=1 for their first coincident interior leg)
          const perBandScale = 0.56;
          for (let b = 0; b < SPEC_COUNT; b++) {
            const n1 = entering ? 1.0 : sampleMediumN(hx + fnx * 0.0015, hy + fny * 0.0015, b);
            const n2 = entering ? getRefractiveIndex(bestEl, b) : sampleMediumN(hx - fnx * 0.0015, hy - fny * 0.0015, b);
            const eta = n1 / n2;
            const sinT2 = eta * eta * (1 - cosI * cosI);
            if (sinT2 >= 1.0) {
              // Total internal reflection
              stackTop = pushRay(
                hx + fnx * EPS * 3,
                hy + fny * EPS * 3,
                rdx,
                rdy,
                energy * perBandScale * 0.85,
                b,
                depth + 1,
                width * 0.92,
                stackTop,
                1
              );
            } else {
              const cosT = Math.sqrt(1 - sinT2);
              const tdx = eta * dx + (eta * cosI - cosT) * fnx;
              const tdy = eta * dy + (eta * cosI - cosT) * fny;
              const tl = Math.hypot(tdx, tdy) || 1;
              stackTop = pushRay(
                hx - fnx * EPS * 3,
                hy - fny * EPS * 3,
                tdx / tl,
                tdy / tl,
                energy * perBandScale * (1 - Math.min(0.55, fresnelAvg)),
                b,
                depth + 1,
                width * 0.92,
                stackTop,
                1
              );
            }
          }
        } else {
          // Single-wavelength spectral ray: exact Snell + Fresnel + TIR
          const n1 = sampleMediumN(hx + fnx * 0.0015, hy + fny * 0.0015, band);
          const n2 = sampleMediumN(hx - fnx * 0.0015, hy - fny * 0.0015, band);
          const eta = n1 / n2;
          const sinT2 = eta * eta * (1 - cosI * cosI);

          if (sinT2 >= 1.0) {
            // Total Internal Reflection (full vivid bounce!)
            stackTop = pushRay(
              hx + fnx * EPS * 3,
              hy + fny * EPS * 3,
              rdx,
              rdy,
              energy * 0.92,
              band,
              depth + 1,
              width * 0.95,
              stackTop
            );
          } else {
            const cosT = Math.sqrt(1 - sinT2);
            const r0 = Math.pow((n1 - n2) / (n1 + n2), 2);
            const fresnel = r0 + (1 - r0) * Math.pow(1 - Math.max(0, entering ? cosI : cosT), 5);
            const tdx = eta * dx + (eta * cosI - cosT) * fnx;
            const tdy = eta * dy + (eta * cosI - cosT) * fny;
            const tl = Math.hypot(tdx, tdy) || 1;

            // Main refracted beam
            stackTop = pushRay(
              hx - fnx * EPS * 3,
              hy - fny * EPS * 3,
              tdx / tl,
              tdy / tl,
              energy * (1 - fresnel) * 0.95,
              band,
              depth + 1,
              width * 0.97,
              stackTop
            );

            // Secondary internal/surface Fresnel reflection
            if (energy * fresnel > 0.055 && depth + 1 <= maxDepth) {
              stackTop = pushRay(
                hx + fnx * EPS * 3,
                hy + fny * EPS * 3,
                rdx,
                rdy,
                energy * fresnel * 1.15,
                band,
                depth + 1,
                width * 0.8,
                stackTop
              );
            }
          }
        }
      }
    }

    lastRayTotal = segCount;
    lastHitTotal = hitCount;
  }

  function stepDust(dt) {
    // Update drifting dust motes and illuminate them where rays pass near
    const halfW = WORLD_W * 0.58;
    const halfH = WORLD_H * 0.58;
    const sampleStep = segCount > 180 ? Math.max(1, Math.floor(segCount / 140)) : 1;
    const rThresh2 = 0.048 * 0.048;

    for (let i = 0; i < dust.length; i++) {
      const m = dust[i];
      m.x += m.vx * dt + Math.sin(simTime * 0.4 + m.phase) * 0.0022 * dt;
      m.y += m.vy * dt + Math.cos(simTime * 0.31 + m.phase * 1.3) * 0.0018 * dt;
      if (m.x > halfW) m.x = -halfW;
      if (m.x < -halfW) m.x = halfW;
      if (m.y > halfH) m.y = -halfH;
      if (m.y < -halfH) m.y = halfH;

      let bestGlow = 0;
      let br = 185;
      let bg = 200;
      let bb = 255;

      for (let s = 0; s < segCount; s += sampleStep) {
        const x1 = segX1[s];
        const y1 = segY1[s];
        const vx = segX2[s] - x1;
        const vy = segY2[s] - y1;
        const len2 = vx * vx + vy * vy;
        if (len2 < 1e-6) continue;
        let t = ((m.x - x1) * vx + (m.y - y1) * vy) / len2;
        if (t < 0) t = 0;
        else if (t > 1) t = 1;
        const px = x1 + t * vx;
        const py = y1 + t * vy;
        const d2 = (m.x - px) * (m.x - px) + (m.y - py) * (m.y - py);
        if (d2 < rThresh2) {
          const g = (1 - d2 / rThresh2) * segEnergy[s];
          if (g > bestGlow) {
            bestGlow = g;
            const b = segBand[s];
            if (b === WHITE_BAND) {
              br = 238;
              bg = 242;
              bb = 255;
            } else {
              const col = SPECTRUM[b];
              br = col.r;
              bg = col.g;
              bb = col.b;
            }
          }
        }
      }

      const target = Math.min(1.0, bestGlow * 1.45);
      m.glow += (target - m.glow) * Math.min(1, dt * 8.5);
      if (target > 0.08) {
        m.r += (br - m.r) * Math.min(1, dt * 10);
        m.g += (bg - m.g) * Math.min(1, dt * 10);
        m.b += (bb - m.b) * Math.min(1, dt * 10);
      }
    }
  }

  function renderBackdrop(ctx, width, height) {
    // Rich obsidian optical bench gradient with faint violet-indigo optical glow
    const grad = ctx.createRadialGradient(
      width * 0.5, height * 0.48, Math.min(width, height) * 0.04,
      width * 0.5, height * 0.5, Math.max(width, height) * 0.72
    );
    grad.addColorStop(0, '#0f1020');
    grad.addColorStop(0.38, '#090913');
    grad.addColorStop(0.75, '#05050b');
    grad.addColorStop(1, '#020206');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);

    // Subtle precision optical-breadboard dot grid (M6 table holes)
    const spacing = clamp(Math.round(benchScale * 0.058), 28, 48);
    const cols = Math.floor(width / spacing);
    const rows = Math.floor(height / spacing);
    const ox = (width - cols * spacing) * 0.5;
    const oy = (height - rows * spacing) * 0.5;
    const maxR = Math.hypot(width * 0.55, height * 0.55);

    ctx.fillStyle = 'rgba(155, 168, 220, 0.14)';
    ctx.beginPath();
    for (let r = 0; r <= rows; r++) {
      const py = oy + r * spacing;
      const dy = py - height * 0.5;
      for (let c = 0; c <= cols; c++) {
        const px = ox + c * spacing;
        const dx = px - width * 0.5;
        const dist = Math.hypot(dx, dy);
        if (dist > maxR * 0.96) continue;
        const size = (r % 4 === 0 && c % 4 === 0) ? 1.45 : 0.95;
        ctx.moveTo(px + size, py);
        ctx.arc(px, py, size, 0, Math.PI * 2);
      }
    }
    ctx.fill();

    // Very subtle optical reticle rings centered on bench
    ctx.save();
    ctx.strokeStyle = 'rgba(168, 85, 247, 0.065)';
    ctx.lineWidth = 1;
    const r1 = benchScale * 0.24;
    const r2 = benchScale * 0.42;
    ctx.beginPath();
    ctx.arc(benchCx, benchCy, r1, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(148, 163, 210, 0.045)';
    ctx.setLineDash([4, 8]);
    ctx.beginPath();
    ctx.arc(benchCx, benchCy, r2, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    // Fine center crosshair
    ctx.strokeStyle = 'rgba(168, 85, 247, 0.08)';
    ctx.beginPath();
    ctx.moveTo(benchCx - 12, benchCy);
    ctx.lineTo(benchCx + 12, benchCy);
    ctx.moveTo(benchCx, benchCy - 12);
    ctx.lineTo(benchCx, benchCy + 12);
    ctx.stroke();
    ctx.restore();
  }

  function renderRays(ctx) {
    if (segCount === 0) return;

    // Clear bucket arrays without reallocating
    for (let i = 0; i < buckets.length; i++) {
      buckets[i].length = 0;
    }

    for (let s = 0; s < segCount; s++) {
      const e = segEnergy[s];
      let ab = 0;
      if (e > 0.72) ab = 3;
      else if (e > 0.42) ab = 2;
      else if (e > 0.20) ab = 1;
      const bi = segBand[s] * ALPHA_BUCKETS + ab;
      buckets[bi].push(s);
    }

    const intCtrl = params.intensity;
    // Density-adaptive attenuation keeps dense mirror chambers & lens caustics richly colored
    // instead of clipping to solid white patches while preserving vibrant single-prism fans.
    const densityAtten = clamp(1.0 / Math.pow(Math.max(1, segCount / 220), 0.42), 0.36, 1.0);
    const effInt = intCtrl * densityAtten;

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.lineJoin = 'round';

    // Pass 1: Soft ethereal volumetric bloom (butt cap eliminates blunt rounded elbows at glass faces)
    ctx.lineCap = 'butt';
    const bloomW = clamp(benchScale * 0.0112, 5.2, 10.5);
    ctx.lineWidth = bloomW;
    for (let bi = 0; bi < buckets.length; bi++) {
      const list = buckets[bi];
      if (list.length === 0) continue;
      const band = Math.floor(bi / ALPHA_BUCKETS);
      const ab = bi % ALPHA_BUCKETS;
      const a = Math.min(0.24, ALPHA_LEVELS[ab] * (band === WHITE_BAND ? 0.095 : 0.052) * effInt);
      ctx.strokeStyle = 'rgba(' + BAND_RGB[band] + ',' + a.toFixed(3) + ')';
      ctx.beginPath();
      for (let i = 0; i < list.length; i++) {
        const s = list[i];
        ctx.moveTo(wToSx(segX1[s]), wToSy(segY1[s]));
        ctx.lineTo(wToSx(segX2[s]), wToSy(segY2[s]));
      }
      ctx.stroke();
    }

    // Pass 2: Vivid saturated spectral filament body
    const midW = clamp(benchScale * 0.0036, 1.8, 3.4);
    ctx.lineWidth = midW;
    for (let bi = 0; bi < buckets.length; bi++) {
      const list = buckets[bi];
      if (list.length === 0) continue;
      const band = Math.floor(bi / ALPHA_BUCKETS);
      const ab = bi % ALPHA_BUCKETS;
      const a = Math.min(0.58, ALPHA_LEVELS[ab] * (band === WHITE_BAND ? 0.34 : 0.19) * effInt);
      ctx.strokeStyle = 'rgba(' + BAND_RGB[band] + ',' + a.toFixed(3) + ')';
      ctx.beginPath();
      for (let i = 0; i < list.length; i++) {
        const s = list[i];
        ctx.moveTo(wToSx(segX1[s]), wToSy(segY1[s]));
        ctx.lineTo(wToSx(segX2[s]), wToSy(segY2[s]));
      }
      ctx.stroke();
    }

    // Pass 3: Razor-crisp optical laser core
    ctx.lineCap = 'round';
    const coreW = clamp(benchScale * 0.00155, 0.85, 1.5);
    ctx.lineWidth = coreW;
    for (let bi = 0; bi < buckets.length; bi++) {
      const list = buckets[bi];
      if (list.length === 0) continue;
      const band = Math.floor(bi / ALPHA_BUCKETS);
      const ab = bi % ALPHA_BUCKETS;
      const a = Math.min(0.9, ALPHA_LEVELS[ab] * (band === WHITE_BAND ? 0.78 : 0.48) * effInt);
      ctx.strokeStyle = 'rgba(' + BAND_CORE_RGB[band] + ',' + a.toFixed(3) + ')';
      ctx.beginPath();
      for (let i = 0; i < list.length; i++) {
        const s = list[i];
        ctx.moveTo(wToSx(segX1[s]), wToSy(segY1[s]));
        ctx.lineTo(wToSx(segX2[s]), wToSy(segY2[s]));
      }
      ctx.stroke();
    }

    // Pass 4: Delicate caustic spark flares at surface intersections
    for (let i = 0; i < hitCount; i++) {
      const e = hitEnergy[i] * effInt;
      if (e < 0.12) continue;
      const sx = wToSx(hitX[i]);
      const sy = wToSy(hitY[i]);
      const band = hitBand[i];
      const rad = clamp(2.5 + e * 6.5, 2.5, 10.5);
      const g = ctx.createRadialGradient(sx, sy, 0, sx, sy, rad);
      const a = Math.min(0.24, e * 0.14);
      g.addColorStop(0, 'rgba(' + BAND_CORE_RGB[band] + ',' + a.toFixed(3) + ')');
      g.addColorStop(0.45, 'rgba(' + BAND_RGB[band] + ',' + (a * 0.42).toFixed(3) + ')');
      g.addColorStop(1, 'rgba(' + BAND_RGB[band] + ',0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(sx, sy, rad, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }

  function renderDust(ctx) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < dust.length; i++) {
      const m = dust[i];
      const sx = wToSx(m.x);
      const sy = wToSy(m.y);
      const twinkle = 0.72 + 0.28 * Math.sin(simTime * 1.9 + m.phase * 2.1);
      const baseAlpha = (0.08 + m.glow * 0.65 * params.intensity) * twinkle;
      const rad = m.size * (1.0 + m.glow * 1.35);

      if (m.glow > 0.16) {
        const g = ctx.createRadialGradient(sx, sy, 0, sx, sy, rad * 3.2);
        g.addColorStop(0, 'rgba(' + Math.round(m.r) + ',' + Math.round(m.g) + ',' + Math.round(m.b) + ',' + Math.min(0.85, baseAlpha).toFixed(3) + ')');
        g.addColorStop(1, 'rgba(' + Math.round(m.r) + ',' + Math.round(m.g) + ',' + Math.round(m.b) + ',0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(sx, sy, rad * 3.2, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillStyle = 'rgba(185, 198, 240, ' + Math.min(0.24, baseAlpha).toFixed(3) + ')';
        ctx.beginPath();
        ctx.arc(sx, sy, m.size * 0.75, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
  }

  function getHandlePos(el) {
    if (el.type === 'emitter') {
      const dist = 0.085;
      return { x: el.x + Math.cos(el.angle) * dist, y: el.y + Math.sin(el.angle) * dist };
    }
    if (el.type === 'mirror') {
      return { x: el.x2, y: el.y2 };
    }
    if (el.type === 'prism') {
      const dist = el.radius + 0.048;
      return { x: el.x + Math.cos(el.angle - Math.PI * 0.5) * dist, y: el.y + Math.sin(el.angle - Math.PI * 0.5) * dist };
    }
    return null;
  }

  function renderElements(ctx) {
    for (let i = 0; i < elements.length; i++) {
      const el = elements[i];
      const isSelected = el.id === selectedElId;
      const isHovered = el.id === hoverElId;

      if (el.type === 'prism') {
        const verts = el.verts;
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(wToSx(verts[0].x), wToSy(verts[0].y));
        for (let j = 1; j < verts.length; j++) {
          ctx.lineTo(wToSx(verts[j].x), wToSy(verts[j].y));
        }
        ctx.closePath();

        // Translucent refractive glass fill with directional sheen
        const g = ctx.createLinearGradient(
          wToSx(el.x - el.radius), wToSy(el.y - el.radius),
          wToSx(el.x + el.radius), wToSy(el.y + el.radius)
        );
        g.addColorStop(0, 'rgba(220, 232, 255, 0.16)');
        g.addColorStop(0.45, el.tint || 'rgba(168, 195, 255, 0.08)');
        g.addColorStop(1, 'rgba(168, 85, 247, 0.13)');
        ctx.fillStyle = g;
        ctx.fill();

        // Outer soft chromatic glass rim
        ctx.strokeStyle = (isHovered || isSelected) ? 'rgba(216, 180, 254, 0.92)' : 'rgba(186, 212, 255, 0.42)';
        ctx.lineWidth = (isHovered || isSelected) ? 2.1 : 1.5;
        ctx.stroke();

        // Crisp inner specular bevel
        ctx.globalCompositeOperation = 'lighter';
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
        ctx.lineWidth = 0.85;
        ctx.stroke();

        // Corner diamond specular glints
        ctx.fillStyle = 'rgba(235, 245, 255, 0.65)';
        for (let j = 0; j < verts.length; j++) {
          ctx.beginPath();
          ctx.arc(wToSx(verts[j].x), wToSy(verts[j].y), 1.9, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      } else if (el.type === 'lens') {
        const cx = wToSx(el.x);
        const cy = wToSy(el.y);
        const r = el.radius * benchScale;
        ctx.save();
        const g = ctx.createRadialGradient(
          cx - r * 0.28, cy - r * 0.28, r * 0.08,
          cx, cy, r
        );
        g.addColorStop(0, 'rgba(225, 242, 255, 0.18)');
        g.addColorStop(0.55, el.tint || 'rgba(145, 205, 255, 0.08)');
        g.addColorStop(0.86, 'rgba(168, 85, 247, 0.11)');
        g.addColorStop(1, 'rgba(220, 238, 255, 0.26)');

        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.fillStyle = g;
        ctx.fill();

        // Precision beveled rim
        ctx.strokeStyle = (isHovered || isSelected) ? 'rgba(216, 180, 254, 0.95)' : 'rgba(176, 224, 255, 0.48)';
        ctx.lineWidth = (isHovered || isSelected) ? 2.2 : 1.5;
        ctx.stroke();

        // Curved crescent specular highlight
        ctx.globalCompositeOperation = 'lighter';
        ctx.beginPath();
        ctx.arc(cx, cy, r * 0.84, -Math.PI * 0.82, -Math.PI * 0.34);
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.34)';
        ctx.lineWidth = Math.max(1.5, r * 0.055);
        ctx.lineCap = 'round';
        ctx.stroke();

        // Subtle opposing bottom rim reflection
        ctx.beginPath();
        ctx.arc(cx, cy, r * 0.88, Math.PI * 0.22, Math.PI * 0.56);
        ctx.strokeStyle = 'rgba(168, 85, 247, 0.26)';
        ctx.lineWidth = Math.max(1.0, r * 0.032);
        ctx.stroke();
        ctx.restore();
      } else if (el.type === 'mirror') {
        const x1 = wToSx(el.x1);
        const y1 = wToSy(el.y1);
        const x2 = wToSx(el.x2);
        const y2 = wToSy(el.y2);
        ctx.save();
        ctx.lineCap = 'round';

        // Anodized dark structural backing
        ctx.strokeStyle = 'rgba(30, 34, 52, 0.92)';
        ctx.lineWidth = 7.2;
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();

        // Selection halo
        if (isHovered || isSelected) {
          ctx.strokeStyle = 'rgba(168, 85, 247, 0.65)';
          ctx.lineWidth = 10.5;
          ctx.beginPath();
          ctx.moveTo(x1, y1);
          ctx.lineTo(x2, y2);
          ctx.stroke();
        }

        // Metallic silvered dielectric coating
        ctx.strokeStyle = (isHovered || isSelected) ? 'rgba(244, 232, 255, 0.95)' : 'rgba(210, 224, 248, 0.85)';
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();

        // Razor bright center sheen
        ctx.globalCompositeOperation = 'lighter';
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.45)';
        ctx.lineWidth = 1.0;
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();

        // Endcap pins
        ctx.globalCompositeOperation = 'source-over';
        ctx.fillStyle = '#c8d6f0';
        ctx.beginPath();
        ctx.arc(x1, y1, 3.2, 0, Math.PI * 2);
        ctx.arc(x2, y2, 3.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      } else if (el.type === 'emitter') {
        const cx = wToSx(el.x);
        const cy = wToSy(el.y);
        const bodyLen = Math.max(22, benchScale * 0.056);
        const bodyR = Math.max(7.5, benchScale * 0.017);
        const pulse = 0.88 + 0.12 * Math.sin(simTime * 3.4 + el.id);

        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(el.angle);

        // Soft glowing halo behind aperture
        ctx.globalCompositeOperation = 'lighter';
        const haloR = bodyR * 3.1 * pulse;
        const hg = ctx.createRadialGradient(bodyLen * 0.45, 0, 1, bodyLen * 0.45, 0, haloR);
        if (el.mode === 'spectral') {
          hg.addColorStop(0, 'rgba(220, 190, 255, 0.65)');
          hg.addColorStop(0.45, 'rgba(168, 85, 247, 0.25)');
          hg.addColorStop(1, 'rgba(168, 85, 247, 0)');
        } else {
          hg.addColorStop(0, 'rgba(255, 255, 255, 0.72)');
          hg.addColorStop(0.4, 'rgba(175, 200, 255, 0.24)');
          hg.addColorStop(1, 'rgba(168, 85, 247, 0)');
        }
        ctx.fillStyle = hg;
        ctx.beginPath();
        ctx.arc(bodyLen * 0.45, 0, haloR, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalCompositeOperation = 'source-over';

        // Machined titanium cylindrical housing
        const bg = ctx.createLinearGradient(0, -bodyR, 0, bodyR);
        bg.addColorStop(0, '#5a627d');
        bg.addColorStop(0.35, '#2b3044');
        bg.addColorStop(0.7, '#181c29');
        bg.addColorStop(1, '#3b425c');

        ctx.beginPath();
        if (typeof ctx.roundRect === 'function') {
          ctx.roundRect(-bodyLen * 0.48, -bodyR, bodyLen, bodyR * 2, bodyR * 0.52);
        } else {
          const rx = -bodyLen * 0.48;
          const ry = -bodyR;
          const rw = bodyLen;
          const rh = bodyR * 2;
          const cr = Math.min(bodyR * 0.52, rw * 0.5, rh * 0.5);
          ctx.moveTo(rx + cr, ry);
          ctx.lineTo(rx + rw - cr, ry);
          ctx.quadraticCurveTo(rx + rw, ry, rx + rw, ry + cr);
          ctx.lineTo(rx + rw, ry + rh - cr);
          ctx.quadraticCurveTo(rx + rw, ry + rh, rx + rw - cr, ry + rh);
          ctx.lineTo(rx + cr, ry + rh);
          ctx.quadraticCurveTo(rx, ry + rh, rx, ry + rh - cr);
          ctx.lineTo(rx, ry + cr);
          ctx.quadraticCurveTo(rx, ry, rx + cr, ry);
          ctx.closePath();
        }
        ctx.fillStyle = bg;
        ctx.fill();
        ctx.strokeStyle = (isHovered || isSelected) ? 'rgba(216, 180, 254, 0.98)' : 'rgba(165, 180, 220, 0.45)';
        ctx.lineWidth = (isHovered || isSelected) ? 1.8 : 1.1;
        ctx.stroke();

        // Indicator ring on housing
        ctx.strokeStyle = el.mode === 'spectral'
          ? 'rgba(192, 132, 252, 0.9)'
          : (el.mode === 'fan' ? 'rgba(56, 189, 248, 0.9)' : 'rgba(248, 250, 252, 0.85)');
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.moveTo(bodyLen * 0.14, -bodyR * 0.78);
        ctx.lineTo(bodyLen * 0.14, bodyR * 0.78);
        ctx.stroke();

        // Glowing recessed aperture lens
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.ellipse(bodyLen * 0.48, 0, bodyR * 0.34, bodyR * 0.68, 0, 0, Math.PI * 2);
        ctx.fill();

        ctx.restore();
      }

      // Hover / Selection rotation handle knob (move tool)
      if (activeTool === 'move' && (isHovered || isSelected)) {
        const hp = getHandlePos(el);
        if (hp) {
          const hx = wToSx(hp.x);
          const hy = wToSy(hp.y);
          const ox = wToSx(el.x);
          const oy = wToSy(el.y);
          ctx.save();
          if (el.type !== 'mirror') {
            ctx.strokeStyle = 'rgba(192, 132, 252, 0.42)';
            ctx.lineWidth = 1;
            ctx.setLineDash([3, 4]);
            ctx.beginPath();
            ctx.moveTo(ox, oy);
            ctx.lineTo(hx, hy);
            ctx.stroke();
            ctx.setLineDash([]);
          }
          ctx.fillStyle = (hoverHandle && isHovered) ? '#e9d5ff' : '#a855f7';
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = 1.4;
          ctx.beginPath();
          ctx.arc(hx, hy, 5.2, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
          ctx.restore();
        }
      }
    }
  }

  function renderCreationPreview(ctx) {
    if (dragMode === 'create-mirror') {
      ctx.save();
      ctx.strokeStyle = 'rgba(192, 132, 252, 0.8)';
      ctx.lineWidth = 2.5;
      ctx.setLineDash([6, 5]);
      ctx.beginPath();
      ctx.moveTo(wToSx(dragStartWx), wToSy(dragStartWy));
      ctx.lineTo(wToSx(dragPointerWx), wToSy(dragPointerWy));
      ctx.stroke();
      ctx.restore();
    }
  }

  // Hit testing in world coordinates
  function hitTest(wx, wy) {
    const handleRad = Math.max(0.028, 16 / benchScale);
    if (activeTool === 'move') {
      // Prioritize rotation handle on hovered/selected item
      for (let i = elements.length - 1; i >= 0; i--) {
        const el = elements[i];
        if (el.id !== selectedElId && el.id !== hoverElId) continue;
        const hp = getHandlePos(el);
        if (hp && Math.hypot(wx - hp.x, wy - hp.y) <= handleRad) {
          return { el: el, handle: true };
        }
      }
    }

    for (let i = elements.length - 1; i >= 0; i--) {
      const el = elements[i];
      if (el.type === 'emitter') {
        if (Math.hypot(wx - el.x, wy - el.y) <= Math.max(0.048, 26 / benchScale)) {
          return { el: el, handle: false };
        }
      } else if (el.type === 'lens') {
        if (Math.hypot(wx - el.x, wy - el.y) <= el.radius + 0.012) {
          return { el: el, handle: false };
        }
      } else if (el.type === 'prism') {
        if (pointInPolygon(wx, wy, el.verts) || Math.hypot(wx - el.x, wy - el.y) <= el.radius * 0.92) {
          return { el: el, handle: false };
        }
      } else if (el.type === 'mirror') {
        const vx = el.x2 - el.x1;
        const vy = el.y2 - el.y1;
        const len2 = vx * vx + vy * vy || 1;
        const t = clamp(((wx - el.x1) * vx + (wy - el.y1) * vy) / len2, 0, 1);
        const px = el.x1 + t * vx;
        const py = el.y1 + t * vy;
        if (Math.hypot(wx - px, wy - py) <= Math.max(0.025, 14 / benchScale)) {
          return { el: el, handle: false };
        }
      }
    }
    return null;
  }

  function maybePlayCrystal(normPitch) {
    if (!audioRef || typeof audioRef.playNote !== 'function') return;
    const now = performance.now();
    if (now - lastNoteTime < 105) return;
    lastNoteTime = now;
    audioRef.playNote(clamp(normPitch, 0.05, 0.98), 0.35, 'crystal');
  }

  function getActiveHint() {
    for (let i = 0; i < TOOLS.length; i++) {
      if (TOOLS[i].id === activeTool) return TOOLS[i].hint;
    }
    return '';
  }

  // Public module contract
  const OpticsMode = {
    id: 'optics',
    name: 'Optics',
    subtitle: 'Spectral Dispersion & Mirrors',
    accent: '#a855f7',
    presets: PRESETS,
    tools: TOOLS,
    controls: DEFAULT_CONTROLS.map(function (c) {
      return Object.assign({}, c);
    }),

    mount: function (canvas, ctx, audio) {
      canvasRef = canvas;
      audioRef = audio || null;
      if (canvas) {
        const rect = canvas.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
          viewW = rect.width;
          viewH = rect.height;
        }
      }
      updateTransform();
      initDust();
      loadPreset(activePreset);
      traceScene();
      stepDust(0.016);
    },

    resize: function (width, height, dpr) {
      if (width > 0) viewW = width;
      if (height > 0) viewH = height;
      if (dpr > 0) viewDpr = dpr;
      updateTransform();
    },

    setPreset: function (id) {
      const exists = PRESETS.some(function (p) { return p.id === id; });
      if (!exists) return;
      loadPreset(id);
      traceScene();
      maybePlayCrystal(0.62);
    },

    setTool: function (id) {
      const exists = TOOLS.some(function (t) { return t.id === id; });
      if (exists) {
        activeTool = id;
        dragMode = null;
        dragTargetEl = null;
      }
    },

    setControl: function (id, val) {
      const num = Number(val);
      if (!isFinite(num)) return;
      if (id === 'dispersion') params.dispersion = clamp(num, 0.2, 2.5);
      else if (id === 'bounces') params.bounces = Math.round(clamp(num, 2, 12));
      else if (id === 'intensity') params.intensity = clamp(num, 0.3, 1.8);
      else if (id === 'spread') params.spread = clamp(num, 0.0, 1.0);
    },

    step: function (dt) {
      const safeDt = clamp(dt || 0, 0, 0.05);
      simTime += safeDt;

      // Subtle living harmonic drift on preset optical elements (paused when dragging them)
      for (let i = 0; i < elements.length; i++) {
        const el = elements[i];
        if (el.driftAmp && el !== dragTargetEl) {
          el.angle = el.baseAngle + Math.sin(simTime * el.driftFreq + el.driftPhase) * el.driftAmp;
          syncElementGeometry(el);
        }
      }

      traceScene();
      stepDust(safeDt);

      // Rate-limited audio chime when user drags/rotates and hits a new ray intersection count
      if (userInteracted && Math.abs(lastHitTotal - prevAudioHitCount) >= 2) {
        prevAudioHitCount = lastHitTotal;
        const normPitch = clamp(0.25 + (lastHitTotal % 24) / 32, 0.15, 0.92);
        maybePlayCrystal(normPitch);
      }

      // Gentle ambient modulation
      if (audioRef && typeof audioRef.updateAmbient === 'function') {
        const now = performance.now();
        if (now - lastAmbientTime > 90) {
          lastAmbientTime = now;
          const bounceNorm = clamp(lastRayTotal / 480, 0, 1);
          const dispNorm = clamp((params.dispersion - 0.2) / 2.3, 0, 1);
          audioRef.updateAmbient(bounceNorm, dispNorm);
        }
      }
    },

    render: function (ctx, width, height) {
      if (width > 0 && height > 0 && (Math.abs(width - viewW) > 0.5 || Math.abs(height - viewH) > 0.5)) {
        viewW = width;
        viewH = height;
        updateTransform();
      }
      renderBackdrop(ctx, viewW, viewH);
      renderRays(ctx);
      renderDust(ctx);
      renderElements(ctx);
      renderCreationPreview(ctx);
    },

    onPointerDown: function (x, y, button, shift) {
      const wx = sToWx(x);
      const wy = sToWy(y);
      dragStartWx = wx;
      dragStartWy = wy;
      dragPointerWx = wx;
      dragPointerWy = wy;
      userInteracted = true;

      // Right click deletes hovered element
      if (button === 2) {
        const hit = hitTest(wx, wy);
        if (hit && elements.length > 1) {
          const idx = elements.indexOf(hit.el);
          if (idx >= 0) {
            elements.splice(idx, 1);
            if (selectedElId === hit.el.id) selectedElId = null;
            if (hoverElId === hit.el.id) hoverElId = null;
            traceScene();
            maybePlayCrystal(0.28);
          }
        }
        return;
      }

      if (activeTool === 'move') {
        const hit = hitTest(wx, wy);
        if (hit) {
          const now = performance.now();
          // Double-click emitter cycles between white / fan / spectral
          if (hit.el.type === 'emitter' && lastClickElId === hit.el.id && now - lastClickTime < 340) {
            if (hit.el.mode === 'white') {
              hit.el.mode = 'fan';
              hit.el.rayCount = 3;
            } else if (hit.el.mode === 'fan') {
              hit.el.mode = 'spectral';
            } else {
              hit.el.mode = 'white';
            }
            traceScene();
            maybePlayCrystal(hit.el.mode === 'spectral' ? 0.85 : 0.58);
            lastClickTime = 0;
            return;
          }
          lastClickTime = now;
          lastClickElId = hit.el.id;

          selectedElId = hit.el.id;
          dragTargetEl = hit.el;
          dragOrigX = hit.el.x;
          dragOrigY = hit.el.y;
          dragOrigAngle = hit.el.angle;
          dragOffsetWx = hit.el.x - wx;
          dragOffsetWy = hit.el.y - wy;

          if ((hit.handle || shift) && hit.el.type !== 'lens') {
            dragMode = 'rotate';
          } else {
            dragMode = 'move';
          }
          // Capture base angle immediately so drift doesn't snap back
          hit.el.driftAmp = 0;
          hit.el.baseAngle = hit.el.angle;
        } else {
          selectedElId = null;
          dragTargetEl = null;
          dragMode = null;
        }
      } else if (activeTool === 'prism') {
        const el = makePrism(wx, wy, 0.105, 0.15, { nBase: 1.58, dispersionMul: 1.1 });
        elements.push(el);
        selectedElId = el.id;
        dragTargetEl = el;
        dragMode = 'create-prism';
        maybePlayCrystal(0.55);
      } else if (activeTool === 'mirror') {
        dragMode = 'create-mirror';
        dragTargetEl = null;
      } else if (activeTool === 'emitter') {
        const el = makeEmitter(wx, wy, Math.atan2(-wy, -wx), {
          mode: shift ? 'spectral' : 'white',
          energy: 1.05,
          width: 1.15
        });
        elements.push(el);
        selectedElId = el.id;
        dragTargetEl = el;
        dragMode = 'create-emitter';
        maybePlayCrystal(0.72);
      }
    },

    onPointerMove: function (x, y, buttons, shift) {
      const wx = sToWx(x);
      const wy = sToWy(y);
      dragPointerWx = wx;
      dragPointerWy = wy;

      if (!dragMode) {
        const hit = hitTest(wx, wy);
        hoverElId = hit ? hit.el.id : null;
        hoverHandle = hit ? hit.handle : false;
        return;
      }

      if (dragMode === 'move' && dragTargetEl) {
        if (shift && dragTargetEl.type !== 'lens') {
          dragMode = 'rotate';
        } else {
          dragTargetEl.x = clamp(wx + dragOffsetWx, -WORLD_W * 0.56, WORLD_W * 0.56);
          dragTargetEl.y = clamp(wy + dragOffsetWy, -WORLD_H * 0.56, WORLD_H * 0.56);
          syncElementGeometry(dragTargetEl);
        }
      }

      if (dragMode === 'rotate' && dragTargetEl) {
        const baseA = dragTargetEl.type === 'prism' ? Math.atan2(wy - dragTargetEl.y, wx - dragTargetEl.x) + Math.PI * 0.5
          : Math.atan2(wy - dragTargetEl.y, wx - dragTargetEl.x);
        dragTargetEl.angle = baseA;
        dragTargetEl.baseAngle = baseA;
        syncElementGeometry(dragTargetEl);
      } else if (dragMode === 'create-prism' && dragTargetEl) {
        const d = Math.hypot(wx - dragStartWx, wy - dragStartWy);
        if (d > 0.015) {
          dragTargetEl.radius = clamp(d, 0.055, 0.165);
          dragTargetEl.angle = Math.atan2(wy - dragStartWy, wx - dragStartWx) + Math.PI * 0.5;
          dragTargetEl.baseAngle = dragTargetEl.angle;
          syncElementGeometry(dragTargetEl);
        }
      } else if (dragMode === 'create-emitter' && dragTargetEl) {
        const d = Math.hypot(wx - dragStartWx, wy - dragStartWy);
        if (d > 0.012) {
          dragTargetEl.angle = Math.atan2(wy - dragStartWy, wx - dragStartWx);
          dragTargetEl.baseAngle = dragTargetEl.angle;
        }
      }
    },

    onPointerUp: function (x, y) {
      const wx = sToWx(x);
      const wy = sToWy(y);

      if (dragMode === 'create-mirror') {
        const d = Math.hypot(wx - dragStartWx, wy - dragStartWy);
        let el;
        if (d < 0.025) {
          el = makeMirror(dragStartWx - 0.11, dragStartWy, dragStartWx + 0.11, dragStartWy, { reflectivity: 0.93 });
        } else {
          el = makeMirror(dragStartWx, dragStartWy, wx, wy, { reflectivity: 0.93 });
        }
        elements.push(el);
        selectedElId = el.id;
        maybePlayCrystal(0.46);
      }

      if (dragTargetEl) {
        dragTargetEl.baseAngle = dragTargetEl.angle;
      }
      dragMode = null;
      dragTargetEl = null;
      userInteracted = false;
      traceScene();
    },

    reset: function () {
      loadPreset(activePreset);
      traceScene();
    },

    getStats: function () {
      return {
        entities: elements.length,
        metricLabel: 'Rays',
        metricValue: String(lastRayTotal),
        hint: getActiveHint()
      };
    },

    unmount: function () {
      canvasRef = null;
      audioRef = null;
      dragMode = null;
      dragTargetEl = null;
    }
  };

  window.CHRONOS_MODES.optics = OpticsMode;
})();
