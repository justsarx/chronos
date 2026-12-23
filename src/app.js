/* CHRONOS — Main Studio Shell Controller & Animation Loop */
(function () {
  'use strict';

  const MODE_ORDER = ['nebula', 'flock', 'optics'];
  const DEFAULT_MODE_ID = 'nebula';
  const TIME_SCALES = [0.25, 1, 2];

  const TOOL_ICONS = {
    launch: '<path d="M4 15.5L14.8 4.7M9.2 4.7H14.8V10.3" stroke="currentColor" stroke-width="1.45" stroke-linecap="round" stroke-linejoin="round"/>',
    well: '<circle cx="10" cy="10" r="2.6" fill="currentColor"/><circle cx="10" cy="10" r="6.4" stroke="currentColor" stroke-width="1.35" stroke-dasharray="2.4 2.2"/>',
    repel: '<circle cx="10" cy="10" r="2.2" fill="currentColor"/><path d="M10 3V5.4M10 14.6V17M3 10H5.4M14.6 10H17M5.1 5.1L6.8 6.8M13.2 13.2L14.9 14.9M14.9 5.1L13.2 6.8M6.8 13.2L5.1 14.9" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>',
    attract: '<circle cx="10" cy="10" r="2.5" fill="currentColor"/><circle cx="10" cy="10" r="6.3" stroke="currentColor" stroke-width="1.3" opacity="0.72"/>',
    predator: '<path d="M3.5 10C6.2 6 11.4 5.5 16.5 10C11.4 14.5 6.2 14 3.5 10Z" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/><circle cx="11.8" cy="10" r="1.4" fill="currentColor"/>',
    bloom: '<path d="M10 3.2L11.4 8.2L16.4 9.6L11.4 11L10 16L8.6 11L3.6 9.6L8.6 8.2L10 3.2Z" stroke="currentColor" stroke-width="1.35" stroke-linejoin="round"/>',
    move: '<path d="M10 3V17M3 10H17M10 3L7.8 5.2M10 3L12.2 5.2M10 17L7.8 14.8M10 17L12.2 14.8M3 10L5.2 7.8M3 10L5.2 12.2M17 10L14.8 7.8M17 10L14.8 12.2" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round"/>',
    prism: '<path d="M10 3.5L16.2 15H3.8L10 3.5Z" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/>',
    mirror: '<path d="M4.2 15.8L15.8 4.2" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><path d="M6.4 16.5L8.2 14.7M10 12.9L11.8 11.1M13.6 9.3L15.4 7.5" stroke="currentColor" stroke-width="1.1" opacity="0.6" stroke-linecap="round"/>',
    emitter: '<circle cx="6.2" cy="10" r="2.2" fill="currentColor"/><path d="M9.6 10H16.8M13.6 6.8L16.8 10L13.6 13.2" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/>'
  };

  // DOM References
  const canvas = document.getElementById('chronos-canvas');
  const ctx = canvas.getContext('2d');
  const brandSubtitleEl = document.getElementById('brand-subtitle');
  const modeSwitcherEl = document.querySelector('.mode-switcher');
  const modeIndicatorEl = document.getElementById('mode-indicator');
  const modeButtons = Array.from(document.querySelectorAll('[data-mode-btn]'));
  const btnPlay = document.getElementById('btn-play');
  const timeScaleButtons = Array.from(document.querySelectorAll('[data-timescale]'));
  const btnReset = document.getElementById('btn-reset');
  const btnScreenshot = document.getElementById('btn-screenshot');
  const btnAudio = document.getElementById('btn-audio');
  const btnAudioMenu = document.getElementById('btn-audio-menu');
  const audioPopover = document.getElementById('audio-popover');
  const popoverAudioEnable = document.getElementById('popover-audio-enable');
  const popoverAudioLabel = document.getElementById('popover-audio-label');
  const popoverVolume = document.getElementById('popover-volume');
  const popoverVolumeVal = document.getElementById('popover-volume-val');
  const popoverScalesEl = document.getElementById('popover-scales');

  const btnInspector = document.getElementById('btn-inspector');
  const inspectorDrawer = document.getElementById('inspector-drawer');
  const btnDrawerClose = document.getElementById('btn-drawer-close');
  const drawerModeName = document.getElementById('drawer-mode-name');
  const drawerModeSubtitle = document.getElementById('drawer-mode-subtitle');
  const btnResetParams = document.getElementById('btn-reset-params');
  const modeControlsEl = document.getElementById('mode-controls');

  const drawerAudioEnable = document.getElementById('drawer-audio-enable');
  const drawerAudioLabel = document.getElementById('drawer-audio-label');
  const drawerVolume = document.getElementById('drawer-volume');
  const drawerVolumeVal = document.getElementById('drawer-volume-val');
  const drawerScalesEl = document.getElementById('drawer-scales');

  const statFpsEl = document.getElementById('stat-fps');
  const statEntitiesEl = document.getElementById('stat-entities');
  const statMetricLabelEl = document.getElementById('stat-metric-label');
  const statMetricValueEl = document.getElementById('stat-metric-value');

  const presetChipsEl = document.getElementById('preset-chips');
  const toolButtonsEl = document.getElementById('tool-buttons');
  const toolHintEl = document.getElementById('tool-hint');

  const btnHudToggle = document.getElementById('btn-hud-toggle');
  const btnExitWallpaper = document.getElementById('btn-exit-wallpaper');
  const introToastEl = document.getElementById('intro-toast');
  const statusToastEl = document.getElementById('status-toast');

  // Shell State
  const state = {
    modeId: DEFAULT_MODE_ID,
    paused: false,
    timeScale: 1,
    inspectorOpen: false,
    hudHidden: false,
    audioPopoverOpen: false,
    width: window.innerWidth,
    height: window.innerHeight,
    dpr: Math.min(window.devicePixelRatio || 1, 2),
    fps: 0,
    audioUnlocked: false,
    audioEnabled: true,
    audioVolume: 0.65,
    audioScale: 'lydian',
    isInteracting: false,
    introDismissed: false,
    activePresets: {},
    activeTools: {},
    controlValues: {},
    controlDefaults: {},
    lastStats: { entities: 0, metricLabel: 'Metric', metricValue: '--', hint: '' }
  };

  let activeMode = null;
  let rafId = null;
  let lastFrameTime = 0;
  let frameCount = 0;
  let fpsAccumulator = 0;
  let statsTimer = 0;
  let statusToastTimer = null;
  let introTimer = null;
  let pointerDownActive = false;
  let activePointerId = null;

  function getAudio() {
    return window.CHRONOS_AUDIO || null;
  }

  function getModes() {
    return window.CHRONOS_MODES || {};
  }

  function hexToRgbTuple(hex) {
    if (typeof hex !== 'string') return '245, 158, 11';
    let clean = hex.trim().replace('#', '');
    if (clean.length === 3) {
      clean = clean[0] + clean[0] + clean[1] + clean[1] + clean[2] + clean[2];
    }
    const num = parseInt(clean, 16);
    if (Number.isNaN(num)) return '245, 158, 11';
    return `${(num >> 16) & 255}, ${(num >> 8) & 255}, ${num & 255}`;
  }

  function syncSliderVisual(input) {
    if (!input) return;
    const min = input.min !== '' ? input.min : '0';
    const max = input.max !== '' ? input.max : '100';
    input.style.setProperty('--attr-min', min);
    input.style.setProperty('--attr-max', max);
    input.style.setProperty('--control-value', input.value);
  }

  function formatControlValue(val, format) {
    const n = Number(val);
    if (Number.isNaN(n)) return String(val);
    if (format === '%') return `${Math.round(n * 100)}%`;
    if (format === 'int') return String(Math.round(n));
    if (format === 'x') return `${n.toFixed(2).replace(/\.00$/, '.0')}×`;
    if (format === 'deg') return `${Math.round(n)}°`;
    if (Number.isInteger(n)) return String(n);
    return n.toFixed(2).replace(/0$/, '');
  }

  function showStatusToast(message, duration = 1800) {
    if (!statusToastEl) return;
    if (statusToastTimer) {
      clearTimeout(statusToastTimer);
      statusToastTimer = null;
    }
    statusToastEl.textContent = message;
    statusToastEl.hidden = false;
    statusToastTimer = setTimeout(() => {
      statusToastEl.hidden = true;
      statusToastTimer = null;
    }, duration);
  }

  function dismissIntro() {
    if (state.introDismissed) return;
    state.introDismissed = true;
    if (introTimer) {
      clearTimeout(introTimer);
      introTimer = null;
    }
    if (introToastEl) {
      introToastEl.classList.add('is-hidden');
    }
  }

  function unlockAudioSafely() {
    const audio = getAudio();
    if (!audio) return;
    try {
      if (typeof audio.unlock === 'function') {
        const res = audio.unlock();
        if (res && typeof res.then === 'function') {
          res.then(() => {
            state.audioUnlocked = typeof audio.isUnlocked === 'function' ? Boolean(audio.isUnlocked()) : true;
            if (typeof audio.setMode === 'function') audio.setMode(state.modeId);
            syncAudioUI();
          }).catch(() => {});
        }
      }
      if (typeof audio.isUnlocked === 'function') {
        state.audioUnlocked = Boolean(audio.isUnlocked());
      } else {
        state.audioUnlocked = true;
      }
      if (typeof audio.setMode === 'function') {
        audio.setMode(state.modeId);
      }
      syncAudioUI();
    } catch (_err) {
      // Ignore audio errors on restricted environments
    }
  }

  function applyAccent(mode) {
    const accent = (mode && mode.accent) || '#f59e0b';
    document.documentElement.style.setProperty('--accent', accent);
    document.documentElement.style.setProperty('--accent-rgb', hexToRgbTuple(accent));
    document.body.dataset.mode = (mode && mode.id) || state.modeId;
  }

  function updateModeIndicator() {
    const activeBtn = modeButtons.find((btn) => btn.dataset.modeBtn === state.modeId);
    if (!activeBtn || !modeIndicatorEl || !modeSwitcherEl) return;
    modeIndicatorEl.style.width = `${activeBtn.offsetWidth}px`;
    modeIndicatorEl.style.transform = `translateX(${activeBtn.offsetLeft}px)`;
  }

  function ensureModeDefaults(mode) {
    const id = mode.id;
    if (!state.activePresets[id] && Array.isArray(mode.presets) && mode.presets.length > 0) {
      state.activePresets[id] = mode.presets[0].id;
    }
    if (!state.activeTools[id] && Array.isArray(mode.tools) && mode.tools.length > 0) {
      state.activeTools[id] = mode.tools[0].id;
    }
    if (!state.controlDefaults[id]) {
      const defaults = {};
      if (Array.isArray(mode.controls)) {
        for (const ctrl of mode.controls) {
          defaults[ctrl.id] = ctrl.value;
        }
      }
      state.controlDefaults[id] = defaults;
    }
    if (!state.controlValues[id]) {
      state.controlValues[id] = { ...state.controlDefaults[id] };
    }
  }

  function resizeCanvas() {
    const rect = canvas.getBoundingClientRect();
    const width = Math.max(1, Math.round(rect.width || window.innerWidth));
    const height = Math.max(1, Math.round(rect.height || window.innerHeight));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    state.width = width;
    state.height = height;
    state.dpr = dpr;

    const targetW = Math.round(width * dpr);
    const targetH = Math.round(height * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }

    if (activeMode && typeof activeMode.resize === 'function') {
      try {
        activeMode.resize(width, height, dpr);
      } catch (err) {
        console.error('[CHRONOS] resize error:', err);
      }
    }

    updateModeIndicator();
  }

  function renderPresetsAndTools(mode) {
    presetChipsEl.innerHTML = '';
    const activePreset = state.activePresets[mode.id];
    const presets = Array.isArray(mode.presets) ? mode.presets : [];
    for (const preset of presets) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'dock-chip dock-chip-preset' + (preset.id === activePreset ? ' is-active' : '');
      btn.dataset.presetId = preset.id;
      btn.setAttribute('aria-pressed', String(preset.id === activePreset));
      btn.innerHTML = `<span class="dock-chip-dot" aria-hidden="true"></span><span></span>`;
      btn.querySelector('span:last-child').textContent = preset.label;
      btn.addEventListener('click', () => {
        unlockAudioSafely();
        setPreset(preset.id);
      });
      presetChipsEl.appendChild(btn);
    }

    toolButtonsEl.innerHTML = '';
    const activeTool = state.activeTools[mode.id];
    const tools = Array.isArray(mode.tools) ? mode.tools : [];
    for (const tool of tools) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'dock-chip dock-chip-tool' + (tool.id === activeTool ? ' is-active' : '');
      btn.dataset.toolId = tool.id;
      btn.setAttribute('aria-pressed', String(tool.id === activeTool));
      if (tool.hint) btn.title = tool.hint;
      const svgPath = TOOL_ICONS[tool.id] || '<circle cx="10" cy="10" r="4.5" stroke="currentColor" stroke-width="1.4"/>';
      btn.innerHTML = `<svg class="icon" viewBox="0 0 20 20" fill="none" aria-hidden="true">${svgPath}</svg><span></span>`;
      btn.querySelector('span').textContent = tool.label;
      btn.addEventListener('click', () => {
        unlockAudioSafely();
        setTool(tool.id);
      });
      btn.addEventListener('mouseenter', () => {
        if (tool.hint) updateToolHint(tool.hint, false);
      });
      btn.addEventListener('mouseleave', () => {
        updateToolHint(getActiveToolHint(), state.isInteracting);
      });
      toolButtonsEl.appendChild(btn);
    }

    updateToolHint(getActiveToolHint(), state.isInteracting);
  }

  function getActiveToolHint() {
    if (!activeMode) return '';
    const tools = Array.isArray(activeMode.tools) ? activeMode.tools : [];
    const activeToolId = state.activeTools[activeMode.id];
    const tool = tools.find((t) => t.id === activeToolId);
    if (tool && tool.hint) return tool.hint;
    if (state.lastStats && state.lastStats.hint) return state.lastStats.hint;
    return '';
  }

  function updateToolHint(text, dimmed) {
    if (!toolHintEl) return;
    if (!text) {
      toolHintEl.classList.add('is-dim');
      return;
    }
    toolHintEl.textContent = text;
    toolHintEl.classList.toggle('is-dim', Boolean(dimmed));
  }

  function renderModeControls(mode) {
    modeControlsEl.innerHTML = '';
    const controls = Array.isArray(mode.controls) ? mode.controls : [];
    const values = state.controlValues[mode.id] || {};

    for (const ctrl of controls) {
      const currentVal = Object.prototype.hasOwnProperty.call(values, ctrl.id) ? values[ctrl.id] : ctrl.value;
      const row = document.createElement('div');
      row.className = 'control-row';

      const meta = document.createElement('div');
      meta.className = 'control-meta';

      const inputId = `ctrl-${mode.id}-${ctrl.id}`;
      const label = document.createElement('label');
      label.setAttribute('for', inputId);
      label.textContent = ctrl.label || ctrl.id;

      const output = document.createElement('output');
      output.className = 'control-value';
      output.setAttribute('for', inputId);
      output.textContent = formatControlValue(currentVal, ctrl.format);

      meta.appendChild(label);
      meta.appendChild(output);

      const input = document.createElement('input');
      input.type = 'range';
      input.id = inputId;
      input.className = 'studio-slider';
      input.min = String(ctrl.min);
      input.max = String(ctrl.max);
      input.step = String(ctrl.step);
      input.value = String(currentVal);
      input.dataset.controlId = ctrl.id;
      input.setAttribute('aria-valuetext', formatControlValue(currentVal, ctrl.format));
      syncSliderVisual(input);

      input.addEventListener('input', () => {
        const val = parseFloat(input.value);
        syncSliderVisual(input);
        const formatted = formatControlValue(val, ctrl.format);
        output.textContent = formatted;
        input.setAttribute('aria-valuetext', formatted);
        setControl(ctrl.id, val, false);
      });

      row.appendChild(meta);
      row.appendChild(input);
      modeControlsEl.appendChild(row);
    }
  }

  function renderScaleButtons() {
    const audio = getAudio();
    const scales = (audio && Array.isArray(audio.scales) && audio.scales.length > 0)
      ? audio.scales
      : [
          { id: 'lydian', label: 'Lydian' },
          { id: 'pentatonic', label: 'Pentatonic' },
          { id: 'dorian', label: 'Dorian' },
          { id: 'ethereal', label: 'Ethereal' }
        ];

    const targets = [popoverScalesEl, drawerScalesEl];
    for (const container of targets) {
      if (!container) continue;
      container.innerHTML = '';
      for (const scale of scales) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'musical-scale-chip' + (scale.id === state.audioScale ? ' is-active' : '');
        btn.dataset.scaleId = scale.id;
        btn.setAttribute('aria-pressed', String(scale.id === state.audioScale));
        btn.textContent = scale.label;
        btn.addEventListener('click', () => {
          unlockAudioSafely();
          setAudioScale(scale.id);
        });
        container.appendChild(btn);
      }
    }
  }

  function syncAudioUI() {
    const audio = getAudio();
    if (audio) {
      if (typeof audio.isEnabled === 'function') state.audioEnabled = Boolean(audio.isEnabled());
      if (typeof audio.getVolume === 'function') {
        const v = Number(audio.getVolume());
        if (!Number.isNaN(v)) state.audioVolume = v;
      }
      if (typeof audio.getScale === 'function' && audio.getScale()) {
        state.audioScale = audio.getScale();
      }
    }

    btnAudio.classList.toggle('is-muted', !state.audioEnabled);
    btnAudio.setAttribute('aria-pressed', String(!state.audioEnabled));
    btnAudio.setAttribute('aria-label', state.audioEnabled ? 'Mute ambient audio' : 'Enable ambient audio');

    const enablePairs = [
      [popoverAudioEnable, popoverAudioLabel],
      [drawerAudioEnable, drawerAudioLabel]
    ];
    for (const [toggle, lbl] of enablePairs) {
      if (toggle) toggle.setAttribute('aria-checked', String(state.audioEnabled));
      if (lbl) lbl.textContent = state.audioEnabled ? 'On' : 'Off';
    }

    const volPercent = `${Math.round(state.audioVolume * 100)}%`;
    const volPairs = [
      [popoverVolume, popoverVolumeVal],
      [drawerVolume, drawerVolumeVal]
    ];
    for (const [slider, out] of volPairs) {
      if (slider) {
        slider.value = String(state.audioVolume);
        slider.setAttribute('aria-valuetext', volPercent);
        syncSliderVisual(slider);
      }
      if (out) out.textContent = volPercent;
    }

    document.querySelectorAll('.musical-scale-chip').forEach((chip) => {
      const isActive = chip.dataset.scaleId === state.audioScale;
      chip.classList.toggle('is-active', isActive);
      chip.setAttribute('aria-pressed', String(isActive));
    });
  }

  function setAudioEnabled(enabled) {
    state.audioEnabled = Boolean(enabled);
    const audio = getAudio();
    if (audio && typeof audio.setEnabled === 'function') {
      try {
        audio.setEnabled(state.audioEnabled);
      } catch (_err) {}
    }
    syncAudioUI();
  }

  function setAudioVolume(volume) {
    const clamped = Math.max(0, Math.min(1, Number(volume)));
    if (Number.isNaN(clamped)) return;
    state.audioVolume = clamped;
    const audio = getAudio();
    if (audio && typeof audio.setVolume === 'function') {
      try {
        audio.setVolume(clamped);
      } catch (_err) {}
    }
    syncAudioUI();
  }

  function setAudioScale(scaleId) {
    state.audioScale = scaleId;
    const audio = getAudio();
    if (audio) {
      try {
        if (typeof audio.setScale === 'function') audio.setScale(scaleId);
        if (state.audioEnabled && typeof audio.playChord === 'function') {
          audio.playChord(0.5, 0.35);
        }
      } catch (_err) {}
    }
    syncAudioUI();
  }

  function switchMode(modeId) {
    const modes = getModes();
    const nextMode = modes[modeId];
    if (!nextMode) {
      console.warn(`[CHRONOS] Mode "${modeId}" not registered`);
      return false;
    }

    if (activeMode && activeMode !== nextMode && typeof activeMode.unmount === 'function') {
      try {
        activeMode.unmount();
      } catch (err) {
        console.error('[CHRONOS] unmount error:', err);
      }
    }

    pointerDownActive = false;
    activePointerId = null;
    state.isInteracting = false;
    state.modeId = modeId;
    activeMode = nextMode;

    ensureModeDefaults(nextMode);
    applyAccent(nextMode);

    // Update top nav & drawer header
    brandSubtitleEl.textContent = nextMode.subtitle || nextMode.name;
    drawerModeName.textContent = nextMode.name || modeId;
    drawerModeSubtitle.textContent = nextMode.subtitle || '';

    for (const btn of modeButtons) {
      const isActive = btn.dataset.modeBtn === modeId;
      btn.classList.toggle('is-active', isActive);
      btn.setAttribute('aria-pressed', String(isActive));
    }
    updateModeIndicator();

    // Mount new mode
    const audio = getAudio();
    try {
      if (typeof nextMode.mount === 'function') {
        nextMode.mount(canvas, ctx, audio);
      }
      if (typeof nextMode.resize === 'function') {
        nextMode.resize(state.width, state.height, state.dpr);
      }
      const presetId = state.activePresets[modeId];
      if (presetId && typeof nextMode.setPreset === 'function') {
        nextMode.setPreset(presetId);
      }
      const toolId = state.activeTools[modeId];
      if (toolId && typeof nextMode.setTool === 'function') {
        nextMode.setTool(toolId);
      }
      const vals = state.controlValues[modeId] || {};
      if (typeof nextMode.setControl === 'function') {
        for (const [k, v] of Object.entries(vals)) {
          nextMode.setControl(k, v);
        }
      }
      if (audio && typeof audio.setMode === 'function') {
        audio.setMode(modeId);
      }
    } catch (err) {
      console.error(`[CHRONOS] failed to mount mode "${modeId}":`, err);
    }

    renderPresetsAndTools(nextMode);
    renderModeControls(nextMode);
    updateStatsDisplay(true);
    return true;
  }

  function setPreset(presetId) {
    if (!activeMode || typeof activeMode.setPreset !== 'function') return false;
    state.activePresets[state.modeId] = presetId;
    try {
      activeMode.setPreset(presetId);
    } catch (err) {
      console.error('[CHRONOS] setPreset error:', err);
      return false;
    }
    presetChipsEl.querySelectorAll('.dock-chip-preset').forEach((chip) => {
      const active = chip.dataset.presetId === presetId;
      chip.classList.toggle('is-active', active);
      chip.setAttribute('aria-pressed', String(active));
    });
    updateStatsDisplay(true);
    return true;
  }

  function setTool(toolId) {
    if (!activeMode || typeof activeMode.setTool !== 'function') return false;
    state.activeTools[state.modeId] = toolId;
    try {
      activeMode.setTool(toolId);
    } catch (err) {
      console.error('[CHRONOS] setTool error:', err);
      return false;
    }
    toolButtonsEl.querySelectorAll('.dock-chip-tool').forEach((chip) => {
      const active = chip.dataset.toolId === toolId;
      chip.classList.toggle('is-active', active);
      chip.setAttribute('aria-pressed', String(active));
    });
    updateToolHint(getActiveToolHint(), false);
    return true;
  }

  function setControl(controlId, value, syncDom = true) {
    if (!activeMode) return false;
    const val = Number(value);
    if (Number.isNaN(val)) return false;
    if (!state.controlValues[state.modeId]) state.controlValues[state.modeId] = {};
    state.controlValues[state.modeId][controlId] = val;

    if (typeof activeMode.setControl === 'function') {
      try {
        activeMode.setControl(controlId, val);
      } catch (err) {
        console.error('[CHRONOS] setControl error:', err);
        return false;
      }
    }

    if (syncDom) {
      const input = modeControlsEl.querySelector(`[data-control-id="${controlId}"]`);
      if (input) {
        input.value = String(val);
        syncSliderVisual(input);
        const def = (activeMode.controls || []).find((c) => c.id === controlId);
        const formatted = formatControlValue(val, def ? def.format : undefined);
        input.setAttribute('aria-valuetext', formatted);
        const out = input.parentElement.querySelector('output');
        if (out) out.textContent = formatted;
      }
    }
    return true;
  }

  function resetParameters() {
    if (!activeMode) return;
    const defaults = state.controlDefaults[state.modeId] || {};
    state.controlValues[state.modeId] = { ...defaults };
    if (typeof activeMode.setControl === 'function') {
      for (const [k, v] of Object.entries(defaults)) {
        try {
          activeMode.setControl(k, v);
        } catch (_err) {}
      }
    }
    renderModeControls(activeMode);
    showStatusToast('Parameters reset');
  }

  function setPaused(paused) {
    state.paused = Boolean(paused);
    btnPlay.classList.toggle('is-paused', state.paused);
    btnPlay.setAttribute('aria-pressed', String(state.paused));
    btnPlay.setAttribute('aria-label', state.paused ? 'Resume simulation' : 'Pause simulation');
  }

  function setTimeScale(scale) {
    const numeric = Number(scale);
    if (!TIME_SCALES.includes(numeric)) return;
    state.timeScale = numeric;
    for (const btn of timeScaleButtons) {
      const isActive = Number(btn.dataset.timescale) === numeric;
      btn.classList.toggle('is-active', isActive);
      btn.setAttribute('aria-pressed', String(isActive));
    }
  }

  function setInspectorOpen(open) {
    state.inspectorOpen = Boolean(open);
    inspectorDrawer.classList.toggle('is-open', state.inspectorOpen);
    inspectorDrawer.setAttribute('aria-hidden', String(!state.inspectorOpen));
    document.body.classList.toggle('inspector-open', state.inspectorOpen);
    btnInspector.classList.toggle('is-active', state.inspectorOpen);
    btnInspector.setAttribute('aria-expanded', String(state.inspectorOpen));
    if (state.inspectorOpen) {
      setAudioPopoverOpen(false);
      dismissIntro();
      updateStatsDisplay(true);
    }
  }

  function setAudioPopoverOpen(open) {
    state.audioPopoverOpen = Boolean(open);
    audioPopover.hidden = !state.audioPopoverOpen;
    btnAudioMenu.setAttribute('aria-expanded', String(state.audioPopoverOpen));
    if (state.audioPopoverOpen) {
      syncAudioUI();
    }
  }

  function setHudHidden(hidden) {
    state.hudHidden = Boolean(hidden);
    document.body.classList.toggle('hud-hidden', state.hudHidden);
    btnHudToggle.classList.toggle('is-active', state.hudHidden);
    btnHudToggle.setAttribute('aria-pressed', String(state.hudHidden));
    if (state.hudHidden) {
      setAudioPopoverOpen(false);
      dismissIntro();
    }
  }

  function resetScene() {
    if (!activeMode) return;
    try {
      if (typeof activeMode.reset === 'function') {
        activeMode.reset();
      }
      showStatusToast(`${activeMode.name} reset`);
    } catch (err) {
      console.error('[CHRONOS] reset error:', err);
    }
    updateStatsDisplay(true);
  }

  function takeScreenshot() {
    try {
      // Ensure latest frame is painted before capturing
      if (activeMode && typeof activeMode.render === 'function') {
        ctx.setTransform(state.dpr, 0, 0, state.dpr, 0, 0);
        activeMode.render(ctx, state.width, state.height);
      }
      const preset = state.activePresets[state.modeId] || 'scene';
      const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
      const filename = `chronos-${state.modeId}-${preset}-${stamp}.png`;
      const dataUrl = canvas.toDataURL('image/png');
      const link = document.createElement('a');
      link.download = filename;
      link.href = dataUrl;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      showStatusToast(`Saved ${filename}`, 2200);
      return filename;
    } catch (err) {
      console.error('[CHRONOS] screenshot error:', err);
      showStatusToast('Screenshot unavailable', 2000);
      return null;
    }
  }

  function updateStatsDisplay(force = false) {
    if (!activeMode || typeof activeMode.getStats !== 'function') return;
    try {
      const stats = activeMode.getStats();
      if (stats && typeof stats === 'object') {
        state.lastStats = stats;
        if (force || state.inspectorOpen) {
          statFpsEl.textContent = state.fps > 0 ? String(Math.round(state.fps)) : '--';
          statEntitiesEl.textContent = stats.entities !== undefined ? String(stats.entities) : '--';
          statMetricLabelEl.textContent = stats.metricLabel || 'Metric';
          statMetricValueEl.textContent = stats.metricValue !== undefined ? String(stats.metricValue) : '--';
        }
      }
    } catch (_err) {}
  }

  function getCanvasCoords(ev) {
    const rect = canvas.getBoundingClientRect();
    return {
      x: ev.clientX - rect.left,
      y: ev.clientY - rect.top
    };
  }

  // Main Render & Simulation Loop
  function tick(now) {
    if (!lastFrameTime) lastFrameTime = now;
    const rawDt = Math.max(0, (now - lastFrameTime) / 1000);
    lastFrameTime = now;

    // Clamp dt <= 0.05 before applying timeScale for simulation stability
    const clampedDt = Math.min(rawDt, 0.05);

    if (activeMode) {
      if (!state.paused && typeof activeMode.step === 'function') {
        try {
          activeMode.step(clampedDt * state.timeScale);
        } catch (err) {
          console.error('[CHRONOS] step error:', err);
        }
      }
      if (typeof activeMode.render === 'function') {
        try {
          ctx.setTransform(state.dpr, 0, 0, state.dpr, 0, 0);
          activeMode.render(ctx, state.width, state.height);
        } catch (err) {
          console.error('[CHRONOS] render error:', err);
        }
      }
    }

    // Track smoothed FPS & refresh telemetry periodically
    frameCount += 1;
    fpsAccumulator += rawDt;
    if (fpsAccumulator >= 0.45) {
      const measured = frameCount / fpsAccumulator;
      state.fps = state.fps > 0 ? state.fps * 0.65 + measured * 0.35 : measured;
      frameCount = 0;
      fpsAccumulator = 0;
    }

    statsTimer += rawDt;
    if (statsTimer >= 0.25) {
      statsTimer = 0;
      updateStatsDisplay(false);
    }

    rafId = requestAnimationFrame(tick);
  }

  function bindEvents() {
    // Mode tabs
    modeButtons.forEach((btn) => {
      btn.addEventListener('click', () => {
        unlockAudioSafely();
        switchMode(btn.dataset.modeBtn);
      });
    });

    // Top-right action cluster
    btnPlay.addEventListener('click', () => {
      unlockAudioSafely();
      setPaused(!state.paused);
    });

    timeScaleButtons.forEach((btn) => {
      btn.addEventListener('click', () => {
        unlockAudioSafely();
        setTimeScale(btn.dataset.timescale);
      });
    });

    btnReset.addEventListener('click', () => {
      unlockAudioSafely();
      resetScene();
    });

    btnScreenshot.addEventListener('click', () => {
      unlockAudioSafely();
      takeScreenshot();
    });

    btnAudio.addEventListener('click', () => {
      unlockAudioSafely();
      setAudioEnabled(!state.audioEnabled);
    });

    btnAudioMenu.addEventListener('click', (ev) => {
      ev.stopPropagation();
      unlockAudioSafely();
      setAudioPopoverOpen(!state.audioPopoverOpen);
    });

    // Audio Popover & Drawer controls
    popoverAudioEnable.addEventListener('click', () => {
      unlockAudioSafely();
      setAudioEnabled(!state.audioEnabled);
    });
    drawerAudioEnable.addEventListener('click', () => {
      unlockAudioSafely();
      setAudioEnabled(!state.audioEnabled);
    });

    popoverVolume.addEventListener('input', () => {
      unlockAudioSafely();
      setAudioVolume(popoverVolume.value);
    });
    drawerVolume.addEventListener('input', () => {
      unlockAudioSafely();
      setAudioVolume(drawerVolume.value);
    });

    // Inspector Drawer
    btnInspector.addEventListener('click', () => {
      unlockAudioSafely();
      setInspectorOpen(!state.inspectorOpen);
    });
    btnDrawerClose.addEventListener('click', () => setInspectorOpen(false));
    btnResetParams.addEventListener('click', () => resetParameters());

    // Hide HUD / Wallpaper mode
    btnHudToggle.addEventListener('click', () => setHudHidden(!state.hudHidden));
    btnExitWallpaper.addEventListener('click', () => setHudHidden(false));

    // Close popover when clicking outside
    document.addEventListener('pointerdown', (ev) => {
      if (state.audioPopoverOpen) {
        if (!audioPopover.contains(ev.target) && !btnAudioMenu.contains(ev.target)) {
          setAudioPopoverOpen(false);
        }
      }
    });

    // Global first-gesture audio unlock
    const onFirstGesture = () => {
      unlockAudioSafely();
    };
    window.addEventListener('pointerdown', onFirstGesture, { once: true, passive: true });
    window.addEventListener('keydown', onFirstGesture, { once: true, passive: true });

    // Canvas pointer interactions
    canvas.addEventListener('contextmenu', (ev) => ev.preventDefault());

    canvas.addEventListener('pointerdown', (ev) => {
      dismissIntro();
      unlockAudioSafely();
      if (state.audioPopoverOpen) setAudioPopoverOpen(false);
      pointerDownActive = true;
      activePointerId = ev.pointerId;
      state.isInteracting = true;
      updateToolHint(getActiveToolHint(), true);
      try {
        canvas.setPointerCapture(ev.pointerId);
      } catch (_err) {}
      const { x, y } = getCanvasCoords(ev);
      if (activeMode && typeof activeMode.onPointerDown === 'function') {
        activeMode.onPointerDown(x, y, ev.button, ev.shiftKey);
      }
    });

    canvas.addEventListener('pointermove', (ev) => {
      const { x, y } = getCanvasCoords(ev);
      if (activeMode && typeof activeMode.onPointerMove === 'function') {
        activeMode.onPointerMove(x, y, ev.buttons, ev.shiftKey);
      }
    });

    const handlePointerEnd = (ev) => {
      if (!pointerDownActive) return;
      if (activePointerId !== null && ev.pointerId !== activePointerId) return;
      pointerDownActive = false;
      activePointerId = null;
      state.isInteracting = false;
      updateToolHint(getActiveToolHint(), false);
      try {
        if (canvas.hasPointerCapture(ev.pointerId)) {
          canvas.releasePointerCapture(ev.pointerId);
        }
      } catch (_err) {}
      const { x, y } = getCanvasCoords(ev);
      if (activeMode && typeof activeMode.onPointerUp === 'function') {
        activeMode.onPointerUp(x, y, ev.button);
      }
    };

    canvas.addEventListener('pointerup', handlePointerEnd);
    canvas.addEventListener('pointercancel', handlePointerEnd);

    // Keyboard shortcuts
    window.addEventListener('keydown', (ev) => {
      const tag = ev.target && ev.target.tagName ? ev.target.tagName.toLowerCase() : '';
      const isFormControl = tag === 'input' || tag === 'textarea' || tag === 'select';
      if (ev.metaKey || ev.ctrlKey || ev.altKey) return;

      const key = ev.key.toLowerCase();

      if (key === 'escape') {
        if (state.audioPopoverOpen) {
          setAudioPopoverOpen(false);
        } else if (state.hudHidden) {
          setHudHidden(false);
        } else if (state.inspectorOpen) {
          setInspectorOpen(false);
        }
        return;
      }

      if (isFormControl) return;

      if (key === '1' || key === '2' || key === '3') {
        const idx = parseInt(key, 10) - 1;
        if (MODE_ORDER[idx]) switchMode(MODE_ORDER[idx]);
      } else if (ev.code === 'Space') {
        ev.preventDefault();
        setPaused(!state.paused);
      } else if (key === 'r') {
        resetScene();
      } else if (key === 's') {
        ev.preventDefault();
        takeScreenshot();
      } else if (key === 'm') {
        setAudioEnabled(!state.audioEnabled);
      } else if (key === 'h') {
        setHudHidden(!state.hudHidden);
      } else if (key === 'i') {
        setInspectorOpen(!state.inspectorOpen);
      }
    });

    // Resize handling
    if (typeof ResizeObserver === 'function') {
      const ro = new ResizeObserver(() => resizeCanvas());
      ro.observe(canvas);
    }
    window.addEventListener('resize', resizeCanvas);
  }

  function init() {
    renderScaleButtons();
    syncAudioUI();
    bindEvents();
    resizeCanvas();

    const modes = getModes();
    const initialModeId = modes[DEFAULT_MODE_ID]
      ? DEFAULT_MODE_ID
      : MODE_ORDER.find((id) => Boolean(modes[id])) || Object.keys(modes)[0];

    if (initialModeId) {
      switchMode(initialModeId);
    } else {
      console.error('[CHRONOS] No simulation modes registered on window.CHRONOS_MODES');
    }

    // Re-measure mode indicator once layout settles
    requestAnimationFrame(() => updateModeIndicator());
    setTimeout(() => updateModeIndicator(), 160);

    // Auto-fade subtle intro toast after 5.5s
    introTimer = setTimeout(() => dismissIntro(), 5500);

    // Start animation loop
    lastFrameTime = performance.now();
    rafId = requestAnimationFrame(tick);
  }

  // Expose debug & automated verification API
  window.CHRONOS_APP = {
    switchMode,
    setPreset,
    setTool,
    setControl: (id, value) => setControl(id, value, true),
    setPaused,
    setTimeScale,
    setInspectorOpen,
    setHudHidden,
    setAudioPopoverOpen,
    setAudioEnabled,
    setAudioVolume,
    setAudioScale,
    reset: resetScene,
    takeScreenshot,
    getModes: () => Object.keys(getModes()),
    getState: () => ({
      modeId: state.modeId,
      presetId: state.activePresets[state.modeId] || null,
      toolId: state.activeTools[state.modeId] || null,
      paused: state.paused,
      timeScale: state.timeScale,
      hudHidden: state.hudHidden,
      inspectorOpen: state.inspectorOpen,
      audioPopoverOpen: state.audioPopoverOpen,
      fps: Math.round(state.fps * 10) / 10,
      width: state.width,
      height: state.height,
      dpr: state.dpr,
      controls: { ...(state.controlValues[state.modeId] || {}) },
      stats: { ...state.lastStats },
      audio: {
        available: Boolean(getAudio()),
        unlocked: state.audioUnlocked,
        enabled: state.audioEnabled,
        volume: state.audioVolume,
        scale: state.audioScale
      }
    }),
    getCanvas: () => canvas,
    stopLoop: () => {
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
    }
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
