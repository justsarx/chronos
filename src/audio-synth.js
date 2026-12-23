/* ==========================================================================
   CHRONOS — Procedural Web Audio Synthesizer (zero dependencies, 100% offline)
   Registers global API at window.CHRONOS_AUDIO
   ========================================================================== */
(function () {
  'use strict';

  const root = typeof window !== 'undefined' ? window : globalThis;

  const SCALES = [
    { id: 'lydian', label: 'Lydian' },
    { id: 'pentatonic', label: 'Pentatonic' },
    { id: 'dorian', label: 'Dorian' },
    { id: 'ethereal', label: 'Ethereal' }
  ];

  // Hand-voiced MIDI note tables spanning lush musical registers
  const SCALE_NOTES = {
    // F Lydian: dreamy cinematic (F, G, A, B, C, D, E)
    lydian: [
      53, 55, 57, 59, 60, 62, 64,
      65, 67, 69, 71, 72, 74, 76,
      77, 79, 81, 83, 84, 86, 88, 89
    ],
    // C Major Pentatonic: warm luminous (C, D, E, G, A)
    pentatonic: [
      48, 50, 52, 55, 57,
      60, 62, 64, 67, 69,
      72, 74, 76, 79, 81,
      84, 86, 88
    ],
    // D Dorian: atmospheric (D, E, F, G, A, B, C)
    dorian: [
      50, 52, 53, 55, 57, 59, 60,
      62, 64, 65, 67, 69, 71, 72,
      74, 76, 77, 79, 81, 83, 84, 86
    ],
    // Suspended quartal / add9 ambient voicing anchored on E
    ethereal: [
      52, 54, 57, 59,
      64, 66, 69, 71, 73,
      76, 78, 81, 83, 85, 88
    ]
  };

  // Pad drone anchor MIDI pitches (root & upper interval)
  const SCALE_ROOTS = {
    lydian: 41,     // F2
    pentatonic: 36, // C2
    dorian: 38,     // D2
    ethereal: 40    // E2
  };

  // Mode-specific pad drone timbre profiles
  const MODE_PROFILES = {
    nebula: {
      oscAType: 'sawtooth',
      oscARatio: 1.0,       // warm root
      oscADetune: -5,
      oscAGain: 0.11,
      oscBType: 'triangle',
      oscBRatio: 1.4983,    // cosmic fifth
      oscBDetune: 5,
      oscBGain: 0.085,
      subType: 'sine',
      subRatio: 0.5,        // deep sub octave
      subGain: 0.14,
      filterBase: 220,
      filterSpan: 580,
      filterQ: 1.4,
      lfoRate: 0.085,
      lfoDepth: 95,
      driftDepth: 6,
      breathGain: 0.0,
      breathFreq: 380,
      breathQ: 1.2,
      padReverbSend: 0.58,
      padDelaySend: 0.16,
      padLevel: 0.24
    },
    flock: {
      oscAType: 'triangle',
      oscARatio: 1.0,
      oscADetune: -4,
      oscAGain: 0.10,
      oscBType: 'sine',
      oscBRatio: 1.4983,    // airy fifth
      oscBDetune: 6,
      oscBGain: 0.11,
      subType: 'sine',
      subRatio: 1.0,
      subGain: 0.08,
      filterBase: 460,
      filterSpan: 1100,
      filterQ: 0.9,
      lfoRate: 0.135,
      lfoDepth: 190,
      driftDepth: 8,
      breathGain: 0.042,    // subtle ocean-air shimmer
      breathFreq: 680,
      breathQ: 0.75,
      padReverbSend: 0.68,
      padDelaySend: 0.28,
      padLevel: 0.22
    },
    optics: {
      oscAType: 'sine',
      oscARatio: 2.0,       // glassy pure octave
      oscADetune: -2,
      oscAGain: 0.075,
      oscBType: 'sine',
      oscBRatio: 2.9966,    // pure twelfth harmonic
      oscBDetune: 2.5,
      oscBGain: 0.06,
      subType: 'triangle',
      subRatio: 1.0,
      subGain: 0.055,
      filterBase: 1200,
      filterSpan: 2400,
      filterQ: 0.7,
      lfoRate: 0.21,
      lfoDepth: 320,
      driftDepth: 3.5,
      breathGain: 0.008,
      breathFreq: 2400,
      breathQ: 1.8,
      padReverbSend: 0.74,
      padDelaySend: 0.34,
      padLevel: 0.20
    }
  };

  const MAX_CONCURRENT_VOICES = 14;
  const MIN_KIND_INTERVAL_MS = 45;
  const MIN_CHORD_INTERVAL_MS = 180;
  const REVERB_DURATION_SEC = 2.8;

  // Internal state
  let ctx = null;
  let graphReady = false;
  let unlocked = false;
  let unlockPromise = null;
  let enabled = true;
  let volume = 0.58;
  let currentScale = 'lydian';
  let currentMode = 'nebula';
  let ambientIntensity = 0.35;
  let ambientBrightness = 0.4;

  // Signal chain nodes
  let masterGain = null;
  let masterHighpass = null;
  let masterCompressor = null;
  let dryBus = null;
  let voiceBus = null;
  let reverbNode = null;
  let reverbSend = null;
  let reverbWet = null;
  let delaySend = null;
  let delayWet = null;
  let delayNodeL = null;
  let delayNodeR = null;
  let delayFilterL = null;
  let delayFilterR = null;
  let delayFbL = null;
  let delayFbR = null;

  // Pad drone nodes
  let padOscA = null;
  let padOscB = null;
  let padOscSub = null;
  let padGainA = null;
  let padGainB = null;
  let padGainSub = null;
  let padFilter = null;
  let padGain = null;
  let padReverbSend = null;
  let padDelaySend = null;
  let padLfo = null;
  let padLfoGain = null;
  let padDriftLfo = null;
  let padDriftGain = null;
  let breathSource = null;
  let breathFilter = null;
  let breathGain = null;

  // Rate limiting & active voice pool
  const activeVoices = [];
  const lastTriggerByKind = Object.create(null);
  let lastChordTriggerMs = 0;

  function clamp(val, min, max, fallback) {
    const n = Number(val);
    if (!Number.isFinite(n)) return fallback;
    return n < min ? min : n > max ? max : n;
  }

  function nowMs() {
    if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
      return performance.now();
    }
    return Date.now();
  }

  function midiToFreq(midi) {
    return 440 * Math.pow(2, (midi - 69) / 12);
  }

  function perceptualGain(v) {
    const c = clamp(v, 0, 1, 0.58);
    // Smooth curve so low slider values remain finely controllable
    return c * c * 0.85;
  }

  function createPanner(pan) {
    if (typeof ctx.createStereoPanner === 'function') {
      const p = ctx.createStereoPanner();
      p.pan.value = clamp(pan, -1, 1, 0);
      return p;
    }
    // Fallback transparent gain node for older Web Audio implementations
    return ctx.createGain();
  }

  function pitchToScaleIndex(normPitch) {
    const notes = SCALE_NOTES[currentScale] || SCALE_NOTES.lydian;
    const p = clamp(normPitch, 0, 1, 0.5);
    return Math.round(p * (notes.length - 1));
  }

  function pitchToFreq(normPitch) {
    const notes = SCALE_NOTES[currentScale] || SCALE_NOTES.lydian;
    const idx = pitchToScaleIndex(normPitch);
    return midiToFreq(notes[idx]);
  }

  // Deterministic PRNG for silky consistent procedural impulse & noise buffers
  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function createHallImpulseResponse(audioCtx, durationSec) {
    const rate = audioCtx.sampleRate || 44100;
    const length = Math.max(1, Math.floor(rate * durationSec));
    const buffer = audioCtx.createBuffer(2, length, rate);
    const rand = mulberry32(0x4348524f); // 'CHRO'

    const fadeSamples = Math.floor(rate * 0.014); // 14ms lush bloom onset
    const earlyEnd = Math.floor(rate * 0.11);

    for (let ch = 0; ch < 2; ch++) {
      const data = buffer.getChannelData(ch);
      let lpState = 0;
      let lpState2 = 0;
      const chOffset = ch === 0 ? 1.0 : 0.97;

      for (let i = 0; i < length; i++) {
        const t = i / length;
        const sec = i / rate;

        // Smooth onset + dual-exponential hall decay
        let env;
        if (i < fadeSamples) {
          const x = i / fadeSamples;
          env = x * x * (3 - 2 * x);
        } else {
          const tail = Math.pow(1 - t, 2.35) * Math.exp(-sec * 1.45);
          const early = i < earlyEnd ? 0.22 * Math.exp(-sec * 18) : 0;
          env = tail + early;
        }

        // Decorrelated white noise smoothed by evolving lowpass (darker hall tail)
        const white = (rand() * 2 - 1) * chOffset;
        const alpha = 0.42 - t * 0.30; // progressively warmer high-cut
        lpState += alpha * (white - lpState);
        lpState2 += (alpha * 0.85) * (lpState - lpState2);

        // Subtle sparse early-reflection taps for real chamber dimensionality
        let tap = 0;
        if (i === Math.floor(rate * (0.019 + ch * 0.007))) tap += 0.18;
        if (i === Math.floor(rate * (0.037 + ch * 0.011))) tap += 0.13;
        if (i === Math.floor(rate * (0.064 + ch * 0.013))) tap += 0.09;

        data[i] = (lpState2 * 0.88 + tap) * env * 1.15;
      }
    }

    return buffer;
  }

  function createBreathNoiseBuffer(audioCtx) {
    const rate = audioCtx.sampleRate || 44100;
    const length = Math.floor(rate * 2.5);
    const buffer = audioCtx.createBuffer(2, length, rate);
    const rand = mulberry32(0x464c4f43); // 'FLOC'

    // Paul Kellet-inspired pink-ish noise filter for silky airy texture
    for (let ch = 0; ch < 2; ch++) {
      const data = buffer.getChannelData(ch);
      let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
      for (let i = 0; i < length; i++) {
        const white = rand() * 2 - 1;
        b0 = 0.99886 * b0 + white * 0.0555179;
        b1 = 0.99332 * b1 + white * 0.0750759;
        b2 = 0.96900 * b2 + white * 0.1538520;
        b3 = 0.86650 * b3 + white * 0.3104856;
        b4 = 0.55000 * b4 + white * 0.5329522;
        b5 = -0.7616 * b5 - white * 0.0168980;
        const pink = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.08;
        b6 = white * 0.115926;

        // Soft loop edge crossfade envelope
        let fade = 1;
        const edge = Math.floor(rate * 0.05);
        if (i < edge) fade = i / edge;
        else if (i > length - edge) fade = (length - i) / edge;
        data[i] = pink * fade;
      }
    }
    return buffer;
  }

  function initGraph() {
    if (graphReady || !ctx) return;

    const now = ctx.currentTime;

    // ── Master output chain: Highpass -> DynamicsCompressor/Limiter -> Destination
    masterGain = ctx.createGain();
    masterGain.gain.setValueAtTime(enabled ? perceptualGain(volume) : 0, now);

    masterHighpass = ctx.createBiquadFilter();
    masterHighpass.type = 'highpass';
    masterHighpass.frequency.setValueAtTime(26, now);
    masterHighpass.Q.setValueAtTime(0.7, now);

    masterCompressor = ctx.createDynamicsCompressor();
    masterCompressor.threshold.setValueAtTime(-14, now);
    masterCompressor.knee.setValueAtTime(12, now);
    masterCompressor.ratio.setValueAtTime(10, now);
    masterCompressor.attack.setValueAtTime(0.004, now);
    masterCompressor.release.setValueAtTime(0.18, now);

    masterGain.connect(masterHighpass);
    masterHighpass.connect(masterCompressor);
    masterCompressor.connect(ctx.destination);

    // ── Mix buses
    dryBus = ctx.createGain();
    dryBus.gain.setValueAtTime(0.84, now);
    dryBus.connect(masterGain);

    voiceBus = ctx.createGain();
    voiceBus.gain.setValueAtTime(0.92, now);
    voiceBus.connect(dryBus);

    // ── Procedural 2.8s stereo hall ConvolverNode reverb
    reverbSend = ctx.createGain();
    reverbSend.gain.setValueAtTime(0.55, now);

    reverbNode = ctx.createConvolver();
    reverbNode.buffer = createHallImpulseResponse(ctx, REVERB_DURATION_SEC);

    reverbWet = ctx.createGain();
    reverbWet.gain.setValueAtTime(0.62, now);

    voiceBus.connect(reverbSend);
    reverbSend.connect(reverbNode);
    reverbNode.connect(reverbWet);
    reverbWet.connect(masterGain);

    // ── Stereo dotted-eighth feedback delay shimmer (lowpass filtered feedback)
    delaySend = ctx.createGain();
    delaySend.gain.setValueAtTime(0.28, now);

    delayWet = ctx.createGain();
    delayWet.gain.setValueAtTime(0.36, now);

    // Subtle ping-pong ratio: ~0.375s (8th) & ~0.5625s (dotted 8th) at 80 BPM feel
    delayNodeL = ctx.createDelay(1.5);
    delayNodeR = ctx.createDelay(1.5);
    delayNodeL.delayTime.setValueAtTime(0.375, now);
    delayNodeR.delayTime.setValueAtTime(0.5625, now);

    delayFilterL = ctx.createBiquadFilter();
    delayFilterR = ctx.createBiquadFilter();
    delayFilterL.type = 'lowpass';
    delayFilterR.type = 'lowpass';
    delayFilterL.frequency.setValueAtTime(1950, now);
    delayFilterR.frequency.setValueAtTime(1600, now);
    delayFilterL.Q.setValueAtTime(0.65, now);
    delayFilterR.Q.setValueAtTime(0.65, now);

    delayFbL = ctx.createGain();
    delayFbR = ctx.createGain();
    delayFbL.gain.setValueAtTime(0.32, now);
    delayFbR.gain.setValueAtTime(0.30, now);

    const delayPanL = createPanner(-0.55);
    const delayPanR = createPanner(0.55);

    voiceBus.connect(delaySend);
    delaySend.connect(delayNodeL);
    delaySend.connect(delayNodeR);

    // Cross-feedback stereo shimmer loop
    delayNodeL.connect(delayFilterL);
    delayFilterL.connect(delayPanL);
    delayPanL.connect(delayWet);
    delayFilterL.connect(delayFbL);
    delayFbL.connect(delayNodeR);

    delayNodeR.connect(delayFilterR);
    delayFilterR.connect(delayPanR);
    delayPanR.connect(delayWet);
    delayFilterR.connect(delayFbR);
    delayFbR.connect(delayNodeL);

    delayWet.connect(masterGain);

    // ── Warm evolving dual-detuned ambient pad drone
    padFilter = ctx.createBiquadFilter();
    padFilter.type = 'lowpass';
    padFilter.frequency.setValueAtTime(320, now);
    padFilter.Q.setValueAtTime(1.2, now);

    padGain = ctx.createGain();
    padGain.gain.setValueAtTime(0.0001, now); // fades in smoothly once unlocked

    padReverbSend = ctx.createGain();
    padReverbSend.gain.setValueAtTime(0.58, now);

    padDelaySend = ctx.createGain();
    padDelaySend.gain.setValueAtTime(0.16, now);

    padFilter.connect(padGain);
    padGain.connect(dryBus);
    padGain.connect(padReverbSend);
    padReverbSend.connect(reverbNode);
    padGain.connect(padDelaySend);
    padDelaySend.connect(delayNodeL);

    padOscA = ctx.createOscillator();
    padOscB = ctx.createOscillator();
    padOscSub = ctx.createOscillator();

    padGainA = ctx.createGain();
    padGainB = ctx.createGain();
    padGainSub = ctx.createGain();

    const padPanA = createPanner(-0.32);
    const padPanB = createPanner(0.32);

    padOscA.connect(padGainA);
    padGainA.connect(padPanA);
    padPanA.connect(padFilter);

    padOscB.connect(padGainB);
    padGainB.connect(padPanB);
    padPanB.connect(padFilter);

    padOscSub.connect(padGainSub);
    padGainSub.connect(padFilter);

    // Slow LFO sweeping pad filter cutoff
    padLfo = ctx.createOscillator();
    padLfo.type = 'sine';
    padLfo.frequency.setValueAtTime(0.1, now);
    padLfoGain = ctx.createGain();
    padLfoGain.gain.setValueAtTime(110, now);
    padLfo.connect(padLfoGain);
    padLfoGain.connect(padFilter.frequency);

    // Ultra-slow analog pitch drift LFO
    padDriftLfo = ctx.createOscillator();
    padDriftLfo.type = 'sine';
    padDriftLfo.frequency.setValueAtTime(0.043, now);
    padDriftGain = ctx.createGain();
    padDriftGain.gain.setValueAtTime(5, now);
    padDriftLfo.connect(padDriftGain);
    padDriftGain.connect(padOscA.detune);

    // Subtle breathy noise layer (prominent in 'flock' mode)
    breathSource = ctx.createBufferSource();
    breathSource.buffer = createBreathNoiseBuffer(ctx);
    breathSource.loop = true;

    breathFilter = ctx.createBiquadFilter();
    breathFilter.type = 'bandpass';
    breathFilter.frequency.setValueAtTime(680, now);
    breathFilter.Q.setValueAtTime(0.8, now);

    breathGain = ctx.createGain();
    breathGain.gain.setValueAtTime(0.0, now);

    breathSource.connect(breathFilter);
    breathFilter.connect(breathGain);
    breathGain.connect(padGain);

    // Start continuous drone sources
    padOscA.start(now);
    padOscB.start(now);
    padOscSub.start(now);
    padLfo.start(now);
    padDriftLfo.start(now);
    breathSource.start(now);

    graphReady = true;

    // Apply current mode, scale, and ambient parameters smoothly
    applyPadProfile(0.02);
    applyAmbientTargets(0.05);
  }

  function applyPadProfile(timeConstant) {
    if (!graphReady || !ctx) return;
    const tc = clamp(timeConstant, 0.015, 2.0, 0.35);
    const now = ctx.currentTime;
    const profile = MODE_PROFILES[currentMode] || MODE_PROFILES.nebula;
    const rootMidi = SCALE_ROOTS[currentScale] || 41;
    const rootFreq = midiToFreq(rootMidi);

    try {
      // Switching oscillator waveform is instantaneous & safe when cross-filtered
      padOscA.type = profile.oscAType;
      padOscB.type = profile.oscBType;
      padOscSub.type = profile.subType;

      padOscA.frequency.setTargetAtTime(rootFreq * profile.oscARatio, now, tc);
      padOscB.frequency.setTargetAtTime(rootFreq * profile.oscBRatio, now, tc);
      padOscSub.frequency.setTargetAtTime(rootFreq * profile.subRatio, now, tc);

      padOscA.detune.setTargetAtTime(profile.oscADetune, now, tc);
      padOscB.detune.setTargetAtTime(profile.oscBDetune, now, tc);

      padGainA.gain.setTargetAtTime(profile.oscAGain, now, tc);
      padGainB.gain.setTargetAtTime(profile.oscBGain, now, tc);
      padGainSub.gain.setTargetAtTime(profile.subGain, now, tc);

      padFilter.Q.setTargetAtTime(profile.filterQ, now, tc);
      padLfo.frequency.setTargetAtTime(profile.lfoRate, now, tc);
      padDriftGain.gain.setTargetAtTime(profile.driftDepth, now, tc);

      breathFilter.Q.setTargetAtTime(profile.breathQ, now, tc);
      padReverbSend.gain.setTargetAtTime(profile.padReverbSend, now, tc);
      padDelaySend.gain.setTargetAtTime(profile.padDelaySend, now, tc);

      applyAmbientTargets(tc);
    } catch (_) {
      // Ignore AudioParam transition errors if context is closing
    }
  }

  function applyAmbientTargets(timeConstant) {
    if (!graphReady || !ctx) return;
    const tc = clamp(timeConstant, 0.02, 2.0, 0.25);
    const now = ctx.currentTime;
    const profile = MODE_PROFILES[currentMode] || MODE_PROFILES.nebula;

    const inten = ambientIntensity;
    const bright = ambientBrightness;

    const cutoff = profile.filterBase + bright * profile.filterSpan + inten * (profile.filterSpan * 0.28);
    const padTarget = profile.padLevel * (0.62 + inten * 0.58);
    const lfoDepth = profile.lfoDepth * (0.75 + bright * 0.65);
    const breathTarget = profile.breathGain * (0.45 + inten * 0.85 + bright * 0.35);
    const breathCutoff = profile.breathFreq * (0.72 + bright * 0.88);
    const revWet = 0.68 - inten * 0.14;

    try {
      padFilter.frequency.setTargetAtTime(clamp(cutoff, 90, 9000, 420), now, tc);
      padGain.gain.setTargetAtTime(enabled ? padTarget : 0.0001, now, tc);
      padLfoGain.gain.setTargetAtTime(lfoDepth, now, tc);
      breathGain.gain.setTargetAtTime(breathTarget, now, tc);
      breathFilter.frequency.setTargetAtTime(clamp(breathCutoff, 160, 7500, 680), now, tc);
      reverbWet.gain.setTargetAtTime(clamp(revWet, 0.35, 0.82, 0.6), now, tc);
    } catch (_) {
      // Ignore AudioParam transition errors
    }
  }

  // Prune finished voices and enforce MAX_CONCURRENT_VOICES cap
  function pruneVoices(now) {
    for (let i = activeVoices.length - 1; i >= 0; i--) {
      if (activeVoices[i].endTime <= now) {
        activeVoices.splice(i, 1);
      }
    }
  }

  function acquireVoiceSlot(now, duration, priority) {
    pruneVoices(now);
    if (activeVoices.length >= MAX_CONCURRENT_VOICES) {
      // For high-priority events ('merge', chord), gracefully steal the oldest voice
      if (priority >= 2) {
        const oldest = activeVoices.shift();
        if (oldest && typeof oldest.release === 'function') {
          oldest.release(now);
        }
      } else {
        return null;
      }
    }

    const slot = {
      endTime: now + duration + 0.08,
      release: null
    };
    activeVoices.push(slot);
    return slot;
  }

  function canTrigger(kind, minInterval) {
    const t = nowMs();
    const prev = lastTriggerByKind[kind] || 0;
    if (t - prev < minInterval) return false;
    lastTriggerByKind[kind] = t;
    return true;
  }

  function isReadyForNotes() {
    if (!enabled || !graphReady || !ctx) return false;
    return ctx.state === 'running';
  }

  function safeDisconnect(nodes) {
    for (let i = 0; i < nodes.length; i++) {
      try {
        if (nodes[i] && typeof nodes[i].disconnect === 'function') {
          nodes[i].disconnect();
        }
      } catch (_) {
        // Already disconnected
      }
    }
  }

  function registerCleanup(slot, lastOsc, nodes, outGain) {
    let cleaned = false;
    const cleanup = () => {
      if (cleaned) return;
      cleaned = true;
      safeDisconnect(nodes);
      const idx = activeVoices.indexOf(slot);
      if (idx !== -1) activeVoices.splice(idx, 1);
    };

    slot.release = (atTime) => {
      if (cleaned || !outGain || !ctx) return;
      try {
        outGain.gain.cancelScheduledValues(atTime);
        outGain.gain.setTargetAtTime(0.0001, atTime, 0.015);
      } catch (_) {
        // ignore
      }
    };

    if (lastOsc) {
      lastOsc.onended = cleanup;
    }
  }

  // ── Voice Synthesis Recipes ─────────────────────────────────────────────

  function triggerChime(freq, vel, panVal, now) {
    const dur = 1.65 + vel * 0.65;
    const slot = acquireVoiceSlot(now, dur, 1);
    if (!slot) return;

    const env = ctx.createGain();
    const pan = createPanner(panVal);

    const osc1 = ctx.createOscillator();
    osc1.type = 'sine';
    osc1.frequency.setValueAtTime(freq, now);

    const osc2 = ctx.createOscillator();
    osc2.type = 'triangle';
    osc2.frequency.setValueAtTime(freq * 2.0, now);

    const osc3 = ctx.createOscillator();
    osc3.type = 'sine';
    osc3.frequency.setValueAtTime(freq * 3.0, now);

    const g1 = ctx.createGain();
    const g2 = ctx.createGain();
    const g3 = ctx.createGain();
    g1.gain.setValueAtTime(0.75, now);
    g2.gain.setValueAtTime(0.22, now);
    g2.gain.exponentialRampToValueAtTime(0.001, now + dur * 0.45);
    g3.gain.setValueAtTime(0.08 * (0.5 + vel * 0.5), now);
    g3.gain.exponentialRampToValueAtTime(0.0008, now + dur * 0.28);

    const peak = 0.09 + vel * 0.16;
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(peak, now + 0.008);
    env.gain.exponentialRampToValueAtTime(0.0001, now + dur);

    osc1.connect(g1).connect(env);
    osc2.connect(g2).connect(env);
    osc3.connect(g3).connect(env);
    env.connect(pan).connect(voiceBus);

    osc1.start(now);
    osc2.start(now);
    osc3.start(now);
    osc1.stop(now + dur + 0.03);
    osc2.stop(now + dur + 0.03);
    osc3.stop(now + dur + 0.03);

    registerCleanup(slot, osc1, [osc1, osc2, osc3, g1, g2, g3, env, pan], env);
  }

  function triggerMerge(freq, vel, panVal, now) {
    const dur = 2.1 + vel * 0.85;
    const slot = acquireVoiceSlot(now, dur, 2);
    if (!slot) return;

    const env = ctx.createGain();
    const filt = ctx.createBiquadFilter();
    const pan = createPanner(panVal * 0.65);

    filt.type = 'lowpass';
    filt.Q.setValueAtTime(2.6, now);
    filt.frequency.setValueAtTime(clamp(freq * 1.1, 140, 2200, 320), now);
    filt.frequency.exponentialRampToValueAtTime(clamp(freq * 4.2, 420, 4800, 1200), now + 0.14);
    filt.frequency.exponentialRampToValueAtTime(clamp(freq * 0.85, 110, 900, 220), now + dur);

    // Rich resonant body (detuned pair)
    const bodyA = ctx.createOscillator();
    bodyA.type = 'sawtooth';
    bodyA.frequency.setValueAtTime(freq * 0.5, now);
    bodyA.detune.setValueAtTime(-7, now);

    const bodyB = ctx.createOscillator();
    bodyB.type = 'triangle';
    bodyB.frequency.setValueAtTime(freq * 0.749, now); // fifth below octave
    bodyB.detune.setValueAtTime(6, now);

    const bodyMix = ctx.createGain();
    bodyMix.gain.setValueAtTime(0.45, now);

    // Sub impact thump
    const sub = ctx.createOscillator();
    sub.type = 'sine';
    const subStart = clamp(freq * 0.55, 95, 175, 125);
    sub.frequency.setValueAtTime(subStart, now);
    sub.frequency.exponentialRampToValueAtTime(42, now + 0.32);

    const subEnv = ctx.createGain();
    subEnv.gain.setValueAtTime(0.0001, now);
    subEnv.gain.linearRampToValueAtTime(0.24 + vel * 0.18, now + 0.012);
    subEnv.gain.exponentialRampToValueAtTime(0.0001, now + 0.65);

    const peak = 0.11 + vel * 0.15;
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(peak, now + 0.055);
    env.gain.exponentialRampToValueAtTime(0.0001, now + dur);

    bodyA.connect(bodyMix);
    bodyB.connect(bodyMix);
    bodyMix.connect(filt).connect(env).connect(pan).connect(voiceBus);

    // Sub bypasses resonant filter for clean tight weight
    sub.connect(subEnv).connect(dryBus);

    bodyA.start(now);
    bodyB.start(now);
    sub.start(now);
    bodyA.stop(now + dur + 0.04);
    bodyB.stop(now + dur + 0.04);
    sub.stop(now + 0.72);

    registerCleanup(slot, bodyA, [bodyA, bodyB, bodyMix, sub, subEnv, filt, env, pan], env);
  }

  function triggerPluck(freq, vel, panVal, now) {
    const dur = 0.42 + vel * 0.22;
    const slot = acquireVoiceSlot(now, dur, 1);
    if (!slot) return;

    const env = ctx.createGain();
    const pan = createPanner(panVal);

    // Delicate liquid water-drop pitch inflection
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq * 0.94, now);
    osc.frequency.exponentialRampToValueAtTime(freq * 1.03, now + 0.022);
    osc.frequency.exponentialRampToValueAtTime(freq, now + 0.065);

    // Woody marimba overtone burst
    const overtone = ctx.createOscillator();
    overtone.type = 'triangle';
    overtone.frequency.setValueAtTime(freq * 2.0, now);

    const otGain = ctx.createGain();
    otGain.gain.setValueAtTime(0.24, now);
    otGain.gain.exponentialRampToValueAtTime(0.0008, now + 0.085);

    const peak = 0.065 + vel * 0.145;
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(peak, now + 0.004);
    env.gain.exponentialRampToValueAtTime(0.0001, now + dur);

    osc.connect(env);
    overtone.connect(otGain).connect(env);
    env.connect(pan).connect(voiceBus);

    osc.start(now);
    overtone.start(now);
    osc.stop(now + dur + 0.03);
    overtone.stop(now + 0.14);

    registerCleanup(slot, osc, [osc, overtone, otGain, env, pan], env);
  }

  function triggerCrystal(freq, vel, panVal, now) {
    // Lift slightly into crystalline register while avoiding ear-piercing highs
    const targetFreq = freq < 320 ? freq * 2 : freq > 1800 ? freq * 0.5 : freq;
    const dur = 1.45 + vel * 0.65;
    const slot = acquireVoiceSlot(now, dur, 1);
    if (!slot) return;

    const env = ctx.createGain();
    const pan = createPanner(panVal);

    // Glassy FM shimmer (carrier + fast-decaying harmonic/inharmonic modulator)
    const carrier = ctx.createOscillator();
    carrier.type = 'sine';
    carrier.frequency.setValueAtTime(targetFreq, now);

    const mod = ctx.createOscillator();
    mod.type = 'sine';
    mod.frequency.setValueAtTime(targetFreq * 2.756, now);

    const modGain = ctx.createGain();
    const modIndex = targetFreq * (0.45 + vel * 0.55);
    modGain.gain.setValueAtTime(modIndex, now);
    modGain.gain.exponentialRampToValueAtTime(0.5, now + 0.32);

    // Subtle shimmering octave halo
    const halo = ctx.createOscillator();
    halo.type = 'sine';
    halo.frequency.setValueAtTime(targetFreq * 2.002, now);
    const haloGain = ctx.createGain();
    haloGain.gain.setValueAtTime(0.11, now);
    haloGain.gain.exponentialRampToValueAtTime(0.0008, now + dur * 0.55);

    const peak = 0.06 + vel * 0.12;
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(peak, now + 0.005);
    env.gain.exponentialRampToValueAtTime(0.0001, now + dur);

    mod.connect(modGain).connect(carrier.frequency);
    carrier.connect(env);
    halo.connect(haloGain).connect(env);
    env.connect(pan).connect(voiceBus);

    carrier.start(now);
    mod.start(now);
    halo.start(now);
    carrier.stop(now + dur + 0.03);
    mod.stop(now + dur + 0.03);
    halo.stop(now + dur + 0.03);

    registerCleanup(slot, carrier, [carrier, mod, modGain, halo, haloGain, env, pan], env);
  }

  function triggerPulse(freq, vel, panVal, now) {
    // Keep pulse grounded in warm low-mid register
    let baseFreq = freq;
    while (baseFreq > 260) baseFreq *= 0.5;
    while (baseFreq < 65) baseFreq *= 2;

    const dur = 0.95 + vel * 0.45;
    const slot = acquireVoiceSlot(now, dur, 1);
    if (!slot) return;

    const env = ctx.createGain();
    const filt = ctx.createBiquadFilter();
    const pan = createPanner(panVal * 0.4);

    filt.type = 'lowpass';
    filt.frequency.setValueAtTime(baseFreq * 1.4, now);
    filt.frequency.linearRampToValueAtTime(baseFreq * 3.2, now + 0.09);
    filt.frequency.exponentialRampToValueAtTime(baseFreq * 1.1, now + dur);
    filt.Q.setValueAtTime(1.5, now);

    const osc1 = ctx.createOscillator();
    osc1.type = 'sine';
    osc1.frequency.setValueAtTime(baseFreq, now);

    const osc2 = ctx.createOscillator();
    osc2.type = 'triangle';
    osc2.frequency.setValueAtTime(baseFreq * 1.4983, now);
    const g2 = ctx.createGain();
    g2.gain.setValueAtTime(0.24, now);

    const peak = 0.09 + vel * 0.14;
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(peak, now + 0.055);
    env.gain.exponentialRampToValueAtTime(0.0001, now + dur);

    osc1.connect(filt);
    osc2.connect(g2).connect(filt);
    filt.connect(env).connect(pan).connect(voiceBus);

    osc1.start(now);
    osc2.start(now);
    osc1.stop(now + dur + 0.03);
    osc2.stop(now + dur + 0.03);

    registerCleanup(slot, osc1, [osc1, osc2, g2, filt, env, pan], env);
  }

  function triggerChordTone(freq, vel, panVal, startAt) {
    const dur = 2.6 + vel * 0.65;
    const slot = acquireVoiceSlot(startAt, dur, 2);
    if (!slot) return;

    const env = ctx.createGain();
    const filt = ctx.createBiquadFilter();
    const pan = createPanner(panVal);

    filt.type = 'lowpass';
    filt.frequency.setValueAtTime(clamp(freq * 1.5, 220, 2600, 540), startAt);
    filt.frequency.linearRampToValueAtTime(clamp(freq * 3.8, 520, 4800, 1400), startAt + 0.35);
    filt.frequency.exponentialRampToValueAtTime(clamp(freq * 1.3, 200, 1800, 460), startAt + dur);
    filt.Q.setValueAtTime(0.9, startAt);

    const oscA = ctx.createOscillator();
    oscA.type = 'triangle';
    oscA.frequency.setValueAtTime(freq, startAt);
    oscA.detune.setValueAtTime(-4.5, startAt);

    const oscB = ctx.createOscillator();
    oscB.type = 'sine';
    oscB.frequency.setValueAtTime(freq, startAt);
    oscB.detune.setValueAtTime(4.5, startAt);

    const peak = 0.045 + vel * 0.075;
    env.gain.setValueAtTime(0.0001, startAt);
    env.gain.linearRampToValueAtTime(peak, startAt + 0.22);
    env.gain.exponentialRampToValueAtTime(0.0001, startAt + dur);

    oscA.connect(filt);
    oscB.connect(filt);
    filt.connect(env).connect(pan).connect(voiceBus);

    oscA.start(startAt);
    oscB.start(startAt);
    oscA.stop(startAt + dur + 0.04);
    oscB.stop(startAt + dur + 0.04);

    registerCleanup(slot, oscA, [oscA, oscB, filt, env, pan], env);
  }

  // ── Public API ──────────────────────────────────────────────────────────

  const api = {
    scales: SCALES.map((s) => ({ id: s.id, label: s.label })),

    unlock() {
      const AudioCtx = root.AudioContext || root.webkitAudioContext;
      if (!AudioCtx) return Promise.resolve(false);

      if (!ctx) {
        try {
          ctx = new AudioCtx();
          initGraph();
        } catch (_) {
          return Promise.resolve(false);
        }
      } else if (!graphReady) {
        try {
          initGraph();
        } catch (_) {
          return Promise.resolve(false);
        }
      }

      if (ctx.state === 'running') {
        unlocked = true;
        applyAmbientTargets(0.18);
        return Promise.resolve(true);
      }

      if (unlockPromise) return unlockPromise;

      try {
        const res = ctx.resume();
        if (res && typeof res.then === 'function') {
          unlockPromise = res.then(() => {
            unlockPromise = null;
            unlocked = ctx && ctx.state === 'running';
            if (unlocked) {
              const now = ctx.currentTime;
              masterGain.gain.setTargetAtTime(enabled ? perceptualGain(volume) : 0, now, 0.05);
              applyAmbientTargets(0.28);
            }
            return unlocked;
          }).catch(() => {
            unlockPromise = null;
            return false;
          });
          return unlockPromise;
        }
      } catch (_) {
        return Promise.resolve(false);
      }

      unlocked = ctx.state === 'running';
      return Promise.resolve(unlocked);
    },

    isUnlocked() {
      return Boolean(unlocked && ctx && ctx.state === 'running');
    },

    isEnabled() {
      return enabled;
    },

    setEnabled(bool) {
      enabled = Boolean(bool);
      if (!graphReady || !ctx) return;
      const now = ctx.currentTime;
      try {
        masterGain.gain.setTargetAtTime(enabled ? perceptualGain(volume) : 0, now, 0.04);
        applyAmbientTargets(0.14);
      } catch (_) {
        // ignore
      }
    },

    getVolume() {
      return volume;
    },

    setVolume(v) {
      volume = clamp(v, 0, 1, volume);
      if (!graphReady || !ctx) return;
      try {
        masterGain.gain.setTargetAtTime(enabled ? perceptualGain(volume) : 0, ctx.currentTime, 0.04);
      } catch (_) {
        // ignore
      }
    },

    getScale() {
      return currentScale;
    },

    setScale(scaleId) {
      if (!SCALE_NOTES[scaleId]) return;
      if (currentScale === scaleId) return;
      currentScale = scaleId;
      applyPadProfile(0.45);
    },

    setMode(modeId) {
      if (!MODE_PROFILES[modeId]) return;
      if (currentMode === modeId) return;
      currentMode = modeId;
      applyPadProfile(0.42);
    },

    updateAmbient(intensity, brightness) {
      ambientIntensity = clamp(intensity, 0, 1, ambientIntensity);
      ambientBrightness = clamp(brightness, 0, 1, ambientBrightness);
      if (!graphReady || !ctx || ctx.state !== 'running') return;
      applyAmbientTargets(0.24);
    },

    playNote(normPitch, velocity, kind) {
      if (!isReadyForNotes()) return;
      const voiceKind = typeof kind === 'string' && kind ? kind : 'chime';
      if (!canTrigger(voiceKind, MIN_KIND_INTERVAL_MS)) return;

      const p = clamp(normPitch, 0, 1, 0.5);
      const vel = clamp(velocity, 0.02, 1, 0.5);
      const freq = pitchToFreq(p);
      const panVal = (p - 0.5) * 0.72;
      const now = ctx.currentTime;

      try {
        switch (voiceKind) {
          case 'merge':
            triggerMerge(freq, vel, panVal, now);
            break;
          case 'pluck':
            triggerPluck(freq, vel, panVal, now);
            break;
          case 'crystal':
            triggerCrystal(freq, vel, panVal, now);
            break;
          case 'pulse':
            triggerPulse(freq, vel, panVal, now);
            break;
          case 'chime':
          default:
            triggerChime(freq, vel, panVal, now);
            break;
        }
      } catch (_) {
        // Safe no-op on transient audio engine faults
      }
    },

    playChord(normPitch, velocity) {
      if (!isReadyForNotes()) return;
      const t = nowMs();
      if (t - lastChordTriggerMs < MIN_CHORD_INTERVAL_MS) return;
      lastChordTriggerMs = t;

      const notes = SCALE_NOTES[currentScale] || SCALE_NOTES.lydian;
      const p = clamp(normPitch, 0, 1, 0.45);
      const vel = clamp(velocity, 0.05, 1, 0.55);

      // Anchor chord cleanly so all 3 extensions fit inside the voiced table
      const maxBase = Math.max(0, notes.length - 6);
      const baseIdx = Math.min(maxBase, Math.round(p * maxBase));
      const offsets = currentScale === 'ethereal' ? [0, 2, 5] : [0, 2, 4];
      const pans = [-0.34, 0.0, 0.34];
      const now = ctx.currentTime;

      try {
        for (let i = 0; i < offsets.length; i++) {
          const midi = notes[Math.min(notes.length - 1, baseIdx + offsets[i])];
          const freq = midiToFreq(midi);
          const startAt = now + i * 0.09;
          triggerChordTone(freq, vel * (i === 0 ? 1 : 0.85), pans[i], startAt);
        }
      } catch (_) {
        // Safe no-op
      }
    }
  };

  root.CHRONOS_AUDIO = api;
})();
