import './styles.css';
import { ReactiveMusicEngine } from './audio/music';
import { SynthAudio } from './audio/synth';
import { len } from './core/math';
import { FIXED_DT, GameSimulation } from './core/simulation';
import { DEFAULT_TUNING, type ArenaDefinition, type InputState, type ThemeId, type TuningConfig } from './core/types';
import { LevelEditor } from './editor/editor';
import { deleteCustomArena, isBuiltInArenaId, loadCustomArenas } from './editor/storage';
import { TOY_ARENAS } from './levels/arenas';
import { AssetLoader } from './render/assetLoader';
import { GameRenderer } from './render/renderer';
import { GameRenderer3D } from './render/renderer3d';
import { DEFAULT_THEME_ID, getNextThemeId, getTheme, THEME_LIST } from './themes/themes';

const canvas3d = document.getElementById('game-canvas-3d') as HTMLCanvasElement;
const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
const scoreEl = document.getElementById('hud-score-val')!;
const shieldEl = document.getElementById('hud-shield-val')!;
const speedEl = document.getElementById('hud-speed-val')!;
const shieldBar = document.getElementById('hud-shield-bar') as HTMLElement;
const pulseBar = document.getElementById('hud-pulse-bar') as HTMLElement;
const timerEl = document.getElementById('hud-timer-val')!;
const comboEl = document.getElementById('hud-combo')!;
const objectiveEl = document.getElementById('hud-objective')!;

const readyCard = document.getElementById('ready-card')!;
const readyCardArt = document.getElementById('ready-card-art') as HTMLImageElement;
const readyArenaTitle = document.getElementById('ready-arena-title')!;
const readyArenaSubtitle = document.getElementById('ready-arena-subtitle')!;

const roomTabsContainer = document.getElementById('room-tabs')!;
const btnTheme = document.getElementById('btn-theme') as HTMLButtonElement;
const btnEditor = document.getElementById('btn-editor') as HTMLButtonElement;
const btnView = document.getElementById('btn-view') as HTMLButtonElement;
const btnReset = document.getElementById('btn-reset')!;
const btnTuning = document.getElementById('btn-tuning')!;
const btnBgm = document.getElementById('btn-bgm')!;
const btnMute = document.getElementById('btn-mute')!;
const btnTouchSecondary = document.getElementById('btn-touch-secondary') as HTMLButtonElement;
const tuningPanel = document.getElementById('tuning-panel')!;
const tuningControls = document.getElementById('tuning-controls')!;
const btnTuningClose = document.getElementById('btn-tuning-close')!;
const btnTuningReset = document.getElementById('btn-tuning-reset')!;

const stageBanner = document.getElementById('stage-banner')!;
const bannerTitle = document.getElementById('banner-title')!;
const bannerStats = document.getElementById('banner-stats')!;
const btnBannerRetry = document.getElementById('btn-banner-retry')!;
const btnBannerNext = document.getElementById('btn-banner-next')!;

const assets = new AssetLoader();
void assets.preloadAll();

const audio = new SynthAudio();
const music = new ReactiveMusicEngine();
let bgmMuted = false;

interface ActiveRenderer {
  resize(): void;
  screenToWorld(sim: GameSimulation, sx: number, sy: number): { x: number; y: number };
  render(sim: GameSimulation): void;
}

const renderer2d = new GameRenderer(canvas, assets);
let renderer3d: GameRenderer3D | null = null;
try {
  renderer3d = new GameRenderer3D(canvas3d, canvas, assets);
} catch (err) {
  console.warn('WebGL 2.5D renderer unavailable; falling back to 2D canvas renderer.', err);
}

let use3D = Boolean(renderer3d);

function getActiveRenderer(): ActiveRenderer {
  return use3D && renderer3d ? renderer3d : renderer2d;
}

function syncViewMode(): void {
  const active3D = Boolean(use3D && renderer3d);
  canvas3d.style.display = active3D ? 'block' : 'none';
  if (!renderer3d) {
    btnView.textContent = '◇ 2D';
    btnView.classList.remove('active-toggle');
    btnView.title = 'WebGL unavailable — using 2D renderer';
  } else {
    btnView.textContent = active3D ? '◈ 2.5D' : '◇ 2D';
    btnView.classList.toggle('active-toggle', active3D);
    btnView.title = 'Toggle 2.5D / 2D View (V)';
  }
  getActiveRenderer().resize();
}

function toggleViewMode(): void {
  if (!renderer3d) return;
  use3D = !use3D;
  syncViewMode();
  audio.playUiClick();
}

syncViewMode();

let customArenas: ArenaDefinition[] = loadCustomArenas();
let currentArenaIdx = 0;

function getAllArenas(): ArenaDefinition[] {
  return [...TOY_ARENAS, ...customArenas];
}

function syncAudioButtons(): void {
  const masterMuted = audio.isMuted();
  const effectiveBgmMuted = masterMuted || bgmMuted;
  music.setMuted(effectiveBgmMuted);

  btnMute.textContent = masterMuted ? '🔇 Muted' : '🔊 Audio';
  btnBgm.textContent = bgmMuted ? '♪ BGM Off' : '♪ BGM';
  btnBgm.classList.toggle('active-toggle', !effectiveBgmMuted);
}

function ensureAudioStarted(): void {
  audio.unlock();
  const ctx = audio.getContext();
  if (ctx && !music.isRunning()) {
    music.start(ctx);
    syncAudioButtons();
  }
}

function toggleMasterMute(): void {
  ensureAudioStarted();
  audio.toggleMute();
  syncAudioButtons();
  if (!audio.isMuted()) {
    audio.playUiClick();
  }
}

function toggleBgm(): void {
  ensureAudioStarted();
  bgmMuted = !bgmMuted;
  syncAudioButtons();
  audio.playUiClick();
}

const sim = new GameSimulation(TOY_ARENAS[currentArenaIdx], {
  onLatch: (hubType) => audio.playLatch(hubType),
  onRelease: (apex) => audio.playRelease(apex),
  onShard: (combo) => audio.playShard(combo),
  onBumper: () => audio.playBumper(),
  onWallBounce: (hazard) => audio.playWallBounce(hazard),
  onPulse: () => audio.playPulse(),
  onCapacitorBurst: () => audio.playCapacitorBurst(),
  onRailStart: () => audio.playRailStart(),
  onRailLaunch: (overclocked) => audio.playRailLaunch(overclocked),
  onBoostRing: () => audio.playBoostRing(),
  onPrismShatter: (sliced) => audio.playPrismShatter(sliced),
  onDeath: () => audio.playDeath(),
  onClear: () => {
    audio.playClear();
    showClearBanner();
  },
});

const input: InputState = {
  primaryHeld: false,
  secondaryHeld: false,
  secondaryJustPressed: false,
  mouseWorld: { x: 0, y: 0 },
  hasMouseMoved: false,
};

let mouseScreen = { x: window.innerWidth / 2, y: window.innerHeight / 2 };
let primaryPointerId: number | null = null;
let secondaryTouchPointerId: number | null = null;

// Fixed-Timestep Main Loop State
let lastTime = performance.now();
let accumulator = 0;

function updateReadyCardCopy(): void {
  readyArenaTitle.textContent = sim.arena.name.toUpperCase();
  readyArenaSubtitle.textContent = sim.arena.subtitle;
}

function getActiveThemeId(): ThemeId {
  return sim.arena.themeId ?? DEFAULT_THEME_ID;
}

function syncThemeUI(): void {
  const theme = getTheme(getActiveThemeId());
  for (const spec of THEME_LIST) {
    document.body.classList.toggle(spec.hudClass, spec.id === theme.id);
  }
  btnTheme.textContent = `🎨 ${theme.shortLabel}`;
  btnTheme.title = `Theme: ${theme.name} — Click or press C to switch`;
  if (readyCardArt && readyCardArt.getAttribute('src') !== theme.keyArtPath) {
    readyCardArt.src = theme.keyArtPath;
  }
  renderer3d?.setThemeOverride(null);
  renderer2d.setThemeOverride(null);
}

function toggleTheme(): void {
  ensureAudioStarted();
  const nextId = getNextThemeId(getActiveThemeId());
  sim.arena.themeId = nextId;
  syncThemeUI();
  audio.playUiClick();
}

function renderArenaTabs(): void {
  const all = getAllArenas();
  roomTabsContainer.innerHTML = '';

  all.forEach((arena, idx) => {
    const isCustom = !isBuiltInArenaId(arena.id);
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = isCustom ? 'tab-btn custom-tab' : 'tab-btn';
    btn.dataset.room = String(idx);
    if (arena.id === sim.arena.id) {
      btn.classList.add('active');
    }

    if (isCustom) {
      const badge = document.createElement('span');
      badge.className = 'tab-badge';
      badge.textContent = '★';
      const label = document.createElement('span');
      label.textContent = arena.name;
      const del = document.createElement('span');
      del.className = 'tab-delete-btn';
      del.title = `Delete "${arena.name}"`;
      del.textContent = '✕';
      del.addEventListener('click', (e) => {
        e.stopPropagation();
        ensureAudioStarted();
        const wasActive = sim.arena.id === arena.id;
        customArenas = deleteCustomArena(arena.id);
        if (wasActive) {
          selectArena(0);
        } else {
          const updatedAll = getAllArenas();
          const newIdx = updatedAll.findIndex((a) => a.id === sim.arena.id);
          currentArenaIdx = newIdx >= 0 ? newIdx : 0;
          renderArenaTabs();
        }
        audio.playUiClick();
      });
      btn.append(badge, label, del);
    } else {
      btn.textContent = arena.name;
    }

    btn.addEventListener('click', () => {
      ensureAudioStarted();
      selectArena(idx);
      audio.playUiClick();
    });

    roomTabsContainer.append(btn);
  });
}

function selectArena(index: number): void {
  const all = getAllArenas();
  currentArenaIdx = ((index % all.length) + all.length) % all.length;
  sim.loadArena(all[currentArenaIdx]);
  stageBanner.classList.add('hidden');
  renderArenaTabs();
  updateReadyCardCopy();
  syncThemeUI();
}

function clearHeldInputs(): void {
  primaryPointerId = null;
  secondaryTouchPointerId = null;
  input.primaryHeld = false;
  input.secondaryHeld = false;
  input.secondaryJustPressed = false;
  btnTouchSecondary.classList.remove('pressed');
}

const editor = new LevelEditor({
  onPlaytest: (arena) => {
    clearHeldInputs();
    const all = getAllArenas();
    const matchIdx = all.findIndex((a) => a.id === arena.id);
    if (matchIdx >= 0) {
      currentArenaIdx = matchIdx;
    }
    sim.loadArena(arena);
    stageBanner.classList.add('hidden');
    tuningPanel.classList.add('hidden');
    renderArenaTabs();
    updateReadyCardCopy();
    syncThemeUI();
    lastTime = performance.now();
    accumulator = 0;
    getActiveRenderer().resize();
    audio.playUiClick();
  },
  onSaveLibraryChange: (updatedCustomArenas) => {
    customArenas = updatedCustomArenas;
    const savedId = editor.getCurrentArena().id;
    const all = getAllArenas();
    const savedIdx = all.findIndex((a) => a.id === savedId);
    if (savedIdx >= 0) {
      currentArenaIdx = savedIdx;
      sim.loadArena(all[savedIdx]);
      updateReadyCardCopy();
      syncThemeUI();
    }
    renderArenaTabs();
  },
  onClose: () => {
    clearHeldInputs();
    lastTime = performance.now();
    accumulator = 0;
    getActiveRenderer().resize();
    audio.playUiClick();
  },
});

function openEditor(): void {
  ensureAudioStarted();
  clearHeldInputs();
  stageBanner.classList.add('hidden');
  tuningPanel.classList.add('hidden');
  audio.updateTetherHum(false, 0, false);
  audio.updateRailGrind(false, 0, false);
  music.setIntensity(0, 0, false);
  editor.open(sim.arena);
  audio.playUiClick();
}

function showClearBanner(): void {
  const parBeat = sim.elapsedSec <= sim.arena.parTimeSec;
  bannerTitle.textContent = `${sim.arena.name.toUpperCase()} — CLEARED`;
  bannerStats.innerHTML = [
    `SCORE: <strong>${sim.score.toLocaleString()}</strong>`,
    `TIME: <strong>${formatTime(sim.elapsedSec)}</strong> (Par ${sim.arena.parTimeSec}s ${parBeat ? '★' : ''})`,
    `MAX COMBO: <strong>${sim.maxCombo}x</strong> · DAMAGE: <strong>${sim.damageTaken}</strong>`,
  ].join('<br/>');
  stageBanner.classList.remove('hidden');
}

function formatTime(sec: number): string {
  const mins = Math.floor(sec / 60);
  const rem = sec % 60;
  return `${String(mins).padStart(2, '0')}:${rem.toFixed(2).padStart(5, '0')}`;
}

// Mouse & Touch Input on Canvas
canvas.addEventListener('contextmenu', (e) => e.preventDefault());

canvas.addEventListener('pointerdown', (e) => {
  if (editor.isOpen()) return;
  e.preventDefault();
  ensureAudioStarted();
  if (e.button === 0) {
    primaryPointerId = e.pointerId;
    mouseScreen = { x: e.clientX, y: e.clientY };
    input.hasMouseMoved = true;
    input.primaryHeld = true;
  } else if (e.button === 2) {
    mouseScreen = { x: e.clientX, y: e.clientY };
    input.hasMouseMoved = true;
    input.secondaryHeld = true;
    input.secondaryJustPressed = true;
  }
});

window.addEventListener('pointerup', (e) => {
  if (e.pointerId === primaryPointerId || (e.pointerType === 'mouse' && e.button === 0)) {
    primaryPointerId = null;
    input.primaryHeld = false;
  }
  if (e.pointerType === 'mouse' && e.button === 2) {
    input.secondaryHeld = false;
  }
  if (e.pointerId === secondaryTouchPointerId) {
    secondaryTouchPointerId = null;
    input.secondaryHeld = false;
    btnTouchSecondary.classList.remove('pressed');
  }
});

window.addEventListener('pointercancel', (e) => {
  if (e.pointerId === primaryPointerId) {
    primaryPointerId = null;
    input.primaryHeld = false;
  }
  if (e.pointerId === secondaryTouchPointerId) {
    secondaryTouchPointerId = null;
    input.secondaryHeld = false;
    btnTouchSecondary.classList.remove('pressed');
  }
});

window.addEventListener('pointermove', (e) => {
  if (e.pointerId === secondaryTouchPointerId) return;
  if (e.pointerType === 'mouse' || e.pointerId === primaryPointerId) {
    mouseScreen = { x: e.clientX, y: e.clientY };
    input.hasMouseMoved = true;
  }
});

// Touch-Only Secondary Action Button (supports multi-touch alongside canvas tether)
btnTouchSecondary.addEventListener('contextmenu', (e) => e.preventDefault());
btnTouchSecondary.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  e.stopPropagation();
  if (editor.isOpen()) return;
  ensureAudioStarted();
  secondaryTouchPointerId = e.pointerId;
  if (typeof btnTouchSecondary.setPointerCapture === 'function') {
    try {
      btnTouchSecondary.setPointerCapture(e.pointerId);
    } catch {
      // Ignore synthetic events without active pointer capture
    }
  }
  if (!input.secondaryHeld) {
    input.secondaryJustPressed = true;
  }
  input.secondaryHeld = true;
  btnTouchSecondary.classList.add('pressed');
});

const releaseTouchSecondary = (e: PointerEvent) => {
  e.stopPropagation();
  if (secondaryTouchPointerId === null || e.pointerId === secondaryTouchPointerId) {
    secondaryTouchPointerId = null;
    input.secondaryHeld = false;
    btnTouchSecondary.classList.remove('pressed');
  }
};
btnTouchSecondary.addEventListener('pointerup', releaseTouchSecondary);
btnTouchSecondary.addEventListener('pointercancel', releaseTouchSecondary);
btnTouchSecondary.addEventListener('lostpointercapture', releaseTouchSecondary);

// Keyboard Controls
window.addEventListener('keydown', (e) => {
  if (editor.isOpen()) return;
  if (
    e.target instanceof HTMLInputElement ||
    e.target instanceof HTMLTextAreaElement ||
    e.target instanceof HTMLSelectElement
  ) {
    return;
  }
  ensureAudioStarted();

  if (e.code === 'Space') {
    e.preventDefault();
    input.primaryHeld = true;
  } else if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') {
    if (!input.secondaryHeld) input.secondaryJustPressed = true;
    input.secondaryHeld = true;
  } else if (e.code === 'KeyE' && !e.ctrlKey && !e.metaKey && !e.altKey) {
    e.preventDefault();
    openEditor();
  } else if (e.code === 'KeyC' && !e.ctrlKey && !e.metaKey && !e.altKey) {
    toggleTheme();
  } else if (e.code === 'KeyR') {
    stageBanner.classList.add('hidden');
    sim.reset();
    audio.playUiClick();
  } else if (e.code === 'KeyT') {
    tuningPanel.classList.toggle('hidden');
    audio.playUiClick();
  } else if (e.code === 'KeyV') {
    toggleViewMode();
  } else if (e.code === 'KeyB') {
    toggleBgm();
  } else if (e.code === 'KeyM') {
    toggleMasterMute();
  } else if (/^[1-9]$/.test(e.key)) {
    const targetIdx = Number(e.key) - 1;
    if (targetIdx < getAllArenas().length) {
      selectArena(targetIdx);
      audio.playUiClick();
    }
  }
});

window.addEventListener('keyup', (e) => {
  if (e.code === 'Space') input.primaryHeld = false;
  if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') {
    input.secondaryHeld = false;
  }
});

window.addEventListener('blur', () => clearHeldInputs());

window.addEventListener('resize', () => getActiveRenderer().resize());
window.addEventListener('beforeunload', () => {
  editor.destroy();
  renderer3d?.dispose();
});

// Toolbar buttons
btnTheme.addEventListener('click', () => toggleTheme());
btnEditor.addEventListener('click', () => openEditor());

btnView.addEventListener('click', () => {
  ensureAudioStarted();
  toggleViewMode();
});

btnReset.addEventListener('click', () => {
  ensureAudioStarted();
  stageBanner.classList.add('hidden');
  sim.reset();
  audio.playUiClick();
});

btnTuning.addEventListener('click', () => {
  ensureAudioStarted();
  tuningPanel.classList.toggle('hidden');
  audio.playUiClick();
});

btnTuningClose.addEventListener('click', () => {
  ensureAudioStarted();
  tuningPanel.classList.add('hidden');
  audio.playUiClick();
});

btnBgm.addEventListener('click', () => toggleBgm());
btnMute.addEventListener('click', () => toggleMasterMute());

btnBannerRetry.addEventListener('click', () => {
  ensureAudioStarted();
  stageBanner.classList.add('hidden');
  sim.reset();
  audio.playUiClick();
});

btnBannerNext.addEventListener('click', () => {
  ensureAudioStarted();
  selectArena(currentArenaIdx + 1);
  audio.playUiClick();
});

// Phase 1 Live Physics Tuning Panel
interface TuneSliderSpec {
  key: keyof TuningConfig;
  label: string;
  min: number;
  max: number;
  step: number;
  unit: string;
}

const SLIDERS: TuneSliderSpec[] = [
  { key: 'minSpeed', label: 'Min Drift Speed', min: 200, max: 600, step: 10, unit: 'u/s' },
  { key: 'maxSpeed', label: 'Max Cruise Speed', min: 700, max: 1500, step: 20, unit: 'u/s' },
  { key: 'surgeSpeed', label: 'Apex Surge Cap', min: 1000, max: 2000, step: 20, unit: 'u/s' },
  { key: 'maxAngularSpeed', label: 'Max Orbit Spin', min: 2.5, max: 9.0, step: 0.2, unit: 'rad/s' },
  { key: 'latchRange', label: 'Hub Latch Range', min: 200, max: 480, step: 10, unit: 'px' },
  { key: 'reelRate', label: 'Reel-In Pull Speed', min: 80, max: 380, step: 10, unit: 'px/s' },
  { key: 'reelAccel', label: 'Reel-In Acceleration', min: 160, max: 800, step: 20, unit: 'u/s²' },
  { key: 'apexBoostMult', label: 'Apex Boost Mult', min: 1.05, max: 1.7, step: 0.02, unit: 'x' },
  { key: 'bumperKick', label: 'Bumper Speed Kick', min: 80, max: 380, step: 10, unit: 'u/s' },
  { key: 'cameraLookAhead', label: 'Camera Look-Ahead', min: 0, max: 0.6, step: 0.02, unit: 's' },
];

function buildTuningUI(): void {
  tuningControls.innerHTML = '';
  for (const spec of SLIDERS) {
    const row = document.createElement('div');
    row.className = 'tune-row';

    const meta = document.createElement('div');
    meta.className = 'tune-meta';
    const label = document.createElement('span');
    label.textContent = spec.label;
    const val = document.createElement('span');
    val.textContent = `${sim.tuning[spec.key]}${spec.unit}`;
    meta.append(label, val);

    const slider = document.createElement('input');
    slider.type = 'range';
    slider.min = String(spec.min);
    slider.max = String(spec.max);
    slider.step = String(spec.step);
    slider.value = String(sim.tuning[spec.key]);

    slider.addEventListener('input', () => {
      const num = Number(slider.value);
      sim.tuning[spec.key] = num;
      val.textContent = `${num}${spec.unit}`;
    });

    row.append(meta, slider);
    tuningControls.append(row);
  }
}

btnTuningReset.addEventListener('click', () => {
  ensureAudioStarted();
  sim.tuning = { ...DEFAULT_TUNING };
  buildTuningUI();
  audio.playUiClick();
});

buildTuningUI();
renderArenaTabs();
updateReadyCardCopy();
syncThemeUI();
syncAudioButtons();

function updateHUD(): void {
  scoreEl.textContent = sim.score.toLocaleString();
  shieldEl.textContent = String(Math.round(sim.drone.shield));
  speedEl.textContent = `${Math.round(len(sim.drone.vel))} u/s`;
  shieldBar.style.width = `${(sim.drone.shield / sim.drone.maxShield) * 100}%`;

  const pulseReadyRatio = 1 - sim.drone.pulseCooldown / sim.drone.pulseMaxCooldown;
  pulseBar.style.width = `${Math.max(0, Math.min(100, pulseReadyRatio * 100))}%`;
  timerEl.textContent = formatTime(sim.elapsedSec);

  if (sim.combo >= 2) {
    comboEl.textContent = `LINE COMBO ${sim.combo}`;
    comboEl.classList.remove('hidden');
  } else {
    comboEl.classList.add('hidden');
  }

  const left = sim.remainingShards();
  const prismsLeft = sim.remainingPrisms();
  objectiveEl.textContent =
    left === 0
      ? 'ALL SHARDS CLEARED!'
      : prismsLeft > 0
      ? `${left} shards · ${prismsLeft} prisms`
      : `${left} shards to go`;

  readyCard.classList.toggle('hidden', sim.status !== 'ready');
}

function frame(now: number): void {
  if (editor.isOpen()) {
    lastTime = now;
    accumulator = 0;
    audio.updateTetherHum(false, 0, false);
    audio.updateRailGrind(false, 0, false);
    music.setIntensity(0, 0, false);
    requestAnimationFrame(frame);
    return;
  }

  const frameDt = Math.min(0.05, (now - lastTime) / 1000);
  lastTime = now;
  accumulator += frameDt;

  input.mouseWorld = getActiveRenderer().screenToWorld(sim, mouseScreen.x, mouseScreen.y);

  while (accumulator >= FIXED_DT) {
    sim.step(FIXED_DT, input);
    input.secondaryJustPressed = false;
    accumulator -= FIXED_DT;
  }

  const isPlaying = sim.status === 'playing';
  const droneSpeed = len(sim.drone.vel);
  const speedSpan = Math.max(1, sim.tuning.surgeSpeed - sim.tuning.minSpeed);
  const speedNorm = Math.max(0, Math.min(1, (droneSpeed - sim.tuning.minSpeed) / speedSpan));

  audio.updateTetherHum(
    Boolean(sim.drone.tether) && isPlaying,
    sim.getTetherAngularSpeedNormalized(),
    Boolean(sim.drone.tether?.reeling)
  );
  audio.updateRailGrind(
    Boolean(sim.drone.railRide) && isPlaying,
    sim.getRailGrindNormalized(),
    Boolean(sim.drone.railRide?.overclocked)
  );
  music.setIntensity(speedNorm, sim.combo, isPlaying);

  getActiveRenderer().render(sim);
  updateHUD();
  requestAnimationFrame(frame);
}

requestAnimationFrame(frame);
