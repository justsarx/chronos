(function () {
  'use strict';

  const TAU = Math.PI * 2;
  const MAX_BODIES = 760;
  const MAX_SHOCKWAVES = 40;
  const MAX_SPARKS = 260;
  const MAX_TRAIL_LEN = 72;
  const PREDICT_STEPS = 64;

  // Color temperature palettes: [core, mid, outer, ribbon]
  const PALETTES = {
    blueWhite: {
      name: 'blueWhite',
      core: '#f8fdff',
      mid: '#93c5fd',
      outer: '#2563eb',
      ribbon: '147, 197, 253',
      solid: '#bae6fd',
      stops: [
        [0.0, 'rgba(255, 255, 255, 1)'],
        [0.16, 'rgba(224, 242, 254, 0.92)'],
        [0.38, 'rgba(125, 211, 252, 0.48)'],
        [0.68, 'rgba(37, 99, 235, 0.14)'],
        [1.0, 'rgba(15, 23, 42, 0)']
      ]
    },
    cyan: {
      name: 'cyan',
      core: '#ecfeff',
      mid: '#22d3ee',
      outer: '#0284c7',
      ribbon: '34, 211, 238',
      solid: '#67e8f9',
      stops: [
        [0.0, 'rgba(255, 255, 255, 1)'],
        [0.15, 'rgba(207, 250, 254, 0.94)'],
        [0.36, 'rgba(34, 211, 238, 0.52)'],
        [0.68, 'rgba(6, 182, 212, 0.14)'],
        [1.0, 'rgba(8, 47, 73, 0)']
      ]
    },
    amber: {
      name: 'amber',
      core: '#fffbeb',
      mid: '#fbbf24',
      outer: '#d97706',
      ribbon: '251, 191, 36',
      solid: '#fcd34d',
      stops: [
        [0.0, 'rgba(255, 255, 255, 1)'],
        [0.16, 'rgba(254, 243, 199, 0.95)'],
        [0.38, 'rgba(251, 191, 36, 0.54)'],
        [0.7, 'rgba(217, 119, 6, 0.15)'],
        [1.0, 'rgba(69, 26, 3, 0)']
      ]
    },
    gold: {
      name: 'gold',
      core: '#ffffff',
      mid: '#f59e0b',
      outer: '#b45309',
      ribbon: '245, 158, 11',
      solid: '#fbbf24',
      stops: [
        [0.0, 'rgba(255, 255, 255, 1)'],
        [0.14, 'rgba(255, 247, 214, 0.96)'],
        [0.35, 'rgba(245, 158, 11, 0.56)'],
        [0.68, 'rgba(180, 83, 9, 0.16)'],
        [1.0, 'rgba(40, 12, 2, 0)']
      ]
    },
    coral: {
      name: 'coral',
      core: '#fff1f2',
      mid: '#fb7185',
      outer: '#e11d48',
      ribbon: '251, 113, 133',
      solid: '#fda4af',
      stops: [
        [0.0, 'rgba(255, 255, 255, 1)'],
        [0.16, 'rgba(255, 228, 230, 0.92)'],
        [0.38, 'rgba(251, 113, 133, 0.5)'],
        [0.7, 'rgba(225, 29, 72, 0.13)'],
        [1.0, 'rgba(76, 5, 25, 0)']
      ]
    },
    magenta: {
      name: 'magenta',
      core: '#fdf4ff',
      mid: '#e879f9',
      outer: '#9333ea',
      ribbon: '232, 121, 249',
      solid: '#f0abfc',
      stops: [
        [0.0, 'rgba(255, 255, 255, 1)'],
        [0.16, 'rgba(250, 232, 255, 0.94)'],
        [0.36, 'rgba(232, 121, 249, 0.5)'],
        [0.68, 'rgba(147, 51, 234, 0.14)'],
        [1.0, 'rgba(46, 16, 101, 0)']
      ]
    },
    ice: {
      name: 'ice',
      core: '#f0f9ff',
      mid: '#7dd3fc',
      outer: '#0ea5e9',
      ribbon: '125, 211, 252',
      solid: '#bae6fd',
      stops: [
        [0.0, 'rgba(255, 255, 255, 0.98)'],
        [0.18, 'rgba(224, 242, 254, 0.85)'],
        [0.42, 'rgba(125, 211, 252, 0.4)'],
        [0.72, 'rgba(14, 165, 233, 0.1)'],
        [1.0, 'rgba(7, 25, 45, 0)']
      ]
    }
  };

  const PALETTE_KEYS = ['blueWhite', 'cyan', 'amber', 'gold', 'coral', 'magenta', 'ice'];

  // Reusable scratch prediction buffers (zero per-frame allocations)
  const predX = new Float32Array(PREDICT_STEPS);
  const predY = new Float32Array(PREDICT_STEPS);
  const predMX = new Float32Array(64);
  const predMY = new Float32Array(64);
  const predMVX = new Float32Array(64);
  const predMVY = new Float32Array(64);
  const predMAX = new Float32Array(64);
  const predMAY = new Float32Array(64);

  function clamp(v, lo, hi) {
    return v < lo ? lo : v > hi ? hi : v;
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  function seededRand(seed) {
    let s = seed >>> 0;
    return function () {
      s = (s * 1664525 + 1013904223) >>> 0;
      return s / 4294967296;
    };
  }

  function createGlowSprite(stops, size) {
    if (typeof document === 'undefined') return null;
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    const g = c.getContext('2d');
    if (!g) return null;
    const half = size * 0.5;
    const grad = g.createRadialGradient(half, half, 0, half, half, half);
    for (let i = 0; i < stops.length; i++) {
      grad.addColorStop(stops[i][0], stops[i][1]);
    }
    g.fillStyle = grad;
    g.fillRect(0, 0, size, size);
    return c;
  }

  function createBody(opts) {
    const trailCap = opts.trailCap || (opts.isBlackHole ? 24 : opts.isMassive ? 56 : opts.isTracer ? 22 : 12);
    const tx = new Float32Array(trailCap);
    const ty = new Float32Array(trailCap);
    tx.fill(opts.x);
    ty.fill(opts.y);
    return {
      x: opts.x,
      y: opts.y,
      vx: opts.vx || 0,
      vy: opts.vy || 0,
      ax: 0,
      ay: 0,
      mass: opts.mass || 1,
      radius: opts.radius || 2,
      palette: opts.palette || 'amber',
      isMassive: !!opts.isMassive,
      isBlackHole: !!opts.isBlackHole,
      isCoreLock: !!opts.isCoreLock, // Figure-8 core: ignores light dust perturbation
      isPlanet: !!opts.isPlanet,
      isTracer: !!opts.isTracer,
      hasRing: !!opts.hasRing,
      hasFlare: !!opts.hasFlare,
      ringTilt: opts.ringTilt || 0.35,
      ringAngle: opts.ringAngle || 0,
      ringScale: opts.ringScale || 2.8,
      spinRate: opts.spinRate || 0.4,
      phase: opts.phase || 0,
      brightness: opts.brightness != null ? opts.brightness : 1.0,
      glowScale: opts.glowScale || (opts.isMassive ? 5.6 : 4.2),
      trailCap: trailCap,
      trailX: tx,
      trailY: ty,
      trailHead: 0,
      trailCount: 1,
      trailAccum: 0,
      age: 0,
      fixed: !!opts.fixed
    };
  }

  function pushTrailPoint(b, x, y) {
    b.trailHead = (b.trailHead + 1) % b.trailCap;
    b.trailX[b.trailHead] = x;
    b.trailY[b.trailHead] = y;
    if (b.trailCount < b.trailCap) b.trailCount++;
  }

  function resetTrail(b) {
    b.trailX.fill(b.x);
    b.trailY.fill(b.y);
    b.trailHead = 0;
    b.trailCount = 1;
  }

  // Runtime state
  let canvas = null;
  let ctx = null;
  let audio = null;
  let width = 1280;
  let height = 720;
  let dpr = 1;
  let simTime = 0;

  let currentPreset = 'galaxy';
  let currentTool = 'launch';
  let presetG = 460;
  let baseSoftening = 14;
  let coreSoftening = 6;
  let substeps = 2;
  let mergeCount = 0;
  let energyNorm = 0.4;
  let speedNorm = 0.4;
  let avgSpeedDisplay = 0;
  let lastAmbientTime = 0;
  let lastMergeAudioTime = 0;
  let trailSampleInterval = 0.018;
  let figure8Scale = 200;

  const bodies = [];
  const massiveIdx = [];
  const shockwaves = [];
  const sparks = [];
  let bgStars = [];
  let sprites = null;
  let backdropCanvas = null;
  let backdropDirty = true;

  // Pointer & interactive tool state
  const pointer = {
    down: false,
    x: 0,
    y: 0,
    startX: 0,
    startY: 0,
    shift: false,
    button: 0,
    moved: false,
    activeTool: 'launch',
    wellStrength: 0,
    repelStrength: 0,
    pulseTimer: 0
  };

  const controlValues = {
    gravity: 1.0,
    trails: 0.72,
    softening: 1.0,
    bloom: 1.0
  };

  const PRESETS = [
    { id: 'galaxy', label: 'Spiral Galaxy' },
    { id: 'binary', label: 'Binary Dance' },
    { id: 'figure8', label: 'Figure-8' },
    { id: 'collider', label: 'Galaxy Merger' }
  ];

  const TOOLS = [
    { id: 'launch', label: 'Launch', hint: 'Drag to slingshot a body (Shift for massive star)' },
    { id: 'well', label: 'Black Hole', hint: 'Hold pointer to summon a gravitational singularity' },
    { id: 'repel', label: 'Supernova', hint: 'Hold pointer to unleash a shockwave repulsor' }
  ];

  const CONTROLS = [
    { id: 'gravity', label: 'Gravity', min: 0.2, max: 2.5, step: 0.05, value: 1.0, format: 'x' },
    { id: 'trails', label: 'Trails', min: 0.0, max: 1.0, step: 0.05, value: 0.72, format: '%' },
    { id: 'softening', label: 'Softening', min: 0.3, max: 2.0, step: 0.05, value: 1.0, format: 'x' },
    { id: 'bloom', label: 'Bloom', min: 0.0, max: 1.5, step: 0.05, value: 1.0, format: 'x' }
  ];

  function ensureSprites() {
    if (sprites) return;
    sprites = {};
    for (let i = 0; i < PALETTE_KEYS.length; i++) {
      const k = PALETTE_KEYS[i];
      sprites[k] = createGlowSprite(PALETTES[k].stops, 96);
    }
    sprites.bhHalo = createGlowSprite([
      [0.0, 'rgba(255, 244, 214, 0.85)'],
      [0.24, 'rgba(245, 158, 11, 0.52)'],
      [0.52, 'rgba(56, 189, 248, 0.16)'],
      [0.82, 'rgba(30, 58, 138, 0.05)'],
      [1.0, 'rgba(4, 6, 13, 0)']
    ], 128);
    sprites.supernova = createGlowSprite([
      [0.0, 'rgba(255, 255, 255, 0.9)'],
      [0.22, 'rgba(103, 232, 249, 0.65)'],
      [0.55, 'rgba(251, 113, 133, 0.25)'],
      [1.0, 'rgba(4, 6, 13, 0)']
    ], 128);
  }

  function buildBgStars() {
    const rand = seededRand(40791);
    const list = [];
    const count = 210;
    const colors = ['#e2e8f0', '#bae6fd', '#fde68a', '#fed7aa', '#f5d0fe', '#c7d2fe'];
    for (let i = 0; i < count; i++) {
      const bright = rand();
      list.push({
        nx: rand(),
        ny: rand(),
        r: bright > 0.94 ? 1.4 + rand() * 0.9 : 0.45 + rand() * 0.95,
        alpha: 0.18 + bright * 0.58,
        twinkleSpeed: 0.7 + rand() * 2.1,
        phase: rand() * TAU,
        color: colors[Math.floor(rand() * colors.length)],
        flare: bright > 0.965
      });
    }
    bgStars = list;
  }

  function rebuildBackdrop() {
    if (typeof document === 'undefined') {
      backdropDirty = false;
      return;
    }
    const w = Math.max(2, Math.round(width));
    const h = Math.max(2, Math.round(height));
    if (!backdropCanvas) {
      backdropCanvas = document.createElement('canvas');
    }
    // Slight cap on offscreen resolution for crispness + speed
    const scale = Math.min(1, 1600 / Math.max(w, h));
    backdropCanvas.width = Math.max(2, Math.round(w * scale));
    backdropCanvas.height = Math.max(2, Math.round(h * scale));
    const g = backdropCanvas.getContext('2d');
    if (!g) {
      backdropDirty = false;
      return;
    }
    const bw = backdropCanvas.width;
    const bh = backdropCanvas.height;
    const cx = bw * 0.5;
    const cy = bh * 0.5;
    const rad = Math.hypot(bw, bh) * 0.62;

    // Deep space obsidian base
    const base = g.createRadialGradient(cx, cy, rad * 0.02, cx, cy, rad);
    if (currentPreset === 'binary') {
      base.addColorStop(0.0, '#0f162c');
      base.addColorStop(0.45, '#080c1a');
      base.addColorStop(1.0, '#04060d');
    } else if (currentPreset === 'figure8') {
      base.addColorStop(0.0, '#130e24');
      base.addColorStop(0.48, '#080a19');
      base.addColorStop(1.0, '#04060d');
    } else if (currentPreset === 'collider') {
      base.addColorStop(0.0, '#11152b');
      base.addColorStop(0.5, '#070a18');
      base.addColorStop(1.0, '#04060d');
    } else {
      base.addColorStop(0.0, '#101428');
      base.addColorStop(0.45, '#070a16');
      base.addColorStop(1.0, '#04060d');
    }
    g.fillStyle = base;
    g.fillRect(0, 0, bw, bh);

    // Subtle multi-layered nebula dust clouds
    const clouds = currentPreset === 'figure8'
      ? [
          { x: 0.3, y: 0.42, r: 0.38, c: 'rgba(245, 158, 11, 0.075)' },
          { x: 0.72, y: 0.58, r: 0.38, c: 'rgba(34, 211, 238, 0.075)' },
          { x: 0.5, y: 0.5, r: 0.32, c: 'rgba(217, 70, 239, 0.065)' }
        ]
      : currentPreset === 'binary'
      ? [
          { x: 0.34, y: 0.52, r: 0.4, c: 'rgba(245, 158, 11, 0.08)' },
          { x: 0.67, y: 0.46, r: 0.4, c: 'rgba(56, 189, 248, 0.085)' },
          { x: 0.5, y: 0.25, r: 0.3, c: 'rgba(139, 92, 246, 0.045)' }
        ]
      : currentPreset === 'collider'
      ? [
          { x: 0.3, y: 0.36, r: 0.36, c: 'rgba(245, 158, 11, 0.09)' },
          { x: 0.7, y: 0.64, r: 0.36, c: 'rgba(34, 211, 238, 0.085)' },
          { x: 0.5, y: 0.5, r: 0.34, c: 'rgba(168, 85, 247, 0.055)' }
        ]
      : [
          { x: 0.5, y: 0.5, r: 0.38, c: 'rgba(245, 158, 11, 0.085)' },
          { x: 0.32, y: 0.38, r: 0.38, c: 'rgba(56, 189, 248, 0.06)' },
          { x: 0.7, y: 0.62, r: 0.36, c: 'rgba(168, 85, 247, 0.055)' },
          { x: 0.65, y: 0.3, r: 0.26, c: 'rgba(251, 113, 133, 0.04)' }
        ];

    for (let i = 0; i < clouds.length; i++) {
      const cl = clouds[i];
      const gx = cl.x * bw;
      const gy = cl.y * bh;
      const gr = cl.r * Math.min(bw, bh) * 1.15;
      const grad = g.createRadialGradient(gx, gy, 0, gx, gy, gr);
      grad.addColorStop(0, cl.c);
      grad.addColorStop(0.55, cl.c.replace(/[\d.]+\)$/, '0.025)'));
      grad.addColorStop(1, 'rgba(4, 6, 13, 0)');
      g.fillStyle = grad;
      g.fillRect(0, 0, bw, bh);
    }

    backdropDirty = false;
  }

  function rebuildMassiveIndex() {
    massiveIdx.length = 0;
    for (let i = 0; i < bodies.length; i++) {
      if (bodies[i].isMassive) {
        massiveIdx.push(i);
      }
    }
  }

  function spawnShockwave(x, y, maxRadius, colorRGB, duration, startRadius) {
    if (shockwaves.length >= MAX_SHOCKWAVES) {
      shockwaves.shift();
    }
    const r0 = startRadius != null ? startRadius : 4;
    shockwaves.push({
      x: x,
      y: y,
      startRadius: r0,
      radius: r0,
      maxRadius: maxRadius,
      color: colorRGB || '251, 191, 36',
      age: 0,
      duration: duration || 0.75
    });
  }

  function spawnSparks(x, y, count, speedScale, colorRGB) {
    for (let i = 0; i < count; i++) {
      if (sparks.length >= MAX_SPARKS) {
        sparks.shift();
      }
      const ang = Math.random() * TAU;
      const spd = (35 + Math.random() * 145) * speedScale;
      sparks.push({
        x: x,
        y: y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd,
        life: 0,
        maxLife: 0.35 + Math.random() * 0.55,
        size: 1.0 + Math.random() * 1.9,
        color: colorRGB || '253, 224, 71'
      });
    }
  }

  function triggerMergeAudio(mass) {
    if (!audio || typeof audio.playNote !== 'function') return;
    if (simTime - lastMergeAudioTime < 0.085) return;
    lastMergeAudioTime = simTime;
    // Heavier merges sound deeper
    const pitch = clamp(0.78 - Math.log10(Math.max(1, mass)) * 0.16 + (Math.random() - 0.5) * 0.12, 0.08, 0.92);
    const vel = clamp(0.32 + Math.log10(Math.max(1, mass)) * 0.14, 0.28, 0.85);
    audio.playNote(pitch, vel, 'merge');
  }

  function triggerLaunchAudio(speed, isHeavy) {
    if (!audio || typeof audio.playNote !== 'function') return;
    const norm = isHeavy
      ? clamp(0.28 + (1 - clamp(speed / 360, 0, 1)) * 0.25, 0.15, 0.65)
      : clamp(0.45 + clamp(speed / 360, 0, 1) * 0.45, 0.35, 0.96);
    audio.playNote(norm, 0.7, 'chime');
  }

  // ---------- PRESET BUILDERS ----------

  function initGalaxyPreset() {
    const rand = seededRand(90210);
    const cx = width * 0.5;
    const cy = height * 0.5;
    const minDim = Math.min(width, height);
    const maxR = minDim * 0.46;

    // Physical calibration for crisp stable rotation
    presetG = 420;
    baseSoftening = 14;
    coreSoftening = 12;
    substeps = 2;
    trailSampleInterval = 0.022;

    const coreMass = 1650;
    bodies.push(createBody({
      x: cx,
      y: cy,
      vx: 0,
      vy: 0,
      mass: coreMass,
      radius: clamp(minDim * 0.021, 10, 16),
      palette: 'gold',
      isMassive: true,
      isBlackHole: true,
      hasRing: true,
      ringTilt: 0.34,
      ringAngle: -0.28,
      ringScale: 3.8,
      spinRate: 0.55,
      glowScale: 6.8,
      trailCap: 16
    }));

    const armCount = 4;
    const totalStars = 560;
    const eps2 = baseSoftening * baseSoftening;

    // 8 luminous giant anchor stars distributed symmetrically along spiral arms
    for (let a = 0; a < armCount; a++) {
      for (let tier = 0; tier < 2; tier++) {
        const rFrac = tier === 0 ? 0.34 + rand() * 0.08 : 0.62 + rand() * 0.12;
        const r = minDim * 0.095 + rFrac * (maxR - minDim * 0.095);
        const armAngle = (a / armCount) * TAU + rFrac * 2.9 + (rand() - 0.5) * 0.18;
        const x = cx + Math.cos(armAngle) * r;
        const y = cy + Math.sin(armAngle) * r;
        const vCirc = Math.sqrt((presetG * coreMass * r * r) / Math.pow(r * r + eps2, 1.5));
        const tx = -Math.sin(armAngle);
        const ty = Math.cos(armAngle);
        const pal = tier === 0 ? (a % 2 === 0 ? 'amber' : 'coral') : (a % 2 === 0 ? 'blueWhite' : 'cyan');
        bodies.push(createBody({
          x, y,
          vx: tx * vCirc,
          vy: ty * vCirc,
          mass: 22 + rand() * 14,
          radius: 3.3 + rand() * 1.4,
          palette: pal,
          isMassive: true,
          hasFlare: true,
          hasRing: tier === 0 && a % 2 === 0,
          ringTilt: 0.4 + rand() * 0.3,
          ringAngle: rand() * TAU,
          ringScale: 3.2,
          spinRate: 0.28 + rand() * 0.3,
          glowScale: 6.2,
          brightness: 1.0,
          trailCap: 38
        }));
      }
    }

    // Main spiral arms + bulge + outer halo
    for (let i = 0; i < totalStars; i++) {
      const isHalo = i >= totalStars - 40;
      let r, angle, palette, radius, brightness;

      if (isHalo) {
        r = maxR * (0.78 + rand() * 0.46);
        angle = rand() * TAU;
        palette = rand() > 0.4 ? 'ice' : 'magenta';
        radius = 1.0 + rand() * 1.2;
        brightness = 0.42 + rand() * 0.42;
      } else {
        const u = Math.pow(rand(), 0.72);
        r = minDim * 0.055 + u * (maxR - minDim * 0.055);
        const armIdx = i % armCount;
        const twist = 3.15 * Math.pow(u, 0.88);
        const scatter = (rand() - 0.5) * (0.28 + u * 0.42) + (rand() - 0.5) * 0.16;
        angle = (armIdx / armCount) * TAU + twist + scatter;

        const temp = rand();
        if (u < 0.25) {
          palette = temp > 0.35 ? 'amber' : (temp > 0.1 ? 'gold' : 'coral');
        } else if (u < 0.62) {
          palette = temp > 0.62 ? 'amber' : (temp > 0.35 ? 'coral' : (temp > 0.15 ? 'blueWhite' : 'cyan'));
        } else {
          palette = temp > 0.55 ? 'cyan' : (temp > 0.25 ? 'blueWhite' : (temp > 0.1 ? 'ice' : 'magenta'));
        }
        radius = 0.95 + Math.pow(rand(), 2.4) * 2.2;
        brightness = 0.48 + Math.pow(rand(), 0.8) * 0.52;
      }

      const x = cx + Math.cos(angle) * r;
      const y = cy + Math.sin(angle) * r;
      // Approximate enclosed mass contribution from inner giant stars
      const enclosedMass = coreMass + (r / maxR) * 65;
      const vCirc = Math.sqrt((presetG * enclosedMass * r * r) / Math.pow(r * r + eps2, 1.5));
      const vJitter = isHalo ? (0.78 + rand() * 0.38) : (0.94 + rand() * 0.11);
      const radialDrift = isHalo ? (rand() - 0.5) * 18 : (rand() - 0.5) * 6;
      const tx = -Math.sin(angle);
      const ty = Math.cos(angle);
      const rx = Math.cos(angle);
      const ry = Math.sin(angle);

      bodies.push(createBody({
        x, y,
        vx: tx * vCirc * vJitter + rx * radialDrift,
        vy: ty * vCirc * vJitter + ry * radialDrift,
        mass: 0.4 + rand() * 0.8,
        radius,
        palette,
        isMassive: false,
        brightness,
        glowScale: 4.3,
        trailCap: isHalo ? 16 : (i % 4 === 0 ? 18 : 10)
      }));
    }
  }

  function initBinaryPreset() {
    const rand = seededRand(13579);
    const cx = width * 0.5;
    const cy = height * 0.5;
    const minDim = Math.min(width, height);

    presetG = 480;
    baseSoftening = 10;
    coreSoftening = 6;
    substeps = 3;
    trailSampleInterval = 0.018;

    const m1 = 560;
    const m2 = 440;
    const mTot = m1 + m2;
    const sep = minDim * 0.145;
    const r1 = sep * (m2 / mTot);
    const r2 = sep * (m1 / mTot);

    // Exact circular binary orbit velocities around barycenter
    const omega = Math.sqrt((presetG * mTot) / (sep * sep * sep));
    const v1 = omega * r1;
    const v2 = omega * r2;

    // Star A: luminous amber-gold giant
    bodies.push(createBody({
      x: cx - r1,
      y: cy,
      vx: 0,
      vy: v1,
      mass: m1,
      radius: clamp(minDim * 0.022, 10, 15),
      palette: 'amber',
      isMassive: true,
      hasFlare: true,
      hasRing: true,
      ringTilt: 0.42,
      ringAngle: 0.3,
      ringScale: 2.6,
      spinRate: 0.5,
      glowScale: 7.2,
      trailCap: 64
    }));

    // Star B: radiant electric cyan-blue giant
    bodies.push(createBody({
      x: cx + r2,
      y: cy,
      vx: 0,
      vy: -v2,
      mass: m2,
      radius: clamp(minDim * 0.019, 9, 13.5),
      palette: 'cyan',
      isMassive: true,
      hasFlare: true,
      hasRing: true,
      ringTilt: 0.48,
      ringAngle: -0.5,
      ringScale: 2.6,
      spinRate: -0.62,
      glowScale: 7.0,
      trailCap: 64
    }));

    // 4 prominent circumbinary exoplanets with lush ribbons
    const planetDefs = [
      { rMult: 2.02, ang: 0.25, pal: 'coral', rad: 4.2, mass: 5 },
      { rMult: 2.48, ang: 2.2, pal: 'gold', rad: 4.8, mass: 6 },
      { rMult: 2.95, ang: 4.05, pal: 'magenta', rad: 4.1, mass: 4.5 },
      { rMult: 3.38, ang: 5.2, pal: 'blueWhite', rad: 3.8, mass: 4 }
    ];
    for (let i = 0; i < planetDefs.length; i++) {
      const pd = planetDefs[i];
      const r = sep * pd.rMult;
      const vCirc = Math.sqrt((presetG * mTot) / r);
      bodies.push(createBody({
        x: cx + Math.cos(pd.ang) * r,
        y: cy + Math.sin(pd.ang) * r,
        vx: -Math.sin(pd.ang) * vCirc,
        vy: Math.cos(pd.ang) * vCirc,
        mass: pd.mass,
        radius: pd.rad,
        palette: pd.pal,
        isMassive: true,
        isPlanet: true,
        hasRing: i === 1,
        ringTilt: 0.35,
        ringAngle: 0.7,
        ringScale: 2.5,
        spinRate: 0.4,
        glowScale: 5.2,
        trailCap: 56
      }));
    }

    // Circumbinary resonant rings
    const ringCount = 445;
    for (let i = 0; i < ringCount; i++) {
      const band = i % 3;
      const baseFrac = band === 0 ? 1.82 + rand() * 0.42 : band === 1 ? 2.42 + rand() * 0.52 : 3.05 + rand() * 0.58;
      const r = sep * baseFrac;
      const ang = rand() * TAU;
      const vCirc = Math.sqrt((presetG * mTot) / r) * (0.97 + rand() * 0.06);
      const pal = band === 0
        ? (rand() > 0.45 ? 'amber' : 'coral')
        : band === 1
        ? (rand() > 0.5 ? 'cyan' : 'gold')
        : (rand() > 0.42 ? 'ice' : 'magenta');
      bodies.push(createBody({
        x: cx + Math.cos(ang) * r,
        y: cy + Math.sin(ang) * r,
        vx: -Math.sin(ang) * vCirc,
        vy: Math.cos(ang) * vCirc,
        mass: 0.4 + rand() * 0.5,
        radius: 0.9 + Math.pow(rand(), 2.2) * 1.9,
        palette: pal,
        isMassive: false,
        brightness: 0.45 + rand() * 0.55,
        glowScale: 4.1,
        trailCap: i % 5 === 0 ? 18 : 10
      }));
    }

    // Inner figure-8/Trojan resonant wisps around L4/L5 regions
    const trojanCount = 48;
    for (let i = 0; i < trojanCount; i++) {
      const lAngle = i % 2 === 0 ? Math.PI * 0.5 : -Math.PI * 0.5;
      const r = sep * (2.6 + (rand() - 0.5) * 0.2);
      const ang = lAngle + (rand() - 0.5) * 0.55;
      const vCirc = Math.sqrt((presetG * mTot) / r);
      bodies.push(createBody({
        x: cx + Math.cos(ang) * r,
        y: cy + Math.sin(ang) * r,
        vx: -Math.sin(ang) * vCirc,
        vy: Math.cos(ang) * vCirc,
        mass: 0.3,
        radius: 1.2 + rand() * 1.1,
        palette: i % 2 === 0 ? 'gold' : 'cyan',
        isMassive: false,
        brightness: 0.8,
        glowScale: 4.4,
        trailCap: 18
      }));
    }
  }

  function initFigure8Preset() {
    const rand = seededRand(20268);
    const cx = width * 0.5;
    const cy = height * 0.5;
    const minDim = Math.min(width, height);

    // Chenciner-Montgomery-Moore (1993) exact 3-body Figure-8 initial conditions
    // G_0 = 1, m_0 = 1, Period T ≈ 6.32591398
    const L = Math.min(width * 0.34, minDim * 0.355);
    figure8Scale = L;
    const tau = 0.88; // 1 dimensionless unit = 0.88s => full loop ~5.57s
    const m = 100;
    presetG = (L * L * L) / (tau * tau * m);
    baseSoftening = Math.max(8, L * 0.09);
    coreSoftening = Math.max(0.5, L * 0.008); // Tiny softening keeps Moore orbit razor-pure
    substeps = 8;
    trailSampleInterval = 0.015;

    const vScale = L / tau;

    const x1 = 0.97000436;
    const y1 = -0.24308753;
    const vx3 = -0.93240737;
    const vy3 = -0.86473146;

    const coreDefs = [
      { x: x1, y: y1, vx: -vx3 * 0.5, vy: -vy3 * 0.5, pal: 'gold' },
      { x: -x1, y: -y1, vx: -vx3 * 0.5, vy: -vy3 * 0.5, pal: 'cyan' },
      { x: 0, y: 0, vx: vx3, vy: vy3, pal: 'magenta' }
    ];

    // Gently integrate dimensionless orbit to sample tracer dust along the exact loop!
    const sampleCount = 120;
    const traceX = new Float32Array(sampleCount);
    const traceY = new Float32Array(sampleCount);
    const traceVX = new Float32Array(sampleCount);
    const traceVY = new Float32Array(sampleCount);
    {
      const sx = [x1, -x1, 0];
      const sy = [y1, -y1, 0];
      const svx = [-vx3 * 0.5, -vx3 * 0.5, vx3];
      const svy = [-vy3 * 0.5, -vy3 * 0.5, vy3];
      const sax = [0, 0, 0];
      const say = [0, 0, 0];
      const calcA = () => {
        sax[0] = sax[1] = sax[2] = 0;
        say[0] = say[1] = say[2] = 0;
        for (let i = 0; i < 3; i++) {
          for (let j = i + 1; j < 3; j++) {
            const dx = sx[j] - sx[i];
            const dy = sy[j] - sy[i];
            const d2 = dx * dx + dy * dy;
            const inv = 1 / (d2 * Math.sqrt(d2));
            sax[i] += dx * inv;
            say[i] += dy * inv;
            sax[j] -= dx * inv;
            say[j] -= dy * inv;
          }
        }
      };
      calcA();
      const dtS = 6.325914 / (sampleCount * 8);
      for (let k = 0; k < sampleCount; k++) {
        traceX[k] = sx[0];
        traceY[k] = sy[0];
        traceVX[k] = svx[0];
        traceVY[k] = svy[0];
        for (let s = 0; s < 8; s++) {
          for (let i = 0; i < 3; i++) {
            svx[i] += 0.5 * sax[i] * dtS;
            svy[i] += 0.5 * say[i] * dtS;
            sx[i] += svx[i] * dtS;
            sy[i] += svy[i] * dtS;
          }
          calcA();
          for (let i = 0; i < 3; i++) {
            svx[i] += 0.5 * sax[i] * dtS;
            svy[i] += 0.5 * say[i] * dtS;
          }
        }
      }
    }

    // Spawn the 3 heroic choreographed stars
    for (let i = 0; i < 3; i++) {
      const cd = coreDefs[i];
      bodies.push(createBody({
        x: cx + cd.x * L,
        y: cy + cd.y * L,
        vx: cd.vx * vScale,
        vy: cd.vy * vScale,
        mass: m,
        radius: clamp(minDim * 0.017, 8, 12.5),
        palette: cd.pal,
        isMassive: true,
        isCoreLock: true,
        hasFlare: true,
        hasRing: true,
        ringTilt: 0.42,
        ringAngle: i * 1.1,
        ringScale: 2.5,
        spinRate: (i % 2 === 0 ? 1 : -1) * 0.65,
        glowScale: 7.4,
        trailCap: MAX_TRAIL_LEN
      }));
    }

    // Flowing tracer dust ribbons along the exact Moore figure-8 manifold
    const tracerColors = ['gold', 'cyan', 'magenta'];
    const tracerCount = 340;
    for (let i = 0; i < tracerCount; i++) {
      const idx = Math.floor((i / tracerCount) * sampleCount) % sampleCount;
      const spread = (rand() - 0.5) * 0.068 * L;
      const spreadAng = rand() * TAU;
      const px = cx + traceX[idx] * L + Math.cos(spreadAng) * spread;
      const py = cy + traceY[idx] * L + Math.sin(spreadAng) * spread;
      const vJ = 0.92 + rand() * 0.16;
      bodies.push(createBody({
        x: px,
        y: py,
        vx: traceVX[idx] * vScale * vJ * 0.62 + (rand() - 0.5) * 14,
        vy: traceVY[idx] * vScale * vJ * 0.62 + (rand() - 0.5) * 14,
        mass: 0.25,
        radius: 0.95 + Math.pow(rand(), 2.2) * 1.5,
        palette: tracerColors[i % 3],
        isMassive: false,
        isTracer: true,
        brightness: 0.45 + rand() * 0.45,
        glowScale: 3.9,
        trailCap: i % 3 === 0 ? 18 : 12
      }));
    }

    // Distant serene ice-blue / violet orbital halo framing the choreography
    const haloCount = 120;
    const totalM = m * 3;
    for (let i = 0; i < haloCount; i++) {
      const ang = rand() * TAU;
      const r = L * (1.26 + rand() * 0.46);
      const vCirc = Math.sqrt((presetG * totalM) / r) * (0.94 + rand() * 0.12);
      const pal = i % 3 === 0 ? 'ice' : (i % 3 === 1 ? 'blueWhite' : 'magenta');
      bodies.push(createBody({
        x: cx + Math.cos(ang) * r,
        y: cy + Math.sin(ang) * r,
        vx: -Math.sin(ang) * vCirc,
        vy: Math.cos(ang) * vCirc,
        mass: 0.2,
        radius: 0.85 + rand() * 1.15,
        palette: pal,
        isMassive: false,
        brightness: 0.35 + rand() * 0.4,
        glowScale: 3.8,
        trailCap: 12
      }));
    }
  }

  function initColliderPreset() {
    const rand = seededRand(77412);
    const cx = width * 0.5;
    const cy = height * 0.5;
    const minDim = Math.min(width, height);

    presetG = 420;
    baseSoftening = 16;
    coreSoftening = 18;
    substeps = 2;
    trailSampleInterval = 0.022;

    const galRadius = minDim * 0.27;
    const offsetX = Math.min(width * 0.23, minDim * 0.34);
    const offsetY = minDim * 0.14;
    const coreMass = 860;
    const eps2 = baseSoftening * baseSoftening;

    const galaxies = [
      {
        cx: cx - offsetX,
        cy: cy - offsetY,
        vx: 56,
        vy: 24,
        spinDir: 1,
        corePal: 'gold',
        armPals: ['amber', 'gold', 'coral', 'amber'],
        tilt: -0.22
      },
      {
        cx: cx + offsetX,
        cy: cy + offsetY,
        vx: -56,
        vy: -24,
        spinDir: -1,
        corePal: 'cyan',
        armPals: ['cyan', 'blueWhite', 'magenta', 'ice'],
        tilt: 0.24
      }
    ];

    for (let g = 0; g < galaxies.length; g++) {
      const gal = galaxies[g];
      bodies.push(createBody({
        x: gal.cx,
        y: gal.cy,
        vx: gal.vx,
        vy: gal.vy,
        mass: coreMass,
        radius: clamp(minDim * 0.017, 8.5, 13),
        palette: gal.corePal,
        isMassive: true,
        isBlackHole: true,
        hasRing: true,
        ringTilt: 0.38,
        ringAngle: gal.tilt,
        ringScale: 3.4,
        spinRate: gal.spinDir * 0.6,
        glowScale: 6.4,
        trailCap: 40
      }));

      // 5 glowing anchor giants inside each spiral
      for (let k = 0; k < 5; k++) {
        const u = 0.28 + (k / 5) * 0.56;
        const r = minDim * 0.055 + u * (galRadius - minDim * 0.055);
        const ang = (k / 5) * TAU + gal.spinDir * u * 2.4;
        const dx = Math.cos(ang) * r;
        const dy = Math.sin(ang) * r;
        const vCirc = Math.sqrt((presetG * coreMass * r * r) / Math.pow(r * r + eps2, 1.5));
        const tx = -Math.sin(ang) * gal.spinDir;
        const ty = Math.cos(ang) * gal.spinDir;
        bodies.push(createBody({
          x: gal.cx + dx,
          y: gal.cy + dy,
          vx: gal.vx + tx * vCirc,
          vy: gal.vy + ty * vCirc,
          mass: 16 + rand() * 8,
          radius: 3.1 + rand() * 1.1,
          palette: gal.armPals[k % gal.armPals.length],
          isMassive: true,
          hasFlare: true,
          glowScale: 5.5,
          trailCap: 28
        }));
      }

      // 300 spiral arm stars per galaxy
      const armCount = 3;
      for (let i = 0; i < 300; i++) {
        const u = Math.pow(rand(), 0.78);
        const r = minDim * 0.04 + u * (galRadius - minDim * 0.04);
        const arm = i % armCount;
        const twist = gal.spinDir * 2.85 * Math.pow(u, 0.85);
        const scatter = (rand() - 0.5) * (0.34 + u * 0.35);
        const ang = (arm / armCount) * TAU + twist + scatter;
        const dx = Math.cos(ang) * r;
        const dy = Math.sin(ang) * r;
        const vCirc = Math.sqrt((presetG * coreMass * r * r) / Math.pow(r * r + eps2, 1.5));
        const vJ = 0.94 + rand() * 0.12;
        const tx = -Math.sin(ang) * gal.spinDir;
        const ty = Math.cos(ang) * gal.spinDir;
        const pal = gal.armPals[Math.floor(rand() * gal.armPals.length)];
        bodies.push(createBody({
          x: gal.cx + dx,
          y: gal.cy + dy,
          vx: gal.vx + tx * vCirc * vJ,
          vy: gal.vy + ty * vCirc * vJ,
          mass: 0.4 + rand() * 0.5,
          radius: 0.9 + Math.pow(rand(), 2.1) * 1.9,
          palette: pal,
          isMassive: false,
          brightness: 0.48 + rand() * 0.52,
          glowScale: 4.1,
          trailCap: i % 4 === 0 ? 18 : 10
        }));
      }
    }
  }

  function loadPreset(presetId) {
    currentPreset = PRESETS.some(p => p.id === presetId) ? presetId : 'galaxy';
    bodies.length = 0;
    shockwaves.length = 0;
    sparks.length = 0;
    mergeCount = 0;
    simTime = 0;
    pointer.down = false;
    pointer.wellStrength = 0;
    pointer.repelStrength = 0;
    backdropDirty = true;

    if (currentPreset === 'binary') {
      initBinaryPreset();
    } else if (currentPreset === 'figure8') {
      initFigure8Preset();
    } else if (currentPreset === 'collider') {
      initColliderPreset();
    } else {
      initGalaxyPreset();
    }

    rebuildMassiveIndex();
    computeAccelerations();
    // Pre-populate a short gentle trail aesthetic on frame 0 so screenshots look lush immediately
    seedInitialTrails();
    if (backdropDirty) rebuildBackdrop();
  }

  function seedInitialTrails() {
    // Advance gently backward-style visual trails along velocity so frame 1 already shows motion ribbons
    for (let i = 0; i < bodies.length; i++) {
      const b = bodies[i];
      if (b.isBlackHole && currentPreset === 'galaxy') continue;
      const steps = b.isCoreLock ? 18 : b.isMassive ? 10 : 4;
      const dtBack = 0.016;
      b.trailCount = 0;
      b.trailHead = 0;
      for (let s = steps; s >= 0; s--) {
        const px = b.x - b.vx * dtBack * s;
        const py = b.y - b.vy * dtBack * s;
        b.trailX[steps - s] = px;
        b.trailY[steps - s] = py;
      }
      b.trailHead = steps;
      b.trailCount = steps + 1;
    }
  }

  // ---------- PHYSICS: SYMPLECTIC VELOCITY VERLET ----------

  function computeAccelerations() {
    const G = presetG * controlValues.gravity;
    const softMult = controlValues.softening;
    const eps2 = Math.max(4, (baseSoftening * softMult) * (baseSoftening * softMult));
    const coreEps2 = Math.max(0.25, (coreSoftening * softMult) * (coreSoftening * softMult));
    const n = bodies.length;
    const mLen = massiveIdx.length;

    // Reset accelerations
    for (let i = 0; i < n; i++) {
      bodies[i].ax = 0;
      bodies[i].ay = 0;
    }

    // Massive <-> Massive exact pairwise Newtonian gravity
    for (let ii = 0; ii < mLen; ii++) {
      const i = massiveIdx[ii];
      const bi = bodies[i];
      for (let jj = ii + 1; jj < mLen; jj++) {
        const j = massiveIdx[jj];
        const bj = bodies[j];
        const dx = bj.x - bi.x;
        const dy = bj.y - bi.y;
        const useCoreEps = bi.isCoreLock && bj.isCoreLock;
        const d2 = dx * dx + dy * dy + (useCoreEps ? coreEps2 : eps2);
        const invDist = 1 / Math.sqrt(d2);
        const invDist3 = invDist * invDist * invDist;
        const f = G * invDist3;

        // Core-locked figure-8 stars ignore tiny launched/planet perturbations if both aren't core-locked
        if (bi.isCoreLock && !bj.isCoreLock && !bj.isBlackHole && bj.mass < 30) continue;
        if (bj.isCoreLock && !bi.isCoreLock && !bi.isBlackHole && bi.mass < 30) continue;

        bi.ax += dx * f * bj.mass;
        bi.ay += dy * f * bj.mass;
        bj.ax -= dx * f * bi.mass;
        bj.ay -= dy * f * bi.mass;
      }
    }

    // Light bodies <- Massive bodies
    for (let i = 0; i < n; i++) {
      const bi = bodies[i];
      if (bi.isMassive) continue;
      let ax = 0;
      let ay = 0;
      const bx = bi.x;
      const by = bi.y;
      const bodyEps2 = bi.isTracer ? eps2 * 3.2 : eps2;
      for (let jj = 0; jj < mLen; jj++) {
        const bj = bodies[massiveIdx[jj]];
        const dx = bj.x - bx;
        const dy = bj.y - by;
        const d2 = dx * dx + dy * dy + bodyEps2;
        const invDist = 1 / Math.sqrt(d2);
        const invDist3 = invDist * invDist * invDist;
        const s = G * bj.mass * invDist3;
        ax += dx * s;
        ay += dy * s;
      }
      bi.ax = ax;
      bi.ay = ay;
    }

    // Active pointer tool force field (well = luminous black hole, repel = supernova repulsor)
    if (pointer.wellStrength > 0.01) {
      const wellMass = 1950 * pointer.wellStrength;
      const wellEps2 = 22 * 22;
      const px = pointer.x;
      const py = pointer.y;
      for (let i = 0; i < n; i++) {
        const bi = bodies[i];
        const dx = px - bi.x;
        const dy = py - bi.y;
        const r2 = dx * dx + dy * dy;
        const d2 = r2 + wellEps2;
        const invDist = 1 / Math.sqrt(d2);
        const f = (G * wellMass) * invDist * invDist * invDist;
        // Add subtle swirling frame-drag tangent so matter spirals into an accretion vortex
        const swirl = f * 0.42 * (bi.isMassive ? 0.2 : 1.0);
        bi.ax += dx * f - dy * swirl;
        bi.ay += dy * f + dx * swirl;
        if (bi.isCoreLock && pointer.wellStrength > 0.25) {
          bi.isCoreLock = false; // User deliberately broke choreography
        }
      }
    }

    if (pointer.repelStrength > 0.01) {
      const repStrength = 1450 * pointer.repelStrength;
      const repEps2 = 28 * 28;
      const px = pointer.x;
      const py = pointer.y;
      for (let i = 0; i < n; i++) {
        const bi = bodies[i];
        const dx = bi.x - px;
        const dy = bi.y - py;
        const d2 = dx * dx + dy * dy + repEps2;
        const invDist = 1 / Math.sqrt(d2);
        const f = (G * repStrength) * invDist * invDist * invDist;
        const mult = bi.isMassive ? 0.55 : 1.35;
        bi.ax += dx * f * mult;
        bi.ay += dy * f * mult;
        if (bi.isCoreLock && pointer.repelStrength > 0.25) {
          bi.isCoreLock = false;
        }
      }
    }
  }

  function handleCollisions() {
    if (massiveIdx.length === 0) return;
    let removedAny = false;

    // 1. Check massive-to-massive collisions (skip core-locked Figure-8 stars)
    for (let ii = 0; ii < massiveIdx.length; ii++) {
      const i = massiveIdx[ii];
      const bi = bodies[i];
      if (!bi || bi._dead) continue;
      for (let jj = ii + 1; jj < massiveIdx.length; jj++) {
        const j = massiveIdx[jj];
        const bj = bodies[j];
        if (!bj || bj._dead) continue;
        if (bi.isCoreLock && bj.isCoreLock) continue;

        const dx = bj.x - bi.x;
        const dy = bj.y - bi.y;
        const dist = Math.hypot(dx, dy);
        const hitDist = (bi.radius + bj.radius) * 0.72;
        if (dist < hitDist) {
          // Survivor is heavier body
          const a = bi.mass >= bj.mass ? bi : bj;
          const b = bi.mass >= bj.mass ? bj : bi;
          const newMass = a.mass + b.mass;
          a.vx = (a.vx * a.mass + b.vx * b.mass) / newMass;
          a.vy = (a.vy * a.mass + b.vy * b.mass) / newMass;
          a.x = (a.x * a.mass + b.x * b.mass) / newMass;
          a.y = (a.y * a.mass + b.y * b.mass) / newMass;
          a.mass = newMass;
          a.radius = Math.min(20, Math.sqrt(a.radius * a.radius + b.radius * b.radius * 0.35));
          if (b.isBlackHole) a.isBlackHole = true;
          b._dead = true;
          removedAny = true;
          mergeCount++;

          const col = PALETTES[b.palette].ribbon;
          spawnShockwave(a.x, a.y, clamp(45 + Math.sqrt(newMass) * 2.2, 55, 160), col, 0.85, a.isBlackHole ? a.radius * 1.18 : 4);
          spawnSparks(a.x, a.y, 18, 1.15, col);
          triggerMergeAudio(newMass);
        }
      }
    }

    // 2. Active user black-hole well swallows close dust / stars gracefully and emits golden rings
    if (pointer.wellStrength > 0.45) {
      const px = pointer.x;
      const py = pointer.y;
      const eventHorizon = 15;
      for (let i = 0; i < bodies.length; i++) {
        const b = bodies[i];
        if (b._dead || b.isBlackHole || b.isCoreLock) continue;
        const d = Math.hypot(b.x - px, b.y - py);
        if (d < eventHorizon) {
          if (b.isMassive) {
            b._dead = true;
            removedAny = true;
            mergeCount++;
            const col = PALETTES[b.palette].ribbon;
            spawnShockwave(px, py, 95, col, 0.72);
            spawnSparks(px, py, 16, 1.1, col);
            triggerMergeAudio(b.mass * 2);
          } else {
            // Slingshot dust out along tangent with a spark burst so particle count stays rich!
            const ang = Math.random() * TAU;
            const jetR = eventHorizon + 12 + Math.random() * 14;
            b.x = px + Math.cos(ang) * jetR;
            b.y = py + Math.sin(ang) * jetR;
            b.vx = Math.cos(ang + 1.1) * (190 + Math.random() * 120);
            b.vy = Math.sin(ang + 1.1) * (190 + Math.random() * 120);
            resetTrail(b);
            if (Math.random() < 0.25) {
              spawnSparks(px, py, 3, 0.85, PALETTES[b.palette].ribbon);
            }
          }
        }
      }
    }

    // 3. Light bodies falling very close to a black hole slingshot / flash mildly
    for (let m = 0; m < massiveIdx.length; m++) {
      const bh = bodies[massiveIdx[m]];
      if (!bh || bh._dead || !bh.isBlackHole) continue;
      const captureR = bh.radius * 0.88;
      for (let i = 0; i < bodies.length; i++) {
        const b = bodies[i];
        if (b._dead || b.isMassive) continue;
        const dx = b.x - bh.x;
        const dy = b.y - bh.y;
        const d2 = dx * dx + dy * dy;
        if (d2 < captureR * captureR) {
          // Respawn into outer orbital halo or polar jet so the galaxy stays eternally lush
          const ang = Math.random() * TAU;
          const outR = Math.min(width, height) * (0.28 + Math.random() * 0.16);
          const vCirc = Math.sqrt((presetG * controlValues.gravity * bh.mass) / Math.max(outR, 30));
          b.x = bh.x + Math.cos(ang) * outR;
          b.y = bh.y + Math.sin(ang) * outR;
          b.vx = bh.vx - Math.sin(ang) * vCirc;
          b.vy = bh.vy + Math.cos(ang) * vCirc;
          resetTrail(b);
          if (Math.random() < 0.18) {
            spawnShockwave(bh.x, bh.y, 44, '251, 191, 36', 0.48, bh.radius * 1.18);
            spawnSparks(bh.x, bh.y, 4, 0.65, '253, 224, 71');
            triggerMergeAudio(12);
          }
        }
      }
    }

    if (removedAny) {
      let write = 0;
      for (let i = 0; i < bodies.length; i++) {
        if (!bodies[i]._dead) {
          bodies[write++] = bodies[i];
        }
      }
      bodies.length = write;
      rebuildMassiveIndex();
    }
  }

  function step(dt) {
    if (!dt || dt <= 0) return;
    const clampedDt = Math.min(dt, 0.05);
    simTime += clampedDt;

    // Smooth interactive tool ramp-up/down
    if (pointer.down && pointer.activeTool === 'well') {
      pointer.wellStrength = lerp(pointer.wellStrength, 1.0, Math.min(1, clampedDt * 9));
      pointer.pulseTimer += clampedDt;
      if (pointer.pulseTimer > 0.42) {
        pointer.pulseTimer = 0;
        spawnShockwave(pointer.x, pointer.y, 76, '245, 158, 11', 0.62);
      }
    } else {
      pointer.wellStrength = Math.max(0, pointer.wellStrength - clampedDt * 4.5);
    }

    if (pointer.down && pointer.activeTool === 'repel') {
      pointer.repelStrength = lerp(pointer.repelStrength, 1.0, Math.min(1, clampedDt * 12));
      pointer.pulseTimer += clampedDt;
      if (pointer.pulseTimer > 0.28) {
        pointer.pulseTimer = 0;
        spawnShockwave(pointer.x, pointer.y, 130, '103, 232, 249', 0.58);
      }
    } else {
      pointer.repelStrength = Math.max(0, pointer.repelStrength - clampedDt * 5.0);
    }

    // Symplectic Velocity Verlet substeps
    const sCount = substeps;
    const h = clampedDt / sCount;
    const halfH = h * 0.5;
    const n = bodies.length;

    for (let s = 0; s < sCount; s++) {
      // Kick half + Drift full
      for (let i = 0; i < n; i++) {
        const b = bodies[i];
        b.vx += b.ax * halfH;
        b.vy += b.ay * halfH;
        b.x += b.vx * h;
        b.y += b.vy * h;
      }

      computeAccelerations();

      // Kick half
      for (let i = 0; i < n; i++) {
        const b = bodies[i];
        b.vx += b.ax * halfH;
        b.vy += b.ay * halfH;
      }
    }

    // Soft distant boundary tether only for wildly escaped dust so viewport stays rich
    const maxDist = Math.max(width, height) * 1.45;
    const cx = width * 0.5;
    const cy = height * 0.5;
    let speedSum = 0;

    for (let i = 0; i < bodies.length; i++) {
      const b = bodies[i];
      b.age += clampedDt;
      b.ringAngle += b.spinRate * clampedDt;
      const spd = Math.hypot(b.vx, b.vy);
      speedSum += spd;

      // Update trail ring buffer at smooth temporal cadence
      b.trailAccum += clampedDt;
      const interval = b.isCoreLock ? 0.011 : b.isMassive ? trailSampleInterval : trailSampleInterval * 1.4;
      if (b.trailAccum >= interval) {
        b.trailAccum = 0;
        pushTrailPoint(b, b.x, b.y);
      }

      // Extremely distant non-massive dust gently wraps back as faint comet inflow
      if (!b.isMassive) {
        const dx = b.x - cx;
        const dy = b.y - cy;
        if (dx * dx + dy * dy > maxDist * maxDist) {
          b.vx *= -0.18;
          b.vy *= -0.18;
          b.x = cx + dx * 0.65;
          b.y = cy + dy * 0.65;
          resetTrail(b);
        }
      }
    }

    handleCollisions();

    // Update shockwaves
    for (let i = shockwaves.length - 1; i >= 0; i--) {
      const sw = shockwaves[i];
      sw.age += clampedDt;
      const t = sw.age / sw.duration;
      if (t >= 1) {
        shockwaves.splice(i, 1);
      } else {
        const eased = 1 - Math.pow(1 - t, 3);
        sw.radius = lerp(sw.startRadius != null ? sw.startRadius : 4, sw.maxRadius, eased);
      }
    }

    // Update sparks
    for (let i = sparks.length - 1; i >= 0; i--) {
      const sp = sparks[i];
      sp.life += clampedDt;
      if (sp.life >= sp.maxLife) {
        sparks.splice(i, 1);
      } else {
        sp.x += sp.vx * clampedDt;
        sp.y += sp.vy * clampedDt;
        sp.vx *= 0.965;
        sp.vy *= 0.965;
      }
    }

    // Telemetry + smooth ambient audio modulation
    const avgSpd = bodies.length > 0 ? speedSum / bodies.length : 0;
    avgSpeedDisplay = lerp(avgSpeedDisplay, avgSpd, 0.14);
    speedNorm = clamp(avgSpd / 260, 0, 1);
    energyNorm = clamp(
      0.18 + controlValues.gravity * 0.22 + speedNorm * 0.35 + (pointer.wellStrength + pointer.repelStrength) * 0.25,
      0,
      1
    );

    if (audio && typeof audio.updateAmbient === 'function' && simTime - lastAmbientTime > 0.12) {
      lastAmbientTime = simTime;
      audio.updateAmbient(energyNorm, speedNorm);
    }
  }

  // ---------- PREDICTED ORBITAL ARC (LAUNCH TOOL) ----------

  function computeLaunchPrediction(startX, startY, vx, vy) {
    const G = presetG * controlValues.gravity;
    const softMult = controlValues.softening;
    const eps2 = Math.max(4, (baseSoftening * softMult) * (baseSoftening * softMult));
    const coreEps2 = Math.max(0.25, (coreSoftening * softMult) * (coreSoftening * softMult));

    const mCount = Math.min(massiveIdx.length, 64);
    for (let k = 0; k < mCount; k++) {
      const b = bodies[massiveIdx[k]];
      predMX[k] = b.x;
      predMY[k] = b.y;
      predMVX[k] = b.vx;
      predMVY[k] = b.vy;
    }

    let px = startX;
    let py = startY;
    let pvx = vx;
    let pvy = vy;
    const h = 0.032;
    const halfH = h * 0.5;

    const getTestAccel = (tx, ty) => {
      let ax = 0;
      let ay = 0;
      for (let k = 0; k < mCount; k++) {
        const dx = predMX[k] - tx;
        const dy = predMY[k] - ty;
        const d2 = dx * dx + dy * dy + eps2;
        const inv = 1 / Math.sqrt(d2);
        const f = G * bodies[massiveIdx[k]].mass * inv * inv * inv;
        ax += dx * f;
        ay += dy * f;
      }
      return [ax, ay];
    };

    const getMassiveAccel = () => {
      for (let k = 0; k < mCount; k++) {
        predMAX[k] = 0;
        predMAY[k] = 0;
      }
      for (let i = 0; i < mCount; i++) {
        const bi = bodies[massiveIdx[i]];
        for (let j = i + 1; j < mCount; j++) {
          const bj = bodies[massiveIdx[j]];
          const dx = predMX[j] - predMX[i];
          const dy = predMY[j] - predMY[i];
          const d2 = dx * dx + dy * dy + (bi.isCoreLock && bj.isCoreLock ? coreEps2 : eps2);
          const inv = 1 / Math.sqrt(d2);
          const f = G * inv * inv * inv;
          predMAX[i] += dx * f * bj.mass;
          predMAY[i] += dy * f * bj.mass;
          predMAX[j] -= dx * f * bi.mass;
          predMAY[j] -= dy * f * bi.mass;
        }
      }
    };

    let [pax, pay] = getTestAccel(px, py);
    getMassiveAccel();

    for (let s = 0; s < PREDICT_STEPS; s++) {
      // Advance massive bodies with Verlet
      for (let k = 0; k < mCount; k++) {
        predMVX[k] += predMAX[k] * halfH;
        predMVY[k] += predMAY[k] * halfH;
        predMX[k] += predMVX[k] * h;
        predMY[k] += predMVY[k] * h;
      }
      getMassiveAccel();
      for (let k = 0; k < mCount; k++) {
        predMVX[k] += predMAX[k] * halfH;
        predMVY[k] += predMAY[k] * halfH;
      }

      // Advance test body with Verlet
      pvx += pax * halfH;
      pvy += pay * halfH;
      px += pvx * h;
      py += pvy * h;
      const na = getTestAccel(px, py);
      pax = na[0];
      pay = na[1];
      pvx += pax * halfH;
      pvy += pay * halfH;

      predX[s] = px;
      predY[s] = py;
    }
  }

  // ---------- RENDERING ----------

  function drawRingArc(c, x, y, rx, ry, tilt, startA, endA, color, lineWidth) {
    c.save();
    c.translate(x, y);
    c.rotate(tilt);
    c.beginPath();
    c.ellipse(0, 0, rx, ry, 0, startA, endA);
    c.strokeStyle = color;
    c.lineWidth = lineWidth;
    c.stroke();
    c.restore();
  }

  function drawBlackHole(c, b, bloom) {
    const r = b.radius;
    const tilt = b.ringTilt;
    const diskRx = r * b.ringScale;
    const diskRy = diskRx * 0.28;
    const rot = b.ringAngle;

    // Wide outer atmospheric nebula glow
    if (sprites.bhHalo && bloom > 0.02) {
      const hs = r * (7.2 + bloom * 2.5);
      c.save();
      c.globalCompositeOperation = 'lighter';
      c.globalAlpha = Math.min(0.88, 0.42 + bloom * 0.34);
      c.drawImage(sprites.bhHalo, b.x - hs * 0.5, b.y - hs * 0.5, hs, hs);
      c.restore();
    }

    // Back half of swirling accretion disk
    c.save();
    c.globalCompositeOperation = 'lighter';
    drawRingArc(c, b.x, b.y, diskRx * 1.18, diskRy * 1.18, tilt, Math.PI, TAU, 'rgba(56, 189, 248, 0.16)', 5.5);
    drawRingArc(c, b.x, b.y, diskRx, diskRy, tilt, Math.PI, TAU, 'rgba(245, 158, 11, 0.42)', 4.2);
    drawRingArc(c, b.x, b.y, diskRx * 0.78, diskRy * 0.78, tilt, Math.PI, TAU, 'rgba(254, 243, 199, 0.58)', 2.2);
    c.restore();

    // Event horizon pure dark void
    c.beginPath();
    c.arc(b.x, b.y, r, 0, TAU);
    c.fillStyle = '#020308';
    c.fill();

    // Crisp luminous photon ring
    c.save();
    c.globalCompositeOperation = 'lighter';
    c.beginPath();
    c.arc(b.x, b.y, r * 1.12, 0, TAU);
    c.strokeStyle = 'rgba(253, 224, 71, 0.72)';
    c.lineWidth = 1.9;
    c.stroke();

    c.beginPath();
    c.arc(b.x, b.y, r * 1.24, 0, TAU);
    c.strokeStyle = 'rgba(103, 232, 249, 0.28)';
    c.lineWidth = 1.1;
    c.stroke();

    // Front glowing half of accretion disk with animated hot knots
    drawRingArc(c, b.x, b.y, diskRx * 1.2, diskRy * 1.2, tilt, 0, Math.PI, 'rgba(34, 211, 238, 0.2)', 6.0);
    drawRingArc(c, b.x, b.y, diskRx, diskRy, tilt, 0, Math.PI, 'rgba(245, 158, 11, 0.55)', 4.8);
    drawRingArc(c, b.x, b.y, diskRx * 0.78, diskRy * 0.78, tilt, 0, Math.PI, 'rgba(255, 251, 235, 0.78)', 2.2);

    // Subtle orbiting hot-spot sheen along the disk
    const hx = Math.cos(rot) * diskRx * 0.85;
    const hy = Math.sin(rot) * diskRy * 0.85;
    if (Math.sin(rot) >= -0.25 && sprites.gold) {
      const rx = hx * Math.cos(tilt) - hy * Math.sin(tilt);
      const ry = hx * Math.sin(tilt) + hy * Math.cos(tilt);
      const ks = r * 1.9;
      c.globalAlpha = 0.65;
      c.drawImage(sprites.gold, b.x + rx - ks * 0.5, b.y + ry - ks * 0.5, ks, ks);
    }
    c.restore();
  }

  function drawMassiveStar(c, b, bloom) {
    const pal = PALETTES[b.palette];
    const r = b.radius;

    // Corona glow bloom
    const sprite = sprites[b.palette];
    if (sprite && bloom > 0.01) {
      const gs = r * b.glowScale * (0.65 + bloom * 0.55);
      c.save();
      c.globalCompositeOperation = 'lighter';
      c.globalAlpha = clamp(0.42 + bloom * 0.44, 0, 1);
      c.drawImage(sprite, b.x - gs * 0.5, b.y - gs * 0.5, gs, gs);
      c.restore();
    }

    // Optional delicate accretion / planetary ring
    if (b.hasRing) {
      c.save();
      c.globalCompositeOperation = 'lighter';
      const rx = r * b.ringScale;
      const ry = rx * 0.3;
      drawRingArc(c, b.x, b.y, rx, ry, b.ringTilt + Math.sin(b.ringAngle * 0.2) * 0.08, 0, TAU, 'rgba(' + pal.ribbon + ', 0.26)', 1.5);
      drawRingArc(c, b.x, b.y, rx * 0.78, ry * 0.78, b.ringTilt + Math.sin(b.ringAngle * 0.2) * 0.08, 0, TAU, 'rgba(255, 255, 255, 0.22)', 0.9);
      c.restore();
    }

    // Crisp bright star disc
    c.beginPath();
    c.arc(b.x, b.y, r * 0.76, 0, TAU);
    c.fillStyle = pal.core;
    c.fill();

    // Soft diffraction spikes for giant stars
    if (b.hasFlare && bloom > 0.15) {
      const spike = r * (2.6 + bloom * 2.1);
      c.save();
      c.globalCompositeOperation = 'lighter';
      c.strokeStyle = 'rgba(' + pal.ribbon + ', ' + (0.28 + bloom * 0.18).toFixed(2) + ')';
      c.lineWidth = 1.15;
      c.beginPath();
      c.moveTo(b.x - spike, b.y);
      c.lineTo(b.x + spike, b.y);
      c.moveTo(b.x, b.y - spike * 0.85);
      c.lineTo(b.x, b.y + spike * 0.85);
      c.stroke();
      c.restore();
    }
  }

  function drawBodyTrail(c, b, trailAlpha, isHero) {
    const count = b.trailCount;
    if (count < 2) return;
    const cap = b.trailCap;
    const head = b.trailHead;
    const tx = b.trailX;
    const ty = b.trailY;
    const rgb = PALETTES[b.palette].ribbon;

    if (isHero) {
      // Lush multi-segment glowing quadratic ribbon for hero stars (Figure-8, Binary, Planets)
      const segs = count - 1;
      const bandCount = 6;
      const chunk = Math.max(1, Math.ceil(segs / bandCount));
      const maxJump2 = 56 * 56;
      for (let band = 0; band < bandCount; band++) {
        const sStart = band * chunk;
        const sEnd = Math.min(segs, (band + 1) * chunk);
        if (sStart >= segs) break;
        const t = 1 - sStart / segs; // 1 = newest near star, 0 = oldest tail
        const alpha = trailAlpha * (0.08 + t * t * 0.74);
        const lw = (b.isCoreLock ? 1.0 : 0.7) + t * (b.isCoreLock ? 4.4 : 2.8);

        c.beginPath();
        let idxPrev = (head - sStart + cap) % cap;
        let px = tx[idxPrev];
        let py = ty[idxPrev];
        c.moveTo(px, py);
        for (let s = sStart + 1; s <= sEnd; s++) {
          const idx = (head - s + cap) % cap;
          const nx = tx[idx];
          const ny = ty[idx];
          const dx = nx - px;
          const dy = ny - py;
          if (dx * dx + dy * dy > maxJump2) {
            c.moveTo(nx, ny);
          } else {
            const mx = (px + nx) * 0.5;
            const my = (py + ny) * 0.5;
            c.quadraticCurveTo(px, py, mx, my);
            if (s === sEnd) {
              c.lineTo(nx, ny);
            }
          }
          px = nx;
          py = ny;
        }
        c.strokeStyle = 'rgba(' + rgb + ', ' + alpha.toFixed(3) + ')';
        c.lineWidth = lw;
        c.lineCap = 'round';
        c.lineJoin = 'round';
        c.stroke();

        // Hot inner filament for hero stars
        if (b.isCoreLock && t > 0.25) {
          c.strokeStyle = 'rgba(255, 255, 255, ' + (alpha * 0.55).toFixed(3) + ')';
          c.lineWidth = Math.max(0.8, lw * 0.34);
          c.stroke();
        }
      }
    } else {
      // Smooth curved dust/star streaks through consecutive ring-buffer points with jump guard
      const maxSteps = Math.min(count, b.isTracer ? 11 : 12);
      const maxJump2 = b.isTracer ? (22 * 22) : (32 * 32);
      const alpha = trailAlpha * (b.isTracer ? 0.17 : 0.22) * b.brightness;

      c.beginPath();
      let px = tx[head];
      let py = ty[head];
      let segStarted = false;
      c.moveTo(px, py);
      for (let s = 1; s < maxSteps; s++) {
        const idx = (head - s + cap) % cap;
        const nx = tx[idx];
        const ny = ty[idx];
        const dx = nx - px;
        const dy = ny - py;
        if (dx * dx + dy * dy > maxJump2) {
          // Break streak cleanly instead of drawing a harsh slingshot chord
          break;
        }
        if (s === 1) {
          c.lineTo((px + nx) * 0.5, (py + ny) * 0.5);
          segStarted = true;
        } else {
          c.quadraticCurveTo(px, py, (px + nx) * 0.5, (py + ny) * 0.5);
          segStarted = true;
        }
        px = nx;
        py = ny;
      }
      if (!segStarted) return;
      c.strokeStyle = 'rgba(' + rgb + ', ' + alpha.toFixed(3) + ')';
      c.lineWidth = b.isTracer ? 1.05 : 0.92;
      c.lineCap = 'round';
      c.lineJoin = 'round';
      c.stroke();
    }
  }

  function render(context, w, h) {
    const c = context || ctx;
    if (!c) return;
    ensureSprites();

    if (w !== width || h !== height) {
      width = w;
      height = h;
      backdropDirty = true;
    }
    if (backdropDirty || !backdropCanvas) {
      rebuildBackdrop();
    }

    const bloom = controlValues.bloom;
    const trailAmt = controlValues.trails;

    // 1. Paint deep-space nebula backdrop cleanly every frame
    if (backdropCanvas) {
      c.drawImage(backdropCanvas, 0, 0, w, h);
    } else {
      c.fillStyle = '#04060d';
      c.fillRect(0, 0, w, h);
    }

    // 2. Subtle twinkling background starfield
    for (let i = 0; i < bgStars.length; i++) {
      const st = bgStars[i];
      const tw = 0.7 + 0.3 * Math.sin(simTime * st.twinkleSpeed + st.phase);
      const sx = st.nx * w;
      const sy = st.ny * h;
      c.globalAlpha = st.alpha * tw;
      c.fillStyle = st.color;
      c.beginPath();
      c.arc(sx, sy, st.r, 0, TAU);
      c.fill();
      if (st.flare) {
        c.strokeStyle = st.color;
        c.globalAlpha = st.alpha * tw * 0.32;
        c.lineWidth = 0.75;
        c.beginPath();
        c.moveTo(sx - 5, sy);
        c.lineTo(sx + 5, sy);
        c.moveTo(sx, sy - 5);
        c.lineTo(sx, sy + 5);
        c.stroke();
      }
    }
    c.globalAlpha = 1;

    // 3. Smooth fading orbital trail ribbons (additive blending!)
    if (trailAmt > 0.02) {
      c.save();
      c.globalCompositeOperation = 'lighter';
      for (let i = 0; i < bodies.length; i++) {
        const b = bodies[i];
        if (b.isBlackHole && currentPreset === 'galaxy') continue;
        const isHero = b.isCoreLock || (b.isMassive && !b.isBlackHole) || b.isPlanet || (b.isBlackHole && currentPreset === 'collider');
        drawBodyTrail(c, b, trailAmt, isHero);
      }
      c.restore();
    }

    // 4. Light stars / dust / comets (glow sprite + crisp core)
    c.save();
    c.globalCompositeOperation = 'lighter';
    const glowMul = 0.5 + bloom * 0.55;
    for (let i = 0; i < bodies.length; i++) {
      const b = bodies[i];
      if (b.isMassive) continue;
      const sprite = sprites[b.palette];
      if (sprite && bloom > 0.05) {
        const gs = b.radius * b.glowScale * glowMul;
        c.globalAlpha = Math.min(0.9, b.brightness * (0.34 + bloom * 0.32));
        c.drawImage(sprite, b.x - gs * 0.5, b.y - gs * 0.5, gs, gs);
      }
      c.globalAlpha = Math.min(1, b.brightness * 0.92);
      c.fillStyle = PALETTES[b.palette].core;
      c.beginPath();
      c.arc(b.x, b.y, b.radius * 0.68, 0, TAU);
      c.fill();
    }
    c.restore();
    c.globalAlpha = 1;

    // 4b. Expanding shockwave rings drawn beneath black hole cores so event horizons stay crisp obsidian
    if (shockwaves.length > 0) {
      c.save();
      c.globalCompositeOperation = 'lighter';
      for (let i = 0; i < shockwaves.length; i++) {
        const sw = shockwaves[i];
        const t = sw.age / sw.duration;
        const alpha = (1 - t) * (1 - t) * 0.82;
        c.beginPath();
        c.arc(sw.x, sw.y, sw.radius, 0, TAU);
        c.strokeStyle = 'rgba(' + sw.color + ', ' + alpha.toFixed(3) + ')';
        c.lineWidth = Math.max(0.8, (1 - t) * 3.6);
        c.stroke();
      }
      c.restore();
    }

    // 5. Massive stars & black holes drawn on top with crisp coronas & accretion rings
    for (let m = 0; m < massiveIdx.length; m++) {
      const b = bodies[massiveIdx[m]];
      if (b.isBlackHole) {
        drawBlackHole(c, b, bloom);
      } else {
        drawMassiveStar(c, b, bloom);
      }
    }

    // 6. Merge sparks (skip any spark deep inside a black hole event horizon)
    if (sparks.length > 0) {
      c.save();
      c.globalCompositeOperation = 'lighter';
      for (let i = 0; i < sparks.length; i++) {
        const sp = sparks[i];
        let insideBH = false;
        for (let m = 0; m < massiveIdx.length; m++) {
          const bh = bodies[massiveIdx[m]];
          if (bh && bh.isBlackHole) {
            const dx = sp.x - bh.x;
            const dy = sp.y - bh.y;
            if (dx * dx + dy * dy < bh.radius * bh.radius) {
              insideBH = true;
              break;
            }
          }
        }
        if (insideBH) continue;
        const t = 1 - sp.life / sp.maxLife;
        c.fillStyle = 'rgba(' + sp.color + ', ' + (t * 0.92).toFixed(3) + ')';
        c.beginPath();
        c.arc(sp.x, sp.y, sp.size * (0.4 + t * 0.6), 0, TAU);
        c.fill();
      }
      c.restore();
    }

    // 7. Interactive Tool Visuals
    if (pointer.wellStrength > 0.02) {
      const s = pointer.wellStrength;
      const pulse = 1 + 0.08 * Math.sin(simTime * 11);
      const r = (16 + s * 6) * pulse;
      c.save();
      if (sprites.bhHalo) {
        c.globalCompositeOperation = 'lighter';
        const hs = r * 7.5;
        c.globalAlpha = 0.62 * s;
        c.drawImage(sprites.bhHalo, pointer.x - hs * 0.5, pointer.y - hs * 0.5, hs, hs);
      }
      // Rotating swirl rings
      c.globalCompositeOperation = 'lighter';
      drawRingArc(c, pointer.x, pointer.y, r * 2.4, r * 2.4, simTime * 1.9, 0, Math.PI * 1.15, 'rgba(245, 158, 11, ' + (0.45 * s).toFixed(2) + ')', 1.8);
      drawRingArc(c, pointer.x, pointer.y, r * 3.1, r * 3.1, -simTime * 1.4, Math.PI * 0.4, Math.PI * 1.45, 'rgba(34, 211, 238, ' + (0.3 * s).toFixed(2) + ')', 1.3);

      // Singularity core
      c.globalCompositeOperation = 'source-over';
      c.beginPath();
      c.arc(pointer.x, pointer.y, r * 0.78, 0, TAU);
      c.fillStyle = '#010206';
      c.fill();

      c.globalCompositeOperation = 'lighter';
      c.beginPath();
      c.arc(pointer.x, pointer.y, r * 0.92, 0, TAU);
      c.strokeStyle = 'rgba(253, 224, 71, ' + (0.9 * s).toFixed(2) + ')';
      c.lineWidth = 2.1;
      c.stroke();
      c.restore();
    }

    if (pointer.repelStrength > 0.02) {
      const s = pointer.repelStrength;
      const pulse = 1 + 0.14 * Math.sin(simTime * 16);
      c.save();
      c.globalCompositeOperation = 'lighter';
      if (sprites.supernova) {
        const hs = (90 + s * 60) * pulse;
        c.globalAlpha = 0.65 * s;
        c.drawImage(sprites.supernova, pointer.x - hs * 0.5, pointer.y - hs * 0.5, hs, hs);
      }
      for (let ring = 0; ring < 2; ring++) {
        const phase = (simTime * 2.2 + ring * 0.5) % 1;
        const rr = 14 + phase * 110;
        const alpha = (1 - phase) * 0.65 * s;
        c.beginPath();
        c.arc(pointer.x, pointer.y, rr, 0, TAU);
        c.strokeStyle = ring === 0
          ? 'rgba(103, 232, 249, ' + alpha.toFixed(3) + ')'
          : 'rgba(251, 113, 133, ' + alpha.toFixed(3) + ')';
        c.lineWidth = 2.2 * (1 - phase) + 0.5;
        c.stroke();
      }
      c.restore();
    }

    // Launch slingshot preview line + predicted dotted orbital arc
    if (pointer.down && pointer.activeTool === 'launch') {
      const ax = pointer.startX;
      const ay = pointer.startY;
      const dx = ax - pointer.x;
      const dy = ay - pointer.y;
      const dragLen = Math.hypot(dx, dy);
      const vMult = 1.65;
      const vx = dx * vMult;
      const vy = dy * vMult;
      const isHeavy = pointer.shift || pointer.button === 2;

      computeLaunchPrediction(ax, ay, vx, vy);

      c.save();
      // Predicted orbital dotted arc
      for (let s = 1; s < PREDICT_STEPS; s++) {
        const alpha = (1 - s / PREDICT_STEPS) * 0.85;
        const dotR = s % 3 === 0 ? 2.1 : 1.35;
        c.fillStyle = isHeavy
          ? 'rgba(251, 191, 36, ' + alpha.toFixed(3) + ')'
          : 'rgba(125, 211, 252, ' + alpha.toFixed(3) + ')';
        c.beginPath();
        c.arc(predX[s], predY[s], dotR, 0, TAU);
        c.fill();
      }

      // Slingshot band (anchor -> pointer pull point)
      if (dragLen > 4) {
        c.setLineDash([4, 4]);
        c.beginPath();
        c.moveTo(ax, ay);
        c.lineTo(pointer.x, pointer.y);
        c.strokeStyle = 'rgba(255, 255, 255, 0.35)';
        c.lineWidth = 1.2;
        c.stroke();
        c.setLineDash([]);

        // Forward velocity vector arrow
        const tipX = ax + dx * 0.65;
        const tipY = ay + dy * 0.65;
        const ang = Math.atan2(dy, dx);
        c.beginPath();
        c.moveTo(ax, ay);
        c.lineTo(tipX, tipY);
        c.strokeStyle = isHeavy ? 'rgba(251, 191, 36, 0.92)' : 'rgba(56, 189, 248, 0.9)';
        c.lineWidth = 2.0;
        c.stroke();

        // Arrowhead
        const headLen = 9;
        c.beginPath();
        c.moveTo(tipX, tipY);
        c.lineTo(tipX - Math.cos(ang - 0.48) * headLen, tipY - Math.sin(ang - 0.48) * headLen);
        c.lineTo(tipX - Math.cos(ang + 0.48) * headLen, tipY - Math.sin(ang + 0.48) * headLen);
        c.closePath();
        c.fillStyle = isHeavy ? '#fbbf24' : '#38bdf8';
        c.fill();
      }

      // Anchor body preview
      const previewR = isHeavy ? 8.5 : 4.5;
      if (sprites[isHeavy ? 'gold' : 'cyan']) {
        const gs = previewR * 5.8;
        c.globalCompositeOperation = 'lighter';
        c.globalAlpha = 0.78;
        c.drawImage(sprites[isHeavy ? 'gold' : 'cyan'], ax - gs * 0.5, ay - gs * 0.5, gs, gs);
        c.globalAlpha = 1;
      }
      c.globalCompositeOperation = 'source-over';
      c.beginPath();
      c.arc(ax, ay, previewR, 0, TAU);
      c.fillStyle = '#ffffff';
      c.fill();
      c.beginPath();
      c.arc(ax, ay, previewR + 5, 0, TAU);
      c.strokeStyle = isHeavy ? 'rgba(251, 191, 36, 0.6)' : 'rgba(125, 211, 252, 0.55)';
      c.lineWidth = 1.2;
      c.stroke();

      // Tiny HUD label near anchor
      c.font = '600 10px ui-sans-serif, system-ui, sans-serif';
      c.fillStyle = isHeavy ? '#fcd34d' : '#bae6fd';
      const speedLabel = Math.round(Math.hypot(vx, vy)) + ' km/s';
      c.fillText((isHeavy ? 'GIANT STAR  ' : 'PLANET  ') + speedLabel, ax + 14, ay - 12);
      c.restore();
    }
  }

  // ---------- POINTER HANDLERS ----------

  function onPointerDown(x, y, button, shift) {
    pointer.down = true;
    pointer.x = x;
    pointer.y = y;
    pointer.startX = x;
    pointer.startY = y;
    pointer.button = button || 0;
    pointer.shift = !!shift;
    pointer.moved = false;
    pointer.activeTool = currentTool;
    pointer.pulseTimer = 0.35;

    if (currentTool === 'well') {
      spawnShockwave(x, y, 70, '245, 158, 11', 0.55);
    } else if (currentTool === 'repel') {
      spawnShockwave(x, y, 145, '103, 232, 249', 0.65);
      spawnSparks(x, y, 16, 1.15, '103, 232, 249');
      if (audio && typeof audio.playNote === 'function') {
        audio.playNote(0.32, 0.62, 'merge');
      }
    }
  }

  function onPointerMove(x, y, buttons, shift) {
    pointer.x = x;
    pointer.y = y;
    pointer.shift = !!shift;
    if (pointer.down) {
      if (Math.hypot(x - pointer.startX, y - pointer.startY) > 4) {
        pointer.moved = true;
      }
    }
  }

  function onPointerUp(x, y, button) {
    if (!pointer.down) return;
    const wasTool = pointer.activeTool;
    const isHeavy = pointer.shift || pointer.button === 2 || button === 2;
    const ax = pointer.startX;
    const ay = pointer.startY;
    const dx = ax - x;
    const dy = ay - y;
    pointer.down = false;

    if (wasTool === 'launch') {
      const vMult = 1.65;
      const vx = dx * vMult;
      const vy = dy * vMult;
      const speed = Math.hypot(vx, vy);

      // Recycle oldest non-massive light body if at capacity
      if (bodies.length >= MAX_BODIES) {
        for (let i = 0; i < bodies.length; i++) {
          if (!bodies[i].isMassive) {
            bodies.splice(i, 1);
            break;
          }
        }
      }

      const palChoices = isHeavy ? ['gold', 'amber', 'blueWhite', 'magenta'] : ['cyan', 'coral', 'amber', 'ice', 'blueWhite'];
      const pal = palChoices[Math.floor(Math.random() * palChoices.length)];
      const newBody = createBody({
        x: ax,
        y: ay,
        vx: vx,
        vy: vy,
        mass: isHeavy ? 88 : 10,
        radius: isHeavy ? 6.2 : 3.4,
        palette: pal,
        isMassive: true,
        isPlanet: !isHeavy,
        hasFlare: isHeavy,
        hasRing: isHeavy,
        ringTilt: 0.35 + Math.random() * 0.4,
        ringAngle: Math.random() * TAU,
        ringScale: 2.8,
        spinRate: (Math.random() > 0.5 ? 1 : -1) * 0.55,
        glowScale: isHeavy ? 6.4 : 5.0,
        trailCap: isHeavy ? 60 : 48
      });
      bodies.push(newBody);
      rebuildMassiveIndex();
      computeAccelerations();

      spawnShockwave(ax, ay, isHeavy ? 68 : 40, PALETTES[pal].ribbon, 0.55);
      spawnSparks(ax, ay, isHeavy ? 14 : 8, isHeavy ? 0.9 : 0.6, PALETTES[pal].ribbon);
      triggerLaunchAudio(speed, isHeavy);
    }
  }

  // ---------- MODULE CONTRACT ----------

  window.CHRONOS_MODES = window.CHRONOS_MODES || {};
  window.CHRONOS_MODES.nebula = {
    id: 'nebula',
    name: 'Gravity',
    subtitle: 'N-Body Orbital Lab',
    accent: '#f59e0b',
    presets: PRESETS,
    tools: TOOLS,
    controls: CONTROLS,

    mount(targetCanvas, targetCtx, audioApi) {
      canvas = targetCanvas;
      ctx = targetCtx;
      audio = audioApi || null;
      ensureSprites();
      if (bgStars.length === 0) buildBgStars();
      if (canvas) {
        const rect = canvas.getBoundingClientRect ? canvas.getBoundingClientRect() : null;
        if (rect && rect.width > 0 && rect.height > 0) {
          width = rect.width;
          height = rect.height;
        }
      }
      backdropDirty = true;
      loadPreset(currentPreset);
    },

    resize(w, h, nextDpr) {
      if (!w || !h) return;
      const oldW = width;
      const oldH = height;
      const changed = Math.abs(w - oldW) > 1 || Math.abs(h - oldH) > 1;
      width = w;
      height = h;
      dpr = nextDpr || 1;
      backdropDirty = true;

      if (changed && bodies.length > 0 && oldW > 0 && oldH > 0) {
        const s = Math.min(w / oldW, h / oldH);
        const cxOld = oldW * 0.5;
        const cyOld = oldH * 0.5;
        const cxNew = w * 0.5;
        const cyNew = h * 0.5;
        if (Math.abs(s - 1) > 0.001) {
          presetG *= s * s * s;
          baseSoftening *= s;
          coreSoftening *= s;
          figure8Scale *= s;
        }
        for (let i = 0; i < bodies.length; i++) {
          const b = bodies[i];
          b.x = cxNew + (b.x - cxOld) * s;
          b.y = cyNew + (b.y - cyOld) * s;
          if (Math.abs(s - 1) > 0.001) {
            b.vx *= s;
            b.vy *= s;
            b.radius = clamp(b.radius * Math.pow(s, 0.35), 0.75, 22);
          }
          resetTrail(b);
        }
        computeAccelerations();
      }
    },

    setPreset(id) {
      loadPreset(id);
    },

    setTool(id) {
      if (TOOLS.some(t => t.id === id)) {
        currentTool = id;
      }
    },

    setControl(id, val) {
      if (Object.prototype.hasOwnProperty.call(controlValues, id)) {
        const def = CONTROLS.find(c => c.id === id);
        controlValues[id] = def ? clamp(Number(val), def.min, def.max) : Number(val);
        // Sync control def value for shell reads if any
        if (def) def.value = controlValues[id];
      }
    },

    step,
    render,
    onPointerDown,
    onPointerMove,
    onPointerUp,

    reset() {
      loadPreset(currentPreset);
    },

    getStats() {
      const toolDef = TOOLS.find(t => t.id === currentTool);
      let metricLabel = 'Mean Vel';
      let metricValue = Math.round(avgSpeedDisplay) + ' km/s';
      if (currentPreset === 'collider' && mergeCount > 0) {
        metricLabel = 'Mergers';
        metricValue = String(mergeCount);
      } else if (currentPreset === 'figure8') {
        metricLabel = 'Core Orbit';
        const locked = bodies.slice(0, 3).every(b => b && b.isCoreLock);
        metricValue = locked ? 'PERIODIC' : 'CHAOTIC';
      }
      return {
        entities: bodies.length,
        metricLabel: metricLabel,
        metricValue: metricValue,
        hint: toolDef ? toolDef.hint : ''
      };
    },

    unmount() {
      pointer.down = false;
      pointer.wellStrength = 0;
      pointer.repelStrength = 0;
      if (audio && typeof audio.updateAmbient === 'function') {
        audio.updateAmbient(0, 0);
      }
      canvas = null;
      ctx = null;
    }
  };
})();
