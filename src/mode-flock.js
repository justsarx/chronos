/* global window */
/**
 * CHRONOS — Bioluminescence Mode (mode-flock.js)
 * Emergent spatial-hash boids murmuration, curl-like ocean current flow fields,
 * tapered comet ribbons, autonomous reef predators, nutrient spores & caustic ripples.
 * Pure vanilla ES2019+, zero external dependencies, Canvas2D.
 */
(function () {
  'use strict';

  var TWO_PI = Math.PI * 2;
  var HALF_PI = Math.PI * 0.5;
  var MAX_BOIDS = 1100;
  var TRAIL_LEN = 16;
  var MAX_PREDATORS = 4;
  var PRED_SPINE = 14;
  var MAX_SPORES = 140;
  var MAX_RINGS = 70;
  var MAX_SPARKS = 220;
  var PLANKTON_COUNT = 135;
  var WISP_COUNT = 16;
  var CELL_SIZE = 58;
  var BUCKETS = 12;

  var PRESETS = [
    { id: 'abyss', label: 'Abyssal Murmuration' },
    { id: 'reef', label: 'Predator & Prey' },
    { id: 'vortex', label: 'Aurora Whirlpool' },
    { id: 'coral', label: 'Ribbon Gardens' }
  ];

  var TOOLS = [
    { id: 'attract', label: 'Lure', hint: 'Hold to summon a warm bioluminescent lure pulling the swarm into orbiting rings' },
    { id: 'predator', label: 'Shadow', hint: 'Move or hold as an apex shadow carving luminous parting wakes through the flock' },
    { id: 'bloom', label: 'Spore Bloom', hint: 'Click or drag to burst glowing nutrient spores that flare passing creatures and chime' }
  ];

  var CONTROLS = [
    { id: 'cohesion', label: 'Cohesion', min: 0.2, max: 2.5, step: 0.05, value: 1.0, format: 'x' },
    { id: 'current', label: 'Current', min: 0.0, max: 2.0, step: 0.05, value: 0.85, format: 'x' },
    { id: 'trails', label: 'Trails', min: 0.0, max: 1.0, step: 0.05, value: 0.78, format: '%' },
    { id: 'speed', label: 'Speed', min: 0.4, max: 2.0, step: 0.05, value: 1.0, format: 'x' }
  ];

  function clamp(v, lo, hi) {
    return v < lo ? lo : (v > hi ? hi : v);
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  function rgba(r, g, b, a) {
    return 'rgba(' + (r | 0) + ',' + (g | 0) + ',' + (b | 0) + ',' + a.toFixed(3) + ')';
  }

  function lerpRGB(c0, c1, t) {
    return [
      lerp(c0[0], c1[0], t),
      lerp(c0[1], c1[1], t),
      lerp(c0[2], c1[2], t)
    ];
  }

  function sampleStops(stops, t) {
    var ct = clamp(t, 0, 1);
    var n = stops.length - 1;
    var scaled = ct * n;
    var idx = Math.floor(scaled);
    if (idx >= n) return stops[n];
    return lerpRGB(stops[idx], stops[idx + 1], scaled - idx);
  }

  function buildPaletteBuckets(stops, count) {
    var tip = new Array(count);
    var outer = new Array(count);
    var mid = new Array(count);
    var neck = new Array(count);
    var head = new Array(count);
    var core = new Array(count);
    var raw = new Array(count);
    for (var i = 0; i < count; i++) {
      var t = i / (count - 1);
      var c = sampleStops(stops, t);
      raw[i] = c;
      // Rich saturated silk bands drawn in source-over so dense murmurations keep true hue
      tip[i] = rgba(c[0], c[1], c[2], 0.095 + t * 0.095);
      outer[i] = rgba(c[0], c[1], c[2], 0.18 + t * 0.14);
      mid[i] = rgba(c[0], c[1], c[2], 0.30 + t * 0.21);
      var n = lerpRGB(c, [215, 245, 255], 0.10 + t * 0.18);
      neck[i] = rgba(n[0], n[1], n[2], 0.48 + t * 0.28);
      // Delicate additive head accent (kept saturated and restrained)
      var h = lerpRGB(c, [235, 250, 255], 0.14 + t * 0.24);
      head[i] = rgba(h[0], h[1], h[2], 0.34 + t * 0.30);
      core[i] = rgba(lerp(h[0], 255, 0.26), lerp(h[1], 255, 0.26), lerp(h[2], 255, 0.26), 0.38 + t * 0.34);
    }
    return { tip: tip, outer: outer, mid: mid, neck: neck, head: head, core: core, raw: raw };
  }

  var PALETTES = {
    abyss: [
      buildPaletteBuckets([
        [8, 96, 118],     // deep abyssal teal
        [12, 158, 194],   // pelagic cyan
        [34, 211, 238],   // electric biolum cyan
        [82, 162, 246],   // deep cerulean
        [139, 116, 246],  // twilight indigo-violet
        [192, 132, 252]   // luminous orchid crest (saturated, not white)
      ], BUCKETS)
    ],
    reef: [
      buildPaletteBuckets([
        [10, 92, 148],    // deep pelagic sapphire
        [14, 146, 206],   // ocean cerulean
        [38, 196, 238],   // bright reef cyan
        [118, 216, 248],  // shimmering silver-aqua
        [196, 236, 252]   // startled ice-silver flash
      ], BUCKETS)
    ],
    vortex: [
      buildPaletteBuckets([
        [5, 112, 98],     // deep aurora jade
        [16, 185, 152],   // luminous emerald
        [34, 211, 238],   // electric cyan
        [99, 128, 248],   // polar indigo
        [167, 112, 250],  // aurora violet
        [232, 96, 168]    // magenta crest shimmer
      ], BUCKETS)
    ],
    coral: [
      // Species 0: deep cyan & electric aqua
      buildPaletteBuckets([
        [6, 98, 134],
        [14, 166, 204],
        [34, 211, 238],
        [132, 234, 248]
      ], BUCKETS),
      // Species 1: bioluminescent coral & rose-amber
      buildPaletteBuckets([
        [168, 24, 68],
        [225, 58, 92],
        [248, 112, 102],
        [252, 178, 134]
      ], BUCKETS),
      // Species 2: amethyst violet & vivid orchid
      buildPaletteBuckets([
        [86, 36, 188],
        [128, 76, 236],
        [176, 112, 250],
        [222, 164, 254]
      ], BUCKETS)
    ]
  };

  function makeGlowSprite(size, innerR, innerG, innerB, midR, midG, midB, coreAlpha) {
    if (typeof document === 'undefined') return null;
    var c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    var gctx = c.getContext('2d');
    var half = size * 0.5;
    var grad = gctx.createRadialGradient(half, half, 0, half, half, half);
    grad.addColorStop(0.0, 'rgba(255,255,255,' + (coreAlpha || 0.9) + ')');
    grad.addColorStop(0.18, rgba(innerR, innerG, innerB, 0.72));
    grad.addColorStop(0.45, rgba(midR, midG, midB, 0.24));
    grad.addColorStop(0.75, rgba(midR, midG, midB, 0.05));
    grad.addColorStop(1.0, rgba(midR, midG, midB, 0.0));
    gctx.fillStyle = grad;
    gctx.fillRect(0, 0, size, size);
    return c;
  }

  // Shared simulation state
  var state = {
    canvas: null,
    ctx: null,
    audio: null,
    width: 1280,
    height: 720,
    dpr: 1,
    preset: 'abyss',
    tool: 'attract',
    time: 0,
    count: 1000,
    controls: {
      cohesion: 1.0,
      current: 0.85,
      trails: 0.78,
      speed: 1.0
    },
    pointer: {
      x: 640,
      y: 360,
      px: 640,
      py: 360,
      vx: 0,
      vy: 0,
      inside: false,
      down: false,
      button: 0,
      shift: false,
      strength: 0,
      lastSporeTime: -1,
      trail: []
    },
    // Cached telemetry
    avgSpeed: 0,
    avgDensity: 0,
    avgAlignment: 0,
    // Rate limits
    lastPluckTime: -1,
    lastAmbientTime: -1,
    pluckSeq: 0,
    ambientSporeTimer: 0,
    // Cached offscreen assets
    bgCanvas: null,
    bgW: 0,
    bgH: 0,
    bgPreset: '',
    sprites: null
  };

  // Boid typed arrays (zero per-frame allocations)
  var bx = new Float32Array(MAX_BOIDS);
  var by = new Float32Array(MAX_BOIDS);
  var bvx = new Float32Array(MAX_BOIDS);
  var bvy = new Float32Array(MAX_BOIDS);
  var bax = new Float32Array(MAX_BOIDS);
  var bay = new Float32Array(MAX_BOIDS);
  var bspecies = new Uint8Array(MAX_BOIDS);
  var bphase = new Float32Array(MAX_BOIDS);
  var bsize = new Float32Array(MAX_BOIDS);
  var benergy = new Float32Array(MAX_BOIDS);
  var bdensity = new Float32Array(MAX_BOIDS);
  var bhueShift = new Float32Array(MAX_BOIDS);
  var bbucket = new Uint16Array(MAX_BOIDS); // species * BUCKETS + bucketIdx

  // Ring-buffer trail history per boid
  var tx = new Float32Array(MAX_BOIDS * TRAIL_LEN);
  var ty = new Float32Array(MAX_BOIDS * TRAIL_LEN);
  var thead = new Uint8Array(MAX_BOIDS);
  var trailAccum = 0;

  // Spatial-hash grid (intrusive linked list)
  var gridCols = 1;
  var gridRows = 1;
  var gridHead = new Int32Array(1);
  var gridNext = new Int32Array(MAX_BOIDS);

  // Batching linked lists per (species * BUCKETS + bucketIdx)
  var MAX_BATCHES = 3 * BUCKETS;
  var batchHead = new Int32Array(MAX_BATCHES);
  var batchNext = new Int32Array(MAX_BOIDS);

  // Autonomous predators (for 'reef' preset)
  var predators = [];
  var predCount = 0;

  // Nutrient spores
  var spores = [];
  // Expanding caustic shimmer rings
  var rings = [];
  // Radial spark motes from spore feeding
  var sparks = [];
  // Ambient drifting plankton / marine snow
  var plankton = [];
  // Faint harmonic current wisps
  var wisps = [];

  function ensureSprites() {
    if (state.sprites || typeof document === 'undefined') return;
    state.sprites = {
      cyan: makeGlowSprite(64, 56, 232, 250, 14, 165, 212, 0.92),
      teal: makeGlowSprite(64, 45, 212, 191, 13, 148, 136, 0.85),
      violet: makeGlowSprite(64, 192, 132, 252, 124, 58, 237, 0.88),
      coral: makeGlowSprite(96, 255, 118, 110, 225, 29, 72, 0.95),
      amber: makeGlowSprite(96, 253, 210, 112, 245, 158, 11, 0.92),
      emerald: makeGlowSprite(64, 110, 231, 183, 16, 185, 129, 0.90),
      spore: makeGlowSprite(48, 254, 240, 138, 52, 211, 153, 0.96),
      shadow: makeGlowSprite(96, 251, 113, 133, 190, 18, 60, 0.65)
    };
  }

  function rebuildGrid() {
    gridCols = Math.max(1, Math.ceil(state.width / CELL_SIZE));
    gridRows = Math.max(1, Math.ceil(state.height / CELL_SIZE));
    var needed = gridCols * gridRows;
    if (gridHead.length < needed) {
      gridHead = new Int32Array(needed);
    }
  }

  function buildBackground() {
    if (typeof document === 'undefined') return;
    var w = Math.max(64, Math.round(state.width));
    var h = Math.max(64, Math.round(state.height));
    if (state.bgCanvas && state.bgW === w && state.bgH === h && state.bgPreset === state.preset) {
      return;
    }
    var c = state.bgCanvas || document.createElement('canvas');
    c.width = w;
    c.height = h;
    var g = c.getContext('2d');

    // Deep-ocean base (#030812)
    g.fillStyle = '#030812';
    g.fillRect(0, 0, w, h);

    // Abyssal vertical water-column gradient
    var col = g.createLinearGradient(0, 0, 0, h);
    if (state.preset === 'reef') {
      col.addColorStop(0.0, 'rgba(10, 40, 68, 0.42)');
      col.addColorStop(0.35, 'rgba(4, 18, 36, 0.25)');
      col.addColorStop(1.0, 'rgba(2, 6, 14, 0.65)');
    } else if (state.preset === 'vortex') {
      col.addColorStop(0.0, 'rgba(6, 36, 46, 0.40)');
      col.addColorStop(0.5, 'rgba(14, 18, 44, 0.28)');
      col.addColorStop(1.0, 'rgba(2, 5, 14, 0.68)');
    } else if (state.preset === 'coral') {
      col.addColorStop(0.0, 'rgba(22, 16, 46, 0.36)');
      col.addColorStop(0.45, 'rgba(6, 20, 38, 0.24)');
      col.addColorStop(1.0, 'rgba(4, 6, 16, 0.68)');
    } else {
      col.addColorStop(0.0, 'rgba(8, 34, 54, 0.44)');
      col.addColorStop(0.45, 'rgba(4, 16, 32, 0.22)');
      col.addColorStop(1.0, 'rgba(1, 5, 12, 0.72)');
    }
    g.fillStyle = col;
    g.fillRect(0, 0, w, h);

    // Subtle deep radial caustic pool
    var cx = w * 0.5;
    var cy = h * 0.42;
    var maxR = Math.max(w, h) * 0.72;
    var glow = g.createRadialGradient(cx, cy, maxR * 0.04, cx, cy, maxR);
    if (state.preset === 'vortex') {
      glow.addColorStop(0.0, 'rgba(16, 98, 108, 0.16)');
      glow.addColorStop(0.48, 'rgba(44, 34, 96, 0.10)');
      glow.addColorStop(1.0, 'rgba(0, 0, 0, 0.42)');
    } else if (state.preset === 'coral') {
      glow.addColorStop(0.0, 'rgba(30, 56, 86, 0.14)');
      glow.addColorStop(0.55, 'rgba(56, 20, 62, 0.09)');
      glow.addColorStop(1.0, 'rgba(0, 0, 0, 0.45)');
    } else if (state.preset === 'reef') {
      glow.addColorStop(0.0, 'rgba(14, 92, 126, 0.18)');
      glow.addColorStop(0.5, 'rgba(12, 46, 72, 0.08)');
      glow.addColorStop(1.0, 'rgba(0, 0, 0, 0.44)');
    } else {
      glow.addColorStop(0.0, 'rgba(14, 96, 120, 0.18)');
      glow.addColorStop(0.45, 'rgba(32, 42, 92, 0.10)');
      glow.addColorStop(1.0, 'rgba(0, 0, 0, 0.48)');
    }
    g.fillStyle = glow;
    g.fillRect(0, 0, w, h);

    // Subtle corner caustic vignette
    var vig = g.createRadialGradient(w * 0.5, h * 0.5, Math.min(w, h) * 0.34, w * 0.5, h * 0.5, Math.max(w, h) * 0.78);
    vig.addColorStop(0.0, 'rgba(0,0,0,0)');
    vig.addColorStop(1.0, 'rgba(1,4,10,0.58)');
    g.fillStyle = vig;
    g.fillRect(0, 0, w, h);

    state.bgCanvas = c;
    state.bgW = w;
    state.bgH = h;
    state.bgPreset = state.preset;
  }

  function resetBoidTrail(i, x, y, vx, vy) {
    var base = i * TRAIL_LEN;
    var spd = Math.hypot(vx, vy) || 1;
    var dx = (vx / spd) * 2.6;
    var dy = (vy / spd) * 2.6;
    for (var k = 0; k < TRAIL_LEN; k++) {
      tx[base + k] = x - dx * (TRAIL_LEN - 1 - k);
      ty[base + k] = y - dy * (TRAIL_LEN - 1 - k);
    }
    thead[i] = TRAIL_LEN - 1;
  }

  function seedPlankton() {
    plankton.length = 0;
    var w = state.width;
    var h = state.height;
    for (var i = 0; i < PLANKTON_COUNT; i++) {
      var depth = Math.random();
      plankton.push({
        x: Math.random() * w,
        y: Math.random() * h,
        depth: 0.3 + depth * 0.9,
        size: 0.7 + depth * 1.6,
        phase: Math.random() * TWO_PI,
        alpha: 0.14 + depth * 0.34,
        hue: i % 5 === 0 ? 2 : (i % 3 === 0 ? 1 : 0) // 0 cyan, 1 emerald/teal, 2 violet
      });
    }
  }

  function seedWisps() {
    wisps.length = 0;
    var w = state.width;
    var h = state.height;
    for (var i = 0; i < WISP_COUNT; i++) {
      var sx = Math.random() * w;
      var sy = Math.random() * h;
      var pts = [];
      for (var k = 0; k < 10; k++) {
        pts.push({ x: sx, y: sy });
      }
      wisps.push({
        x: sx,
        y: sy,
        pts: pts,
        life: Math.random() * 5,
        maxLife: 4.5 + Math.random() * 4.5,
        width: 1.0 + Math.random() * 1.8
      });
    }
  }

  function spawnSpore(x, y, vx, vy, energy) {
    if (spores.length >= MAX_SPORES) {
      spores.shift();
    }
    spores.push({
      x: x,
      y: y,
      vx: vx || 0,
      vy: vy || 0,
      life: 16 + Math.random() * 12,
      maxLife: 28,
      radius: 4.2 + Math.random() * 2.8,
      phase: Math.random() * TWO_PI,
      energy: energy || 1.0,
      hue: Math.random() < 0.6 ? 0 : (Math.random() < 0.5 ? 1 : 2) // 0 gold-mint, 1 cyan, 2 peach-coral
    });
  }

  function spawnRing(x, y, maxR, kind) {
    if (rings.length >= MAX_RINGS) {
      rings.shift();
    }
    rings.push({
      x: x,
      y: y,
      r: 4,
      maxR: maxR || 54,
      life: 0,
      duration: kind === 'lure' ? 1.1 : (kind === 'predator' ? 0.95 : 0.85),
      kind: kind || 'spore'
    });
  }

  function spawnSparks(x, y, count, colorIdx) {
    for (var i = 0; i < count; i++) {
      if (sparks.length >= MAX_SPARKS) {
        sparks.shift();
      }
      var ang = Math.random() * TWO_PI;
      var spd = 28 + Math.random() * 96;
      sparks.push({
        x: x,
        y: y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd,
        life: 0,
        duration: 0.45 + Math.random() * 0.55,
        size: 1.2 + Math.random() * 2.0,
        colorIdx: colorIdx || 0
      });
    }
  }

  function initPredators() {
    predators.length = 0;
    predCount = state.preset === 'reef' ? MAX_PREDATORS : 0;
    var w = state.width;
    var h = state.height;
    for (var p = 0; p < predCount; p++) {
      var ang = (p / predCount) * TWO_PI + 0.4;
      var px = w * 0.5 + Math.cos(ang) * w * 0.24;
      var py = h * 0.5 + Math.sin(ang) * h * 0.24;
      var vx = -Math.sin(ang) * 145;
      var vy = Math.cos(ang) * 145;
      var spineX = new Float32Array(PRED_SPINE);
      var spineY = new Float32Array(PRED_SPINE);
      for (var s = 0; s < PRED_SPINE; s++) {
        spineX[s] = px - (vx / 145) * s * 6.5;
        spineY[s] = py - (vy / 145) * s * 6.5;
      }
      predators.push({
        x: px,
        y: py,
        vx: vx,
        vy: vy,
        ax: 0,
        ay: 0,
        spineX: spineX,
        spineY: spineY,
        phase: Math.random() * TWO_PI,
        huntPhase: p * 1.65,
        energy: 0.5
      });
    }
  }

  function initEcosystem() {
    var w = state.width;
    var h = state.height;
    var preset = state.preset;
    spores.length = 0;
    rings.length = 0;
    sparks.length = 0;
    state.pointer.trail.length = 0;
    state.time = 0;
    trailAccum = 0;

    if (preset === 'abyss') {
      state.count = 1000;
    } else if (preset === 'reef') {
      state.count = 960;
    } else if (preset === 'vortex') {
      state.count = 1000;
    } else if (preset === 'coral') {
      state.count = 1020;
    } else {
      state.count = 1000;
    }

    var n = state.count;
    for (var i = 0; i < n; i++) {
      var x, y, vx, vy, sp = 0;
      if (preset === 'abyss') {
        // Two graceful sweeping murmuration streams
        var stream = i % 2;
        var u = Math.random();
        x = u * w;
        y = h * (stream === 0 ? 0.36 : 0.64) + Math.sin(u * TWO_PI * 1.2 + stream * Math.PI) * h * 0.14 + (Math.random() - 0.5) * h * 0.18;
        var ang = (stream === 0 ? 0.18 : Math.PI - 0.18) + (Math.random() - 0.5) * 0.55;
        var spd = 95 + Math.random() * 65;
        vx = Math.cos(ang) * spd;
        vy = Math.sin(ang) * spd;
      } else if (preset === 'reef') {
        // Cohesive shimmering school ribbon
        var band = i < n * 0.55 ? 0 : 1;
        var rx = band === 0 ? w * 0.32 : w * 0.68;
        var ry = band === 0 ? h * 0.44 : h * 0.56;
        var r = Math.sqrt(Math.random()) * Math.min(w, h) * 0.22;
        var theta = Math.random() * TWO_PI;
        x = rx + Math.cos(theta) * r * 1.25;
        y = ry + Math.sin(theta) * r * 0.72;
        var rAng = (band === 0 ? 0.08 : Math.PI + 0.08) + (Math.random() - 0.5) * 0.4;
        var rSpd = 108 + Math.random() * 48;
        vx = Math.cos(rAng) * rSpd;
        vy = Math.sin(rAng) * rSpd;
      } else if (preset === 'vortex') {
        // Seed around the twin counter-rotating aurora vortices
        var eye = i % 2;
        var cx = w * (eye === 0 ? 0.31 : 0.69);
        var cy = h * 0.50;
        var vr = 42 + Math.sqrt(Math.random()) * Math.min(w, h) * 0.31;
        var va = Math.random() * TWO_PI;
        x = cx + Math.cos(va) * vr;
        y = cy + Math.sin(va) * vr;
        var dir = eye === 0 ? 1 : -1;
        var vSpd = 105 + Math.random() * 58;
        vx = -Math.sin(va) * dir * vSpd;
        vy = Math.cos(va) * dir * vSpd;
      } else {
        // 'coral': 3 braided species rivers
        sp = i % 3;
        var cu = Math.random();
        var bandY = h * (0.28 + sp * 0.22);
        var wave = Math.sin(cu * TWO_PI * 1.5 + sp * (TWO_PI / 3)) * h * 0.095;
        x = cu * w;
        y = bandY + wave + (Math.random() - 0.5) * h * 0.08;
        var cAng = Math.cos(cu * TWO_PI * 1.5 + sp * (TWO_PI / 3)) * 0.38 + (sp === 1 ? Math.PI : 0);
        var cSpd = 100 + Math.random() * 52;
        vx = Math.cos(cAng) * cSpd;
        vy = Math.sin(cAng) * cSpd;
      }

      bx[i] = ((x % w) + w) % w;
      by[i] = ((y % h) + h) % h;
      bvx[i] = vx;
      bvy[i] = vy;
      bax[i] = 0;
      bay[i] = 0;
      bspecies[i] = sp;
      bphase[i] = Math.random() * TWO_PI;
      bsize[i] = 0.78 + Math.random() * 0.62;
      benergy[i] = 0.08 + Math.random() * 0.16;
      bdensity[i] = 0.3;
      bhueShift[i] = (Math.random() - 0.5) * 0.16;
      bbucket[i] = sp * BUCKETS;
      resetBoidTrail(i, bx[i], by[i], vx, vy);
    }

    initPredators();

    // Seed a handful of subtle ambient nutrient spores so the ecosystem glimmers right away
    var ambientSpores = preset === 'reef' ? 5 : 8;
    for (var s = 0; s < ambientSpores; s++) {
      spawnSpore(
        w * (0.14 + Math.random() * 0.72),
        h * (0.16 + Math.random() * 0.68),
        (Math.random() - 0.5) * 14,
        (Math.random() - 0.5) * 14,
        0.9
      );
    }

    seedPlankton();
    seedWisps();
    rebuildGrid();
    buildBackground();
  }

  // Analytical curl-like ocean current flow field (smooth, incompressible, zero grid artifacts)
  var flowOutX = 0;
  var flowOutY = 0;
  function sampleFlow(x, y, t, species) {
    var w = state.width || 1280;
    var h = state.height || 720;
    var nx = x / w;
    var ny = y / h;
    var preset = state.preset;

    if (preset === 'abyss') {
      var kx = 4.2, ky = 3.4;
      var s1 = Math.cos(nx * kx + t * 0.22 + Math.sin(ny * 2.4 - t * 0.14) * 0.85);
      var s2 = Math.sin(ny * ky - t * 0.18 + Math.cos(nx * 2.6 + t * 0.12) * 0.9);
      var fx = Math.cos(ny * 3.1 + t * 0.16) * 0.65 + s1 * 0.45 + Math.sin(nx * 2.2 - ny * 2.8 + t * 0.15) * 0.35;
      var fy = -Math.sin(nx * 3.6 - t * 0.19) * 0.55 + s2 * 0.42 + Math.cos(nx * 2.5 + ny * 2.3 - t * 0.14) * 0.3;
      // Gentle elliptical centering river so ribbons sweep visibly across the frame
      var dxC = nx - 0.5;
      var dyC = ny - 0.5;
      fx += -dyC * 0.68 - dxC * 0.22;
      fy += dxC * 0.42 - dyC * 0.36;
      flowOutX = fx * 86;
      flowOutY = fy * 86;
      return;
    }

    if (preset === 'reef') {
      var tideX = 0.72 + Math.sin(ny * 4.5 + t * 0.32) * 0.35;
      var tideY = Math.cos(nx * 4.2 - t * 0.28) * 0.48 + Math.sin(ny * 3.0 + t * 0.2) * 0.22;
      var rdx = nx - 0.5;
      var rdy = ny - 0.5;
      flowOutX = (tideX - rdx * 0.28) * 58;
      flowOutY = (tideY - rdy * 0.52) * 58;
      return;
    }

    if (preset === 'vortex') {
      // Twin counter-rotating Lamb-Oseen harmonic aurora vortices with slow orbital breathing
      var drift = Math.sin(t * 0.22) * 0.04;
      var lift = Math.cos(t * 0.18) * 0.05;
      var c1x = (0.31 + drift) * w;
      var c1y = (0.50 + lift) * h;
      var c2x = (0.69 - drift) * w;
      var c2y = (0.50 - lift) * h;
      var scaleR = Math.min(w, h) * 0.27;
      var coreR2 = scaleR * scaleR * 0.18;
      var outerR2 = scaleR * scaleR * 2.2;

      var d1x = x - c1x;
      var d1y = y - c1y;
      var r1Sq = d1x * d1x + d1y * d1y + 1;
      var r1 = Math.sqrt(r1Sq);
      var env1 = 1.0 / (1.0 + r1Sq / outerR2);
      var core1 = 1.0 - Math.exp(-r1Sq / coreR2);
      var tang1 = 132 * env1 * (core1 / (r1 / (scaleR * 0.48) + 0.55));
      var ring1 = (scaleR * 0.60 - r1) * 0.34 * env1;

      var d2x = x - c2x;
      var d2y = y - c2y;
      var r2Sq = d2x * d2x + d2y * d2y + 1;
      var r2 = Math.sqrt(r2Sq);
      var env2 = 1.0 / (1.0 + r2Sq / outerR2);
      var core2 = 1.0 - Math.exp(-r2Sq / coreR2);
      var tang2 = -132 * env2 * (core2 / (r2 / (scaleR * 0.48) + 0.55));
      var ring2 = (scaleR * 0.60 - r2) * 0.34 * env2;

      var vx1 = (-d1y * tang1 + d1x * ring1) / r1;
      var vy1 = (d1x * tang1 + d1y * ring1) / r1;
      var vx2 = (-d2y * tang2 + d2x * ring2) / r2;
      var vy2 = (d2x * tang2 + d2y * ring2) / r2;

      // Subtle harmonic curl bridge so creatures gracefully exchange between twin whirlpools
      var curlX = Math.sin(ny * 4.8 + t * 0.25) * 20;
      var curlY = Math.cos(nx * 4.8 - t * 0.21) * 18;

      flowOutX = vx1 + vx2 + curlX;
      flowOutY = vy1 + vy2 + curlY;
      return;
    }

    // 'coral': 3 braided harmonic ribbons flowing across the canvas
    var phaseOff = species * (TWO_PI / 3);
    var dirSign = species === 1 ? -1 : 1;
    var targetY = 0.5 + Math.sin(nx * TWO_PI * 1.15 + t * 0.35 + phaseOff) * 0.24;
    var slopeY = Math.cos(nx * TWO_PI * 1.15 + t * 0.35 + phaseOff) * 0.24 * TWO_PI * 1.15 * dirSign;
    var guideX = dirSign * 1.18 + Math.sin(ny * 3.8 + t * 0.24 + phaseOff) * 0.16;
    var guideY = slopeY * 0.44 + (targetY - ny) * 1.55;
    flowOutX = guideX * 74;
    flowOutY = guideY * 74;
  }

  function triggerPluck(yNorm, vel) {
    var audio = state.audio;
    if (!audio || typeof audio.playNote !== 'function') return;
    if (state.time - state.lastPluckTime < 0.115) return;
    state.lastPluckTime = state.time;
    state.pluckSeq = (state.pluckSeq + 1) % 7;
    // Blend spore height with gentle harmonic step so clusters cascade musically
    var pitch = clamp(0.18 + (1.0 - clamp(yNorm, 0, 1)) * 0.62 + (state.pluckSeq % 3) * 0.055, 0.05, 0.96);
    var v = clamp(vel || 0.55, 0.18, 0.88);
    audio.playNote(pitch, v, 'pluck');
  }

  function stepPredators(dt, speedMul) {
    var w = state.width;
    var h = state.height;
    var n = state.count;
    for (var p = 0; p < predCount; p++) {
      var pr = predators[p];
      pr.phase += dt * 7.2 * speedMul;
      pr.huntPhase += dt * 0.42;

      // Sample centroid of a rotating slice of prey boids (fast O(1) chase target!)
      var cx = 0, cy = 0, cnt = 0;
      var start = ((p * 211 + Math.floor(state.time * 17)) % n);
      for (var s = 0; s < 26; s++) {
        var idx = (start + s * 7) % n;
        var dx = bx[idx] - pr.x;
        var dy = by[idx] - pr.y;
        // Shortest toroidal delta
        if (dx > w * 0.5) dx -= w; else if (dx < -w * 0.5) dx += w;
        if (dy > h * 0.5) dy -= h; else if (dy < -h * 0.5) dy += h;
        var d2 = dx * dx + dy * dy;
        if (d2 < 340 * 340) {
          cx += dx;
          cy += dy;
          cnt++;
        }
      }

      var fx = Math.cos(pr.huntPhase * 1.3 + p * 2.1) * 90;
      var fy = Math.sin(pr.huntPhase * 1.7 + p * 1.4) * 90;
      if (cnt > 0) {
        cx /= cnt;
        cy /= cnt;
        var cd = Math.hypot(cx, cy) || 1;
        fx += (cx / cd) * 265;
        fy += (cy / cd) * 265;
      }

      // Keep predators nicely separated from one another
      for (var q = 0; q < predCount; q++) {
        if (q === p) continue;
        var other = predators[q];
        var sx = pr.x - other.x;
        var sy = pr.y - other.y;
        if (sx > w * 0.5) sx -= w; else if (sx < -w * 0.5) sx += w;
        if (sy > h * 0.5) sy -= h; else if (sy < -h * 0.5) sy += h;
        var sd2 = sx * sx + sy * sy;
        if (sd2 < 180 * 180 && sd2 > 1) {
          var sd = Math.sqrt(sd2);
          var push = (1.0 - sd / 180) * 320;
          fx += (sx / sd) * push;
          fy += (sy / sd) * push;
        }
      }

      // Soft steering away from extreme edges
      var margin = 76;
      if (pr.x < margin) fx += (margin - pr.x) * 4.5;
      else if (pr.x > w - margin) fx -= (pr.x - (w - margin)) * 4.5;
      if (pr.y < margin) fy += (margin - pr.y) * 4.5;
      else if (pr.y > h - margin) fy -= (pr.y - (h - margin)) * 4.5;

      // Also steer respectfully around interactive shadow pointer if active
      if (state.tool === 'predator' && state.pointer.strength > 0.2) {
        var pdx = pr.x - state.pointer.x;
        var pdy = pr.y - state.pointer.y;
        var pd2 = pdx * pdx + pdy * pdy;
        if (pd2 < 160 * 160 && pd2 > 1) {
          var pd = Math.sqrt(pd2);
          fx += (pdx / pd) * 280 * state.pointer.strength;
          fy += (pdy / pd) * 280 * state.pointer.strength;
        }
      }

      pr.vx += fx * dt;
      pr.vy += fy * dt;

      var maxSpd = (188 + Math.sin(pr.huntPhase * 2.1) * 30) * speedMul;
      var minSpd = 112 * speedMul;
      var spd = Math.hypot(pr.vx, pr.vy) || 1;
      if (spd > maxSpd) {
        pr.vx = (pr.vx / spd) * maxSpd;
        pr.vy = (pr.vy / spd) * maxSpd;
      } else if (spd < minSpd) {
        pr.vx = (pr.vx / spd) * minSpd;
        pr.vy = (pr.vy / spd) * minSpd;
      }

      pr.x += pr.vx * dt;
      pr.y += pr.vy * dt;

      // Soft wrap
      var wrapped = false;
      if (pr.x < -30) { pr.x += w + 60; wrapped = true; }
      else if (pr.x > w + 30) { pr.x -= w + 60; wrapped = true; }
      if (pr.y < -30) { pr.y += h + 60; wrapped = true; }
      else if (pr.y > h + 30) { pr.y -= h + 60; wrapped = true; }

      if (wrapped) {
        for (var rs = 0; rs < PRED_SPINE; rs++) {
          pr.spineX[rs] = pr.x;
          pr.spineY[rs] = pr.y;
        }
      } else {
        // Serpentine articulated spine follow
        pr.spineX[0] = pr.x;
        pr.spineY[0] = pr.y;
        var segLen = 6.2;
        for (var sIdx = 1; sIdx < PRED_SPINE; sIdx++) {
          var prevX = pr.spineX[sIdx - 1];
          var prevY = pr.spineY[sIdx - 1];
          var dxS = pr.spineX[sIdx] - prevX;
          var dyS = pr.spineY[sIdx] - prevY;
          var dist = Math.hypot(dxS, dyS) || 0.001;
          // Sinusoidal swimming undulation perpendicular to spine segment
          var invD = 1 / dist;
          var nxS = -dyS * invD;
          var nyS = dxS * invD;
          var amp = (sIdx / PRED_SPINE) * 1.45;
          var sway = Math.sin(pr.phase - sIdx * 0.58) * amp * dt * 20;
          pr.spineX[sIdx] = prevX + dxS * invD * segLen + nxS * sway;
          pr.spineY[sIdx] = prevY + dyS * invD * segLen + nyS * sway;
        }
      }

      pr.energy = lerp(pr.energy, clamp((spd - minSpd) / (maxSpd - minSpd + 1), 0.25, 1), dt * 3);
    }
  }

  function stepSporesAndEffects(dt, speedMul) {
    var w = state.width;
    var h = state.height;
    var curStr = state.controls.current;

    // Gentle organic replenishment so ambient ecosystems stay alive
    state.ambientSporeTimer += dt;
    if (state.ambientSporeTimer > 3.6 && spores.length < 7) {
      state.ambientSporeTimer = 0;
      spawnSpore(
        w * (0.1 + Math.random() * 0.8),
        h * (0.14 + Math.random() * 0.72),
        (Math.random() - 0.5) * 16,
        (Math.random() - 0.5) * 16,
        0.95
      );
    }

    for (var i = spores.length - 1; i >= 0; i--) {
      var sp = spores[i];
      sp.life -= dt;
      sp.phase += dt * 3.8;
      if (sp.life <= 0) {
        spores.splice(i, 1);
        continue;
      }
      sampleFlow(sp.x, sp.y, state.time, 0);
      sp.vx = lerp(sp.vx, flowOutX * 0.34 * curStr, dt * 1.4);
      sp.vy = lerp(sp.vy, flowOutY * 0.34 * curStr, dt * 1.4);
      sp.x += sp.vx * dt * speedMul;
      sp.y += sp.vy * dt * speedMul;
      if (sp.x < -12) sp.x += w + 24;
      else if (sp.x > w + 12) sp.x -= w + 24;
      if (sp.y < -12) sp.y += h + 24;
      else if (sp.y > h + 12) sp.y -= h + 24;
    }

    for (var r = rings.length - 1; r >= 0; r--) {
      var rg = rings[r];
      rg.life += dt;
      if (rg.life >= rg.duration) {
        rings.splice(r, 1);
        continue;
      }
      var rt = rg.life / rg.duration;
      // Smooth ease-out expansion
      rg.r = 4 + (rg.maxR - 4) * (1 - Math.pow(1 - rt, 2.4));
    }

    for (var k = sparks.length - 1; k >= 0; k--) {
      var sk = sparks[k];
      sk.life += dt;
      if (sk.life >= sk.duration) {
        sparks.splice(k, 1);
        continue;
      }
      sk.x += sk.vx * dt;
      sk.y += sk.vy * dt;
      sk.vx *= 0.94;
      sk.vy *= 0.94;
    }

    // Drift ambient plankton on the same current field
    for (var m = 0; m < plankton.length; m++) {
      var pl = plankton[m];
      pl.phase += dt * (1.2 + pl.depth * 1.1);
      sampleFlow(pl.x, pl.y, state.time, pl.hue);
      pl.x += flowOutX * dt * 0.28 * pl.depth * (0.35 + curStr * 0.65) * speedMul;
      pl.y += flowOutY * dt * 0.28 * pl.depth * (0.35 + curStr * 0.65) * speedMul;
      if (pl.x < 0) pl.x += w; else if (pl.x >= w) pl.x -= w;
      if (pl.y < 0) pl.y += h; else if (pl.y >= h) pl.y -= h;
    }

    // Subtle ocean current streamline wisps
    for (var wi = 0; wi < wisps.length; wi++) {
      var ws = wisps[wi];
      ws.life += dt;
      if (ws.life >= ws.maxLife) {
        ws.life = 0;
        ws.maxLife = 4.5 + Math.random() * 4.5;
        ws.x = Math.random() * w;
        ws.y = Math.random() * h;
        for (var rp = 0; rp < ws.pts.length; rp++) {
          ws.pts[rp].x = ws.x;
          ws.pts[rp].y = ws.y;
        }
        continue;
      }
      sampleFlow(ws.x, ws.y, state.time, wi % 3);
      var nx = ws.x + flowOutX * dt * 1.25 * (0.35 + curStr * 0.65) * speedMul;
      var ny = ws.y + flowOutY * dt * 1.25 * (0.35 + curStr * 0.65) * speedMul;
      if (nx < 0 || nx > w || ny < 0 || ny > h) {
        ws.life = ws.maxLife;
        continue;
      }
      ws.x = nx;
      ws.y = ny;
      for (var tp = ws.pts.length - 1; tp > 0; tp--) {
        ws.pts[tp].x = ws.pts[tp - 1].x;
        ws.pts[tp].y = ws.pts[tp - 1].y;
      }
      ws.pts[0].x = ws.x;
      ws.pts[0].y = ws.y;
    }
  }

  function step(rawDt) {
    if (!rawDt || rawDt <= 0) return;
    var dt = rawDt > 0.05 ? 0.05 : rawDt;
    var speedMul = state.controls.speed;
    var cohesionCtrl = state.controls.cohesion;
    var currentCtrl = state.controls.current;
    var w = state.width;
    var h = state.height;
    var n = state.count;
    var preset = state.preset;
    var isCoral = preset === 'coral';
    var isVortex = preset === 'vortex';
    var isReef = preset === 'reef';

    state.time += dt * speedMul;

    // Smooth pointer velocity & interactive aura strength
    var ptr = state.pointer;
    var wantStrength = 0;
    if (state.tool === 'attract') {
      wantStrength = ptr.down ? 1.0 : (ptr.inside ? 0.14 : 0);
    } else if (state.tool === 'predator') {
      wantStrength = ptr.down ? 1.0 : (ptr.inside ? 0.72 : 0);
    } else if (state.tool === 'bloom') {
      wantStrength = ptr.down ? 0.6 : 0;
    }
    ptr.strength = lerp(ptr.strength, wantStrength, Math.min(1, dt * 10));
    ptr.vx = lerp(ptr.vx, (ptr.x - ptr.px) / Math.max(dt, 0.008), 0.35);
    ptr.vy = lerp(ptr.vy, (ptr.y - ptr.py) / Math.max(dt, 0.008), 0.35);
    ptr.px = ptr.x;
    ptr.py = ptr.y;

    // Keep short ribbon wake behind shadow pointer
    if (state.tool === 'predator' && ptr.strength > 0.15) {
      ptr.trail.unshift({ x: ptr.x, y: ptr.y });
      if (ptr.trail.length > 14) ptr.trail.pop();
    } else if (ptr.trail.length > 0) {
      ptr.trail.pop();
    }

    // Continuous spore scattering while dragging bloom tool
    if (state.tool === 'bloom' && ptr.down && state.time - ptr.lastSporeTime > 0.075) {
      ptr.lastSporeTime = state.time;
      var burst = Math.random() < 0.5 ? 2 : 1;
      for (var sb = 0; sb < burst; sb++) {
        spawnSpore(
          ptr.x + (Math.random() - 0.5) * 24,
          ptr.y + (Math.random() - 0.5) * 24,
          ptr.vx * 0.12 + (Math.random() - 0.5) * 32,
          ptr.vy * 0.12 + (Math.random() - 0.5) * 32,
          1.15
        );
      }
      spawnRing(ptr.x, ptr.y, 44, 'spore');
    }

    // Update predators first so prey flee smoothly against their current positions
    stepPredators(dt, speedMul);

    // 1. Rebuild spatial-hash grid (zero allocations!)
    var totalCells = gridCols * gridRows;
    for (var c = 0; c < totalCells; c++) {
      gridHead[c] = -1;
    }
    var invCell = 1 / CELL_SIZE;
    for (var i = 0; i < n; i++) {
      var cx = (bx[i] * invCell) | 0;
      var cy = (by[i] * invCell) | 0;
      if (cx < 0) cx = 0; else if (cx >= gridCols) cx = gridCols - 1;
      if (cy < 0) cy = 0; else if (cy >= gridRows) cy = gridRows - 1;
      var cellIdx = cy * gridCols + cx;
      gridNext[i] = gridHead[cellIdx];
      gridHead[cellIdx] = i;
    }

    // Flocking parameters tuned per preset for airy, silky murmurations
    var percepR = isReef ? 58 : (isCoral ? 56 : 56);
    var percepR2 = percepR * percepR;
    var sepR = isReef ? 26 : (isCoral ? 27 : 27);
    var sepR2 = sepR * sepR;
    var sepW = isReef ? 2.15 : (isVortex ? 1.95 : 2.05);
    var alignW = isReef ? 1.25 : (isCoral ? 1.15 : 1.0);
    var cohW = (isReef ? 0.88 : (isVortex ? 0.62 : 0.72)) * cohesionCtrl;
    var flowW = (isVortex ? 1.55 : (isCoral ? 1.32 : (isReef ? 0.82 : 1.18))) * currentCtrl;
    var maxSpeed = (isReef ? 228 : (isVortex ? 220 : 210)) * speedMul;
    var minSpeed = (isReef ? 88 : (isVortex ? 96 : 82)) * speedMul;
    var maxForce = (isReef ? 420 : 340) * speedMul;

    var maxNeighbors = 22;
    var sumSpeed = 0;
    var sumDensity = 0;
    var sumAlign = 0;

    // Pre-fetch spore array length
    var sporeLen = spores.length;
    var lureActive = state.tool === 'attract' && ptr.strength > 0.05;
    var shadowActive = (state.tool === 'predator' && ptr.strength > 0.08) || (ptr.down && (ptr.button === 2 || ptr.shift));
    var shadowRadius = ptr.down ? 172 : 128;
    var shadowR2 = shadowRadius * shadowRadius;

    // 2. Accumulate forces via 3x3 spatial-hash neighborhood
    for (var i2 = 0; i2 < n; i2++) {
      var xi = bx[i2];
      var yi = by[i2];
      var vxi = bvx[i2];
      var vyi = bvy[i2];
      var spi = bspecies[i2];

      var gcx = (xi * invCell) | 0;
      var gcy = (yi * invCell) | 0;
      if (gcx < 0) gcx = 0; else if (gcx >= gridCols) gcx = gridCols - 1;
      if (gcy < 0) gcy = 0; else if (gcy >= gridRows) gcy = gridRows - 1;

      var sepX = 0, sepY = 0;
      var aliX = 0, aliY = 0;
      var cohX = 0, cohY = 0;
      var avoidX = 0, avoidY = 0;
      var nCount = 0;
      var sameCount = 0;

      for (var oy = -1; oy <= 1; oy++) {
        var nyCell = gcy + oy;
        if (nyCell < 0 || nyCell >= gridRows) continue;
        var rowOff = nyCell * gridCols;
        for (var ox = -1; ox <= 1; ox++) {
          var nxCell = gcx + ox;
          if (nxCell < 0 || nxCell >= gridCols) continue;
          var j = gridHead[rowOff + nxCell];
          while (j !== -1) {
            if (j !== i2) {
              var dx = bx[j] - xi;
              var dy = by[j] - yi;
              var d2 = dx * dx + dy * dy;
              if (d2 < percepR2 && d2 > 0.0001) {
                if (isCoral && bspecies[j] !== spi) {
                  // Rival species gently part to braid cleanly into distinct glowing rivers
                  var invDr = 1 / Math.sqrt(d2);
                  var rep = (1 - Math.sqrt(d2) / percepR) * 1.15;
                  avoidX -= dx * invDr * rep;
                  avoidY -= dy * invDr * rep;
                } else {
                  sameCount++;
                  aliX += bvx[j];
                  aliY += bvy[j];
                  cohX += bx[j];
                  cohY += by[j];
                  if (d2 < sepR2) {
                    var invD = 1 / d2;
                    sepX -= dx * invD * 22;
                    sepY -= dy * invD * 22;
                  }
                }
                nCount++;
                if (nCount >= maxNeighbors) break;
              }
            }
            j = gridNext[j];
          }
          if (nCount >= maxNeighbors) break;
        }
        if (nCount >= maxNeighbors) break;
      }

      var fx = 0, fy = 0;

      if (sameCount > 0) {
        var invS = 1 / sameCount;
        // Alignment
        var avgVx = aliX * invS;
        var avgVy = aliY * invS;
        var aLen = Math.hypot(avgVx, avgVy) || 1;
        fx += ((avgVx / aLen) * maxSpeed - vxi) * alignW * 1.35;
        fy += ((avgVy / aLen) * maxSpeed - vyi) * alignW * 1.35;

        // Track local alignment metric
        var mySpd = Math.hypot(vxi, vyi) || 1;
        sumAlign += clamp((vxi * avgVx + vyi * avgVy) / (mySpd * aLen), 0, 1);

        // Cohesion
        var cxDiff = cohX * invS - xi;
        var cyDiff = cohY * invS - yi;
        var cLen = Math.hypot(cxDiff, cyDiff) || 1;
        fx += ((cxDiff / cLen) * maxSpeed * 0.85 - vxi * 0.35) * cohW * 0.95;
        fy += ((cyDiff / cLen) * maxSpeed * 0.85 - vyi * 0.35) * cohW * 0.95;

        // Separation
        fx += sepX * sepW * 18;
        fy += sepY * sepW * 18;
      }

      if (isCoral) {
        fx += avoidX * 260;
        fy += avoidY * 260;
      }

      // Ocean curl flow field
      sampleFlow(xi, yi, state.time, spi);
      fx += flowOutX * flowW * 2.4;
      fy += flowOutY * flowW * 2.4;

      // Subtle sinusoidal tail swim propulsion wobble
      bphase[i2] += dt * (4.4 + (bdensity[i2] * 1.8)) * speedMul;
      var wob = Math.sin(bphase[i2]) * 28;
      var vNorm = Math.hypot(vxi, vyi) || 1;
      fx += (-vyi / vNorm) * wob;
      fy += (vxi / vNorm) * wob;

      // Smooth local density for bioluminescent palette modulation
      var targetDens = clamp(sameCount / 14, 0, 1);
      bdensity[i2] = lerp(bdensity[i2], targetDens, dt * 4.5);
      sumDensity += bdensity[i2];

      // Decay flare energy smoothly
      benergy[i2] = Math.max(0.05, benergy[i2] - dt * 0.72);

      // Autonomous predator avoidance ('reef' preset)
      if (predCount > 0) {
        for (var p = 0; p < predCount; p++) {
          var pr = predators[p];
          var pdx = xi - pr.x;
          var pdy = yi - pr.y;
          var pd2 = pdx * pdx + pdy * pdy;
          if (pd2 < 128 * 128 && pd2 > 1) {
            var pd = Math.sqrt(pd2);
            var urgency = 1 - pd / 128;
            var flee = urgency * urgency * 1550;
            fx += (pdx / pd) * flee;
            fy += (pdy / pd) * flee;
            // Dramatic silver-cyan panic flare!
            if (benergy[i2] < urgency * 1.05) {
              benergy[i2] = Math.min(1.0, urgency * 1.05);
            }
          }
        }
      }

      // Interactive tool: Lure (orbiting rings!)
      if (lureActive) {
        var ldx = ptr.x - xi;
        var ldy = ptr.y - yi;
        var ld2 = ldx * ldx + ldy * ldy;
        var lureR = ptr.down ? 380 : 190;
        if (ld2 < lureR * lureR && ld2 > 1) {
          var ld = Math.sqrt(ld2);
          var invLd = 1 / ld;
          var lFalloff = 1 - ld / lureR;
          var orbitR = ptr.down ? 74 : 58;
          // Radial spring toward ring radius + strong tangential swirl
          var radial = (ld - orbitR) * 6.8 * lFalloff;
          var swirl = 420 * lFalloff * (ptr.down ? 1.15 : 0.4);
          fx += (ldx * invLd * radial - ldy * invLd * swirl) * ptr.strength;
          fy += (ldy * invLd * radial + ldx * invLd * swirl) * ptr.strength;
          if (ld < 145 && ptr.down) {
            benergy[i2] = Math.min(1.0, benergy[i2] + dt * 1.6 * lFalloff);
          }
        }
      }

      // Interactive tool: Shadow (apex predator parting wake)
      if (shadowActive) {
        var sdx = xi - ptr.x;
        var sdy = yi - ptr.y;
        var sd2 = sdx * sdx + sdy * sdy;
        if (sd2 < shadowR2 && sd2 > 1) {
          var sd = Math.sqrt(sd2);
          var urg = 1 - sd / shadowRadius;
          var sPush = urg * urg * 1950 * (ptr.down ? 1.15 : 0.85);
          fx += (sdx / sd) * sPush;
          fy += (sdy / sd) * sPush;
          if (benergy[i2] < urg * 1.1) {
            benergy[i2] = Math.min(1.0, urg * 1.1);
          }
        }
      }

      // Nutrient spores attraction + consumption
      if (sporeLen > 0) {
        var bestSpore = -1;
        var bestD2 = 168 * 168;
        for (var si = 0; si < sporeLen; si++) {
          var spObj = spores[si];
          var spdx = spObj.x - xi;
          var spdy = spObj.y - yi;
          var spd2 = spdx * spdx + spdy * spdy;
          if (spd2 < bestD2) {
            bestD2 = spd2;
            bestSpore = si;
          }
        }
        if (bestSpore !== -1) {
          var target = spores[bestSpore];
          var tdx = target.x - xi;
          var tdy = target.y - yi;
          var td = Math.sqrt(bestD2) || 1;
          var pull = (1 - td / 168) * 380;
          fx += (tdx / td) * pull;
          fy += (tdy / td) * pull;
          if (td < 15.5) {
            // Creature feeds on spore: flare bright, ripple caustic ring, chime!
            benergy[i2] = 1.0;
            target.energy -= 0.48;
            if (target.energy <= 0) {
              spawnRing(target.x, target.y, 46 + Math.random() * 28, 'spore');
              spawnSparks(target.x, target.y, 7, target.hue);
              triggerPluck(target.y / h, 0.36 + Math.min(0.45, bdensity[i2] * 0.45));
              spores.splice(bestSpore, 1);
              sporeLen--;
            } else {
              spawnSparks(target.x, target.y, 2, target.hue);
            }
          }
        }
      }

      // Clamp steering acceleration
      var fLen = Math.hypot(fx, fy);
      if (fLen > maxForce) {
        var fScale = maxForce / fLen;
        fx *= fScale;
        fy *= fScale;
      }
      bax[i2] = fx;
      bay[i2] = fy;
    }

    // 3. Integrate velocity/position + update ring-buffer trails + bucket lists
    trailAccum += dt * speedMul;
    var advanceTrail = trailAccum >= 0.0155;
    if (advanceTrail) trailAccum = 0;

    for (var b = 0; b < MAX_BATCHES; b++) {
      batchHead[b] = -1;
    }

    for (var i3 = 0; i3 < n; i3++) {
      var nvx = bvx[i3] + bax[i3] * dt;
      var nvy = bvy[i3] + bay[i3] * dt;
      var spd = Math.hypot(nvx, nvy) || 1;
      if (spd > maxSpeed) {
        nvx = (nvx / spd) * maxSpeed;
        nvy = (nvy / spd) * maxSpeed;
        spd = maxSpeed;
      } else if (spd < minSpeed) {
        nvx = (nvx / spd) * minSpeed;
        nvy = (nvy / spd) * minSpeed;
        spd = minSpeed;
      }
      bvx[i3] = nvx;
      bvy[i3] = nvy;
      sumSpeed += spd;

      var nxPos = bx[i3] + nvx * dt;
      var nyPos = by[i3] + nvy * dt;
      var didWrap = false;

      if (nxPos < -8) { nxPos += w + 16; didWrap = true; }
      else if (nxPos > w + 8) { nxPos -= w + 16; didWrap = true; }
      if (nyPos < -8) { nyPos += h + 16; didWrap = true; }
      else if (nyPos > h + 8) { nyPos -= h + 16; didWrap = true; }

      bx[i3] = nxPos;
      by[i3] = nyPos;

      if (didWrap) {
        resetBoidTrail(i3, nxPos, nyPos, nvx, nvy);
      } else if (advanceTrail) {
        var nextHead = (thead[i3] + 1) & (TRAIL_LEN - 1);
        thead[i3] = nextHead;
        var base = i3 * TRAIL_LEN;
        tx[base + nextHead] = nxPos;
        ty[base + nextHead] = nyPos;
      } else {
        // Keep newest point snapped cleanly to head so ribbons never lag
        var hBase = i3 * TRAIL_LEN + thead[i3];
        tx[hBase] = nxPos;
        ty[hBase] = nyPos;
      }

      // Compute color bucket from speed + density + bioluminescent flare energy
      var speedNorm = clamp((spd - minSpeed) / (maxSpeed - minSpeed + 1), 0, 1);
      var colorT;
      if (isVortex) {
        // Left emerald/jade -> center cyan/indigo -> right violet/magenta aurora borealis
        colorT = clamp((nxPos / w) * 0.72 + benergy[i3] * 0.24 + bhueShift[i3] * 0.8 + speedNorm * 0.14, 0, 1);
      } else if (preset === 'abyss') {
        colorT = clamp(speedNorm * 0.28 + bdensity[i3] * 0.22 + benergy[i3] * 0.30 + (nyPos / h) * 0.24 + bhueShift[i3], 0, 1);
      } else {
        colorT = clamp(speedNorm * 0.34 + bdensity[i3] * 0.24 + benergy[i3] * 0.36 + bhueShift[i3], 0, 1);
      }
      var bIdx = (colorT * (BUCKETS - 1) + 0.5) | 0;
      if (bIdx < 0) bIdx = 0; else if (bIdx >= BUCKETS) bIdx = BUCKETS - 1;
      var batchId = bspecies[i3] * BUCKETS + bIdx;
      bbucket[i3] = batchId;
      batchNext[i3] = batchHead[batchId];
      batchHead[batchId] = i3;
    }

    // Update ambient telemetry
    state.avgSpeed = sumSpeed / n;
    state.avgDensity = sumDensity / n;
    state.avgAlignment = sumAlign / n;

    stepSporesAndEffects(dt, speedMul);

    // Smooth ambient audio modulation (throttled gently)
    if (state.audio && typeof state.audio.updateAmbient === 'function' && state.time - state.lastAmbientTime > 0.08) {
      state.lastAmbientTime = state.time;
      var cohNorm = clamp(state.avgAlignment * 0.72 + state.avgDensity * 0.28, 0.05, 1.0);
      var spdNorm = clamp(state.avgSpeed / 230, 0.1, 1.0);
      state.audio.updateAmbient(cohNorm, spdNorm);
    }
  }

  function renderCausticsAndDepth(ctx, w, h) {
    // Draw cached deep-ocean gradient backdrop
    if (state.bgCanvas) {
      ctx.drawImage(state.bgCanvas, 0, 0, w, h);
    } else {
      ctx.fillStyle = '#030812';
      ctx.fillRect(0, 0, w, h);
    }

    var t = state.time;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';

    // Subtle slow volumetric underwater caustic rays from surface
    for (var i = 0; i < 4; i++) {
      var rx = w * (0.14 + i * 0.24 + Math.sin(t * 0.14 + i * 1.9) * 0.05);
      var rayW = w * (0.11 + (i % 2) * 0.04);
      var skew = Math.sin(t * 0.11 + i * 1.4) * w * 0.05;
      var grad = ctx.createLinearGradient(rx, 0, rx + skew, h * 0.85);
      var alpha = 0.026 + Math.sin(t * 0.36 + i * 2.1) * 0.011;
      if (state.preset === 'vortex') {
        grad.addColorStop(0.0, rgba(52, 211, 153, alpha * 1.15));
        grad.addColorStop(0.45, rgba(34, 211, 238, alpha * 0.55));
      } else if (state.preset === 'coral') {
        grad.addColorStop(0.0, rgba(167, 139, 250, alpha));
        grad.addColorStop(0.45, rgba(34, 211, 238, alpha * 0.45));
      } else {
        grad.addColorStop(0.0, rgba(56, 218, 244, alpha * 1.2));
        grad.addColorStop(0.45, rgba(14, 148, 178, alpha * 0.5));
      }
      grad.addColorStop(1.0, 'rgba(0,0,0,0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(rx - rayW * 0.35, 0);
      ctx.lineTo(rx + rayW * 0.35, 0);
      ctx.lineTo(rx + rayW * 1.15 + skew, h * 0.85);
      ctx.lineTo(rx - rayW * 0.55 + skew, h * 0.85);
      ctx.closePath();
      ctx.fill();
    }

    // Twin harmonic aurora vortex halos for 'vortex' preset
    if (state.preset === 'vortex') {
      var drift = Math.sin(t * 0.22) * 0.04;
      var lift = Math.cos(t * 0.18) * 0.05;
      var eyes = [
        { x: (0.31 + drift) * w, y: (0.50 + lift) * h, dir: 1, col: '52,211,153' },
        { x: (0.69 - drift) * w, y: (0.50 - lift) * h, dir: -1, col: '167,139,250' }
      ];
      var baseR = Math.min(w, h) * 0.17;
      for (var e = 0; e < 2; e++) {
        var eye = eyes[e];
        for (var ring = 0; ring < 3; ring++) {
          var rr = baseR * (0.55 + ring * 0.38) + Math.sin(t * 0.9 + ring) * 6;
          var startA = t * 0.45 * eye.dir + ring * 2.1;
          ctx.strokeStyle = 'rgba(' + eye.col + ',' + (0.095 - ring * 0.022).toFixed(3) + ')';
          ctx.lineWidth = 1.6 - ring * 0.3;
          ctx.beginPath();
          ctx.arc(eye.x, eye.y, rr, startA, startA + Math.PI * 1.25);
          ctx.stroke();
        }
        if (state.sprites) {
          var eyeSprite = e === 0 ? state.sprites.emerald : state.sprites.violet;
          ctx.globalAlpha = 0.22;
          var esz = baseR * 2.0;
          ctx.drawImage(eyeSprite, eye.x - esz * 0.5, eye.y - esz * 0.5, esz, esz);
          ctx.globalAlpha = 1;
        }
      }
    }

    // Subtle ocean current streamline wisps
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (var wi = 0; wi < wisps.length; wi++) {
      var ws = wisps[wi];
      var lifeT = ws.life / ws.maxLife;
      var fade = Math.sin(lifeT * Math.PI);
      if (fade < 0.04) continue;
      ctx.strokeStyle = state.preset === 'vortex'
        ? rgba(110, 231, 183, fade * 0.08)
        : rgba(56, 189, 248, fade * 0.065);
      ctx.lineWidth = ws.width;
      ctx.beginPath();
      ctx.moveTo(ws.pts[0].x, ws.pts[0].y);
      for (var k = 1; k < ws.pts.length; k++) {
        ctx.lineTo(ws.pts[k].x, ws.pts[k].y);
      }
      ctx.stroke();
    }

    // Ambient drifting plankton / marine snow
    for (var m = 0; m < plankton.length; m++) {
      var pl = plankton[m];
      var tw = 0.55 + Math.sin(pl.phase) * 0.45;
      var pa = pl.alpha * tw;
      ctx.fillStyle = pl.hue === 2
        ? rgba(196, 181, 253, pa)
        : (pl.hue === 1 ? rgba(94, 234, 212, pa) : rgba(165, 243, 252, pa));
      ctx.beginPath();
      ctx.arc(pl.x, pl.y, pl.size, 0, TWO_PI);
      ctx.fill();
    }

    ctx.restore();
  }

  function drawRibbonBand(ctx, headIdx, fromStep, toStep, color, lineWidth) {
    if (toStep <= fromStep) return;
    var mask = TRAIL_LEN - 1;
    ctx.beginPath();
    var i = headIdx;
    while (i !== -1) {
      var base = i * TRAIL_LEN;
      var hIdx = thead[i];
      var s0 = (hIdx - fromStep) & mask;
      ctx.moveTo(tx[base + s0], ty[base + s0]);
      for (var s = fromStep + 1; s <= toStep; s++) {
        var slot = (hIdx - s) & mask;
        ctx.lineTo(tx[base + slot], ty[base + slot]);
      }
      i = batchNext[i];
    }
    ctx.strokeStyle = color;
    ctx.lineWidth = lineWidth;
    ctx.stroke();
  }

  function renderBoids(ctx) {
    var presetPalettes = PALETTES[state.preset] || PALETTES.abyss;
    var numSpecies = presetPalettes.length;
    var trailCtrl = state.controls.trails;
    // Map trails slider (0..1) cleanly to 15 smooth ring-buffer segments
    var maxSeg = Math.round(lerp(1, TRAIL_LEN - 1, trailCtrl));
    var bNeck = Math.min(maxSeg, Math.max(1, Math.round(maxSeg * 0.22)));
    var bMid = Math.min(maxSeg, Math.max(bNeck, Math.round(maxSeg * 0.46)));
    var bOuter = Math.min(maxSeg, Math.max(bMid, Math.round(maxSeg * 0.72)));
    var bTip = maxSeg;
    var showRibbons = trailCtrl > 0.02;

    // Pass A: Silky needle-tapered ribbons in source-over so dense schools keep vivid jewel hues
    ctx.save();
    ctx.globalCompositeOperation = 'source-over';
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    for (var sp = 0; sp < numSpecies; sp++) {
      var pal = presetPalettes[sp];
      for (var b = 0; b < BUCKETS; b++) {
        var batchId = sp * BUCKETS + b;
        var headIdx = batchHead[batchId];
        if (headIdx === -1) continue;
        var bt = b / (BUCKETS - 1);

        if (showRibbons) {
          // Needle-thin fading tail whisper -> velvety outer -> luminous mid -> sleek neck
          if (bTip > bOuter) {
            drawRibbonBand(ctx, headIdx, bOuter, bTip, pal.tip[b], 0.42 + bt * 0.14);
          }
          if (bOuter > bMid) {
            drawRibbonBand(ctx, headIdx, bMid, bOuter, pal.outer[b], 0.64 + bt * 0.20);
          }
          if (bMid > bNeck) {
            drawRibbonBand(ctx, headIdx, bNeck, bMid, pal.mid[b], 0.90 + bt * 0.26);
          }
          drawRibbonBand(ctx, headIdx, 0, bNeck, pal.neck[b], 1.18 + bt * 0.34);
        }
      }
    }
    ctx.restore();

    // Pass B: Delicate low-alpha additive creature heads & pinpoint bioluminescent sparks
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.lineCap = 'round';

    for (var sp2 = 0; sp2 < numSpecies; sp2++) {
      var pal2 = presetPalettes[sp2];
      for (var b2 = 0; b2 < BUCKETS; b2++) {
        var batchId2 = sp2 * BUCKETS + b2;
        var headIdx2 = batchHead[batchId2];
        if (headIdx2 === -1) continue;
        var bt2 = b2 / (BUCKETS - 1);

        // Short delicate forward dart accent (not a thick blunt stick)
        ctx.beginPath();
        var i3 = headIdx2;
        while (i3 !== -1) {
          var x = bx[i3];
          var y = by[i3];
          var vx = bvx[i3];
          var vy = bvy[i3];
          var invV = 1 / (Math.hypot(vx, vy) || 1);
          var len = 2.6 + bsize[i3] * 1.9;
          ctx.moveTo(x - vx * invV * len, y - vy * invV * len);
          ctx.lineTo(x + vx * invV * 1.4, y + vy * invV * 1.4);
          i3 = batchNext[i3];
        }
        ctx.strokeStyle = pal2.head[b2];
        ctx.lineWidth = 1.1 + bt2 * 0.55;
        ctx.stroke();

        // Crisp pinpoint bioluminescent nose spark on mid-to-upper energy buckets
        if (b2 >= 5) {
          ctx.beginPath();
          var i4 = headIdx2;
          while (i4 !== -1) {
            var hx = bx[i4];
            var hy = by[i4];
            var rHead = 0.72 + bsize[i4] * 0.34 + benergy[i4] * 0.38;
            ctx.moveTo(hx + rHead, hy);
            ctx.arc(hx, hy, rHead, 0, TWO_PI);
            i4 = batchNext[i4];
          }
          ctx.fillStyle = pal2.core[b2];
          ctx.fill();
        }
      }
    }

    // Density-attenuated soft flare halos (prevents packed schools from clipping to white!)
    if (state.sprites) {
      var n = state.count;
      var glowCyan = state.sprites.cyan;
      var glowViolet = state.sprites.violet;
      var glowCoral = state.sprites.coral;
      var glowEmerald = state.sprites.emerald;
      for (var g = 0; g < n; g++) {
        if (benergy[g] < 0.62) continue;
        var densAtten = 1 / (1 + bdensity[g] * 2.8);
        var eAlpha = clamp((benergy[g] - 0.58) * 0.34 * densAtten, 0, 0.16);
        if (eAlpha < 0.02) continue;
        var spr;
        if (state.preset === 'coral') {
          spr = bspecies[g] === 1 ? glowCoral : (bspecies[g] === 2 ? glowViolet : glowCyan);
        } else if (state.preset === 'vortex') {
          spr = g % 2 === 0 ? glowEmerald : glowViolet;
        } else {
          spr = benergy[g] > 0.78 ? glowCyan : glowViolet;
        }
        var sz = 12 + benergy[g] * 14;
        ctx.globalAlpha = eAlpha;
        ctx.drawImage(spr, bx[g] - sz * 0.5, by[g] - sz * 0.5, sz, sz);
      }
      ctx.globalAlpha = 1;
    }

    ctx.restore();
  }

  function renderPredators(ctx) {
    if (predCount === 0) return;
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    for (var p = 0; p < predCount; p++) {
      var pr = predators[p];
      var sx = pr.spineX;
      var sy = pr.spineY;
      var ang = Math.atan2(pr.vy, pr.vx);
      var perpX = -Math.sin(ang);
      var perpY = Math.cos(ang);
      var flap = Math.sin(pr.phase * 0.85) * 0.16;

      // Soft warm coral-crimson bioluminescent aura (subtle, non-clipping)
      if (state.sprites && state.sprites.coral) {
        ctx.globalCompositeOperation = 'lighter';
        var hSz = 82 + Math.sin(pr.phase * 0.5) * 8 + pr.energy * 16;
        ctx.globalAlpha = 0.24 + pr.energy * 0.12;
        ctx.drawImage(state.sprites.coral, pr.x - hSz * 0.5, pr.y - hSz * 0.5, hSz, hSz);
        ctx.globalAlpha = 1;
      }

      // Gossamer tapered trailing spine ribbon
      ctx.globalCompositeOperation = 'source-over';
      for (var seg = 0; seg < PRED_SPINE - 1; seg++) {
        var t = seg / (PRED_SPINE - 1);
        var wSeg = Math.pow(1 - t, 1.45) * 5.2 + 0.55;
        ctx.strokeStyle = t < 0.3
          ? rgba(251, 146, 128, 0.72 - t * 0.35)
          : rgba(244, 63, 94, 0.62 * (1 - t * 0.78));
        ctx.lineWidth = wSeg;
        ctx.beginPath();
        ctx.moveTo(sx[seg], sy[seg]);
        ctx.lineTo(sx[seg + 1], sy[seg + 1]);
        ctx.stroke();
      }

      // Graceful translucent swept manta/ray wing silhouette
      var noseX = sx[0] + Math.cos(ang) * 7.5;
      var noseY = sy[0] + Math.sin(ang) * 7.5;
      var shoulderX = sx[2];
      var shoulderY = sy[2];
      var tailBaseX = sx[5];
      var tailBaseY = sy[5];
      var wingSpan = 21 + Math.sin(pr.phase * 0.85) * 3.2;
      var sweep = -Math.cos(ang) * (9 + flap * 10);
      var sweepY = -Math.sin(ang) * (9 + flap * 10);

      var wingGrad = ctx.createRadialGradient(shoulderX, shoulderY, 2, shoulderX, shoulderY, wingSpan + 6);
      wingGrad.addColorStop(0.0, 'rgba(255, 190, 152, 0.56)');
      wingGrad.addColorStop(0.45, 'rgba(244, 63, 94, 0.34)');
      wingGrad.addColorStop(1.0, 'rgba(225, 29, 72, 0.04)');

      ctx.fillStyle = wingGrad;
      ctx.strokeStyle = 'rgba(251, 113, 133, 0.45)';
      ctx.lineWidth = 0.9;
      ctx.beginPath();
      ctx.moveTo(noseX, noseY);
      ctx.quadraticCurveTo(
        shoulderX + perpX * wingSpan * 0.75 + Math.cos(ang) * 3,
        shoulderY + perpY * wingSpan * 0.75 + Math.sin(ang) * 3,
        shoulderX + perpX * wingSpan + sweep,
        shoulderY + perpY * wingSpan + sweepY
      );
      ctx.quadraticCurveTo(
        tailBaseX + perpX * 8,
        tailBaseY + perpY * 8,
        tailBaseX,
        tailBaseY
      );
      ctx.quadraticCurveTo(
        tailBaseX - perpX * 8,
        tailBaseY - perpY * 8,
        shoulderX - perpX * wingSpan + sweep,
        shoulderY - perpY * wingSpan + sweepY
      );
      ctx.quadraticCurveTo(
        shoulderX - perpX * wingSpan * 0.75 + Math.cos(ang) * 3,
        shoulderY - perpY * wingSpan * 0.75 + Math.sin(ang) * 3,
        noseX,
        noseY
      );
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Delicate glowing amber-coral head core & eyes
      ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = 'rgba(255, 224, 188, 0.72)';
      ctx.beginPath();
      ctx.arc(sx[0] + Math.cos(ang) * 2.4, sy[0] + Math.sin(ang) * 2.4, 2.2, 0, TWO_PI);
      ctx.fill();

      ctx.fillStyle = 'rgba(255, 248, 232, 0.88)';
      ctx.beginPath();
      ctx.arc(sx[0] + Math.cos(ang) * 2.8 + perpX * 2.6, sy[0] + Math.sin(ang) * 2.8 + perpY * 2.6, 0.9, 0, TWO_PI);
      ctx.moveTo(sx[0] + Math.cos(ang) * 2.8 - perpX * 2.6 + 0.9, sy[0] + Math.sin(ang) * 2.8 - perpY * 2.6);
      ctx.arc(sx[0] + Math.cos(ang) * 2.8 - perpX * 2.6, sy[0] + Math.sin(ang) * 2.8 - perpY * 2.6, 0.9, 0, TWO_PI);
      ctx.fill();
    }

    ctx.restore();
  }

  function renderSporesAndEffects(ctx) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';

    // Caustic light shimmer rings
    for (var r = 0; r < rings.length; r++) {
      var rg = rings[r];
      var rt = rg.life / rg.duration;
      var alpha = (1 - rt) * (1 - rt);
      if (rg.kind === 'lure') {
        ctx.strokeStyle = rgba(251, 191, 36, alpha * 0.45);
        ctx.lineWidth = 1.6;
      } else if (rg.kind === 'predator') {
        ctx.strokeStyle = rgba(251, 113, 133, alpha * 0.42);
        ctx.lineWidth = 1.8;
      } else {
        // Double caustic shimmer ring for spore feeding
        ctx.strokeStyle = rgba(167, 243, 208, alpha * 0.55);
        ctx.lineWidth = 1.8 * (1 - rt * 0.4);
        ctx.beginPath();
        ctx.arc(rg.x, rg.y, rg.r, 0, TWO_PI);
        ctx.stroke();

        ctx.strokeStyle = rgba(56, 232, 248, alpha * 0.34);
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        ctx.arc(rg.x, rg.y, rg.r * 0.72, 0, TWO_PI);
        ctx.stroke();
        continue;
      }
      ctx.beginPath();
      ctx.arc(rg.x, rg.y, rg.r, 0, TWO_PI);
      ctx.stroke();
    }

    // Drifting glowing nutrient spores
    for (var i = 0; i < spores.length; i++) {
      var sp = spores[i];
      var fade = clamp(sp.life / 2.2, 0, 1);
      var pulse = 0.85 + Math.sin(sp.phase) * 0.22;
      var rad = sp.radius * pulse * (0.65 + sp.energy * 0.4);
      if (state.sprites) {
        var spr = sp.hue === 0 ? state.sprites.spore : (sp.hue === 1 ? state.sprites.cyan : state.sprites.amber);
        var sz = rad * 6.4;
        ctx.globalAlpha = 0.62 * fade;
        ctx.drawImage(spr, sp.x - sz * 0.5, sp.y - sz * 0.5, sz, sz);
        ctx.globalAlpha = 1;
      }
      ctx.fillStyle = sp.hue === 0
        ? rgba(254, 249, 195, 0.92 * fade)
        : (sp.hue === 1 ? rgba(207, 250, 254, 0.92 * fade) : rgba(255, 228, 196, 0.92 * fade));
      ctx.beginPath();
      ctx.arc(sp.x, sp.y, Math.max(1.5, rad * 0.46), 0, TWO_PI);
      ctx.fill();
    }

    // Radial spark bursts from spore consumption
    for (var k = 0; k < sparks.length; k++) {
      var sk = sparks[k];
      var st = 1 - sk.life / sk.duration;
      ctx.fillStyle = sk.colorIdx === 0
        ? rgba(254, 240, 138, st * 0.85)
        : (sk.colorIdx === 1 ? rgba(103, 232, 249, st * 0.85) : rgba(253, 186, 116, st * 0.85));
      ctx.beginPath();
      ctx.arc(sk.x, sk.y, sk.size * (0.5 + st * 0.7), 0, TWO_PI);
      ctx.fill();
    }

    ctx.restore();
  }

  function renderPointerTool(ctx) {
    var ptr = state.pointer;
    if (ptr.strength < 0.04) return;
    var t = state.time;

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';

    if (state.tool === 'attract') {
      // Warm bioluminescent golden-cyan lure orb + orbiting harmonic rings
      var s = ptr.strength;
      if (state.sprites && state.sprites.amber) {
        var sz = 110 + s * 60 + Math.sin(t * 4.5) * 10;
        ctx.globalAlpha = 0.42 * s;
        ctx.drawImage(state.sprites.amber, ptr.x - sz * 0.5, ptr.y - sz * 0.5, sz, sz);
        ctx.globalAlpha = 1;
      }
      var r1 = 22 + Math.sin(t * 3.8) * 3.5;
      var r2 = 52 + Math.cos(t * 2.6) * 5;
      ctx.strokeStyle = rgba(253, 224, 71, 0.48 * s);
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(ptr.x, ptr.y, r1, t * 1.4, t * 1.4 + Math.PI * 1.45);
      ctx.stroke();

      ctx.strokeStyle = rgba(56, 232, 248, 0.30 * s);
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(ptr.x, ptr.y, r2, -t * 0.9, -t * 0.9 + Math.PI * 1.2);
      ctx.stroke();

      ctx.fillStyle = rgba(255, 251, 235, 0.88 * s);
      ctx.beginPath();
      ctx.arc(ptr.x, ptr.y, 4.2 + s * 1.6, 0, TWO_PI);
      ctx.fill();
    } else if (state.tool === 'predator' || (ptr.down && (ptr.button === 2 || ptr.shift))) {
      var ps = ptr.strength;
      // Sleek parting wake ribbon behind apex shadow
      if (ptr.trail.length > 2) {
        for (var k = 1; k < ptr.trail.length; k++) {
          var alpha = (1 - k / ptr.trail.length) * 0.32 * ps;
          ctx.strokeStyle = rgba(251, 113, 133, alpha);
          ctx.lineWidth = (1 - k / ptr.trail.length) * 14;
          ctx.beginPath();
          ctx.moveTo(ptr.trail[k - 1].x, ptr.trail[k - 1].y);
          ctx.lineTo(ptr.trail[k].x, ptr.trail[k].y);
          ctx.stroke();
        }
      }
      if (state.sprites && state.sprites.shadow) {
        var ssz = 128 + ps * 48;
        ctx.globalAlpha = 0.45 * ps;
        ctx.drawImage(state.sprites.shadow, ptr.x - ssz * 0.5, ptr.y - ssz * 0.5, ssz, ssz);
        ctx.globalAlpha = 1;
      }
      // Crisp coral sonar parting ring
      ctx.strokeStyle = rgba(251, 113, 133, 0.42 * ps);
      ctx.lineWidth = 1.4;
      var rad = (ptr.down ? 44 : 32) + Math.sin(t * 5.2) * 3;
      ctx.beginPath();
      ctx.arc(ptr.x, ptr.y, rad, 0, TWO_PI);
      ctx.stroke();

      // Dark abyssal apex center
      ctx.globalCompositeOperation = 'source-over';
      ctx.fillStyle = rgba(6, 2, 8, 0.72 * ps);
      ctx.beginPath();
      ctx.arc(ptr.x, ptr.y, 11, 0, TWO_PI);
      ctx.fill();
      ctx.strokeStyle = rgba(251, 113, 133, 0.65 * ps);
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }

    ctx.restore();
  }

  function render(ctx, width, height) {
    var w = width || state.width || 1280;
    var h = height || state.height || 720;
    if (w !== state.width || h !== state.height) {
      state.width = w;
      state.height = h;
      rebuildGrid();
      buildBackground();
    }

    renderCausticsAndDepth(ctx, w, h);
    renderBoids(ctx);
    renderPredators(ctx);
    renderSporesAndEffects(ctx);
    renderPointerTool(ctx);

    // Guarantee clean context state after frame
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  }

  function getActiveToolHint() {
    for (var i = 0; i < TOOLS.length; i++) {
      if (TOOLS[i].id === state.tool) return TOOLS[i].hint;
    }
    return TOOLS[0].hint;
  }

  // Public CHRONOS Mode Contract
  window.CHRONOS_MODES = window.CHRONOS_MODES || {};
  window.CHRONOS_MODES.flock = {
    id: 'flock',
    name: 'Bioluminescence',
    subtitle: 'Emergent Swarm & Currents',
    accent: '#22d3ee',
    presets: PRESETS,
    tools: TOOLS,
    controls: CONTROLS,

    mount: function (canvas, ctx, audio) {
      state.canvas = canvas || null;
      state.ctx = ctx || null;
      state.audio = audio || null;
      ensureSprites();
      if (canvas && canvas.clientWidth && canvas.clientHeight) {
        state.width = canvas.clientWidth;
        state.height = canvas.clientHeight;
      } else if (typeof window !== 'undefined') {
        state.width = window.innerWidth || 1280;
        state.height = window.innerHeight || 720;
      }
      if (state.audio && typeof state.audio.setMode === 'function') {
        state.audio.setMode('flock');
      }
      initEcosystem();
    },

    resize: function (width, height, dpr) {
      var nw = Math.max(64, width || 1280);
      var nh = Math.max(64, height || 720);
      var sx = state.width > 0 ? nw / state.width : 1;
      var sy = state.height > 0 ? nh / state.height : 1;
      state.width = nw;
      state.height = nh;
      state.dpr = dpr || 1;
      rebuildGrid();
      buildBackground();

      // Rescale existing creature positions gently so resizing never piles creatures into a corner
      for (var i = 0; i < state.count; i++) {
        bx[i] = clamp(bx[i] * sx, 0, nw);
        by[i] = clamp(by[i] * sy, 0, nh);
        resetBoidTrail(i, bx[i], by[i], bvx[i], bvy[i]);
      }
      for (var p = 0; p < predCount; p++) {
        predators[p].x = clamp(predators[p].x * sx, 0, nw);
        predators[p].y = clamp(predators[p].y * sy, 0, nh);
        for (var rs = 0; rs < PRED_SPINE; rs++) {
          predators[p].spineX[rs] = predators[p].x;
          predators[p].spineY[rs] = predators[p].y;
        }
      }
      for (var s = 0; s < spores.length; s++) {
        spores[s].x = clamp(spores[s].x * sx, 0, nw);
        spores[s].y = clamp(spores[s].y * sy, 0, nh);
      }
      seedPlankton();
      seedWisps();
    },

    setPreset: function (id) {
      var valid = false;
      for (var i = 0; i < PRESETS.length; i++) {
        if (PRESETS[i].id === id) { valid = true; break; }
      }
      if (!valid) return;
      state.preset = id;
      initEcosystem();
    },

    setTool: function (id) {
      var valid = false;
      for (var i = 0; i < TOOLS.length; i++) {
        if (TOOLS[i].id === id) { valid = true; break; }
      }
      if (!valid) return;
      state.tool = id;
      state.pointer.trail.length = 0;
    },

    setControl: function (id, val) {
      var num = Number(val);
      if (!isFinite(num)) return;
      for (var i = 0; i < CONTROLS.length; i++) {
        if (CONTROLS[i].id === id) {
          var clamped = clamp(num, CONTROLS[i].min, CONTROLS[i].max);
          CONTROLS[i].value = clamped;
          state.controls[id] = clamped;
          return;
        }
      }
    },

    step: step,
    render: render,

    onPointerDown: function (x, y, button, shift) {
      var ptr = state.pointer;
      ptr.x = x;
      ptr.y = y;
      ptr.px = x;
      ptr.py = y;
      ptr.inside = true;
      ptr.down = true;
      ptr.button = button || 0;
      ptr.shift = Boolean(shift);

      if (state.tool === 'bloom' && !ptr.shift && ptr.button !== 2) {
        // Immediate lush burst of nutrient spores + caustic shimmer ring
        var nBurst = 5;
        for (var i = 0; i < nBurst; i++) {
          var a = (i / nBurst) * TWO_PI + Math.random() * 0.5;
          var r = 6 + Math.random() * 18;
          spawnSpore(
            x + Math.cos(a) * r,
            y + Math.sin(a) * r,
            Math.cos(a) * (18 + Math.random() * 32),
            Math.sin(a) * (18 + Math.random() * 32),
            1.2
          );
        }
        spawnRing(x, y, 64, 'spore');
        spawnSparks(x, y, 8, 0);
        ptr.lastSporeTime = state.time;
        triggerPluck(y / (state.height || 720), 0.55);
      } else if (state.tool === 'attract') {
        spawnRing(x, y, 78, 'lure');
      } else if (state.tool === 'predator' || ptr.button === 2 || ptr.shift) {
        spawnRing(x, y, 88, 'predator');
      }
    },

    onPointerMove: function (x, y, buttons, shift) {
      var ptr = state.pointer;
      ptr.x = x;
      ptr.y = y;
      ptr.inside = true;
      if (typeof buttons === 'number') {
        ptr.down = buttons > 0;
      }
      if (typeof shift === 'boolean') {
        ptr.shift = shift;
      }
    },

    onPointerUp: function () {
      state.pointer.down = false;
      state.pointer.shift = false;
    },

    reset: function () {
      initEcosystem();
    },

    getStats: function () {
      var total = state.count + predCount + spores.length;
      var metricLabel = 'COHESION';
      var metricValue = Math.round(clamp(state.avgAlignment * 100, 0, 100)) + '%';
      if (state.preset === 'reef') {
        metricLabel = 'HUNTERS';
        metricValue = String(predCount) + ' / ' + String(Math.round(state.avgSpeed)) + ' u/s';
      } else if (state.preset === 'vortex') {
        metricLabel = 'FLOW VEL';
        metricValue = Math.round(state.avgSpeed) + ' u/s';
      } else if (state.preset === 'coral') {
        metricLabel = 'SPECIES';
        metricValue = '3 · ' + Math.round(clamp(state.avgAlignment * 100, 0, 100)) + '%';
      }
      return {
        entities: total,
        metricLabel: metricLabel,
        metricValue: metricValue,
        hint: getActiveToolHint()
      };
    },

    unmount: function () {
      state.pointer.down = false;
      state.pointer.inside = false;
      state.pointer.strength = 0;
      state.pointer.trail.length = 0;
      state.audio = null;
      state.canvas = null;
      state.ctx = null;
    }
  };
})();
