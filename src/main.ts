import './styles.css';
import { ReactiveMusicEngine } from './audio/music';
import { SynthAudio } from './audio/synth';
import { len } from './core/math';
import {
  getArenaProgress,
  getCampaignSummary,
  recordArenaClear,
  type ArenaProgress,
} from './core/progression';
import { FIXED_DT, GameSimulation } from './core/simulation';
import { DEFAULT_TUNING, type ArenaDefinition, type InputState, type ThemeId, type TuningConfig } from './core/types';
import { LevelEditor } from './editor/editor';
import { deleteCustomArena, isBuiltInArenaId, loadCustomArenas } from './editor/storage';
import { TOY_ARENAS } from './levels/arenas';
import { AssetLoader } from './render/assetLoader';
import { GameRenderer } from './render/renderer';
import { GameRenderer3D } from './render/renderer3d';
import { DEFAULT_THEME_ID, getTheme, THEME_LIST } from './themes/themes';

const HINTS_STORAGE_KEY = 'orbital-sling-hints-v1';
const PATH_STORAGE_KEY = 'orbital-sling-path-v1';
const DEV_MODE_STORAGE_KEY = 'orbital-sling-dev-v1';

type ModalKind = 'levels' | 'guide' | 'settings' | null;

// Core canvases & HUD
const canvas3d = document.getElementById('game-canvas-3d') as HTMLCanvasElement;
const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
const scoreEl = document.getElementById('hud-score-val')!;
const shieldEl = document.getElementById('hud-shield-val')!;
const speedEl = document.getElementById('hud-speed-val')!;
const shieldBar = document.getElementById('hud-shield-bar') as HTMLElement;
const pulseBar = document.getElementById('hud-pulse-bar') as HTMLElement;
const timerEl = document.getElementById('hud-timer-val')!;
const comboEl = document.getElementById('hud-combo')!;
const hintEl = document.getElementById('hud-hint')!;
const objectiveEl = document.getElementById('hud-objective')!;
const arenaNamePill = document.getElementById('hud-arena-name')!;

// Top toolbar
const btnMenu = document.getElementById('btn-menu') as HTMLButtonElement;
const btnLevels = document.getElementById('btn-levels') as HTMLButtonElement;
const btnGuide = document.getElementById('btn-guide') as HTMLButtonElement;
const btnSettings = document.getElementById('btn-settings') as HTMLButtonElement;
const btnReset = document.getElementById('btn-reset') as HTMLButtonElement;
const btnTouchSecondary = document.getElementById('btn-touch-secondary') as HTMLButtonElement;

// Title Screen
const titleScreen = document.getElementById('title-screen')!;
const titleArt = document.getElementById('title-art') as HTMLImageElement;
const titleCampaignStars = document.getElementById('title-campaign-stars')!;
const btnStartGame = document.getElementById('btn-start-game') as HTMLButtonElement;
const btnOpenLevels = document.getElementById('btn-open-levels') as HTMLButtonElement;
const btnOpenGuide = document.getElementById('btn-open-guide') as HTMLButtonElement;
const btnOpenSettings = document.getElementById('btn-open-settings') as HTMLButtonElement;

// Ready card
const readyCard = document.getElementById('ready-card')!;
const readyCardArt = document.getElementById('ready-card-art') as HTMLImageElement;
const readyArenaTitle = document.getElementById('ready-arena-title')!;
const readyArenaSubtitle = document.getElementById('ready-arena-subtitle')!;
const readyBestEl = document.getElementById('ready-best')!;

// Level Select Modal
const levelSelectModal = document.getElementById('level-select-modal')!;
const levelSelectSummary = document.getElementById('level-select-summary')!;
const levelGrid = document.getElementById('level-grid')!;
const btnCloseLevels = document.getElementById('btn-close-levels') as HTMLButtonElement;

// Field Guide Modal
const guideModal = document.getElementById('guide-modal')!;
const btnCloseGuide = document.getElementById('btn-close-guide') as HTMLButtonElement;
const btnGuideDone = document.getElementById('btn-guide-done') as HTMLButtonElement;

// Settings Modal & Hidden Dev Section
const settingsModal = document.getElementById('settings-modal')!;
const btnCloseSettings = document.getElementById('btn-close-settings') as HTMLButtonElement;
const btnSettingsDone = document.getElementById('btn-settings-done') as HTMLButtonElement;
const btnSettingGhost = document.getElementById('btn-setting-ghost') as HTMLButtonElement;
const btnSettingPath = document.getElementById('btn-setting-path') as HTMLButtonElement;
const btnSettingHints = document.getElementById('btn-setting-hints') as HTMLButtonElement;
const btnSettingBgm = document.getElementById('btn-setting-bgm') as HTMLButtonElement;
const btnSettingMute = document.getElementById('btn-setting-mute') as HTMLButtonElement;
const devToolsSection = document.getElementById('dev-tools-section')!;
const btnDevEditor = document.getElementById('btn-dev-editor') as HTMLButtonElement;
const btnDevTuning = document.getElementById('btn-dev-tuning') as HTMLButtonElement;
const settingsVersionBtn = document.getElementById('settings-version') as HTMLButtonElement;

// Tuning Panel (Developer only)
const tuningPanel = document.getElementById('tuning-panel')!;
const tuningControls = document.getElementById('tuning-controls')!;
const btnTuningClose = document.getElementById('btn-tuning-close')!;
const btnTuningReset = document.getElementById('btn-tuning-reset')!;

// Stage Clear Banner
const stageBanner = document.getElementById('stage-banner')!;
const bannerTitle = document.getElementById('banner-title')!;
const bannerStars = document.getElementById('banner-stars')!;
const bannerStats = document.getElementById('banner-stats')!;
const btnBannerRetry = document.getElementById('btn-banner-retry')!;
const btnBannerLevels = document.getElementById('btn-banner-levels')!;
const btnBannerNext = document.getElementById('btn-banner-next')!;

const assets = new AssetLoader();
void assets.preloadAll();

const audio = new SynthAudio();
const music = new ReactiveMusicEngine();
let bgmMuted = false;

function loadHintsPref(): boolean {
  try {
    const saved = window.localStorage.getItem(HINTS_STORAGE_KEY);
    return saved === null ? true : saved === '1';
  } catch {
    return true;
  }
}

function loadPathPref(): boolean {
  try {
    const saved = window.localStorage.getItem(PATH_STORAGE_KEY);
    return saved === null ? true : saved === '1';
  } catch {
    return true;
  }
}

function loadDevModePref(): boolean {
  try {
    const params = new URLSearchParams(window.location.search);
    if (params.get('dev') === '1') {
      window.localStorage.setItem(DEV_MODE_STORAGE_KEY, '1');
      return true;
    }
    return window.localStorage.getItem(DEV_MODE_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

let hintsEnabled = loadHintsPref();
let desiredPathEnabled = loadPathPref();
let devMode = loadDevModePref();
let versionTapCount = 0;
let versionTapTimer: number | null = null;

// App Screen / Modal State
let inTitleScreen = true;
let activeModal: ModalKind = null;

interface ActiveRenderer {
  resize(): void;
  screenToWorld(sim: GameSimulation, sx: number, sy: number): { x: number; y: number };
  render(sim: GameSimulation): void;
}

// Strict 2.5D presentation: always prefer Three.js WebGL; keep 2D solely as a silent fallback if WebGL is unavailable.
const renderer2d = new GameRenderer(canvas, assets);
let renderer3d: GameRenderer3D | null = null;
try {
  renderer3d = new GameRenderer3D(canvas3d, canvas, assets);
} catch (err) {
  console.warn('WebGL 2.5D renderer unavailable; falling back to 2D canvas renderer.', err);
}

canvas3d.style.display = renderer3d ? 'block' : 'none';

function getActiveRenderer(): ActiveRenderer {
  return renderer3d ?? renderer2d;
}

getActiveRenderer().resize();

let customArenas: ArenaDefinition[] = loadCustomArenas();
let currentArenaIdx = 0;

function getAllArenas(): ArenaDefinition[] {
  return devMode ? [...TOY_ARENAS, ...customArenas] : [...TOY_ARENAS];
}

function isGameplayPaused(): boolean {
  return inTitleScreen || activeModal !== null || editor.isOpen();
}

function syncAudioUI(): void {
  const masterMuted = audio.isMuted();
  const effectiveBgmMuted = masterMuted || bgmMuted;
  music.setMuted(effectiveBgmMuted);

  btnSettingBgm.textContent = bgmMuted ? 'Off' : 'On';
  btnSettingBgm.classList.toggle('active', !bgmMuted);
  btnSettingMute.textContent = masterMuted ? 'Muted' : 'On';
  btnSettingMute.classList.toggle('active', !masterMuted);
}

function ensureAudioStarted(): void {
  audio.unlock();
  const ctx = audio.getContext();
  if (ctx && !music.isRunning()) {
    music.start(ctx);
    syncAudioUI();
  }
}

function toggleMasterMute(): void {
  ensureAudioStarted();
  audio.toggleMute();
  syncAudioUI();
  if (!audio.isMuted()) {
    audio.playUiClick();
  }
}

function toggleBgm(): void {
  ensureAudioStarted();
  bgmMuted = !bgmMuted;
  syncAudioUI();
  audio.playUiClick();
}

const sim = new GameSimulation(TOY_ARENAS[currentArenaIdx], {
  onLatch: (hubType) => audio.playLatch(hubType),
  onRelease: (apex) => audio.playRelease(apex),
  onShard: (combo) => audio.playShard(combo),
  onMagnetPickup: () => audio.playMagnetPickup(),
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

function formatStars(stars: number): string {
  const clamped = Math.max(0, Math.min(3, Math.round(stars)));
  return `${'★'.repeat(clamped)}${'☆'.repeat(3 - clamped)}`;
}

function formatTime(sec: number): string {
  const mins = Math.floor(sec / 60);
  const rem = sec % 60;
  return `${String(mins).padStart(2, '0')}:${rem.toFixed(2).padStart(5, '0')}`;
}

function syncGhostUI(): void {
  btnSettingGhost.textContent = sim.showGhost ? 'On' : 'Off';
  btnSettingGhost.classList.toggle('active', sim.showGhost);
}

function toggleGhost(): void {
  ensureAudioStarted();
  sim.showGhost = !sim.showGhost;
  syncGhostUI();
  audio.playUiClick();
}

function syncPathUI(): void {
  sim.showDesiredPath = desiredPathEnabled;
  btnSettingPath.textContent = desiredPathEnabled ? 'On' : 'Off';
  btnSettingPath.classList.toggle('active', desiredPathEnabled);
}

function toggleDesiredPath(): void {
  ensureAudioStarted();
  desiredPathEnabled = !desiredPathEnabled;
  try {
    window.localStorage.setItem(PATH_STORAGE_KEY, desiredPathEnabled ? '1' : '0');
  } catch {
    // Ignore storage failures
  }
  syncPathUI();
  audio.playUiClick();
}

function syncHintsUI(): void {
  btnSettingHints.textContent = hintsEnabled ? 'On' : 'Off';
  btnSettingHints.classList.toggle('active', hintsEnabled);
}

function toggleHints(): void {
  ensureAudioStarted();
  hintsEnabled = !hintsEnabled;
  try {
    window.localStorage.setItem(HINTS_STORAGE_KEY, hintsEnabled ? '1' : '0');
  } catch {
    // Ignore storage failures
  }
  syncHintsUI();
  audio.playUiClick();
}

function syncDevModeUI(): void {
  devToolsSection.classList.toggle('hidden', !devMode);
  if (!devMode) {
    tuningPanel.classList.add('hidden');
  }
  settingsVersionBtn.textContent = devMode
    ? 'ORBITAL SLING · 2.5D Edition · v0.2.0 [DEV]'
    : 'ORBITAL SLING · 2.5D Edition · v0.2.0';
  if (activeModal === 'levels') {
    renderLevelGrid();
  }
}

function setDevMode(next: boolean): void {
  devMode = next;
  try {
    window.localStorage.setItem(DEV_MODE_STORAGE_KEY, next ? '1' : '0');
  } catch {
    // Ignore storage failures
  }
  syncDevModeUI();
}

function applyArenaGhost(arenaId: string): ArenaProgress | null {
  const prog = getArenaProgress(arenaId);
  sim.setActiveGhost(prog?.bestGhost ?? null);
  syncGhostUI();
  return prog;
}

function updateCampaignBadges(): void {
  const builtInIds = TOY_ARENAS.map((a) => a.id);
  const summary = getCampaignSummary(builtInIds);
  const label = `${summary.earnedStars} / ${summary.maxStars} ★ · ${summary.clearedCount}/${summary.totalCount} Cleared`;
  titleCampaignStars.textContent = label;
  levelSelectSummary.textContent = label;
}

function updateReadyCardCopy(): void {
  arenaNamePill.textContent = sim.arena.name;
  readyArenaTitle.textContent = sim.arena.name.toUpperCase();
  readyArenaSubtitle.textContent = sim.arena.subtitle;
  const prog = getArenaProgress(sim.arena.id);
  const parts: string[] = [];
  if (prog && prog.clears > 0) {
    parts.push(`<span class="ready-stars">${formatStars(prog.bestStars)}</span>`);
    parts.push(`BEST <strong>${formatTime(prog.bestTimeSec)}</strong>`);
    parts.push(`PAR ${sim.arena.parTimeSec}s`);
    parts.push(`SCORE <strong>${prog.bestScore.toLocaleString()}</strong>`);
    if (prog.bestGhost && prog.bestGhost.length > 0) {
      parts.push(`<span class="ready-ghost-tag">👻 Ghost Active</span>`);
    }
  } else {
    parts.push(`PAR <strong>${sim.arena.parTimeSec}s</strong>`);
    parts.push(`NO DAMAGE + PAR = <strong>★★★</strong>`);
  }
  readyBestEl.innerHTML = parts.join(' · ');
  readyBestEl.classList.remove('hidden');
}

function getActiveThemeId(): ThemeId {
  return DEFAULT_THEME_ID;
}

function syncThemeUI(): void {
  const theme = getTheme(getActiveThemeId());
  for (const spec of THEME_LIST) {
    document.body.classList.toggle(spec.hudClass, spec.id === theme.id);
  }
  if (readyCardArt && readyCardArt.getAttribute('src') !== theme.keyArtPath) {
    readyCardArt.src = theme.keyArtPath;
  }
  if (titleArt && titleArt.getAttribute('src') !== theme.keyArtPath) {
    titleArt.src = theme.keyArtPath;
  }
  renderer3d?.setThemeOverride(null);
  renderer2d.setThemeOverride(null);
}

function syncScreenOverlays(): void {
  titleScreen.classList.toggle('hidden', !inTitleScreen);
  levelSelectModal.classList.toggle('hidden', activeModal !== 'levels');
  guideModal.classList.toggle('hidden', activeModal !== 'guide');
  settingsModal.classList.toggle('hidden', activeModal !== 'settings');
  document.body.classList.toggle('in-title', inTitleScreen);
}

function openModal(modal: ModalKind): void {
  clearHeldInputs();
  activeModal = modal;
  if (modal === 'levels') {
    renderLevelGrid();
  }
  syncScreenOverlays();
  if (modal !== null) {
    audio.updateTetherHum(false, 0, false);
    audio.updateRailGrind(false, 0, false);
    music.setIntensity(0, 0, false);
  }
}

function closeModal(): void {
  activeModal = null;
  lastTime = performance.now();
  accumulator = 0;
  syncScreenOverlays();
}

function showTitleScreen(): void {
  clearHeldInputs();
  stageBanner.classList.add('hidden');
  tuningPanel.classList.add('hidden');
  activeModal = null;
  inTitleScreen = true;
  updateCampaignBadges();
  syncScreenOverlays();
  audio.updateTetherHum(false, 0, false);
  audio.updateRailGrind(false, 0, false);
  music.setIntensity(0, 0, false);
}

function startCampaignOrNext(): void {
  ensureAudioStarted();
  const firstUncleared = TOY_ARENAS.findIndex((a) => {
    const p = getArenaProgress(a.id);
    return !p || p.clears === 0;
  });
  const targetIdx = firstUncleared >= 0 ? firstUncleared : 0;
  inTitleScreen = false;
  activeModal = null;
  selectArena(targetIdx);
  syncScreenOverlays();
  audio.playUiClick();
}

function renderLevelGrid(): void {
  updateCampaignBadges();
  const arenas = getAllArenas();
  levelGrid.innerHTML = '';

  arenas.forEach((arena, idx) => {
    const isCustom = !isBuiltInArenaId(arena.id);
    const prog = getArenaProgress(arena.id);
    const themeSpec = getTheme(arena.themeId ?? DEFAULT_THEME_ID);

    const card = document.createElement('div');
    card.className = 'level-card';
    if (arena.id === sim.arena.id && !inTitleScreen) {
      card.classList.add('active');
    }

    const top = document.createElement('div');
    top.className = 'level-card-top';
    const badge = document.createElement('span');
    badge.className = `level-theme-badge ${themeSpec.materialStyle}`;
    badge.textContent = isCustom ? 'CUSTOM' : themeSpec.shortLabel.toUpperCase();
    const stars = document.createElement('span');
    stars.className = 'level-card-stars';
    stars.textContent = prog && prog.clears > 0 ? formatStars(prog.bestStars) : '☆☆☆';
    top.append(badge, stars);

    const title = document.createElement('h3');
    title.className = 'level-card-title';
    title.textContent = arena.name;

    const subtitle = document.createElement('p');
    subtitle.className = 'level-card-subtitle';
    subtitle.textContent = arena.subtitle || 'Custom arena created in Map Editor';

    const meta = document.createElement('div');
    meta.className = 'level-card-meta';
    meta.textContent =
      prog && prog.clears > 0
        ? `BEST ${formatTime(prog.bestTimeSec)} · PAR ${arena.parTimeSec}s · ${prog.bestScore.toLocaleString()} pts`
        : `PAR ${arena.parTimeSec}s · ${arena.shards.length} shards · ${arena.hubs.length} hubs`;

    const actions = document.createElement('div');
    actions.className = 'level-card-actions';
    const playBtn = document.createElement('button');
    playBtn.type = 'button';
    playBtn.className = 'primary-btn level-play-btn';
    playBtn.textContent = '▶ Play';
    playBtn.addEventListener('click', () => {
      ensureAudioStarted();
      inTitleScreen = false;
      activeModal = null;
      selectArena(idx);
      syncScreenOverlays();
      audio.playUiClick();
    });
    actions.append(playBtn);

    if (isCustom && devMode) {
      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'secondary-btn level-del-btn';
      delBtn.title = `Delete "${arena.name}"`;
      delBtn.textContent = 'Delete';
      delBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        ensureAudioStarted();
        const wasActive = sim.arena.id === arena.id;
        customArenas = deleteCustomArena(arena.id);
        if (wasActive) {
          selectArena(0);
        }
        renderLevelGrid();
        audio.playUiClick();
      });
      actions.append(delBtn);
    }

    card.append(top, title, subtitle, meta, actions);
    levelGrid.append(card);
  });
}

function selectArena(index: number): void {
  const all = getAllArenas();
  if (all.length === 0) return;
  currentArenaIdx = ((index % all.length) + all.length) % all.length;
  sim.loadArena(all[currentArenaIdx]);
  sim.arena.themeId = DEFAULT_THEME_ID;
  applyArenaGhost(sim.arena.id);
  stageBanner.classList.add('hidden');
  updateReadyCardCopy();
  updateCampaignBadges();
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
    inTitleScreen = false;
    activeModal = null;
    sim.loadArena(arena);
    applyArenaGhost(arena.id);
    stageBanner.classList.add('hidden');
    tuningPanel.classList.add('hidden');
    updateReadyCardCopy();
    syncThemeUI();
    syncScreenOverlays();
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
      applyArenaGhost(sim.arena.id);
      updateReadyCardCopy();
      syncThemeUI();
    }
    if (activeModal === 'levels') {
      renderLevelGrid();
    }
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
  if (!devMode) return;
  ensureAudioStarted();
  clearHeldInputs();
  activeModal = null;
  inTitleScreen = false;
  stageBanner.classList.add('hidden');
  tuningPanel.classList.add('hidden');
  syncScreenOverlays();
  audio.updateTetherHum(false, 0, false);
  audio.updateRailGrind(false, 0, false);
  music.setIntensity(0, 0, false);
  editor.open(sim.arena);
  audio.playUiClick();
}

function showClearBanner(): void {
  const evalResult = recordArenaClear(sim.arena.id, {
    score: sim.score,
    timeSec: sim.elapsedSec,
    parTimeSec: sim.arena.parTimeSec,
    maxCombo: sim.maxCombo,
    damageTaken: sim.damageTaken,
    ghostSamples: sim.recordedGhost,
  });

  sim.setActiveGhost(evalResult.progress.bestGhost ?? null);
  syncGhostUI();
  updateReadyCardCopy();
  updateCampaignBadges();

  const badges: string[] = [];
  if (evalResult.isNewBestTime) badges.push('<span class="banner-badge best">NEW BEST TIME!</span>');
  if (evalResult.isNewBestScore) badges.push('<span class="banner-badge score">NEW HIGH SCORE!</span>');

  bannerTitle.textContent = `${sim.arena.name.toUpperCase()} — CLEARED`;
  bannerStars.innerHTML = `<span class="banner-star-glyphs">${formatStars(evalResult.stars)}</span> <span class="banner-grade grade-${evalResult.grade.toLowerCase()}">GRADE ${evalResult.grade}</span>${badges.length > 0 ? `<div class="banner-badges">${badges.join(' ')}</div>` : ''}`;

  const builtInIds = TOY_ARENAS.map((a) => a.id);
  const campaign = getCampaignSummary(builtInIds);
  const lines = [
    `SCORE: <strong>${sim.score.toLocaleString()}</strong>`,
    `TIME: <strong>${formatTime(sim.elapsedSec)}</strong> (Par ${sim.arena.parTimeSec}s ${evalResult.parBeat ? '✓' : '—'})`,
    `MAX COMBO: <strong>${sim.maxCombo}x</strong> · DAMAGE: <strong>${sim.damageTaken}</strong> ${evalResult.noDamage ? '✓ FLAWLESS' : ''}`,
  ];
  if (campaign.allCleared) {
    lines.push(`<span class="banner-campaign">CAMPAIGN COMPLETE · ${campaign.earnedStars}/${campaign.maxStars} ★</span>`);
  }
  bannerStats.innerHTML = lines.join('<br/>');
  stageBanner.classList.remove('hidden');
}

// Mouse & Touch Input on Canvas
canvas.addEventListener('contextmenu', (e) => e.preventDefault());

canvas.addEventListener('pointerdown', (e) => {
  if (isGameplayPaused()) return;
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
  if (isGameplayPaused()) return;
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

  // Hidden developer mode shortcut: Ctrl+Shift+D
  if (e.ctrlKey && e.shiftKey && e.code === 'KeyD') {
    e.preventDefault();
    setDevMode(!devMode);
    audio.playUiClick();
    return;
  }

  if (e.code === 'Escape') {
    e.preventDefault();
    ensureAudioStarted();
    if (activeModal !== null) {
      closeModal();
    } else if (!inTitleScreen) {
      openModal('settings');
    }
    audio.playUiClick();
    return;
  }

  if (e.code === 'KeyI' && !e.ctrlKey && !e.metaKey && !e.altKey) {
    ensureAudioStarted();
    if (activeModal === 'guide') closeModal();
    else openModal('guide');
    audio.playUiClick();
    return;
  }

  if (e.code === 'KeyL' && !e.ctrlKey && !e.metaKey && !e.altKey) {
    ensureAudioStarted();
    if (activeModal === 'levels') closeModal();
    else openModal('levels');
    audio.playUiClick();
    return;
  }

  if (isGameplayPaused()) {
    if (inTitleScreen && activeModal === null && (e.code === 'Enter' || e.code === 'Space')) {
      e.preventDefault();
      startCampaignOrNext();
    }
    return;
  }

  ensureAudioStarted();

  if (e.code === 'Space') {
    e.preventDefault();
    input.primaryHeld = true;
  } else if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') {
    if (!input.secondaryHeld) input.secondaryJustPressed = true;
    input.secondaryHeld = true;
  } else if (e.code === 'KeyE' && devMode && !e.ctrlKey && !e.metaKey && !e.altKey) {
    e.preventDefault();
    openEditor();
  } else if (e.code === 'KeyT' && devMode) {
    tuningPanel.classList.toggle('hidden');
    audio.playUiClick();
  } else if (e.code === 'KeyR') {
    stageBanner.classList.add('hidden');
    sim.reset();
    audio.playUiClick();
  } else if (e.code === 'KeyG' && !e.ctrlKey && !e.metaKey && !e.altKey) {
    toggleGhost();
  } else if (e.code === 'KeyP' && !e.ctrlKey && !e.metaKey && !e.altKey) {
    toggleDesiredPath();
  } else if (e.code === 'KeyH' && !e.ctrlKey && !e.metaKey && !e.altKey) {
    toggleHints();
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

// Top toolbar buttons
btnMenu.addEventListener('click', () => {
  ensureAudioStarted();
  showTitleScreen();
  audio.playUiClick();
});
btnLevels.addEventListener('click', () => {
  ensureAudioStarted();
  openModal('levels');
  audio.playUiClick();
});
btnGuide.addEventListener('click', () => {
  ensureAudioStarted();
  openModal('guide');
  audio.playUiClick();
});
btnSettings.addEventListener('click', () => {
  ensureAudioStarted();
  openModal('settings');
  audio.playUiClick();
});
btnReset.addEventListener('click', () => {
  ensureAudioStarted();
  stageBanner.classList.add('hidden');
  sim.reset();
  audio.playUiClick();
});

// Title screen buttons
btnStartGame.addEventListener('click', () => startCampaignOrNext());
btnOpenLevels.addEventListener('click', () => {
  ensureAudioStarted();
  openModal('levels');
  audio.playUiClick();
});
btnOpenGuide.addEventListener('click', () => {
  ensureAudioStarted();
  openModal('guide');
  audio.playUiClick();
});
btnOpenSettings.addEventListener('click', () => {
  ensureAudioStarted();
  openModal('settings');
  audio.playUiClick();
});

// Modal close buttons & backdrop clicks
btnCloseLevels.addEventListener('click', () => {
  ensureAudioStarted();
  closeModal();
  audio.playUiClick();
});
btnCloseGuide.addEventListener('click', () => {
  ensureAudioStarted();
  closeModal();
  audio.playUiClick();
});
btnGuideDone.addEventListener('click', () => {
  ensureAudioStarted();
  closeModal();
  audio.playUiClick();
});
btnCloseSettings.addEventListener('click', () => {
  ensureAudioStarted();
  closeModal();
  audio.playUiClick();
});
btnSettingsDone.addEventListener('click', () => {
  ensureAudioStarted();
  closeModal();
  audio.playUiClick();
});

for (const backdrop of [levelSelectModal, guideModal, settingsModal]) {
  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) {
      closeModal();
      audio.playUiClick();
    }
  });
}

// Settings controls
btnSettingGhost.addEventListener('click', () => toggleGhost());
btnSettingPath.addEventListener('click', () => toggleDesiredPath());
btnSettingHints.addEventListener('click', () => toggleHints());
btnSettingBgm.addEventListener('click', () => toggleBgm());
btnSettingMute.addEventListener('click', () => toggleMasterMute());

// Hidden Developer Mode controls
btnDevEditor.addEventListener('click', () => openEditor());
btnDevTuning.addEventListener('click', () => {
  if (!devMode) return;
  ensureAudioStarted();
  closeModal();
  inTitleScreen = false;
  syncScreenOverlays();
  tuningPanel.classList.remove('hidden');
  audio.playUiClick();
});

settingsVersionBtn.addEventListener('click', () => {
  versionTapCount++;
  if (versionTapTimer !== null) {
    window.clearTimeout(versionTapTimer);
  }
  versionTapTimer = window.setTimeout(() => {
    versionTapCount = 0;
  }, 1600);
  if (versionTapCount >= 5) {
    versionTapCount = 0;
    setDevMode(!devMode);
    audio.playUiClick();
  }
});

// Tuning panel
btnTuningClose.addEventListener('click', () => {
  ensureAudioStarted();
  tuningPanel.classList.add('hidden');
  audio.playUiClick();
});

// Stage clear banner actions
btnBannerRetry.addEventListener('click', () => {
  ensureAudioStarted();
  stageBanner.classList.add('hidden');
  sim.reset();
  audio.playUiClick();
});
btnBannerLevels.addEventListener('click', () => {
  ensureAudioStarted();
  stageBanner.classList.add('hidden');
  openModal('levels');
  audio.playUiClick();
});
btnBannerNext.addEventListener('click', () => {
  ensureAudioStarted();
  selectArena(currentArenaIdx + 1);
  audio.playUiClick();
});

// Live Physics Tuning Panel (Developer Only)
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
sim.arena.themeId = DEFAULT_THEME_ID;
applyArenaGhost(sim.arena.id);
updateCampaignBadges();
updateReadyCardCopy();
syncThemeUI();
syncGhostUI();
syncHintsUI();
syncAudioUI();
syncDevModeUI();
syncScreenOverlays();

function getContextualHint(): string | null {
  if (!hintsEnabled || isGameplayPaused()) return null;
  if (sim.status === 'ready') {
    return 'Aim your sightline and click / press Space to launch into the flow path.';
  }
  if (sim.status !== 'playing') return null;

  if (sim.recoveryTarget && sim.recoveryTarget.urgency > 0.2) {
    return `Off track — follow the beacon back to the ${sim.recoveryTarget.label}!`;
  }
  if (sim.drone.railRide) {
    return sim.nearestHubId
      ? 'Riding rail — hold Shift / RMB to Overclock, or tap LMB / Space to Tether-Snap!'
      : 'Riding rail — hold Shift / RMB to Overclock for extra launch speed.';
  }
  if (sim.drone.tether) {
    return sim.drone.tether.apexReady
      ? 'APEX READY! Release LMB / Space to sling out with a speed surge.'
      : 'Locked onto orbit track — release at the golden exit or hold Shift / RMB to Reel-In.';
  }
  if (sim.nearestHubId) {
    return 'Hold LMB / Space to lock onto the nearby hub and sweep its orbit shards.';
  }
  if (sim.drone.pulseCooldown <= 0) {
    return 'Tap Shift / RMB while free-flying for a Kinetic Pulse to vacuum nearby shards.';
  }
  return null;
}

function updateHUD(): void {
  scoreEl.textContent = sim.score.toLocaleString();
  shieldEl.textContent = String(Math.round(sim.drone.shield));
  speedEl.textContent = `${Math.round(len(sim.drone.vel))} u/s`;
  shieldBar.style.width = `${(sim.drone.shield / sim.drone.maxShield) * 100}%`;

  const pulseReadyRatio = 1 - sim.drone.pulseCooldown / sim.drone.pulseMaxCooldown;
  pulseBar.style.width = `${Math.max(0, Math.min(100, pulseReadyRatio * 100))}%`;
  timerEl.textContent = formatTime(sim.elapsedSec);

  if (sim.combo >= 2 && !isGameplayPaused()) {
    comboEl.textContent = `LINE COMBO ${sim.combo}`;
    comboEl.classList.remove('hidden');
  } else {
    comboEl.classList.add('hidden');
  }

  const hint = getContextualHint();
  if (hint) {
    hintEl.textContent = hint;
    hintEl.classList.remove('hidden');
  } else {
    hintEl.classList.add('hidden');
  }

  const left = sim.remainingShards();
  const prismsLeft = sim.remainingPrisms();
  const baseObjective =
    left === 0
      ? 'ALL SHARDS CLEARED!'
      : prismsLeft > 0
        ? `${left} shards · ${prismsLeft} prisms`
        : `${left} shards to go`;
  objectiveEl.textContent =
    sim.drone.magnetTimer > 0
      ? `${baseObjective} · 🧲 MAGNET ${sim.drone.magnetTimer.toFixed(1)}s`
      : baseObjective;

  readyCard.classList.toggle('hidden', sim.status !== 'ready' || isGameplayPaused());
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

  if (isGameplayPaused()) {
    accumulator = 0;
    audio.updateTetherHum(false, 0, false);
    audio.updateRailGrind(false, 0, false);
    music.setIntensity(0, 0, false);
    getActiveRenderer().render(sim);
    updateHUD();
    requestAnimationFrame(frame);
    return;
  }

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
