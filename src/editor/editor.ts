import './editor.css';
import type {
  ArenaDefinition,
  BoostRing,
  Bumper,
  GuideChevron,
  Hub,
  HubType,
  PrismTarget,
  Shard,
  ThemeId,
  WallSegment,
} from '../core/types';
import { clamp, closestPointOnSegment, dist, type Vec2 } from '../core/math';
import { DEFAULT_THEME_ID, getTheme, isValidThemeId, THEME_LIST } from '../themes/themes';
import {
  computeArenaBounds,
  createBlankArena,
  deepCopyArena,
  exportArenaJson,
  generateCustomArenaId,
  isBuiltInArenaId,
  parseArenaJson,
  saveCustomArena,
} from './storage';

export type EditorTool =
  | 'select'
  | 'flow-path'
  | 'wall-safe'
  | 'wall-hazard'
  | 'mag-rail'
  | 'hub'
  | 'bumper'
  | 'boost-ring'
  | 'prism'
  | 'arc-brush'
  | 'shard'
  | 'spawn'
  | 'eraser';

export interface LevelEditorOptions {
  onPlaytest: (arena: ArenaDefinition) => void;
  onSaveLibraryChange: (customArenas: ArenaDefinition[]) => void;
  onClose: () => void;
}

type SelectionRef =
  | { kind: 'spawn' }
  | { kind: 'hub'; index: number }
  | { kind: 'bumper'; index: number }
  | { kind: 'boostRing'; index: number }
  | { kind: 'prism'; index: number }
  | { kind: 'shard'; index: number }
  | { kind: 'guide'; index: number }
  | { kind: 'wall'; index: number }
  | { kind: 'magRail'; index: number }
  | { kind: 'flowPath' }
  | { kind: 'flowPoint'; index: number };

type DragMode =
  | { kind: 'move-object'; ref: SelectionRef; startWorld: Vec2; baseArena: ArenaDefinition }
  | {
      kind: 'wall-vertex';
      wallIndex: number;
      endpoint: 'a' | 'b';
      linked: { wallIndex: number; endpoint: 'a' | 'b' }[];
      baseArena: ArenaDefinition;
    }
  | { kind: 'rail-vertex'; railIndex: number; pointIndex: number; baseArena: ArenaDefinition }
  | { kind: 'flow-vertex'; pointIndex: number; baseArena: ArenaDefinition }
  | { kind: 'aim-ring'; index: number; baseArena: ArenaDefinition }
  | { kind: 'aim-spawn'; baseArena: ArenaDefinition }
  | { kind: 'place-ring'; origin: Vec2; angle: number; hasDragged: boolean }
  | { kind: 'place-spawn'; origin: Vec2; angle: number; hasDragged: boolean }
  | {
      kind: 'arc-brush';
      center: Vec2;
      snappedHub: boolean;
      radius: number;
      startAngle: number | null;
      lastRawAngle: number | null;
      unwrappedSweep: number;
    }
  | { kind: 'erase-stroke'; baseArena: ArenaDefinition; erasedAny: boolean };

const SHARD_PALETTE = ['#38e8ff', '#7dffb3', '#ffd166', '#ff3cac', '#a78bfa'];
const RAIL_COLORS = ['#38e8ff', '#ff3cac', '#ffd166', '#7dffb3', '#a78bfa'];
const MAX_HISTORY = 40;
const GRID_STEP = 40;

interface ToolMeta {
  id: EditorTool;
  label: string;
  hotkey: string;
  icon: string;
  accent?: 'tool-hazard' | 'tool-gold' | 'tool-magenta';
  hint: string;
}

const TOOLS: ToolMeta[] = [
  {
    id: 'select',
    label: 'Select / Move',
    hotkey: 'V',
    icon: '✥',
    hint: 'Click to select · Drag objects, vertices, flow waypoints, or aim handles · Del removes · F flips spikes',
  },
  {
    id: 'flow-path',
    label: 'Flow Path',
    hotkey: 'P',
    icon: '⤳',
    accent: 'tool-gold',
    hint: 'Click waypoints to sketch the master golden flow trajectory · Double-click / Right-click / Enter finishes',
  },
  {
    id: 'wall-safe',
    label: 'Safe Wall',
    hotkey: '2',
    icon: '╱',
    hint: 'Click points to chain safe neon walls · Double-click / Right-click / Enter to finish',
  },
  {
    id: 'wall-hazard',
    label: 'Spike Wall',
    hotkey: '3',
    icon: '▲',
    accent: 'tool-hazard',
    hint: 'Click points to chain hazard spike walls · Press F to flip spike side · Enter to finish',
  },
  {
    id: 'mag-rail',
    label: 'Mag-Rail Curve',
    hotkey: '4',
    icon: '〰',
    hint: 'Click 2+ control points for a Catmull-Rom rail · Double-click / Right-click / Enter commits',
  },
  {
    id: 'hub',
    label: 'Anchor Hub',
    hotkey: '5',
    icon: '◎',
    hint: 'Click to place Anchor Hub · Dashed circle shows 340px latch radius',
  },
  {
    id: 'bumper',
    label: 'Pinball Bumper',
    hotkey: '6',
    icon: '◉',
    accent: 'tool-magenta',
    hint: 'Click to place high-energy Pinball Bumper',
  },
  {
    id: 'boost-ring',
    label: 'Boost Ring',
    hotkey: '7',
    icon: '⇶',
    accent: 'tool-gold',
    hint: 'Click & drag to place Hyper-Ring and aim launch direction (Shift snaps 15°)',
  },
  {
    id: 'prism',
    label: 'Prism Target',
    hotkey: '8',
    icon: '◆',
    accent: 'tool-magenta',
    hint: 'Click to place destructible Prism Target (great inside a hub latch radius)',
  },
  {
    id: 'arc-brush',
    label: 'Arc Shard Brush',
    hotkey: '9',
    icon: '◠',
    accent: 'tool-gold',
    hint: 'Click a Hub (or space) and drag outward & around to stamp shards + guides · [ / ] count',
  },
  {
    id: 'shard',
    label: 'Single Shard',
    hotkey: '0',
    icon: '✦',
    hint: 'Click to stamp a single multicolored crystal shard',
  },
  {
    id: 'spawn',
    label: 'Spawn & Aim',
    hotkey: 'S',
    icon: '➤',
    hint: 'Click & drag to set Spawn position and launch trajectory',
  },
  {
    id: 'eraser',
    label: 'Eraser',
    hotkey: 'X',
    icon: '⌫',
    accent: 'tool-hazard',
    hint: 'Click or drag across any object, wall, or Mag-Rail to erase it',
  },
];

function uniqueId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

function sampleCatmullRom(controls: Vec2[], stepsPerSpan = 8): Vec2[] {
  if (controls.length < 2) return controls.map((p) => ({ x: p.x, y: p.y }));
  if (controls.length === 2) {
    const out: Vec2[] = [];
    const steps = 8;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      out.push({
        x: Math.round(controls[0].x + (controls[1].x - controls[0].x) * t),
        y: Math.round(controls[0].y + (controls[1].y - controls[0].y) * t),
      });
    }
    return out;
  }

  const pts: Vec2[] = [
    { x: 2 * controls[0].x - controls[1].x, y: 2 * controls[0].y - controls[1].y },
    ...controls,
    {
      x: 2 * controls[controls.length - 1].x - controls[controls.length - 2].x,
      y: 2 * controls[controls.length - 1].y - controls[controls.length - 2].y,
    },
  ];

  const sampled: Vec2[] = [];
  const totalSpans = controls.length - 1;
  const adaptiveSteps = Math.max(4, Math.min(stepsPerSpan, Math.floor(42 / Math.max(1, totalSpans))));

  for (let i = 1; i < pts.length - 2; i++) {
    const p0 = pts[i - 1];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[i + 2];

    const stepCount = adaptiveSteps;
    for (let s = 0; s < stepCount; s++) {
      const t = s / stepCount;
      const t2 = t * t;
      const t3 = t2 * t;
      const x =
        0.5 *
        (2 * p1.x +
          (-p0.x + p2.x) * t +
          (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 +
          (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3);
      const y =
        0.5 *
        (2 * p1.y +
          (-p0.y + p2.y) * t +
          (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 +
          (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3);
      sampled.push({ x: Math.round(x), y: Math.round(y) });
    }
  }
  const last = controls[controls.length - 1];
  sampled.push({ x: Math.round(last.x), y: Math.round(last.y) });
  return sampled;
}

function samplePolylinePoints(points: Vec2[], count: number): Vec2[] {
  if (points.length < 2 || count <= 0) return [];
  const segLens: number[] = [];
  let total = 0;
  for (let i = 0; i < points.length - 1; i++) {
    const d = dist(points[i], points[i + 1]);
    segLens.push(d);
    total += d;
  }
  const out: Vec2[] = [];
  for (let i = 0; i < count; i++) {
    const target = count === 1 ? total * 0.5 : (total * (i + 0.5)) / count;
    let acc = 0;
    let pt = points[0];
    for (let s = 0; s < segLens.length; s++) {
      if (acc + segLens[s] >= target || s === segLens.length - 1) {
        const localT = segLens[s] > 1e-4 ? clamp((target - acc) / segLens[s], 0, 1) : 0;
        pt = {
          x: Math.round(points[s].x + (points[s + 1].x - points[s].x) * localT),
          y: Math.round(points[s].y + (points[s + 1].y - points[s].y) * localT),
        };
        break;
      }
      acc += segLens[s];
    }
    out.push(pt);
  }
  return out;
}

function normalizeDeg(rad: number): number {
  let deg = Math.round((rad * 180) / Math.PI);
  while (deg > 180) deg -= 360;
  while (deg <= -180) deg += 360;
  return deg;
}

export class LevelEditor {
  private options: LevelEditorOptions;
  private openState = false;
  private arena: ArenaDefinition = createBlankArena();
  private undoStack: ArenaDefinition[] = [];
  private redoStack: ArenaDefinition[] = [];

  private tool: EditorTool = 'select';
  private hubPlacementType: HubType = 'standard';
  private wallSpikeSide: 1 | -1 = 1;
  private defaultRailSpeed = 1140;
  private defaultRailColor = '#38e8ff';
  private defaultRingSpeed = 1220;
  private arcShardCount = 6;
  private arcIncludeGuides = true;
  private flowSmoothCurve = true;
  private shardColorCursor = 0;

  private gridSnap = true;
  private selection: SelectionRef | null = null;
  private hoverRef: SelectionRef | null = null;

  // Viewport camera
  private camX = 0;
  private camY = 0;
  private zoom = 0.45;
  private canvasW = 800;
  private canvasH = 600;

  // Pointer & interaction state
  private mouseScreen: Vec2 = { x: 0, y: 0 };
  private mouseWorld: Vec2 = { x: 0, y: 0 };
  private mouseInCanvas = false;
  private isSpaceHeld = false;
  private panKeys = new Set<string>();
  private keyDownTimes = new Map<string, number>();

  private panning = false;
  private panButton: number | null = null;
  private panStartScreen: Vec2 = { x: 0, y: 0 };
  private panStartCam: Vec2 = { x: 0, y: 0 };
  private panMovedDist = 0;

  private drag: DragMode | null = null;
  private dragDirty = false;
  private activeChain: Vec2[] = [];
  private activeRailControls: Vec2[] = [];
  private activeFlowControls: Vec2[] = [];
  private lastClickTime = 0;
  private lastClickPos: Vec2 = { x: 0, y: 0 };

  // Animation loop
  private rafId = 0;
  private animTime = 0;
  private lastFrameMs = 0;
  private toastTimer = 0;

  // DOM references
  private root: HTMLDivElement | null = null;
  private canvas: HTMLCanvasElement | null = null;
  private ctx: CanvasRenderingContext2D | null = null;
  private nameInput: HTMLInputElement | null = null;
  private parInput: HTMLInputElement | null = null;
  private themeSelect: HTMLSelectElement | null = null;
  private badgeEl: HTMLDivElement | null = null;
  private undoBtn: HTMLButtonElement | null = null;
  private redoBtn: HTMLButtonElement | null = null;
  private snapBtn: HTMLButtonElement | null = null;
  private fileInput: HTMLInputElement | null = null;
  private toolButtons = new Map<EditorTool, HTMLButtonElement>();
  private hubSubpickerEl: HTMLDivElement | null = null;
  private inspectorEl: HTMLDivElement | null = null;
  private chainBannerEl: HTMLDivElement | null = null;
  private chainBannerText: HTMLSpanElement | null = null;
  private toastEl: HTMLDivElement | null = null;
  private statusCoordsEl: HTMLSpanElement | null = null;
  private statusZoomEl: HTMLSpanElement | null = null;
  private statusCountsEl: HTMLSpanElement | null = null;
  private statusHintEl: HTMLSpanElement | null = null;
  private zoomLabelEl: HTMLSpanElement | null = null;

  constructor(options: LevelEditorOptions) {
    this.options = options;
  }

  public open(arenaToEdit: ArenaDefinition): void {
    this.ensureMounted();
    this.arena = deepCopyArena(arenaToEdit);
    this.arena.bounds = computeArenaBounds(this.arena);
    this.undoStack = [];
    this.redoStack = [];
    this.selection = null;
    this.hoverRef = null;
    this.drag = null;
    this.activeChain = [];
    this.activeRailControls = [];
    this.activeFlowControls = [];
    this.panning = false;
    this.panKeys.clear();
    this.isSpaceHeld = false;

    this.openState = true;
    this.root?.classList.remove('hidden');

    this.syncHeaderInputs();
    this.syncUndoButtons();
    this.syncToolButtons();
    this.syncChainBanner();
    this.renderInspector();
    this.resizeCanvas();
    this.fitArenaToView();
    this.startLoop();
  }

  public close(): void {
    if (!this.openState) return;
    this.openState = false;
    this.drag = null;
    this.activeChain = [];
    this.activeRailControls = [];
    this.activeFlowControls = [];
    this.panning = false;
    this.panKeys.clear();
    this.isSpaceHeld = false;
    this.stopLoop();
    this.root?.classList.add('hidden');
  }

  public isOpen(): boolean {
    return this.openState;
  }

  public getCurrentArena(): ArenaDefinition {
    const copy = deepCopyArena(this.arena);
    copy.bounds = computeArenaBounds(copy);
    return copy;
  }

  public destroy(): void {
    this.close();
    window.removeEventListener('resize', this.handleWindowResize);
    window.removeEventListener('keydown', this.handleKeyDown, true);
    window.removeEventListener('keyup', this.handleKeyUp, true);
    window.removeEventListener('mouseup', this.handleWindowMouseUp);
    this.root?.remove();
    this.root = null;
    this.canvas = null;
    this.ctx = null;
  }

  private ensureMounted(): void {
    if (this.root) return;

    const root = document.createElement('div');
    root.className = 'os-editor-overlay hidden';
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-label', 'Orbital Sling Map Level Designer');

    const themeOptionsHtml = THEME_LIST.map(
      (t) => `<option value="${t.id}">${t.name}</option>`
    ).join('');

    root.innerHTML = `
      <header class="os-editor-topbar">
        <div class="os-editor-brand-group">
          <div class="os-editor-badge" data-el="badge" title="Active arena visual theme">
            <span class="os-editor-badge-dot"></span>
            <span>CAD</span>
          </div>
          <div class="os-editor-field">
            <label for="os-ed-name">Map</label>
            <input id="os-ed-name" class="os-name-input" type="text" maxlength="42" placeholder="Arena Name" />
          </div>
          <div class="os-editor-field">
            <label for="os-ed-par">Par</label>
            <input id="os-ed-par" class="os-par-input" type="number" min="5" max="300" step="1" />
            <label for="os-ed-par">s</label>
          </div>
          <div class="os-editor-field os-theme-field" title="Arena visual world theme">
            <label for="os-ed-theme">🎨</label>
            <select id="os-ed-theme" class="os-theme-select">${themeOptionsHtml}</select>
          </div>
        </div>

        <div class="os-editor-actions-group">
          <button type="button" class="os-ed-btn" data-act="undo" title="Undo (Ctrl+Z)">↶ Undo</button>
          <button type="button" class="os-ed-btn" data-act="redo" title="Redo (Ctrl+Y)">↷ Redo</button>
          <span class="os-ed-sep"></span>
          <button type="button" class="os-ed-btn" data-act="blank" title="Start a spacious 3400x2100 blank blueprint">✦ Blank</button>
          <button type="button" class="os-ed-btn" data-act="clear-shards" title="Remove all shards and guides">⊘ Shards</button>
          <button type="button" class="os-ed-btn active" data-act="snap" title="Toggle 40px Grid Snap (G)">⊞ Snap</button>
          <span class="os-ed-sep"></span>
          <button type="button" class="os-ed-btn save-btn" data-act="save" title="Save to custom map library (Ctrl+S)">💾 Save</button>
          <button type="button" class="os-ed-btn" data-act="export" title="Download arena JSON">⬇ Export</button>
          <button type="button" class="os-ed-btn" data-act="import" title="Load arena JSON">⬆ Import</button>
          <span class="os-ed-sep"></span>
          <button type="button" class="os-ed-btn playtest-btn" data-act="playtest" title="Fly your arena immediately (E)">▶ Playtest (E)</button>
          <button type="button" class="os-ed-btn danger-btn" data-act="close" title="Close Map Editor">✕ Close</button>
          <input type="file" accept=".json,application/json" class="hidden" data-el="file-input" />
        </div>
      </header>

      <aside class="os-editor-palette" data-el="palette">
        <div class="os-palette-section">
          <div class="os-section-title">Tools</div>
          <div class="os-tool-grid" data-el="tool-list"></div>
        </div>
        <div class="os-palette-section hidden" data-el="hub-subpicker-wrap">
          <div class="os-section-title">Hub Type</div>
          <div class="os-hub-subpicker" data-el="hub-subpicker">
            <button type="button" class="os-sub-pill active" data-hub="standard">STD</button>
            <button type="button" class="os-sub-pill" data-hub="capacitor">CAP</button>
            <button type="button" class="os-sub-pill" data-hub="elastic">ELA</button>
          </div>
        </div>
      </aside>

      <main class="os-editor-viewport" data-el="viewport">
        <canvas class="os-editor-canvas" data-el="canvas"></canvas>
        <div class="os-chain-banner hidden" data-el="chain-banner">
          <span data-el="chain-text"></span>
          <button type="button" class="os-vp-btn" data-act="finish-chain">Finish (Enter)</button>
          <button type="button" class="os-vp-btn" data-act="cancel-chain">Cancel (Esc)</button>
        </div>
        <div class="os-toast" data-el="toast"></div>
        <div class="os-viewport-controls">
          <button type="button" class="os-vp-btn" data-act="zoom-out" title="Zoom Out">−</button>
          <span class="os-status-val" style="padding:0 5px;font-size:11px;" data-el="zoom-label">45%</span>
          <button type="button" class="os-vp-btn" data-act="zoom-in" title="Zoom In">+</button>
          <button type="button" class="os-vp-btn" data-act="fit" title="Fit Arena to View (H)">Fit</button>
        </div>
      </main>

      <aside class="os-editor-inspector" data-el="inspector"></aside>

      <footer class="os-editor-statusbar">
        <div class="os-status-group">
          <span>XY <span class="os-status-val" data-el="status-coords">0, 0</span></span>
          <span>ZOOM <span class="os-status-val" data-el="status-zoom">45%</span></span>
          <span data-el="status-counts"></span>
        </div>
        <div class="os-status-hint" data-el="status-hint"></div>
      </footer>
    `;

    document.body.appendChild(root);
    this.root = root;

    this.canvas = root.querySelector('[data-el="canvas"]') as HTMLCanvasElement;
    this.ctx = this.canvas.getContext('2d');
    this.nameInput = root.querySelector('#os-ed-name') as HTMLInputElement;
    this.parInput = root.querySelector('#os-ed-par') as HTMLInputElement;
    this.themeSelect = root.querySelector('#os-ed-theme') as HTMLSelectElement;
    this.badgeEl = root.querySelector('[data-el="badge"]') as HTMLDivElement;
    this.undoBtn = root.querySelector('[data-act="undo"]') as HTMLButtonElement;
    this.redoBtn = root.querySelector('[data-act="redo"]') as HTMLButtonElement;
    this.snapBtn = root.querySelector('[data-act="snap"]') as HTMLButtonElement;
    this.fileInput = root.querySelector('[data-el="file-input"]') as HTMLInputElement;
    this.hubSubpickerEl = root.querySelector('[data-el="hub-subpicker-wrap"]') as HTMLDivElement;
    this.inspectorEl = root.querySelector('[data-el="inspector"]') as HTMLDivElement;
    this.chainBannerEl = root.querySelector('[data-el="chain-banner"]') as HTMLDivElement;
    this.chainBannerText = root.querySelector('[data-el="chain-text"]') as HTMLSpanElement;
    this.toastEl = root.querySelector('[data-el="toast"]') as HTMLDivElement;
    this.statusCoordsEl = root.querySelector('[data-el="status-coords"]') as HTMLSpanElement;
    this.statusZoomEl = root.querySelector('[data-el="status-zoom"]') as HTMLSpanElement;
    this.statusCountsEl = root.querySelector('[data-el="status-counts"]') as HTMLSpanElement;
    this.statusHintEl = root.querySelector('[data-el="status-hint"]') as HTMLSpanElement;
    this.zoomLabelEl = root.querySelector('[data-el="zoom-label"]') as HTMLSpanElement;

    // Populate Left Tool Palette
    const toolList = root.querySelector('[data-el="tool-list"]') as HTMLDivElement;
    for (const meta of TOOLS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `os-tool-btn${meta.accent ? ` ${meta.accent}` : ''}`;
      btn.dataset.tool = meta.id;
      btn.title = `${meta.label} (${meta.hotkey}) — ${meta.hint}`;
      btn.innerHTML = `
        <span class="os-tool-icon">${meta.icon}</span>
        <span class="os-tool-label">${meta.label}</span>
        <span class="os-tool-key">${meta.hotkey}</span>
      `;
      btn.addEventListener('click', () => this.setTool(meta.id));
      toolList.appendChild(btn);
      this.toolButtons.set(meta.id, btn);
    }

    // Hub sub-selector buttons
    const subButtons = root.querySelectorAll<HTMLButtonElement>('[data-el="hub-subpicker"] .os-sub-pill');
    subButtons.forEach((btn) => {
      btn.addEventListener('click', () => {
        const type = btn.dataset.hub as HubType;
        this.hubPlacementType = type;
        subButtons.forEach((b) => b.classList.toggle('active', b === btn));
        this.renderInspector();
      });
    });

    // Top bar & viewport action buttons
    root.querySelectorAll<HTMLButtonElement>('[data-act]').forEach((btn) => {
      btn.addEventListener('click', () => this.handleAction(btn.dataset.act ?? ''));
    });

    // Name, Par & Theme inputs
    this.nameInput.addEventListener('input', () => {
      this.arena.name = this.nameInput?.value ?? '';
    });
    this.parInput.addEventListener('change', () => {
      const val = Number(this.parInput?.value);
      if (Number.isFinite(val)) {
        this.pushHistory();
        this.arena.parTimeSec = clamp(Math.round(val), 5, 300);
        if (this.parInput) this.parInput.value = String(this.arena.parTimeSec);
      }
    });
    this.themeSelect.addEventListener('change', () => {
      const next = this.themeSelect?.value;
      if (isValidThemeId(next) && next !== this.arena.themeId) {
        this.pushHistory();
        this.arena.themeId = next;
        this.syncThemeChrome();
        this.showToast(`Theme: ${getTheme(next).name}`);
      }
    });

    // Import JSON file input
    this.fileInput.addEventListener('change', () => {
      const file = this.fileInput?.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const imported = parseArenaJson(String(reader.result ?? ''));
          this.pushHistory();
          this.arena = imported;
          this.selection = null;
          this.activeChain = [];
          this.activeRailControls = [];
          this.activeFlowControls = [];
          this.syncHeaderInputs();
          this.syncChainBanner();
          this.renderInspector();
          this.fitArenaToView();
          this.showToast(`Imported "${imported.name}"`);
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'Failed to parse JSON.';
          this.showToast(msg, true);
        } finally {
          if (this.fileInput) this.fileInput.value = '';
        }
      };
      reader.readAsText(file);
    });

    // Canvas mouse events
    this.canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    this.canvas.addEventListener('mousedown', this.handleCanvasMouseDown);
    this.canvas.addEventListener('mousemove', this.handleCanvasMouseMove);
    this.canvas.addEventListener('mouseenter', () => {
      this.mouseInCanvas = true;
    });
    this.canvas.addEventListener('mouseleave', () => {
      this.mouseInCanvas = false;
    });
    this.canvas.addEventListener('wheel', this.handleCanvasWheel, { passive: false });

    // Global window listeners
    window.addEventListener('resize', this.handleWindowResize);
    window.addEventListener('keydown', this.handleKeyDown, true);
    window.addEventListener('keyup', this.handleKeyUp, true);
    window.addEventListener('mouseup', this.handleWindowMouseUp);
  }

  private handleAction(action: string): void {
    switch (action) {
      case 'undo':
        this.undo();
        break;
      case 'redo':
        this.redo();
        break;
      case 'blank': {
        const activeTheme: ThemeId = isValidThemeId(this.arena.themeId)
          ? this.arena.themeId
          : DEFAULT_THEME_ID;
        this.pushHistory();
        this.arena = createBlankArena('Custom Blueprint', activeTheme);
        this.selection = null;
        this.activeChain = [];
        this.activeRailControls = [];
        this.activeFlowControls = [];
        this.syncHeaderInputs();
        this.syncChainBanner();
        this.renderInspector();
        this.fitArenaToView();
        this.showToast('Created blank 3400×2100 blueprint');
        break;
      }
      case 'clear-shards':
        if (this.arena.shards.length === 0 && this.arena.guides.length === 0) {
          this.showToast('No shards or guides to clear');
          return;
        }
        this.pushHistory();
        this.arena.shards = [];
        this.arena.guides = [];
        if (this.selection?.kind === 'shard' || this.selection?.kind === 'guide') {
          this.selection = null;
        }
        this.renderInspector();
        this.showToast('Cleared all shards & guide chevrons');
        break;
      case 'snap':
        this.toggleGridSnap();
        break;
      case 'save':
        this.saveCurrentMap();
        break;
      case 'export':
        this.arena.bounds = computeArenaBounds(this.arena);
        exportArenaJson(this.arena);
        this.showToast(`Exported "${this.arena.name || 'arena'}.json"`);
        break;
      case 'import':
        this.fileInput?.click();
        break;
      case 'playtest':
        this.triggerPlaytest();
        break;
      case 'close':
        this.close();
        this.options.onClose();
        break;
      case 'zoom-in':
        this.setZoomAround(this.zoom * 1.25, this.canvasW * 0.5, this.canvasH * 0.5);
        break;
      case 'zoom-out':
        this.setZoomAround(this.zoom / 1.25, this.canvasW * 0.5, this.canvasH * 0.5);
        break;
      case 'fit':
        this.fitArenaToView();
        break;
      case 'finish-chain':
        this.finishActiveDrawing();
        break;
      case 'cancel-chain':
        this.cancelActiveDrawing();
        break;
    }
  }

  private saveCurrentMap(): void {
    this.finishActiveDrawing();
    if (!this.arena.id || isBuiltInArenaId(this.arena.id)) {
      this.arena.id = generateCustomArenaId();
      if (!this.arena.name.toLowerCase().includes('custom') && !this.arena.name.toLowerCase().includes('remix')) {
        this.arena.name = `${this.arena.name.trim() || 'Arena'} Remix`;
      }
    }
    this.arena.name = this.arena.name.trim() || 'Custom Blueprint';
    this.arena.bounds = computeArenaBounds(this.arena);
    const updatedList = saveCustomArena(this.arena);
    this.syncHeaderInputs();
    this.options.onSaveLibraryChange(updatedList);
    this.showToast(`Saved "${this.arena.name}" to library`);
  }

  private triggerPlaytest(): void {
    this.finishActiveDrawing();
    this.arena.name = this.arena.name.trim() || 'Custom Blueprint';
    this.arena.bounds = computeArenaBounds(this.arena);
    const playable = deepCopyArena(this.arena);
    this.close();
    this.options.onPlaytest(playable);
  }

  private setTool(next: EditorTool): void {
    if (this.tool !== next) {
      this.finishActiveDrawing();
      this.tool = next;
      if (next !== 'select') {
        this.selection = null;
      }
      this.syncToolButtons();
      this.syncChainBanner();
      this.renderInspector();
    }
  }

  private toggleGridSnap(): void {
    this.gridSnap = !this.gridSnap;
    if (this.snapBtn) {
      this.snapBtn.classList.toggle('active', this.gridSnap);
      this.snapBtn.textContent = this.gridSnap ? '⊞ Snap' : '⊞ Free';
    }
  }

  private syncHeaderInputs(): void {
    if (this.nameInput) this.nameInput.value = this.arena.name;
    if (this.parInput) this.parInput.value = String(this.arena.parTimeSec);
    this.syncThemeChrome();
  }

  private syncThemeChrome(): void {
    const theme = getTheme(this.arena.themeId);
    this.arena.themeId = theme.id;
    if (this.themeSelect) {
      this.themeSelect.value = theme.id;
    }
    if (this.root) {
      this.root.style.setProperty('--ed-theme-accent', theme.palette.editorAccent);
      this.root.dataset.theme = theme.id;
    }
    if (this.badgeEl) {
      this.badgeEl.title = `Active Theme: ${theme.name}`;
    }
  }

  private syncUndoButtons(): void {
    if (this.undoBtn) this.undoBtn.disabled = this.undoStack.length === 0;
    if (this.redoBtn) this.redoBtn.disabled = this.redoStack.length === 0;
  }

  private syncToolButtons(): void {
    for (const [id, btn] of this.toolButtons) {
      btn.classList.toggle('active', id === this.tool);
    }
    this.hubSubpickerEl?.classList.toggle('hidden', this.tool !== 'hub');
    const meta = TOOLS.find((t) => t.id === this.tool);
    if (this.statusHintEl && meta) {
      this.statusHintEl.textContent = meta.hint;
    }
    this.updateCanvasCursor();
  }

  private syncChainBanner(): void {
    if (!this.chainBannerEl || !this.chainBannerText) return;
    if (this.activeChain.length > 0) {
      this.chainBannerEl.classList.remove('hidden');
      const kindLabel = this.tool === 'wall-hazard' ? 'Spike Wall' : 'Safe Wall';
      this.chainBannerText.textContent = `Chaining ${kindLabel} (${this.activeChain.length} pts) · Click next point`;
    } else if (this.activeRailControls.length > 0) {
      this.chainBannerEl.classList.remove('hidden');
      this.chainBannerText.textContent = `Mag-Rail Spline (${this.activeRailControls.length} control pts) · Need 2+ pts`;
    } else if (this.activeFlowControls.length > 0) {
      this.chainBannerEl.classList.remove('hidden');
      this.chainBannerText.textContent = `Flow Path (${this.activeFlowControls.length} waypoints) · Double-click / Enter finishes`;
    } else {
      this.chainBannerEl.classList.add('hidden');
    }
  }

  private updateCanvasCursor(): void {
    if (!this.canvas) return;
    this.canvas.classList.toggle('mode-panning', this.panning || this.isSpaceHeld);
    this.canvas.classList.toggle('mode-select', this.tool === 'select' && !this.panning && !this.isSpaceHeld);
  }

  private showToast(msg: string, isError = false): void {
    if (!this.toastEl) return;
    this.toastEl.textContent = msg;
    this.toastEl.classList.toggle('error', isError);
    this.toastEl.classList.add('visible');
    window.clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => {
      this.toastEl?.classList.remove('visible');
    }, 2400);
  }

  // History management (40-step undo/redo)
  private pushHistory(snapshot?: ArenaDefinition): void {
    this.undoStack.push(snapshot ? deepCopyArena(snapshot) : deepCopyArena(this.arena));
    if (this.undoStack.length > MAX_HISTORY) {
      this.undoStack.shift();
    }
    this.redoStack = [];
    this.syncUndoButtons();
  }

  private undo(): void {
    const prev = this.undoStack.pop();
    if (!prev) return;
    this.redoStack.push(deepCopyArena(this.arena));
    this.arena = prev;
    this.selection = null;
    this.activeChain = [];
    this.activeRailControls = [];
    this.activeFlowControls = [];
    this.syncHeaderInputs();
    this.syncUndoButtons();
    this.syncChainBanner();
    this.renderInspector();
  }

  private redo(): void {
    const next = this.redoStack.pop();
    if (!next) return;
    this.undoStack.push(deepCopyArena(this.arena));
    this.arena = next;
    this.selection = null;
    this.activeChain = [];
    this.activeRailControls = [];
    this.activeFlowControls = [];
    this.syncHeaderInputs();
    this.syncUndoButtons();
    this.syncChainBanner();
    this.renderInspector();
  }

  // Viewport transforms
  private resizeCanvas = (): void => {
    if (!this.canvas || !this.ctx) return;
    const parent = this.canvas.parentElement;
    if (!parent) return;
    const rect = parent.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvasW = Math.max(100, Math.floor(rect.width));
    this.canvasH = Math.max(100, Math.floor(rect.height));
    this.canvas.width = Math.floor(this.canvasW * dpr);
    this.canvas.height = Math.floor(this.canvasH * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  };

  private handleWindowResize = (): void => {
    if (!this.openState) return;
    this.resizeCanvas();
  };

  private fitArenaToView(): void {
    const b = computeArenaBounds(this.arena);
    this.arena.bounds = b;
    const spanX = Math.max(400, b.maxX - b.minX);
    const spanY = Math.max(400, b.maxY - b.minY);
    this.camX = (b.minX + b.maxX) * 0.5;
    this.camY = (b.minY + b.maxY) * 0.5;
    const margin = 0.86;
    this.zoom = clamp(Math.min((this.canvasW * margin) / spanX, (this.canvasH * margin) / spanY), 0.15, 1.4);
    this.syncZoomLabels();
  }

  private setZoomAround(nextZoom: number, screenX: number, screenY: number): void {
    const before = this.screenToWorld(screenX, screenY);
    this.zoom = clamp(nextZoom, 0.15, 2.0);
    const after = this.screenToWorld(screenX, screenY);
    this.camX += before.x - after.x;
    this.camY += before.y - after.y;
    this.syncZoomLabels();
  }

  private syncZoomLabels(): void {
    const pct = `${Math.round(this.zoom * 100)}%`;
    if (this.statusZoomEl) this.statusZoomEl.textContent = pct;
    if (this.zoomLabelEl) this.zoomLabelEl.textContent = pct;
  }

  private screenToWorld(sx: number, sy: number): Vec2 {
    return {
      x: (sx - this.canvasW * 0.5) / this.zoom + this.camX,
      y: (sy - this.canvasH * 0.5) / this.zoom + this.camY,
    };
  }

  private snapPoint(pt: Vec2, forceOff = false): Vec2 {
    if (!this.gridSnap || forceOff) {
      return { x: Math.round(pt.x), y: Math.round(pt.y) };
    }
    return {
      x: Math.round(pt.x / GRID_STEP) * GRID_STEP,
      y: Math.round(pt.y / GRID_STEP) * GRID_STEP,
    };
  }

  // Hit testing
  private hitTest(worldPos: Vec2): SelectionRef | null {
    const pad = 12 / this.zoom;

    // 1. Spawn
    if (dist(worldPos, this.arena.spawn) <= 26 + pad * 0.5) {
      return { kind: 'spawn' };
    }

    // 2. Hubs (top priority circular objects)
    for (let i = this.arena.hubs.length - 1; i >= 0; i--) {
      const h = this.arena.hubs[i];
      if (dist(worldPos, h.pos) <= h.radius + 10 + pad * 0.4) {
        return { kind: 'hub', index: i };
      }
    }

    // 3. Boost Rings
    for (let i = this.arena.boostRings.length - 1; i >= 0; i--) {
      const r = this.arena.boostRings[i];
      if (dist(worldPos, r.pos) <= r.radius + pad * 0.4) {
        return { kind: 'boostRing', index: i };
      }
    }

    // 4. Bumpers
    for (let i = this.arena.bumpers.length - 1; i >= 0; i--) {
      const b = this.arena.bumpers[i];
      if (dist(worldPos, b.pos) <= b.radius + pad * 0.4) {
        return { kind: 'bumper', index: i };
      }
    }

    // 5. Prisms
    for (let i = this.arena.prisms.length - 1; i >= 0; i--) {
      const p = this.arena.prisms[i];
      if (dist(worldPos, p.pos) <= p.radius + 8 + pad * 0.4) {
        return { kind: 'prism', index: i };
      }
    }

    // 6. Shards
    for (let i = this.arena.shards.length - 1; i >= 0; i--) {
      const s = this.arena.shards[i];
      if (dist(worldPos, s.pos) <= 18 + pad * 0.4) {
        return { kind: 'shard', index: i };
      }
    }

    // 7. Guides
    for (let i = this.arena.guides.length - 1; i >= 0; i--) {
      const g = this.arena.guides[i];
      if (dist(worldPos, g.pos) <= 16 + pad * 0.35) {
        return { kind: 'guide', index: i };
      }
    }

    // 8. Mag-Rails
    const railHitDistSq = Math.pow(22 + pad * 0.5, 2);
    for (let i = this.arena.magRails.length - 1; i >= 0; i--) {
      const rail = this.arena.magRails[i];
      for (let s = 0; s < rail.points.length - 1; s++) {
        const res = closestPointOnSegment(worldPos, rail.points[s], rail.points[s + 1]);
        if (res.distSq <= railHitDistSq) {
          return { kind: 'magRail', index: i };
        }
      }
    }

    // 9. Walls
    const wallHitDistSq = Math.pow(12 + pad * 0.5, 2);
    for (let i = this.arena.walls.length - 1; i >= 0; i--) {
      const w = this.arena.walls[i];
      const res = closestPointOnSegment(worldPos, w.a, w.b);
      if (res.distSq <= wallHitDistSq) {
        return { kind: 'wall', index: i };
      }
    }

    // 10. Master Flow Path (individual waypoint first, then ribbon segment)
    const flow = this.arena.flowPath;
    if (flow && flow.length > 0) {
      const ptRad = Math.max(16, 15 / this.zoom);
      for (let i = flow.length - 1; i >= 0; i--) {
        if (dist(worldPos, flow[i]) <= ptRad) {
          return this.tool === 'eraser' ? { kind: 'flowPoint', index: i } : { kind: 'flowPath' };
        }
      }
      const flowSegHitSq = Math.pow(14 + pad * 0.5, 2);
      for (let i = 0; i < flow.length - 1; i++) {
        const res = closestPointOnSegment(worldPos, flow[i], flow[i + 1]);
        if (res.distSq <= flowSegHitSq) {
          if (this.tool === 'eraser') {
            const nearer = dist(worldPos, flow[i]) <= dist(worldPos, flow[i + 1]) ? i : i + 1;
            return { kind: 'flowPoint', index: nearer };
          }
          return { kind: 'flowPath' };
        }
      }
    }

    return null;
  }

  private hitTestSelectedHandles(worldPos: Vec2, altHeld: boolean): DragMode | null {
    if (!this.selection) return null;
    const handleRad = Math.max(16, 15 / this.zoom);

    if (this.selection.kind === 'wall') {
      const w = this.arena.walls[this.selection.index];
      if (!w) return null;
      for (const endpoint of ['a', 'b'] as const) {
        if (dist(worldPos, w[endpoint]) <= handleRad) {
          const targetPt = w[endpoint];
          const linked: { wallIndex: number; endpoint: 'a' | 'b' }[] = [];
          if (!altHeld) {
            this.arena.walls.forEach((other, idx) => {
              if (dist(other.a, targetPt) <= 2) linked.push({ wallIndex: idx, endpoint: 'a' });
              if (dist(other.b, targetPt) <= 2) linked.push({ wallIndex: idx, endpoint: 'b' });
            });
          } else {
            linked.push({ wallIndex: this.selection.index, endpoint });
          }
          return {
            kind: 'wall-vertex',
            wallIndex: this.selection.index,
            endpoint,
            linked,
            baseArena: deepCopyArena(this.arena),
          };
        }
      }
    }

    if (this.selection.kind === 'magRail') {
      const rail = this.arena.magRails[this.selection.index];
      if (!rail) return null;
      for (let i = 0; i < rail.points.length; i++) {
        if (dist(worldPos, rail.points[i]) <= handleRad) {
          return {
            kind: 'rail-vertex',
            railIndex: this.selection.index,
            pointIndex: i,
            baseArena: deepCopyArena(this.arena),
          };
        }
      }
    }

    if (this.selection.kind === 'flowPath') {
      const flow = this.arena.flowPath;
      if (flow) {
        let bestIdx = -1;
        let bestDist = handleRad;
        for (let i = 0; i < flow.length; i++) {
          const d = dist(worldPos, flow[i]);
          if (d <= bestDist) {
            bestDist = d;
            bestIdx = i;
          }
        }
        if (bestIdx >= 0) {
          return {
            kind: 'flow-vertex',
            pointIndex: bestIdx,
            baseArena: deepCopyArena(this.arena),
          };
        }
      }
    }

    if (this.selection.kind === 'boostRing') {
      const ring = this.arena.boostRings[this.selection.index];
      if (!ring) return null;
      const aimHandle = {
        x: ring.pos.x + Math.cos(ring.angle) * (ring.radius + 44),
        y: ring.pos.y + Math.sin(ring.angle) * (ring.radius + 44),
      };
      if (dist(worldPos, aimHandle) <= handleRad) {
        return {
          kind: 'aim-ring',
          index: this.selection.index,
          baseArena: deepCopyArena(this.arena),
        };
      }
    }

    if (this.selection.kind === 'spawn') {
      const aimHandle = {
        x: this.arena.spawn.x + Math.cos(this.arena.spawnAngle) * 96,
        y: this.arena.spawn.y + Math.sin(this.arena.spawnAngle) * 96,
      };
      if (dist(worldPos, aimHandle) <= handleRad) {
        return {
          kind: 'aim-spawn',
          baseArena: deepCopyArena(this.arena),
        };
      }
    }

    return null;
  }

  private removeObject(ref: SelectionRef, pushUndo = true): boolean {
    if (ref.kind === 'spawn') {
      this.showToast('Spawn point cannot be deleted — move it instead', true);
      return false;
    }
    if (pushUndo) this.pushHistory();

    switch (ref.kind) {
      case 'hub':
        this.arena.hubs.splice(ref.index, 1);
        break;
      case 'bumper':
        this.arena.bumpers.splice(ref.index, 1);
        break;
      case 'boostRing':
        this.arena.boostRings.splice(ref.index, 1);
        break;
      case 'prism':
        this.arena.prisms.splice(ref.index, 1);
        break;
      case 'shard':
        this.arena.shards.splice(ref.index, 1);
        break;
      case 'guide':
        this.arena.guides.splice(ref.index, 1);
        break;
      case 'wall':
        this.arena.walls.splice(ref.index, 1);
        break;
      case 'magRail':
        this.arena.magRails.splice(ref.index, 1);
        break;
      case 'flowPath':
        this.arena.flowPath = undefined;
        break;
      case 'flowPoint':
        if (this.arena.flowPath && ref.index >= 0 && ref.index < this.arena.flowPath.length) {
          this.arena.flowPath.splice(ref.index, 1);
          if (this.arena.flowPath.length < 2) {
            this.arena.flowPath = undefined;
          }
        }
        break;
    }
    this.selection = null;
    this.hoverRef = null;
    this.arena.bounds = computeArenaBounds(this.arena);
    this.renderInspector();
    return true;
  }

  private finishActiveDrawing(): void {
    if (this.activeChain.length > 0) {
      this.activeChain = [];
      this.syncChainBanner();
    }
    if (this.activeRailControls.length >= 2) {
      const sampled = sampleCatmullRom(this.activeRailControls, 8);
      this.pushHistory();
      this.arena.magRails.push({
        id: uniqueId('rail'),
        points: sampled,
        boostSpeed: this.defaultRailSpeed,
        width: 34,
        color: this.defaultRailColor,
      });
      this.arena.bounds = computeArenaBounds(this.arena);
      this.activeRailControls = [];
      this.syncChainBanner();
      this.renderInspector();
      this.showToast(`Created curved Mag-Rail (${sampled.length} pts)`);
    } else if (this.activeRailControls.length > 0) {
      this.activeRailControls = [];
      this.syncChainBanner();
    }

    if (this.activeFlowControls.length >= 2) {
      const finalPts = this.flowSmoothCurve
        ? sampleCatmullRom(this.activeFlowControls, 4)
        : this.activeFlowControls.map((p) => ({ x: Math.round(p.x), y: Math.round(p.y) }));
      this.pushHistory();
      this.arena.flowPath = finalPts;
      this.arena.bounds = computeArenaBounds(this.arena);
      this.activeFlowControls = [];
      this.syncChainBanner();
      this.renderInspector();
      this.showToast(`Updated Flow Path (${finalPts.length} pts)`);
    } else if (this.activeFlowControls.length > 0) {
      this.activeFlowControls = [];
      this.syncChainBanner();
    }
  }

  private cancelActiveDrawing(): void {
    this.activeChain = [];
    this.activeRailControls = [];
    this.activeFlowControls = [];
    this.drag = null;
    this.syncChainBanner();
  }

  private clearFlowPath(): void {
    if (!this.arena.flowPath || this.arena.flowPath.length === 0) {
      this.showToast('No Flow Path to clear');
      return;
    }
    this.pushHistory();
    this.arena.flowPath = undefined;
    if (this.selection?.kind === 'flowPath' || this.selection?.kind === 'flowPoint') {
      this.selection = null;
    }
    this.renderInspector();
    this.showToast('Cleared master Flow Path');
  }

  // Mouse handlers
  private handleCanvasMouseDown = (e: MouseEvent): void => {
    if (!this.openState || !this.canvas) return;
    const rect = this.canvas.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    this.mouseScreen = { x: sx, y: sy };
    this.mouseWorld = this.screenToWorld(sx, sy);

    // Pan with Middle, Right, or Space + Left
    if (e.button === 1 || e.button === 2 || (e.button === 0 && this.isSpaceHeld)) {
      this.panning = true;
      this.panButton = e.button;
      this.panStartScreen = { x: sx, y: sy };
      this.panStartCam = { x: this.camX, y: this.camY };
      this.panMovedDist = 0;
      this.updateCanvasCursor();
      return;
    }

    if (e.button !== 0) return;

    const now = performance.now();
    const isDoubleClick = now - this.lastClickTime < 340 && dist(this.mouseScreen, this.lastClickPos) < 12;
    this.lastClickTime = now;
    this.lastClickPos = { x: sx, y: sy };

    const snapped = this.snapPoint(this.mouseWorld, e.altKey);

    switch (this.tool) {
      case 'select': {
        const handleDrag = this.hitTestSelectedHandles(this.mouseWorld, e.altKey);
        if (handleDrag) {
          this.drag = handleDrag;
          this.dragDirty = false;
          return;
        }
        const hit = this.hitTest(this.mouseWorld);
        this.selection = hit;
        this.renderInspector();
        if (hit) {
          if (hit.kind === 'flowPath' && this.arena.flowPath) {
            const handleRad = Math.max(16, 15 / this.zoom);
            let bestIdx = -1;
            let bestDist = handleRad;
            for (let i = 0; i < this.arena.flowPath.length; i++) {
              const d = dist(this.mouseWorld, this.arena.flowPath[i]);
              if (d <= bestDist) {
                bestDist = d;
                bestIdx = i;
              }
            }
            if (bestIdx >= 0) {
              this.drag = {
                kind: 'flow-vertex',
                pointIndex: bestIdx,
                baseArena: deepCopyArena(this.arena),
              };
              this.dragDirty = false;
              return;
            }
          }
          this.drag = {
            kind: 'move-object',
            ref: hit,
            startWorld: { ...this.mouseWorld },
            baseArena: deepCopyArena(this.arena),
          };
          this.dragDirty = false;
        }
        break;
      }

      case 'flow-path': {
        if (isDoubleClick && this.activeFlowControls.length >= 2) {
          this.finishActiveDrawing();
          return;
        }
        const last = this.activeFlowControls[this.activeFlowControls.length - 1];
        if (!last || dist(last, snapped) >= 18) {
          this.activeFlowControls.push(snapped);
          this.syncChainBanner();
        }
        break;
      }

      case 'wall-safe':
      case 'wall-hazard': {
        if (isDoubleClick && this.activeChain.length > 0) {
          this.finishActiveDrawing();
          return;
        }
        if (this.activeChain.length === 0) {
          this.activeChain = [snapped];
        } else {
          const prev = this.activeChain[this.activeChain.length - 1];
          if (dist(prev, snapped) >= 12) {
            this.pushHistory();
            const seg: WallSegment = {
              a: { ...prev },
              b: { ...snapped },
              kind: this.tool === 'wall-hazard' ? 'hazard' : 'safe',
              ...(this.tool === 'wall-hazard' ? { spikeSide: this.wallSpikeSide } : {}),
            };
            this.arena.walls.push(seg);
            this.arena.bounds = computeArenaBounds(this.arena);
            this.activeChain.push(snapped);
            this.renderInspector();
          }
        }
        this.syncChainBanner();
        break;
      }

      case 'mag-rail': {
        if (isDoubleClick && this.activeRailControls.length >= 2) {
          this.finishActiveDrawing();
          return;
        }
        const last = this.activeRailControls[this.activeRailControls.length - 1];
        if (!last || dist(last, snapped) >= 18) {
          this.activeRailControls.push(snapped);
          this.syncChainBanner();
        }
        break;
      }

      case 'hub': {
        this.pushHistory();
        const radius = this.hubPlacementType === 'capacitor' ? 26 : 24;
        const hub: Omit<Hub, 'charge' | 'pulseAnim'> = {
          id: uniqueId('hub'),
          pos: snapped,
          radius,
          latchRadius: 340,
          type: this.hubPlacementType,
        };
        this.arena.hubs.push(hub);
        this.arena.bounds = computeArenaBounds(this.arena);
        this.renderInspector();
        break;
      }

      case 'bumper': {
        this.pushHistory();
        const bumper: Omit<Bumper, 'hitFlash'> = {
          id: uniqueId('bumper'),
          pos: snapped,
          radius: 34,
        };
        this.arena.bumpers.push(bumper);
        this.arena.bounds = computeArenaBounds(this.arena);
        this.renderInspector();
        break;
      }

      case 'boost-ring': {
        this.drag = {
          kind: 'place-ring',
          origin: snapped,
          angle: 0,
          hasDragged: false,
        };
        break;
      }

      case 'prism': {
        this.pushHistory();
        const prism: Omit<PrismTarget, 'destroyed' | 'hitFlash'> = {
          id: uniqueId('prism'),
          pos: snapped,
          radius: 25,
        };
        this.arena.prisms.push(prism);
        this.arena.bounds = computeArenaBounds(this.arena);
        this.renderInspector();
        break;
      }

      case 'arc-brush': {
        // Snap center to nearby Hub for effortless StarDrone orbital arcs!
        let center = snapped;
        let snappedHub = false;
        let bestDist = Infinity;
        for (const h of this.arena.hubs) {
          const d = dist(this.mouseWorld, h.pos);
          if (d <= h.radius + 54 && d < bestDist) {
            bestDist = d;
            center = { x: h.pos.x, y: h.pos.y };
            snappedHub = true;
          }
        }
        this.drag = {
          kind: 'arc-brush',
          center,
          snappedHub,
          radius: 195,
          startAngle: null,
          lastRawAngle: null,
          unwrappedSweep: 0,
        };
        break;
      }

      case 'shard': {
        this.pushHistory();
        const color = SHARD_PALETTE[this.shardColorCursor % SHARD_PALETTE.length];
        this.shardColorCursor++;
        this.arena.shards.push({
          id: uniqueId('shard'),
          pos: snapped,
          color,
          value: 25,
        });
        this.arena.bounds = computeArenaBounds(this.arena);
        this.renderInspector();
        break;
      }

      case 'spawn': {
        this.drag = {
          kind: 'place-spawn',
          origin: snapped,
          angle: this.arena.spawnAngle,
          hasDragged: false,
        };
        break;
      }

      case 'eraser': {
        const base = deepCopyArena(this.arena);
        const hit = this.hitTest(this.mouseWorld);
        let erasedAny = false;
        if (hit && hit.kind !== 'spawn') {
          erasedAny = this.removeObject(hit, false);
        }
        this.drag = { kind: 'erase-stroke', baseArena: base, erasedAny };
        break;
      }
    }
  };

  private handleCanvasMouseMove = (e: MouseEvent): void => {
    if (!this.openState || !this.canvas) return;
    const rect = this.canvas.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    this.mouseScreen = { x: sx, y: sy };

    if (this.panning) {
      const dx = sx - this.panStartScreen.x;
      const dy = sy - this.panStartScreen.y;
      this.panMovedDist = Math.max(this.panMovedDist, Math.hypot(dx, dy));
      this.camX = this.panStartCam.x - dx / this.zoom;
      this.camY = this.panStartCam.y - dy / this.zoom;
      this.mouseWorld = this.screenToWorld(sx, sy);
      return;
    }

    this.mouseWorld = this.screenToWorld(sx, sy);

    if (this.drag) {
      this.updateActiveDrag(e.shiftKey, e.altKey);
      return;
    }

    if (this.tool === 'select' || this.tool === 'eraser') {
      this.hoverRef = this.hitTest(this.mouseWorld);
    } else {
      this.hoverRef = null;
    }
  };

  private updateActiveDrag(shiftHeld: boolean, altHeld: boolean): void {
    if (!this.drag) return;
    const snapped = this.snapPoint(this.mouseWorld, altHeld);

    switch (this.drag.kind) {
      case 'move-object': {
        const rawDx = this.mouseWorld.x - this.drag.startWorld.x;
        const rawDy = this.mouseWorld.y - this.drag.startWorld.y;
        const dx = this.gridSnap && !altHeld ? Math.round(rawDx / GRID_STEP) * GRID_STEP : Math.round(rawDx);
        const dy = this.gridSnap && !altHeld ? Math.round(rawDy / GRID_STEP) * GRID_STEP : Math.round(rawDy);
        if (dx !== 0 || dy !== 0) this.dragDirty = true;

        const base = this.drag.baseArena;
        const ref = this.drag.ref;
        switch (ref.kind) {
          case 'spawn':
            this.arena.spawn = this.snapPoint({ x: base.spawn.x + rawDx, y: base.spawn.y + rawDy }, altHeld);
            break;
          case 'hub':
            this.arena.hubs[ref.index].pos = this.snapPoint(
              { x: base.hubs[ref.index].pos.x + rawDx, y: base.hubs[ref.index].pos.y + rawDy },
              altHeld
            );
            break;
          case 'bumper':
            this.arena.bumpers[ref.index].pos = this.snapPoint(
              { x: base.bumpers[ref.index].pos.x + rawDx, y: base.bumpers[ref.index].pos.y + rawDy },
              altHeld
            );
            break;
          case 'boostRing':
            this.arena.boostRings[ref.index].pos = this.snapPoint(
              { x: base.boostRings[ref.index].pos.x + rawDx, y: base.boostRings[ref.index].pos.y + rawDy },
              altHeld
            );
            break;
          case 'prism':
            this.arena.prisms[ref.index].pos = this.snapPoint(
              { x: base.prisms[ref.index].pos.x + rawDx, y: base.prisms[ref.index].pos.y + rawDy },
              altHeld
            );
            break;
          case 'shard':
            this.arena.shards[ref.index].pos = this.snapPoint(
              { x: base.shards[ref.index].pos.x + rawDx, y: base.shards[ref.index].pos.y + rawDy },
              altHeld
            );
            break;
          case 'guide':
            this.arena.guides[ref.index].pos = this.snapPoint(
              { x: base.guides[ref.index].pos.x + rawDx, y: base.guides[ref.index].pos.y + rawDy },
              altHeld
            );
            break;
          case 'wall':
            this.arena.walls[ref.index].a = {
              x: base.walls[ref.index].a.x + dx,
              y: base.walls[ref.index].a.y + dy,
            };
            this.arena.walls[ref.index].b = {
              x: base.walls[ref.index].b.x + dx,
              y: base.walls[ref.index].b.y + dy,
            };
            break;
          case 'magRail':
            this.arena.magRails[ref.index].points = base.magRails[ref.index].points.map((pt) => ({
              x: pt.x + dx,
              y: pt.y + dy,
            }));
            break;
          case 'flowPath':
            if (base.flowPath) {
              this.arena.flowPath = base.flowPath.map((pt) => ({
                x: pt.x + dx,
                y: pt.y + dy,
              }));
            }
            break;
        }
        break;
      }

      case 'wall-vertex': {
        this.dragDirty = true;
        for (const item of this.drag.linked) {
          const w = this.arena.walls[item.wallIndex];
          if (w) {
            w[item.endpoint] = { ...snapped };
          }
        }
        break;
      }

      case 'rail-vertex': {
        this.dragDirty = true;
        const rail = this.arena.magRails[this.drag.railIndex];
        if (rail && rail.points[this.drag.pointIndex]) {
          rail.points[this.drag.pointIndex] = { ...snapped };
        }
        break;
      }

      case 'flow-vertex': {
        this.dragDirty = true;
        if (this.arena.flowPath && this.arena.flowPath[this.drag.pointIndex]) {
          this.arena.flowPath[this.drag.pointIndex] = { ...snapped };
        }
        break;
      }

      case 'aim-ring': {
        const ring = this.arena.boostRings[this.drag.index];
        if (ring) {
          let ang = Math.atan2(this.mouseWorld.y - ring.pos.y, this.mouseWorld.x - ring.pos.x);
          if (shiftHeld) ang = Math.round(ang / (Math.PI / 12)) * (Math.PI / 12);
          ring.angle = ang;
          this.dragDirty = true;
        }
        break;
      }

      case 'aim-spawn': {
        let ang = Math.atan2(this.mouseWorld.y - this.arena.spawn.y, this.mouseWorld.x - this.arena.spawn.x);
        if (shiftHeld) ang = Math.round(ang / (Math.PI / 12)) * (Math.PI / 12);
        this.arena.spawnAngle = ang;
        this.dragDirty = true;
        break;
      }

      case 'place-ring': {
        const d = dist(this.drag.origin, this.mouseWorld);
        if (d > 14) {
          let ang = Math.atan2(this.mouseWorld.y - this.drag.origin.y, this.mouseWorld.x - this.drag.origin.x);
          if (shiftHeld) ang = Math.round(ang / (Math.PI / 12)) * (Math.PI / 12);
          this.drag.angle = ang;
          this.drag.hasDragged = true;
        }
        break;
      }

      case 'place-spawn': {
        const d = dist(this.drag.origin, this.mouseWorld);
        if (d > 14) {
          let ang = Math.atan2(this.mouseWorld.y - this.drag.origin.y, this.mouseWorld.x - this.drag.origin.x);
          if (shiftHeld) ang = Math.round(ang / (Math.PI / 12)) * (Math.PI / 12);
          this.drag.angle = ang;
          this.drag.hasDragged = true;
        }
        break;
      }

      case 'arc-brush': {
        const dx = this.mouseWorld.x - this.drag.center.x;
        const dy = this.mouseWorld.y - this.drag.center.y;
        const d = Math.hypot(dx, dy);
        this.drag.radius = clamp(Math.round(d / 10) * 10, 75, 440);
        if (d >= 42) {
          const raw = Math.atan2(dy, dx);
          if (this.drag.startAngle === null || this.drag.lastRawAngle === null) {
            this.drag.startAngle = raw;
            this.drag.lastRawAngle = raw;
            this.drag.unwrappedSweep = 0;
          } else {
            const delta = Math.atan2(
              Math.sin(raw - this.drag.lastRawAngle),
              Math.cos(raw - this.drag.lastRawAngle)
            );
            this.drag.unwrappedSweep = clamp(this.drag.unwrappedSweep + delta, -Math.PI * 1.88, Math.PI * 1.88);
            this.drag.lastRawAngle = raw;
          }
        }
        break;
      }

      case 'erase-stroke': {
        const hit = this.hitTest(this.mouseWorld);
        if (hit && hit.kind !== 'spawn') {
          if (this.removeObject(hit, false)) {
            this.drag.erasedAny = true;
          }
        }
        break;
      }
    }
  }

  private handleWindowMouseUp = (e: MouseEvent): void => {
    if (!this.openState) return;

    if (this.panning && (this.panButton === null || e.button === this.panButton)) {
      const wasQuickRightClick = this.panButton === 2 && this.panMovedDist < 5;
      this.panning = false;
      this.panButton = null;
      this.updateCanvasCursor();
      if (wasQuickRightClick) {
        if (
          this.activeChain.length > 0 ||
          this.activeRailControls.length > 0 ||
          this.activeFlowControls.length > 0
        ) {
          this.finishActiveDrawing();
        } else if (this.tool !== 'select') {
          this.setTool('select');
        }
      }
      return;
    }

    if (!this.drag) return;
    const finished = this.drag;
    this.drag = null;

    switch (finished.kind) {
      case 'move-object':
      case 'wall-vertex':
      case 'rail-vertex':
      case 'flow-vertex':
      case 'aim-ring':
      case 'aim-spawn': {
        if (this.dragDirty) {
          this.pushHistory(finished.baseArena);
          this.arena.bounds = computeArenaBounds(this.arena);
          this.renderInspector();
        }
        this.dragDirty = false;
        break;
      }

      case 'place-ring': {
        this.pushHistory();
        const ring: Omit<BoostRing, 'cooldown'> = {
          id: uniqueId('ring'),
          pos: finished.origin,
          angle: finished.angle,
          radius: 44,
          boostSpeed: this.defaultRingSpeed,
        };
        this.arena.boostRings.push(ring);
        this.arena.bounds = computeArenaBounds(this.arena);
        this.renderInspector();
        break;
      }

      case 'place-spawn': {
        this.pushHistory();
        this.arena.spawn = finished.origin;
        if (finished.hasDragged) {
          this.arena.spawnAngle = finished.angle;
        }
        this.arena.bounds = computeArenaBounds(this.arena);
        this.renderInspector();
        break;
      }

      case 'arc-brush': {
        const preview = this.computeArcBrushPreview(finished);
        if (preview.shards.length > 0) {
          this.pushHistory();
          this.arena.shards.push(...preview.shards);
          if (this.arcIncludeGuides) {
            this.arena.guides.push(...preview.guides);
          }
          this.arena.bounds = computeArenaBounds(this.arena);
          this.renderInspector();
          const guideMsg = this.arcIncludeGuides ? ` + ${preview.guides.length} guides` : '';
          this.showToast(`Stamped ${preview.shards.length} shards${guideMsg}`);
        }
        break;
      }

      case 'erase-stroke': {
        if (finished.erasedAny) {
          this.pushHistory(finished.baseArena);
        }
        break;
      }
    }
  };

  private handleCanvasWheel = (e: WheelEvent): void => {
    if (!this.openState || !this.canvas) return;
    e.preventDefault();
    const rect = this.canvas.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    const factor = e.deltaY < 0 ? 1.14 : 1 / 1.14;
    this.setZoomAround(this.zoom * factor, sx, sy);
  };

  // Keyboard handling
  private isInputFocused(): boolean {
    const active = document.activeElement;
    if (!active) return false;
    const tag = active.tagName;
    return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
  }

  private handleKeyDown = (e: KeyboardEvent): void => {
    if (!this.openState) return;

    if (this.isInputFocused()) {
      if (e.code === 'Escape') {
        (document.activeElement as HTMLElement).blur();
      }
      return;
    }

    // Intercept game-level hotkeys while editor is open
    const mod = e.ctrlKey || e.metaKey;

    if (mod && e.code === 'KeyZ') {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.shiftKey) this.redo();
      else this.undo();
      return;
    }
    if (mod && e.code === 'KeyY') {
      e.preventDefault();
      e.stopImmediatePropagation();
      this.redo();
      return;
    }
    if (mod && e.code === 'KeyS') {
      e.preventDefault();
      e.stopImmediatePropagation();
      this.saveCurrentMap();
      return;
    }

    if (e.code === 'Space') {
      e.preventDefault();
      e.stopImmediatePropagation();
      this.isSpaceHeld = true;
      this.updateCanvasCursor();
      return;
    }

    // Pan keys
    if (
      e.code === 'ArrowUp' ||
      e.code === 'ArrowDown' ||
      e.code === 'ArrowLeft' ||
      e.code === 'ArrowRight' ||
      e.code === 'KeyW' ||
      e.code === 'KeyA' ||
      e.code === 'KeyS' ||
      e.code === 'KeyD'
    ) {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (!this.panKeys.has(e.code)) {
        this.panKeys.add(e.code);
        this.keyDownTimes.set(e.code, performance.now());
      }
      // Pressing S (when not already panning with W/A/D) also selects Spawn tool!
      if (
        e.code === 'KeyS' &&
        !e.repeat &&
        !this.panKeys.has('KeyW') &&
        !this.panKeys.has('KeyA') &&
        !this.panKeys.has('KeyD')
      ) {
        this.setTool('spawn');
      }
      return;
    }

    if (e.repeat) return;

    switch (e.code) {
      case 'KeyE':
        e.preventDefault();
        e.stopImmediatePropagation();
        this.triggerPlaytest();
        break;
      case 'KeyV':
      case 'Digit1':
        e.preventDefault();
        e.stopImmediatePropagation();
        this.setTool('select');
        break;
      case 'KeyP':
        e.preventDefault();
        e.stopImmediatePropagation();
        this.setTool('flow-path');
        break;
      case 'Digit2':
        e.preventDefault();
        e.stopImmediatePropagation();
        this.setTool('wall-safe');
        break;
      case 'Digit3':
        e.preventDefault();
        e.stopImmediatePropagation();
        this.setTool('wall-hazard');
        break;
      case 'Digit4':
        e.preventDefault();
        e.stopImmediatePropagation();
        this.setTool('mag-rail');
        break;
      case 'Digit5':
        e.preventDefault();
        e.stopImmediatePropagation();
        this.setTool('hub');
        break;
      case 'Digit6':
        e.preventDefault();
        e.stopImmediatePropagation();
        this.setTool('bumper');
        break;
      case 'Digit7':
        e.preventDefault();
        e.stopImmediatePropagation();
        this.setTool('boost-ring');
        break;
      case 'Digit8':
        e.preventDefault();
        e.stopImmediatePropagation();
        this.setTool('prism');
        break;
      case 'Digit9':
        e.preventDefault();
        e.stopImmediatePropagation();
        this.setTool('arc-brush');
        break;
      case 'Digit0':
        e.preventDefault();
        e.stopImmediatePropagation();
        this.setTool('shard');
        break;
      case 'KeyX':
        e.preventDefault();
        e.stopImmediatePropagation();
        this.setTool('eraser');
        break;
      case 'KeyG':
        e.preventDefault();
        e.stopImmediatePropagation();
        this.toggleGridSnap();
        break;
      case 'KeyH':
        e.preventDefault();
        e.stopImmediatePropagation();
        this.fitArenaToView();
        break;
      case 'KeyF':
        e.preventDefault();
        e.stopImmediatePropagation();
        this.flipSpikeSide();
        break;
      case 'BracketLeft':
        e.preventDefault();
        this.arcShardCount = clamp(this.arcShardCount - 1, 3, 12);
        this.renderInspector();
        this.showToast(`Arc Brush: ${this.arcShardCount} shards`);
        break;
      case 'BracketRight':
        e.preventDefault();
        this.arcShardCount = clamp(this.arcShardCount + 1, 3, 12);
        this.renderInspector();
        this.showToast(`Arc Brush: ${this.arcShardCount} shards`);
        break;
      case 'Enter':
        if (
          this.activeChain.length > 0 ||
          this.activeRailControls.length > 0 ||
          this.activeFlowControls.length > 0
        ) {
          e.preventDefault();
          e.stopImmediatePropagation();
          this.finishActiveDrawing();
        }
        break;
      case 'Escape':
        e.preventDefault();
        e.stopImmediatePropagation();
        if (
          this.activeChain.length > 0 ||
          this.activeRailControls.length > 0 ||
          this.activeFlowControls.length > 0 ||
          this.drag
        ) {
          this.cancelActiveDrawing();
        } else if (this.selection) {
          this.selection = null;
          this.renderInspector();
        } else if (this.tool !== 'select') {
          this.setTool('select');
        }
        break;
      case 'Delete':
      case 'Backspace':
        if (this.selection) {
          e.preventDefault();
          e.stopImmediatePropagation();
          this.removeObject(this.selection, true);
        }
        break;
    }
  };

  private handleKeyUp = (e: KeyboardEvent): void => {
    if (!this.openState) return;
    if (e.code === 'Space') {
      this.isSpaceHeld = false;
      this.updateCanvasCursor();
    }
    this.panKeys.delete(e.code);
    this.keyDownTimes.delete(e.code);
  };

  private flipSpikeSide(): void {
    if (this.selection?.kind === 'wall') {
      const w = this.arena.walls[this.selection.index];
      if (w && w.kind === 'hazard') {
        this.pushHistory();
        w.spikeSide = (w.spikeSide ?? 1) === 1 ? -1 : 1;
        this.renderInspector();
        this.showToast('Flipped wall spike direction');
        return;
      }
    }
    this.wallSpikeSide = this.wallSpikeSide === 1 ? -1 : 1;
    this.renderInspector();
    this.showToast(`Spike side: ${this.wallSpikeSide === 1 ? 'Right (+1)' : 'Left (-1)'}`);
  }

  // Arc Shard Brush preview computation
  private computeArcBrushPreview(
    brush: Extract<DragMode, { kind: 'arc-brush' }>
  ): { shards: Omit<Shard, 'collected' | 'collectAnim'>[]; guides: GuideChevron[]; startRad: number; endRad: number } {
    const count = this.arcShardCount;
    let startRad: number;
    let endRad: number;

    if (brush.startAngle === null || brush.lastRawAngle === null) {
      startRad = -Math.PI * 0.78;
      endRad = Math.PI * 0.08;
    } else if (Math.abs(brush.unwrappedSweep) < 0.34) {
      // Quick outward pull -> graceful 150° arc centered on drag direction
      const halfSpan = (75 * Math.PI) / 180;
      startRad = brush.lastRawAngle - halfSpan;
      endRad = brush.lastRawAngle + halfSpan;
    } else {
      startRad = brush.startAngle;
      endRad = brush.startAngle + brush.unwrappedSweep;
    }

    const dir = endRad >= startRad ? 1 : -1;
    const prefix = uniqueId('arc');
    const shards: Omit<Shard, 'collected' | 'collectAnim'>[] = [];
    const guides: GuideChevron[] = [];

    for (let i = 0; i < count; i++) {
      const t = count === 1 ? 0.5 : i / (count - 1);
      const a = startRad + (endRad - startRad) * t;
      shards.push({
        id: `${prefix}_s${i}`,
        pos: {
          x: Math.round(brush.center.x + Math.cos(a) * brush.radius),
          y: Math.round(brush.center.y + Math.sin(a) * brush.radius),
        },
        color: SHARD_PALETTE[i % SHARD_PALETTE.length],
        value: 25,
      });
    }

    const guideCount = Math.max(3, count + 1);
    for (let i = 0; i < guideCount; i++) {
      const t = guideCount === 1 ? 0.5 : i / (guideCount - 1);
      const a = startRad + (endRad - startRad) * t;
      guides.push({
        pos: {
          x: Math.round(brush.center.x + Math.cos(a) * (brush.radius + 32)),
          y: Math.round(brush.center.y + Math.sin(a) * (brush.radius + 32)),
        },
        angle: a + (Math.PI / 2) * dir,
      });
    }

    return { shards, guides, startRad, endRad };
  }

  // Right Inspector UI
  private renderInspector(): void {
    const el = this.inspectorEl;
    if (!el) return;
    el.innerHTML = '';

    // 1. Selected Item Inspector (when something is selected)
    if (this.selection) {
      el.appendChild(this.buildSelectionCard(this.selection));
    } else if (this.tool !== 'select') {
      const toolCard = this.buildToolOptionsCard();
      if (toolCard) el.appendChild(toolCard);
    }

    // 2. Arena Blueprint Telemetry card
    const b = computeArenaBounds(this.arena);
    const statsCard = document.createElement('div');
    statsCard.className = 'os-insp-card';
    statsCard.innerHTML = `
      <div class="os-insp-header">
        <span class="os-insp-title">Blueprint Telemetry</span>
        <span class="os-insp-tag">${Math.round(b.maxX - b.minX)}×${Math.round(b.maxY - b.minY)}</span>
      </div>
      <div class="os-stat-grid">
        <div class="os-stat-box"><span>HUBS</span><span>${this.arena.hubs.length}</span></div>
        <div class="os-stat-box"><span>WALLS</span><span>${this.arena.walls.length}</span></div>
        <div class="os-stat-box"><span>RAILS</span><span>${this.arena.magRails.length}</span></div>
        <div class="os-stat-box"><span>RINGS</span><span>${this.arena.boostRings.length}</span></div>
        <div class="os-stat-box"><span>PRISMS</span><span>${this.arena.prisms.length}</span></div>
        <div class="os-stat-box"><span>SHARDS</span><span>${this.arena.shards.length}</span></div>
      </div>
      <div class="os-insp-row-inline">
        <span style="font-family:var(--ed-mono);font-size:10px;color:var(--ed-gold);">FLOW PATH: ${this.arena.flowPath?.length ?? 0} PTS</span>
        <button type="button" class="os-ed-btn" style="height:24px;padding:0 8px;font-size:10px;" data-el="clear-flow-btn" ${(this.arena.flowPath?.length ?? 0) === 0 ? 'disabled' : ''}>⊘ Clear Flow</button>
      </div>
      <div class="os-insp-row">
        <div class="os-insp-label"><span>Subtitle</span></div>
        <input class="os-insp-input" type="text" maxlength="90" data-el="subtitle-input" />
      </div>
    `;
    statsCard.querySelector('[data-el="clear-flow-btn"]')?.addEventListener('click', () => {
      this.clearFlowPath();
    });
    const subInput = statsCard.querySelector('[data-el="subtitle-input"]') as HTMLInputElement;
    subInput.value = this.arena.subtitle;
    subInput.addEventListener('input', () => {
      this.arena.subtitle = subInput.value;
    });
    el.appendChild(statsCard);

    // 3. Quick CAD Controls card
    const helpCard = document.createElement('div');
    helpCard.className = 'os-insp-card';
    helpCard.innerHTML = `
      <div class="os-insp-header">
        <span class="os-insp-title">Viewport Controls</span>
      </div>
      <div class="os-help-list">
        <div><kbd>Right-Drag</kbd> / <kbd>Space+Drag</kbd> / <kbd>WASD</kbd> Pan</div>
        <div><kbd>Scroll</kbd> Zoom at cursor · <kbd>H</kbd> Fit View</div>
        <div><kbd>G</kbd> Grid Snap · <kbd>Alt</kbd> Free Move</div>
        <div><kbd>Ctrl+Z</kbd> / <kbd>Ctrl+Y</kbd> Undo / Redo</div>
        <div><kbd>E</kbd> Instant Playtest in 2.5D</div>
      </div>
    `;
    el.appendChild(helpCard);

    this.updateStatusCounts();
  }

  private buildToolOptionsCard(): HTMLDivElement | null {
    const card = document.createElement('div');
    card.className = 'os-insp-card';

    switch (this.tool) {
      case 'flow-path': {
        const ptCount = this.arena.flowPath?.length ?? 0;
        card.innerHTML = `
          <div class="os-insp-header">
            <span class="os-insp-title">Flow Path Tool</span>
            <span class="os-insp-tag">${ptCount} PTS</span>
          </div>
          <label class="os-insp-row-inline" style="font-size:11px;color:#cfe4ff;cursor:pointer;">
            <span>Smooth Catmull-Rom Curve</span>
            <input type="checkbox" ${this.flowSmoothCurve ? 'checked' : ''} data-opt="flow-smooth" />
          </label>
          <div class="os-insp-btn-row">
            <button type="button" class="os-ed-btn" data-opt="flow-reverse" ${ptCount < 2 ? 'disabled' : ''}>⇄ Reverse</button>
            <button type="button" class="os-ed-btn danger-btn" data-opt="flow-clear" ${ptCount === 0 ? 'disabled' : ''}>⊘ Clear Flow</button>
          </div>
          <div class="os-help-list">
            <div>Click waypoints to sketch the arena's master golden trajectory. Double-click, right-click, or press <kbd>Enter</kbd> to commit.</div>
          </div>
        `;
        const smoothCb = card.querySelector('[data-opt="flow-smooth"]') as HTMLInputElement;
        smoothCb.addEventListener('change', () => {
          this.flowSmoothCurve = smoothCb.checked;
        });
        card.querySelector('[data-opt="flow-reverse"]')?.addEventListener('click', () => {
          if (this.arena.flowPath && this.arena.flowPath.length >= 2) {
            this.pushHistory();
            this.arena.flowPath.reverse();
            this.showToast('Reversed Flow Path direction');
          }
        });
        card.querySelector('[data-opt="flow-clear"]')?.addEventListener('click', () => this.clearFlowPath());
        return card;
      }

      case 'hub': {
        card.innerHTML = `
          <div class="os-insp-header">
            <span class="os-insp-title">Anchor Hub Tool</span>
            <span class="os-insp-tag">${this.hubPlacementType.toUpperCase()}</span>
          </div>
          <div class="os-help-list">
            <div><strong style="color:#38e8ff">Standard</strong>: Clean orbital slingshot pivot.</div>
            <div><strong style="color:#ffd166">Capacitor</strong>: Charges radial plasma burst while orbiting.</div>
            <div><strong style="color:#ff3cac">Elastic</strong>: Stretches & whips drone at high speed.</div>
          </div>
        `;
        return card;
      }

      case 'wall-hazard': {
        card.innerHTML = `
          <div class="os-insp-header">
            <span class="os-insp-title">Spike Wall Tool</span>
            <span class="os-insp-tag">SIDE ${this.wallSpikeSide === 1 ? '+1' : '-1'}</span>
          </div>
          <button type="button" class="os-ed-btn" data-opt="flip-spike">⇄ Flip Spike Side (F)</button>
          <div class="os-help-list">
            <div>Click vertices to chain crimson spike segments. Press <kbd>Enter</kbd> or right-click to finish.</div>
          </div>
        `;
        card.querySelector('[data-opt="flip-spike"]')?.addEventListener('click', () => this.flipSpikeSide());
        return card;
      }

      case 'mag-rail': {
        card.innerHTML = `
          <div class="os-insp-header">
            <span class="os-insp-title">Mag-Rail Curve</span>
            <span class="os-insp-tag">SPLINE</span>
          </div>
          <div class="os-insp-row">
            <div class="os-insp-label"><span>Boost Speed</span><span data-val="rspeed">${this.defaultRailSpeed}</span></div>
            <input class="os-insp-range" type="range" min="700" max="1700" step="20" value="${this.defaultRailSpeed}" data-opt="rail-speed" />
          </div>
          <div class="os-insp-row">
            <div class="os-insp-label"><span>Neon Color</span></div>
            <div class="os-insp-swatches" data-opt="rail-colors"></div>
          </div>
          <div class="os-help-list">
            <div>Click 2+ control points to sculpt a smooth Catmull-Rom propulsion rail. Right-click or <kbd>Enter</kbd> commits.</div>
          </div>
        `;
        const speedInput = card.querySelector('[data-opt="rail-speed"]') as HTMLInputElement;
        const speedVal = card.querySelector('[data-val="rspeed"]') as HTMLSpanElement;
        speedInput.addEventListener('input', () => {
          this.defaultRailSpeed = Number(speedInput.value);
          speedVal.textContent = String(this.defaultRailSpeed);
        });
        const swatches = card.querySelector('[data-opt="rail-colors"]') as HTMLDivElement;
        for (const c of RAIL_COLORS) {
          const s = document.createElement('button');
          s.type = 'button';
          s.className = `os-swatch${this.defaultRailColor === c ? ' active' : ''}`;
          s.style.background = c;
          s.addEventListener('click', () => {
            this.defaultRailColor = c;
            this.renderInspector();
          });
          swatches.appendChild(s);
        }
        return card;
      }

      case 'boost-ring': {
        card.innerHTML = `
          <div class="os-insp-header">
            <span class="os-insp-title">Boost Ring Tool</span>
            <span class="os-insp-tag">AIM</span>
          </div>
          <div class="os-insp-row">
            <div class="os-insp-label"><span>Boost Speed</span><span data-val="brspeed">${this.defaultRingSpeed}</span></div>
            <input class="os-insp-range" type="range" min="800" max="1800" step="20" value="${this.defaultRingSpeed}" data-opt="ring-speed" />
          </div>
          <div class="os-help-list">
            <div>Click to anchor gate and drag outward to aim its launch arrow. Hold <kbd>Shift</kbd> for 15° snaps.</div>
          </div>
        `;
        const speedInput = card.querySelector('[data-opt="ring-speed"]') as HTMLInputElement;
        const speedVal = card.querySelector('[data-val="brspeed"]') as HTMLSpanElement;
        speedInput.addEventListener('input', () => {
          this.defaultRingSpeed = Number(speedInput.value);
          speedVal.textContent = String(this.defaultRingSpeed);
        });
        return card;
      }

      case 'arc-brush': {
        card.innerHTML = `
          <div class="os-insp-header">
            <span class="os-insp-title">Arc Shard Brush</span>
            <span class="os-insp-tag">FLOW</span>
          </div>
          <div class="os-insp-row">
            <div class="os-insp-label"><span>Shard Count</span><span data-val="acount">${this.arcShardCount}</span></div>
            <input class="os-insp-range" type="range" min="3" max="12" step="1" value="${this.arcShardCount}" data-opt="arc-count" />
          </div>
          <label class="os-insp-row-inline" style="font-size:11px;color:#cfe4ff;cursor:pointer;">
            <span>Stamp Yellow Guide Chevrons</span>
            <input type="checkbox" ${this.arcIncludeGuides ? 'checked' : ''} data-opt="arc-guides" />
          </label>
          <div class="os-help-list">
            <div>Click a Hub (auto-snaps!) or space, then drag outward & around to sweep an orbital shard arc.</div>
          </div>
        `;
        const countInput = card.querySelector('[data-opt="arc-count"]') as HTMLInputElement;
        const countVal = card.querySelector('[data-val="acount"]') as HTMLSpanElement;
        countInput.addEventListener('input', () => {
          this.arcShardCount = Number(countInput.value);
          countVal.textContent = String(this.arcShardCount);
        });
        const guidesCb = card.querySelector('[data-opt="arc-guides"]') as HTMLInputElement;
        guidesCb.addEventListener('change', () => {
          this.arcIncludeGuides = guidesCb.checked;
        });
        return card;
      }

      default:
        return null;
    }
  }

  private buildSelectionCard(ref: SelectionRef): HTMLDivElement {
    const card = document.createElement('div');
    card.className = 'os-insp-card';

    const appendDelete = (): void => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'os-ed-btn danger-btn';
      btn.textContent = '🗑 Delete Selected (Del)';
      btn.addEventListener('click', () => this.removeObject(ref, true));
      card.appendChild(btn);
    };

    const bindRangeWithUndo = (input: HTMLInputElement, onUpdate: (value: number) => void): void => {
      let beforeSnapshot: ArenaDefinition | null = null;
      input.addEventListener('input', () => {
        if (!beforeSnapshot) {
          beforeSnapshot = deepCopyArena(this.arena);
        }
        onUpdate(Number(input.value));
      });
      input.addEventListener('change', () => {
        if (beforeSnapshot) {
          this.pushHistory(beforeSnapshot);
          beforeSnapshot = null;
        }
      });
    };

    switch (ref.kind) {
      case 'hub': {
        const hub = this.arena.hubs[ref.index];
        if (!hub) break;
        card.innerHTML = `
          <div class="os-insp-header">
            <span class="os-insp-title">Anchor Hub</span>
            <span class="os-insp-tag">${hub.type.toUpperCase()}</span>
          </div>
          <div class="os-insp-row">
            <div class="os-insp-label"><span>Hub Type</span></div>
            <select class="os-insp-select" data-prop="type">
              <option value="standard" ${hub.type === 'standard' ? 'selected' : ''}>Standard (Cyan)</option>
              <option value="capacitor" ${hub.type === 'capacitor' ? 'selected' : ''}>Capacitor (Gold)</option>
              <option value="elastic" ${hub.type === 'elastic' ? 'selected' : ''}>Elastic (Magenta)</option>
            </select>
          </div>
          <div class="os-insp-row">
            <div class="os-insp-label"><span>Latch Radius</span><span data-val="lr">${Math.round(hub.latchRadius)}px</span></div>
            <input class="os-insp-range" type="range" min="180" max="520" step="10" value="${hub.latchRadius}" data-prop="latchRadius" />
          </div>
          <div class="os-insp-row">
            <div class="os-insp-label"><span>Core Radius</span><span data-val="cr">${Math.round(hub.radius)}px</span></div>
            <input class="os-insp-range" type="range" min="18" max="42" step="1" value="${hub.radius}" data-prop="radius" />
          </div>
        `;
        const typeSel = card.querySelector('[data-prop="type"]') as HTMLSelectElement;
        typeSel.addEventListener('change', () => {
          this.pushHistory();
          hub.type = typeSel.value as HubType;
          this.renderInspector();
        });
        const lrInput = card.querySelector('[data-prop="latchRadius"]') as HTMLInputElement;
        const lrVal = card.querySelector('[data-val="lr"]') as HTMLSpanElement;
        bindRangeWithUndo(lrInput, (val) => {
          hub.latchRadius = val;
          lrVal.textContent = `${Math.round(hub.latchRadius)}px`;
        });
        const crInput = card.querySelector('[data-prop="radius"]') as HTMLInputElement;
        const crVal = card.querySelector('[data-val="cr"]') as HTMLSpanElement;
        bindRangeWithUndo(crInput, (val) => {
          hub.radius = val;
          crVal.textContent = `${Math.round(hub.radius)}px`;
        });
        appendDelete();
        break;
      }

      case 'wall': {
        const wall = this.arena.walls[ref.index];
        if (!wall) break;
        const segLen = Math.round(dist(wall.a, wall.b));
        card.innerHTML = `
          <div class="os-insp-header">
            <span class="os-insp-title">Wall Segment</span>
            <span class="os-insp-tag">${segLen}px</span>
          </div>
          <div class="os-insp-row">
            <div class="os-insp-label"><span>Wall Kind</span></div>
            <select class="os-insp-select" data-prop="kind">
              <option value="safe" ${wall.kind === 'safe' ? 'selected' : ''}>Safe Neon Wall</option>
              <option value="hazard" ${wall.kind === 'hazard' ? 'selected' : ''}>Hazard Spike Wall</option>
            </select>
          </div>
        `;
        const kindSel = card.querySelector('[data-prop="kind"]') as HTMLSelectElement;
        kindSel.addEventListener('change', () => {
          this.pushHistory();
          wall.kind = kindSel.value === 'hazard' ? 'hazard' : 'safe';
          if (wall.kind === 'hazard' && !wall.spikeSide) wall.spikeSide = 1;
          this.renderInspector();
        });
        if (wall.kind === 'hazard') {
          const flipBtn = document.createElement('button');
          flipBtn.type = 'button';
          flipBtn.className = 'os-ed-btn';
          flipBtn.textContent = `⇄ Flip Spikes (F) · Side ${(wall.spikeSide ?? 1) > 0 ? '+1' : '-1'}`;
          flipBtn.addEventListener('click', () => this.flipSpikeSide());
          card.appendChild(flipBtn);
        }
        appendDelete();
        break;
      }

      case 'magRail': {
        const rail = this.arena.magRails[ref.index];
        if (!rail) break;
        card.innerHTML = `
          <div class="os-insp-header">
            <span class="os-insp-title">Mag-Rail</span>
            <span class="os-insp-tag">${rail.points.length} PTS</span>
          </div>
          <div class="os-insp-row">
            <div class="os-insp-label"><span>Boost Speed</span><span data-val="bs">${Math.round(rail.boostSpeed)}</span></div>
            <input class="os-insp-range" type="range" min="700" max="1800" step="20" value="${rail.boostSpeed}" data-prop="boostSpeed" />
          </div>
          <div class="os-insp-row">
            <div class="os-insp-label"><span>Rail Width</span><span data-val="rw">${Math.round(rail.width)}px</span></div>
            <input class="os-insp-range" type="range" min="22" max="54" step="2" value="${rail.width}" data-prop="width" />
          </div>
          <div class="os-insp-row">
            <div class="os-insp-label"><span>Rail Color</span></div>
            <div class="os-insp-swatches" data-prop="colors"></div>
          </div>
          <div class="os-insp-btn-row">
            <button type="button" class="os-ed-btn" data-prop="reverse">⇄ Reverse Flow</button>
            <button type="button" class="os-ed-btn" data-prop="add-shards">✦ Rail Shards</button>
          </div>
        `;
        const bsInput = card.querySelector('[data-prop="boostSpeed"]') as HTMLInputElement;
        const bsVal = card.querySelector('[data-val="bs"]') as HTMLSpanElement;
        bindRangeWithUndo(bsInput, (val) => {
          rail.boostSpeed = val;
          bsVal.textContent = String(Math.round(rail.boostSpeed));
        });
        const rwInput = card.querySelector('[data-prop="width"]') as HTMLInputElement;
        const rwVal = card.querySelector('[data-val="rw"]') as HTMLSpanElement;
        bindRangeWithUndo(rwInput, (val) => {
          rail.width = val;
          rwVal.textContent = `${Math.round(rail.width)}px`;
        });
        const swatches = card.querySelector('[data-prop="colors"]') as HTMLDivElement;
        for (const c of RAIL_COLORS) {
          const s = document.createElement('button');
          s.type = 'button';
          s.className = `os-swatch${(rail.color ?? '#38e8ff') === c ? ' active' : ''}`;
          s.style.background = c;
          s.addEventListener('click', () => {
            this.pushHistory();
            rail.color = c;
            this.renderInspector();
          });
          swatches.appendChild(s);
        }
        card.querySelector('[data-prop="reverse"]')?.addEventListener('click', () => {
          this.pushHistory();
          rail.points.reverse();
          this.showToast('Reversed Mag-Rail flow direction');
        });
        card.querySelector('[data-prop="add-shards"]')?.addEventListener('click', () => {
          const pts = samplePolylinePoints(rail.points, 5);
          this.pushHistory();
          pts.forEach((pt, idx) => {
            this.arena.shards.push({
              id: uniqueId(`rsh${idx}`),
              pos: pt,
              color: SHARD_PALETTE[idx % SHARD_PALETTE.length],
              value: 25,
            });
          });
          this.renderInspector();
          this.showToast(`Stamped ${pts.length} shards along rail`);
        });
        appendDelete();
        break;
      }

      case 'boostRing': {
        const ring = this.arena.boostRings[ref.index];
        if (!ring) break;
        const deg = normalizeDeg(ring.angle);
        card.innerHTML = `
          <div class="os-insp-header">
            <span class="os-insp-title">Boost Ring</span>
            <span class="os-insp-tag">${deg}°</span>
          </div>
          <div class="os-insp-row">
            <div class="os-insp-label"><span>Launch Angle</span><span data-val="ang">${deg}°</span></div>
            <input class="os-insp-range" type="range" min="-180" max="180" step="1" value="${deg}" data-prop="angle" />
          </div>
          <div class="os-insp-row">
            <div class="os-insp-label"><span>Boost Speed</span><span data-val="bs">${Math.round(ring.boostSpeed)}</span></div>
            <input class="os-insp-range" type="range" min="800" max="1800" step="20" value="${ring.boostSpeed}" data-prop="boostSpeed" />
          </div>
          <div class="os-insp-row">
            <div class="os-insp-label"><span>Gate Radius</span><span data-val="rad">${Math.round(ring.radius)}px</span></div>
            <input class="os-insp-range" type="range" min="30" max="70" step="2" value="${ring.radius}" data-prop="radius" />
          </div>
        `;
        const angInput = card.querySelector('[data-prop="angle"]') as HTMLInputElement;
        const angVal = card.querySelector('[data-val="ang"]') as HTMLSpanElement;
        bindRangeWithUndo(angInput, (d) => {
          ring.angle = (d * Math.PI) / 180;
          angVal.textContent = `${d}°`;
        });
        const bsInput = card.querySelector('[data-prop="boostSpeed"]') as HTMLInputElement;
        const bsVal = card.querySelector('[data-val="bs"]') as HTMLSpanElement;
        bindRangeWithUndo(bsInput, (val) => {
          ring.boostSpeed = val;
          bsVal.textContent = String(Math.round(ring.boostSpeed));
        });
        const rInput = card.querySelector('[data-prop="radius"]') as HTMLInputElement;
        const rVal = card.querySelector('[data-val="rad"]') as HTMLSpanElement;
        bindRangeWithUndo(rInput, (val) => {
          ring.radius = val;
          rVal.textContent = `${Math.round(ring.radius)}px`;
        });
        appendDelete();
        break;
      }

      case 'bumper': {
        const bumper = this.arena.bumpers[ref.index];
        if (!bumper) break;
        card.innerHTML = `
          <div class="os-insp-header">
            <span class="os-insp-title">Pinball Bumper</span>
            <span class="os-insp-tag">${Math.round(bumper.radius)}px</span>
          </div>
          <div class="os-insp-row">
            <div class="os-insp-label"><span>Radius</span><span data-val="rad">${Math.round(bumper.radius)}px</span></div>
            <input class="os-insp-range" type="range" min="20" max="60" step="2" value="${bumper.radius}" data-prop="radius" />
          </div>
        `;
        const rInput = card.querySelector('[data-prop="radius"]') as HTMLInputElement;
        const rVal = card.querySelector('[data-val="rad"]') as HTMLSpanElement;
        bindRangeWithUndo(rInput, (val) => {
          bumper.radius = val;
          rVal.textContent = `${Math.round(bumper.radius)}px`;
        });
        appendDelete();
        break;
      }

      case 'prism': {
        const prism = this.arena.prisms[ref.index];
        if (!prism) break;
        card.innerHTML = `
          <div class="os-insp-header">
            <span class="os-insp-title">Prism Target</span>
            <span class="os-insp-tag">${Math.round(prism.radius)}px</span>
          </div>
          <div class="os-insp-row">
            <div class="os-insp-label"><span>Radius</span><span data-val="rad">${Math.round(prism.radius)}px</span></div>
            <input class="os-insp-range" type="range" min="18" max="44" step="1" value="${prism.radius}" data-prop="radius" />
          </div>
        `;
        const rInput = card.querySelector('[data-prop="radius"]') as HTMLInputElement;
        const rVal = card.querySelector('[data-val="rad"]') as HTMLSpanElement;
        bindRangeWithUndo(rInput, (val) => {
          prism.radius = val;
          rVal.textContent = `${Math.round(prism.radius)}px`;
        });
        appendDelete();
        break;
      }

      case 'shard': {
        const shard = this.arena.shards[ref.index];
        if (!shard) break;
        card.innerHTML = `
          <div class="os-insp-header">
            <span class="os-insp-title">Crystal Shard</span>
            <span class="os-insp-tag">+${shard.value}</span>
          </div>
          <div class="os-insp-row">
            <div class="os-insp-label"><span>Shard Color</span></div>
            <div class="os-insp-swatches" data-prop="colors"></div>
          </div>
        `;
        const swatches = card.querySelector('[data-prop="colors"]') as HTMLDivElement;
        for (const c of SHARD_PALETTE) {
          const s = document.createElement('button');
          s.type = 'button';
          s.className = `os-swatch${shard.color === c ? ' active' : ''}`;
          s.style.background = c;
          s.addEventListener('click', () => {
            this.pushHistory();
            shard.color = c;
            this.renderInspector();
          });
          swatches.appendChild(s);
        }
        appendDelete();
        break;
      }

      case 'guide': {
        const guide = this.arena.guides[ref.index];
        if (!guide) break;
        const deg = normalizeDeg(guide.angle);
        card.innerHTML = `
          <div class="os-insp-header">
            <span class="os-insp-title">Guide Chevron</span>
            <span class="os-insp-tag">${deg}°</span>
          </div>
          <div class="os-insp-row">
            <div class="os-insp-label"><span>Angle</span><span data-val="ang">${deg}°</span></div>
            <input class="os-insp-range" type="range" min="-180" max="180" step="1" value="${deg}" data-prop="angle" />
          </div>
        `;
        const angInput = card.querySelector('[data-prop="angle"]') as HTMLInputElement;
        const angVal = card.querySelector('[data-val="ang"]') as HTMLSpanElement;
        bindRangeWithUndo(angInput, (d) => {
          guide.angle = (d * Math.PI) / 180;
          angVal.textContent = `${d}°`;
        });
        appendDelete();
        break;
      }

      case 'spawn': {
        const deg = normalizeDeg(this.arena.spawnAngle);
        card.innerHTML = `
          <div class="os-insp-header">
            <span class="os-insp-title">Drone Spawn</span>
            <span class="os-insp-tag">${deg}°</span>
          </div>
          <div class="os-insp-row">
            <div class="os-insp-label"><span>Launch Angle</span><span data-val="ang">${deg}°</span></div>
            <input class="os-insp-range" type="range" min="-180" max="180" step="1" value="${deg}" data-prop="angle" />
          </div>
          <div class="os-help-list">
            <div>Drag the drone icon to reposition or pull the green aim handle to aim initial launch velocity.</div>
          </div>
        `;
        const angInput = card.querySelector('[data-prop="angle"]') as HTMLInputElement;
        const angVal = card.querySelector('[data-val="ang"]') as HTMLSpanElement;
        bindRangeWithUndo(angInput, (d) => {
          this.arena.spawnAngle = (d * Math.PI) / 180;
          angVal.textContent = `${d}°`;
        });
        break;
      }

      case 'flowPath': {
        const flow = this.arena.flowPath ?? [];
        card.innerHTML = `
          <div class="os-insp-header">
            <span class="os-insp-title">Master Flow Path</span>
            <span class="os-insp-tag">${flow.length} PTS</span>
          </div>
          <div class="os-insp-btn-row">
            <button type="button" class="os-ed-btn" data-prop="flow-rev">⇄ Reverse Flow</button>
            <button type="button" class="os-ed-btn" data-prop="flow-smooth">〰 Smooth</button>
          </div>
          <div class="os-help-list">
            <div>Drag any golden waypoint node to reshape the trajectory, or use Eraser (<kbd>X</kbd>) to remove individual points.</div>
          </div>
        `;
        card.querySelector('[data-prop="flow-rev"]')?.addEventListener('click', () => {
          if (this.arena.flowPath && this.arena.flowPath.length >= 2) {
            this.pushHistory();
            this.arena.flowPath.reverse();
            this.showToast('Reversed Flow Path direction');
          }
        });
        card.querySelector('[data-prop="flow-smooth"]')?.addEventListener('click', () => {
          if (this.arena.flowPath && this.arena.flowPath.length >= 3) {
            this.pushHistory();
            const pts = this.arena.flowPath;
            const next = pts.map((p, i) => {
              if (i === 0 || i === pts.length - 1) return { x: p.x, y: p.y };
              return {
                x: Math.round(pts[i - 1].x * 0.25 + p.x * 0.5 + pts[i + 1].x * 0.25),
                y: Math.round(pts[i - 1].y * 0.25 + p.y * 0.5 + pts[i + 1].y * 0.25),
              };
            });
            this.arena.flowPath = next;
            this.showToast('Smoothed Flow Path waypoints');
          }
        });
        const clearBtn = document.createElement('button');
        clearBtn.type = 'button';
        clearBtn.className = 'os-ed-btn danger-btn';
        clearBtn.textContent = '⊘ Clear Flow Path (Del)';
        clearBtn.addEventListener('click', () => this.clearFlowPath());
        card.appendChild(clearBtn);
        break;
      }
    }

    return card;
  }

  private updateStatusCounts(): void {
    if (!this.statusCountsEl) return;
    const flowCount = this.arena.flowPath?.length ?? 0;
    this.statusCountsEl.textContent = `H:${this.arena.hubs.length} · W:${this.arena.walls.length} · R:${this.arena.magRails.length} · B:${this.arena.boostRings.length} · P:${this.arena.prisms.length} · S:${this.arena.shards.length} · F:${flowCount}`;
  }

  // Render loop
  private startLoop(): void {
    this.stopLoop();
    this.lastFrameMs = performance.now();
    const tick = (now: number): void => {
      if (!this.openState) return;
      const dt = Math.min(0.05, Math.max(0.001, (now - this.lastFrameMs) / 1000));
      this.lastFrameMs = now;
      this.animTime += dt;
      this.updateKeyboardPan(dt, now);
      this.drawBlueprint();
      this.rafId = window.requestAnimationFrame(tick);
    };
    this.rafId = window.requestAnimationFrame(tick);
  }

  private stopLoop(): void {
    if (this.rafId) {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = 0;
    }
  }

  private updateKeyboardPan(dt: number, now: number): void {
    if (this.panKeys.size === 0 || this.isInputFocused()) return;
    let vx = 0;
    let vy = 0;

    const heldLongEnough = (code: string): boolean => {
      if (!this.panKeys.has(code)) return false;
      if (code === 'KeyS') {
        const downAt = this.keyDownTimes.get('KeyS') ?? now;
        const otherWasd = this.panKeys.has('KeyW') || this.panKeys.has('KeyA') || this.panKeys.has('KeyD');
        return otherWasd || now - downAt > 165;
      }
      return true;
    };

    if (this.panKeys.has('ArrowLeft') || this.panKeys.has('KeyA')) vx -= 1;
    if (this.panKeys.has('ArrowRight') || this.panKeys.has('KeyD')) vx += 1;
    if (this.panKeys.has('ArrowUp') || this.panKeys.has('KeyW')) vy -= 1;
    if (this.panKeys.has('ArrowDown') || heldLongEnough('KeyS')) vy += 1;

    if (vx !== 0 || vy !== 0) {
      const mag = Math.hypot(vx, vy);
      const speed = 720 / this.zoom;
      this.camX += (vx / mag) * speed * dt;
      this.camY += (vy / mag) * speed * dt;
      this.mouseWorld = this.screenToWorld(this.mouseScreen.x, this.mouseScreen.y);
    }
  }

  private drawBlueprint(): void {
    const ctx = this.ctx;
    if (!ctx) return;

    const w = this.canvasW;
    const h = this.canvasH;

    // 1. CAD Blueprint Deep Navy Gradient
    const bg = ctx.createRadialGradient(w * 0.5, h * 0.45, 40, w * 0.5, h * 0.5, Math.max(w, h) * 0.85);
    bg.addColorStop(0, '#091731');
    bg.addColorStop(0.65, '#050d1e');
    bg.addColorStop(1, '#030812');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    ctx.save();
    ctx.translate(w * 0.5, h * 0.5);
    ctx.scale(this.zoom, this.zoom);
    ctx.translate(-this.camX, -this.camY);

    this.drawCadGrid(ctx);
    this.drawBoundsFrame(ctx);
    this.drawFlowPath(ctx);
    this.drawMagRails(ctx);
    this.drawGuides(ctx);
    this.drawWalls(ctx);
    this.drawHubs(ctx);
    this.drawBoostRings(ctx);
    this.drawBumpers(ctx);
    this.drawPrisms(ctx);
    this.drawShards(ctx);
    this.drawSpawn(ctx);
    this.drawActiveToolOverlays(ctx);

    ctx.restore();

    // Update live coordinates in bottom bar
    if (this.statusCoordsEl) {
      const p = this.snapPoint(this.mouseWorld);
      this.statusCoordsEl.textContent = `${p.x}, ${p.y}`;
    }
  }

  private drawCadGrid(ctx: CanvasRenderingContext2D): void {
    const halfW = this.canvasW / (2 * this.zoom) + 240;
    const halfH = this.canvasH / (2 * this.zoom) + 240;
    const minX = this.camX - halfW;
    const maxX = this.camX + halfW;
    const minY = this.camY - halfH;
    const maxY = this.camY + halfH;

    // Minor 40px grid (fade out gracefully at very low zoom)
    if (this.zoom >= 0.28) {
      const minorAlpha = clamp((this.zoom - 0.25) * 0.14, 0.02, 0.09);
      const startX = Math.floor(minX / GRID_STEP) * GRID_STEP;
      const startY = Math.floor(minY / GRID_STEP) * GRID_STEP;
      ctx.strokeStyle = `rgba(56, 232, 255, ${minorAlpha})`;
      ctx.lineWidth = 1 / this.zoom;
      ctx.beginPath();
      for (let x = startX; x <= maxX; x += GRID_STEP) {
        ctx.moveTo(x, minY);
        ctx.lineTo(x, maxY);
      }
      for (let y = startY; y <= maxY; y += GRID_STEP) {
        ctx.moveTo(minX, y);
        ctx.lineTo(maxX, y);
      }
      ctx.stroke();
    }

    // Major 200px blueprint grid
    const majorStep = 200;
    const startMX = Math.floor(minX / majorStep) * majorStep;
    const startMY = Math.floor(minY / majorStep) * majorStep;
    ctx.strokeStyle = 'rgba(56, 232, 255, 0.15)';
    ctx.lineWidth = 1.2 / this.zoom;
    ctx.beginPath();
    for (let x = startMX; x <= maxX; x += majorStep) {
      ctx.moveTo(x, minY);
      ctx.lineTo(x, maxY);
    }
    for (let y = startMY; y <= maxY; y += majorStep) {
      ctx.moveTo(minX, y);
      ctx.lineTo(maxX, y);
    }
    ctx.stroke();

    // Origin crosshairs (X=0, Y=0)
    ctx.strokeStyle = 'rgba(56, 232, 255, 0.34)';
    ctx.lineWidth = 1.6 / this.zoom;
    ctx.beginPath();
    ctx.moveTo(minX, 0);
    ctx.lineTo(maxX, 0);
    ctx.moveTo(0, minY);
    ctx.lineTo(0, maxY);
    ctx.stroke();
  }

  private drawBoundsFrame(ctx: CanvasRenderingContext2D): void {
    const b = this.arena.bounds;
    ctx.save();
    ctx.strokeStyle = 'rgba(56, 232, 255, 0.24)';
    ctx.lineWidth = 1.5 / this.zoom;
    ctx.setLineDash([14 / this.zoom, 10 / this.zoom]);
    ctx.strokeRect(b.minX, b.minY, b.maxX - b.minX, b.maxY - b.minY);
    ctx.setLineDash([]);

    ctx.fillStyle = 'rgba(56, 232, 255, 0.45)';
    ctx.font = `600 ${Math.round(12 / this.zoom)}px Consolas, monospace`;
    ctx.fillText(
      `BOUNDS ${Math.round(b.maxX - b.minX)} × ${Math.round(b.maxY - b.minY)}`,
      b.minX + 10 / this.zoom,
      b.minY - 8 / this.zoom
    );
    ctx.restore();
  }

  private isSelected(kind: SelectionRef['kind'], index?: number): boolean {
    if (!this.selection || this.selection.kind !== kind) return false;
    if (kind === 'spawn' || kind === 'flowPath') return true;
    return 'index' in this.selection && this.selection.index === index;
  }

  private isHovered(kind: SelectionRef['kind'], index?: number): boolean {
    if (!this.hoverRef || this.hoverRef.kind !== kind) return false;
    if (kind === 'spawn' || kind === 'flowPath') return true;
    return 'index' in this.hoverRef && this.hoverRef.index === index;
  }

  private drawFlowPath(ctx: CanvasRenderingContext2D): void {
    const pts = this.arena.flowPath;
    if (!pts || pts.length < 2) return;
    const selected = this.isSelected('flowPath');
    const hovered = this.isHovered('flowPath');
    const hoveredPtIdx =
      this.tool === 'eraser' && this.hoverRef?.kind === 'flowPoint' ? this.hoverRef.index : -1;
    this.drawFlowRibbon(ctx, pts, selected, hovered, hoveredPtIdx, false);
  }

  private drawFlowRibbon(
    ctx: CanvasRenderingContext2D,
    points: Vec2[],
    selected: boolean,
    hovered: boolean,
    hoveredEraseIdx: number,
    isPreview: boolean
  ): void {
    if (points.length < 2) return;

    const cumLens: number[] = [0];
    let totalLen = 0;
    for (let i = 1; i < points.length; i++) {
      totalLen += dist(points[i - 1], points[i]);
      cumLens.push(totalLen);
    }
    if (totalLen < 4) return;

    const sampleAt = (target: number): { x: number; y: number; angle: number } => {
      const clamped = clamp(target, 0, totalLen);
      let sIdx = 0;
      for (let i = 1; i < cumLens.length; i++) {
        if (clamped <= cumLens[i] || i === cumLens.length - 1) {
          sIdx = i - 1;
          break;
        }
      }
      const a = points[sIdx];
      const b = points[sIdx + 1];
      const segLen = Math.max(0.0001, cumLens[sIdx + 1] - cumLens[sIdx]);
      const t = (clamped - cumLens[sIdx]) / segLen;
      return {
        x: a.x + (b.x - a.x) * t,
        y: a.y + (b.y - a.y) * t,
        angle: Math.atan2(b.y - a.y, b.x - a.x),
      };
    };

    ctx.save();
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    if (isPreview) ctx.globalAlpha = 0.85;

    // 1. Soft luminous amber-gold outer ribbon aura
    ctx.beginPath();
    ctx.moveTo(points[0].x, points[0].y);
    for (let i = 1; i < points.length; i++) ctx.lineTo(points[i].x, points[i].y);
    ctx.strokeStyle = selected
      ? 'rgba(255, 224, 130, 0.34)'
      : hovered
      ? 'rgba(255, 209, 102, 0.28)'
      : 'rgba(255, 192, 66, 0.16)';
    ctx.lineWidth = selected ? 18 : 13;
    ctx.stroke();

    // 2. Animated dashed golden-amber center flow line
    ctx.beginPath();
    ctx.moveTo(points[0].x, points[0].y);
    for (let i = 1; i < points.length; i++) ctx.lineTo(points[i].x, points[i].y);
    ctx.strokeStyle = selected ? '#fff0b3' : '#ffd166';
    ctx.lineWidth = selected ? 4.2 : 3.2;
    ctx.setLineDash([18, 12]);
    ctx.lineDashOffset = -(this.animTime * 48);
    ctx.stroke();
    ctx.setLineDash([]);

    // 3. Directional golden arrowheads spaced cleanly along trajectory
    const arrowSpacing = Math.max(150, Math.min(260, totalLen / 10));
    for (let d = arrowSpacing * 0.5; d < totalLen - 30; d += arrowSpacing) {
      const s = sampleAt(d);
      ctx.save();
      ctx.translate(s.x, s.y);
      ctx.rotate(s.angle);
      ctx.fillStyle = selected ? '#fff4c8' : 'rgba(255, 214, 102, 0.92)';
      ctx.beginPath();
      ctx.moveTo(12, 0);
      ctx.lineTo(-8, -8);
      ctx.lineTo(-4, 0);
      ctx.lineTo(-8, 8);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    // 4. Two animated tracer beads gliding continuously along the entire trajectory
    const loopDuration = clamp(totalLen / 560, 4.5, 14);
    const phaseBase = (this.animTime / loopDuration) % 1;
    const beadPhases = [phaseBase, (phaseBase + 0.5) % 1];

    for (const ph of beadPhases) {
      const headDist = ph * totalLen;
      // Short glowing tail behind each bead
      for (let tStep = 1; tStep <= 5; tStep++) {
        const tailDist = headDist - tStep * 18;
        if (tailDist < 0) continue;
        const ts = sampleAt(tailDist);
        const alpha = (1 - tStep / 6) * 0.55;
        ctx.beginPath();
        ctx.arc(ts.x, ts.y, (10 - tStep * 1.2) / Math.max(0.5, this.zoom * 1.15), 0, Math.PI * 2);
        ctx.fillStyle = `rgba(255, 196, 61, ${alpha})`;
        ctx.fill();
      }
      const head = sampleAt(headDist);
      const haloR = Math.max(13, 12 / this.zoom);
      const coreR = Math.max(6, 5.5 / this.zoom);

      ctx.beginPath();
      ctx.arc(head.x, head.y, haloR, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255, 209, 102, 0.35)';
      ctx.fill();

      ctx.beginPath();
      ctx.arc(head.x, head.y, coreR, 0, Math.PI * 2);
      ctx.fillStyle = '#fff9df';
      ctx.fill();
      ctx.strokeStyle = '#ff9f1c';
      ctx.lineWidth = 2 / this.zoom;
      ctx.stroke();
    }

    // 5. Start & End flow markers
    const startPt = points[0];
    ctx.beginPath();
    ctx.arc(startPt.x, startPt.y, 10, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(125, 255, 179, 0.28)';
    ctx.fill();
    ctx.strokeStyle = '#7dffb3';
    ctx.lineWidth = 2.4;
    ctx.stroke();

    // 6. Editable waypoint nodes when selected or using Eraser
    if (selected || this.tool === 'eraser') {
      const nodeR = Math.max(6.5, 6 / this.zoom);
      points.forEach((pt, idx) => {
        const isEraseHot = idx === hoveredEraseIdx;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, isEraseHot ? nodeR * 1.45 : nodeR, 0, Math.PI * 2);
        ctx.fillStyle = isEraseHot
          ? '#ff3b5c'
          : idx === 0
          ? '#7dffb3'
          : idx === points.length - 1
          ? '#ff9f1c'
          : '#ffd166';
        ctx.fill();
        ctx.strokeStyle = isEraseHot ? '#ffffff' : '#04101e';
        ctx.lineWidth = 2 / this.zoom;
        ctx.stroke();
      });
    }

    ctx.restore();
  }

  private drawMagRails(ctx: CanvasRenderingContext2D): void {
    this.arena.magRails.forEach((rail, idx) => {
      const selected = this.isSelected('magRail', idx);
      const hovered = this.isHovered('magRail', idx);
      this.drawSingleMagRail(ctx, rail.points, rail.width, rail.color ?? '#38e8ff', selected, hovered);

      if (selected) {
        const r = Math.max(7, 7 / this.zoom);
        rail.points.forEach((pt, pIdx) => {
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, r, 0, Math.PI * 2);
          ctx.fillStyle = pIdx === 0 ? '#7dffb3' : pIdx === rail.points.length - 1 ? '#ffd166' : '#ffffff';
          ctx.fill();
          ctx.strokeStyle = '#04101e';
          ctx.lineWidth = 2 / this.zoom;
          ctx.stroke();
        });
      }
    });
  }

  private drawSingleMagRail(
    ctx: CanvasRenderingContext2D,
    points: Vec2[],
    width: number,
    color: string,
    selected: boolean,
    hovered: boolean,
    isPreview = false
  ): void {
    if (points.length < 2) return;
    const eraseTint = this.tool === 'eraser' && hovered;
    const mainColor = eraseTint ? '#ff3b5c' : color;
    const halfW = width * 0.5;

    const cumLens: number[] = [0];
    let totalLen = 0;
    for (let i = 1; i < points.length; i++) {
      totalLen += dist(points[i - 1], points[i]);
      cumLens.push(totalLen);
    }
    if (totalLen < 4) return;

    const trace = (pts: Vec2[]): void => {
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
    };

    ctx.save();
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    if (isPreview) ctx.globalAlpha = 0.82;

    // Outer plasma glow
    trace(points);
    ctx.strokeStyle = eraseTint
      ? 'rgba(255, 59, 92, 0.36)'
      : selected
      ? 'rgba(255, 255, 255, 0.28)'
      : 'rgba(56, 232, 255, 0.14)';
    ctx.lineWidth = width + (selected ? 18 : 10);
    ctx.stroke();

    // Trackbed
    trace(points);
    ctx.strokeStyle = 'rgba(5, 13, 30, 0.9)';
    ctx.lineWidth = width;
    ctx.stroke();

    // Twin edge rails
    const leftPts: Vec2[] = [];
    const rightPts: Vec2[] = [];
    for (let i = 0; i < points.length; i++) {
      const prev = points[Math.max(0, i - 1)];
      const next = points[Math.min(points.length - 1, i + 1)];
      const tx = next.x - prev.x;
      const ty = next.y - prev.y;
      const l = Math.hypot(tx, ty) || 1;
      const nx = -ty / l;
      const ny = tx / l;
      leftPts.push({ x: points[i].x - nx * halfW, y: points[i].y - ny * halfW });
      rightPts.push({ x: points[i].x + nx * halfW, y: points[i].y + ny * halfW });
    }
    ctx.strokeStyle = mainColor;
    ctx.lineWidth = selected ? 3.5 : 2.5;
    trace(leftPts);
    ctx.stroke();
    trace(rightPts);
    ctx.stroke();

    // Animated directional chevrons
    const spacing = 54;
    const offset = (this.animTime * 135) % spacing;
    const chevSize = Math.min(11, halfW * 0.58);

    const sampleAt = (target: number): { x: number; y: number; angle: number } => {
      const clamped = clamp(target, 0, totalLen);
      let sIdx = 0;
      for (let i = 1; i < cumLens.length; i++) {
        if (clamped <= cumLens[i] || i === cumLens.length - 1) {
          sIdx = i - 1;
          break;
        }
      }
      const a = points[sIdx];
      const b = points[sIdx + 1];
      const segLen = Math.max(0.0001, cumLens[sIdx + 1] - cumLens[sIdx]);
      const t = (clamped - cumLens[sIdx]) / segLen;
      return {
        x: a.x + (b.x - a.x) * t,
        y: a.y + (b.y - a.y) * t,
        angle: Math.atan2(b.y - a.y, b.x - a.x),
      };
    };

    for (let d = offset; d < totalLen - 8; d += spacing) {
      const s = sampleAt(d);
      ctx.save();
      ctx.translate(s.x, s.y);
      ctx.rotate(s.angle);
      ctx.strokeStyle = d / totalLen > 0.8 ? '#ffd166' : 'rgba(210, 248, 255, 0.88)';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(-chevSize * 0.7, -chevSize);
      ctx.lineTo(chevSize * 0.85, 0);
      ctx.lineTo(-chevSize * 0.7, chevSize);
      ctx.stroke();
      ctx.restore();
    }

    // Entry (green) & Exit (gold) gates
    const entry = sampleAt(0);
    ctx.save();
    ctx.translate(entry.x, entry.y);
    ctx.rotate(entry.angle);
    ctx.strokeStyle = '#7dffb3';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(-6, -halfW - 6);
    ctx.lineTo(5, -halfW);
    ctx.moveTo(-6, halfW + 6);
    ctx.lineTo(5, halfW);
    ctx.stroke();
    ctx.restore();

    const exit = sampleAt(totalLen);
    ctx.save();
    ctx.translate(exit.x, exit.y);
    ctx.rotate(exit.angle);
    ctx.strokeStyle = '#ffd166';
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.moveTo(-4, -halfW - 5);
    ctx.lineTo(12, -halfW * 0.5);
    ctx.moveTo(-4, halfW + 5);
    ctx.lineTo(12, halfW * 0.5);
    ctx.stroke();
    ctx.restore();

    ctx.restore();
  }

  private drawGuides(ctx: CanvasRenderingContext2D): void {
    this.arena.guides.forEach((g, idx) => {
      const selected = this.isSelected('guide', idx);
      const hovered = this.isHovered('guide', idx);
      const eraseTint = this.tool === 'eraser' && hovered;
      const pulse = 0.5 + 0.35 * Math.sin(this.animTime * 4.5 - idx * 0.4);
      ctx.save();
      ctx.translate(g.pos.x, g.pos.y);
      ctx.rotate(g.angle);
      ctx.strokeStyle = eraseTint
        ? '#ff3b5c'
        : selected
        ? '#ffffff'
        : `rgba(255, 209, 102, ${pulse})`;
      ctx.lineWidth = selected ? 3.4 : 2.3;
      ctx.beginPath();
      ctx.moveTo(-8, -8);
      ctx.lineTo(6, 0);
      ctx.lineTo(-8, 8);
      ctx.stroke();
      ctx.restore();
    });
  }

  private drawWalls(ctx: CanvasRenderingContext2D): void {
    this.arena.walls.forEach((wall, idx) => {
      const selected = this.isSelected('wall', idx);
      const hovered = this.isHovered('wall', idx);
      this.drawSingleWall(ctx, wall, selected, hovered);

      if (selected) {
        const r = Math.max(7, 7 / this.zoom);
        for (const pt of [wall.a, wall.b]) {
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, r, 0, Math.PI * 2);
          ctx.fillStyle = '#ffffff';
          ctx.fill();
          ctx.strokeStyle = '#38e8ff';
          ctx.lineWidth = 2.5 / this.zoom;
          ctx.stroke();
        }
      }
    });
  }

  private drawSingleWall(
    ctx: CanvasRenderingContext2D,
    wall: WallSegment,
    selected: boolean,
    hovered: boolean,
    isPreview = false
  ): void {
    const eraseTint = this.tool === 'eraser' && hovered;
    ctx.save();
    ctx.lineCap = 'round';
    if (isPreview) ctx.globalAlpha = 0.8;

    if (wall.kind === 'safe') {
      ctx.strokeStyle = eraseTint
        ? 'rgba(255, 59, 92, 0.45)'
        : selected
        ? 'rgba(255, 255, 255, 0.4)'
        : 'rgba(56, 232, 255, 0.22)';
      ctx.lineWidth = selected ? 14 : 10;
      ctx.beginPath();
      ctx.moveTo(wall.a.x, wall.a.y);
      ctx.lineTo(wall.b.x, wall.b.y);
      ctx.stroke();

      ctx.strokeStyle = eraseTint ? '#ff3b5c' : selected ? '#ffffff' : hovered ? '#9af4ff' : '#42dcff';
      ctx.lineWidth = selected ? 4 : 3.2;
      ctx.beginPath();
      ctx.moveTo(wall.a.x, wall.a.y);
      ctx.lineTo(wall.b.x, wall.b.y);
      ctx.stroke();
    } else {
      const dx = wall.b.x - wall.a.x;
      const dy = wall.b.y - wall.a.y;
      const segLen = Math.hypot(dx, dy);
      if (segLen < 1) {
        ctx.restore();
        return;
      }
      const tx = dx / segLen;
      const ty = dy / segLen;
      const side = wall.spikeSide ?? 1;
      const nx = -ty * side;
      const ny = tx * side;

      ctx.strokeStyle = selected ? 'rgba(255, 255, 255, 0.36)' : 'rgba(255, 59, 92, 0.34)';
      ctx.lineWidth = selected ? 15 : 11;
      ctx.beginPath();
      ctx.moveTo(wall.a.x, wall.a.y);
      ctx.lineTo(wall.b.x, wall.b.y);
      ctx.stroke();

      // Drawn spikes pointing precisely along (nx, ny), matching GameRenderer
      const spacing = 24;
      const count = Math.max(2, Math.floor(segLen / spacing));
      const spikeH = 18;
      const halfBase = Math.min(9, (segLen / count) * 0.42);

      ctx.fillStyle = selected ? '#ff9eb0' : '#ff3b5c';
      ctx.strokeStyle = '#ff99ac';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      for (let i = 0; i < count; i++) {
        const tm = (i + 0.5) / count;
        const bx = wall.a.x + dx * tm;
        const by = wall.a.y + dy * tm;
        ctx.moveTo(bx - tx * halfBase, by - ty * halfBase);
        ctx.lineTo(bx + nx * spikeH, by + ny * spikeH);
        ctx.lineTo(bx + tx * halfBase, by + ty * halfBase);
      }
      ctx.fill();
      ctx.stroke();

      ctx.strokeStyle = selected ? '#ffffff' : '#ff3b5c';
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.moveTo(wall.a.x, wall.a.y);
      ctx.lineTo(wall.b.x, wall.b.y);
      ctx.stroke();

      // Normal direction cue arrow when selected or previewing
      if (selected || isPreview) {
        const mx = (wall.a.x + wall.b.x) * 0.5;
        const my = (wall.a.y + wall.b.y) * 0.5;
        ctx.strokeStyle = '#ffd166';
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.moveTo(mx, my);
        ctx.lineTo(mx + nx * 38, my + ny * 38);
        ctx.stroke();
      }
    }

    ctx.restore();
  }

  private drawHubs(ctx: CanvasRenderingContext2D): void {
    this.arena.hubs.forEach((hub, idx) => {
      const selected = this.isSelected('hub', idx);
      const hovered = this.isHovered('hub', idx);
      this.drawSingleHub(ctx, hub.pos, hub.radius, hub.latchRadius, hub.type, selected, hovered);
    });
  }

  private drawSingleHub(
    ctx: CanvasRenderingContext2D,
    pos: Vec2,
    radius: number,
    latchRadius: number,
    type: HubType,
    selected: boolean,
    hovered: boolean,
    isPreview = false
  ): void {
    const eraseTint = this.tool === 'eraser' && hovered;
    const color = eraseTint
      ? '#ff3b5c'
      : type === 'capacitor'
      ? '#ffd166'
      : type === 'elastic'
      ? '#ff3cac'
      : '#38e8ff';
    const label = type === 'capacitor' ? 'CAP' : type === 'elastic' ? 'ELA' : 'STD';

    ctx.save();
    if (isPreview) ctx.globalAlpha = 0.72;

    // Dashed Latch Radius circle (340px default) — signature blueprint sightline!
    ctx.beginPath();
    ctx.arc(pos.x, pos.y, latchRadius, 0, Math.PI * 2);
    ctx.strokeStyle = selected
      ? color
      : hovered
      ? `${color}aa`
      : type === 'capacitor'
      ? 'rgba(255, 209, 102, 0.25)'
      : type === 'elastic'
      ? 'rgba(255, 60, 172, 0.25)'
      : 'rgba(56, 232, 255, 0.24)';
    ctx.lineWidth = selected ? 2.4 / this.zoom : 1.5 / this.zoom;
    ctx.setLineDash([12 / this.zoom, 9 / this.zoom]);
    ctx.stroke();
    ctx.setLineDash([]);

    // Soft inner latch fill on hover/select/preview
    if (selected || isPreview) {
      ctx.fillStyle = `${color}12`;
      ctx.fill();
    }

    // Pulsing outer ring around core
    const pulse = 1 + 0.08 * Math.sin(this.animTime * 4 + pos.x * 0.01);
    ctx.beginPath();
    ctx.arc(pos.x, pos.y, radius * 1.45 * pulse, 0, Math.PI * 2);
    ctx.strokeStyle = `${color}55`;
    ctx.lineWidth = 2.5;
    ctx.stroke();

    // Hub Core
    ctx.beginPath();
    ctx.arc(pos.x, pos.y, radius, 0, Math.PI * 2);
    ctx.fillStyle = '#071429';
    ctx.fill();
    ctx.strokeStyle = selected ? '#ffffff' : color;
    ctx.lineWidth = selected ? 4 : 3.2;
    ctx.stroke();

    // Inner core node
    ctx.beginPath();
    ctx.arc(pos.x, pos.y, radius * 0.4, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();

    // CAD tag
    ctx.fillStyle = color;
    ctx.font = '700 11px Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.fillText(label, pos.x, pos.y + radius + 16);

    ctx.restore();
  }

  private drawBoostRings(ctx: CanvasRenderingContext2D): void {
    this.arena.boostRings.forEach((ring, idx) => {
      const selected = this.isSelected('boostRing', idx);
      const hovered = this.isHovered('boostRing', idx);
      this.drawSingleBoostRing(ctx, ring.pos, ring.angle, ring.radius, selected, hovered);
    });
  }

  private drawSingleBoostRing(
    ctx: CanvasRenderingContext2D,
    pos: Vec2,
    angle: number,
    radius: number,
    selected: boolean,
    hovered: boolean,
    isPreview = false
  ): void {
    const eraseTint = this.tool === 'eraser' && hovered;
    const primary = eraseTint ? '#ff3b5c' : selected ? '#ffffff' : '#38e8ff';
    const accent = eraseTint ? '#ff3b5c' : '#ffd166';

    ctx.save();
    ctx.translate(pos.x, pos.y);
    ctx.rotate(angle);
    if (isPreview) ctx.globalAlpha = 0.78;

    // Aura ellipse
    ctx.beginPath();
    ctx.ellipse(0, 0, radius * 0.5, radius + 6, 0, 0, Math.PI * 2);
    ctx.fillStyle = eraseTint ? 'rgba(255,59,92,0.2)' : 'rgba(56, 232, 255, 0.14)';
    ctx.fill();

    // Portal ring
    ctx.beginPath();
    ctx.ellipse(0, 0, radius * 0.42, radius, 0, 0, Math.PI * 2);
    ctx.strokeStyle = primary;
    ctx.lineWidth = selected ? 4.5 : 3.6;
    ctx.stroke();

    // Forward launch arrow vector
    ctx.strokeStyle = accent;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(-8, 0);
    ctx.lineTo(radius + 34, 0);
    ctx.moveTo(radius + 20, -11);
    ctx.lineTo(radius + 36, 0);
    ctx.lineTo(radius + 20, 11);
    ctx.stroke();

    // Animated slipstream chevron
    const drift = ((this.animTime * 48) % 24) - 6;
    ctx.strokeStyle = 'rgba(255, 209, 102, 0.75)';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(radius * 0.45 + drift, -radius * 0.34);
    ctx.lineTo(radius * 0.8 + drift, 0);
    ctx.lineTo(radius * 0.45 + drift, radius * 0.34);
    ctx.stroke();

    // Draggable aim handle when selected
    if (selected) {
      ctx.beginPath();
      ctx.arc(radius + 44, 0, Math.max(8, 7 / this.zoom), 0, Math.PI * 2);
      ctx.fillStyle = '#ffd166';
      ctx.fill();
      ctx.strokeStyle = '#04101e';
      ctx.lineWidth = 2 / this.zoom;
      ctx.stroke();
    }

    ctx.restore();
  }

  private drawBumpers(ctx: CanvasRenderingContext2D): void {
    this.arena.bumpers.forEach((b, idx) => {
      const selected = this.isSelected('bumper', idx);
      const hovered = this.isHovered('bumper', idx);
      this.drawSingleBumper(ctx, b.pos, b.radius, selected, hovered);
    });
  }

  private drawSingleBumper(
    ctx: CanvasRenderingContext2D,
    pos: Vec2,
    radius: number,
    selected: boolean,
    hovered: boolean,
    isPreview = false
  ): void {
    const eraseTint = this.tool === 'eraser' && hovered;
    ctx.save();
    if (isPreview) ctx.globalAlpha = 0.72;

    ctx.beginPath();
    ctx.arc(pos.x, pos.y, radius + 5, 0, Math.PI * 2);
    ctx.fillStyle = eraseTint ? 'rgba(255,59,92,0.22)' : 'rgba(255, 60, 172, 0.16)';
    ctx.fill();

    ctx.beginPath();
    ctx.arc(pos.x, pos.y, radius, 0, Math.PI * 2);
    ctx.fillStyle = '#120b24';
    ctx.fill();
    ctx.strokeStyle = eraseTint ? '#ff3b5c' : selected ? '#ffffff' : '#ff3cac';
    ctx.lineWidth = selected ? 4.2 : 3.2;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(pos.x, pos.y, radius * 0.56, 0, Math.PI * 2);
    ctx.strokeStyle = eraseTint ? '#ff3b5c' : '#38e8ff';
    ctx.lineWidth = 2.4;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(pos.x, pos.y, radius * 0.22, 0, Math.PI * 2);
    ctx.fillStyle = '#ffd166';
    ctx.fill();

    ctx.restore();
  }

  private drawPrisms(ctx: CanvasRenderingContext2D): void {
    this.arena.prisms.forEach((p, idx) => {
      const selected = this.isSelected('prism', idx);
      const hovered = this.isHovered('prism', idx);
      this.drawSinglePrism(ctx, p.pos, p.radius, selected, hovered);
    });
  }

  private drawSinglePrism(
    ctx: CanvasRenderingContext2D,
    pos: Vec2,
    radius: number,
    selected: boolean,
    hovered: boolean,
    isPreview = false
  ): void {
    const eraseTint = this.tool === 'eraser' && hovered;
    ctx.save();
    ctx.translate(pos.x, pos.y);
    ctx.rotate(this.animTime * 0.45);
    if (isPreview) ctx.globalAlpha = 0.75;

    ctx.beginPath();
    const sides = 6;
    for (let i = 0; i < sides; i++) {
      const a = (i * Math.PI * 2) / sides;
      const rx = Math.cos(a) * radius;
      const ry = Math.sin(a) * radius;
      if (i === 0) ctx.moveTo(rx, ry);
      else ctx.lineTo(rx, ry);
    }
    ctx.closePath();
    ctx.fillStyle = eraseTint ? 'rgba(255,59,92,0.3)' : 'rgba(255, 60, 172, 0.24)';
    ctx.fill();
    ctx.strokeStyle = eraseTint ? '#ff3b5c' : selected ? '#ffffff' : '#ff69d4';
    ctx.lineWidth = selected ? 3.8 : 2.6;
    ctx.stroke();

    // Inner diamond refraction facet
    ctx.beginPath();
    ctx.moveTo(0, -radius * 0.56);
    ctx.lineTo(radius * 0.56, 0);
    ctx.lineTo(0, radius * 0.56);
    ctx.lineTo(-radius * 0.56, 0);
    ctx.closePath();
    ctx.strokeStyle = '#38e8ff';
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.restore();
  }

  private drawShards(ctx: CanvasRenderingContext2D): void {
    this.arena.shards.forEach((s, idx) => {
      const selected = this.isSelected('shard', idx);
      const hovered = this.isHovered('shard', idx);
      this.drawSingleShard(ctx, s.pos, s.color, selected, hovered);
    });
  }

  private drawSingleShard(
    ctx: CanvasRenderingContext2D,
    pos: Vec2,
    color: string,
    selected: boolean,
    hovered: boolean,
    isPreview = false
  ): void {
    const eraseTint = this.tool === 'eraser' && hovered;
    const c = eraseTint ? '#ff3b5c' : color;
    const r = selected ? 13 : 10.5;
    ctx.save();
    ctx.translate(pos.x, pos.y);
    if (isPreview) ctx.globalAlpha = 0.85;

    ctx.beginPath();
    ctx.moveTo(0, -r * 1.25);
    ctx.lineTo(r * 0.9, 0);
    ctx.lineTo(0, r * 1.25);
    ctx.lineTo(-r * 0.9, 0);
    ctx.closePath();
    ctx.fillStyle = c;
    ctx.fill();
    ctx.strokeStyle = selected ? '#ffffff' : '#04101e';
    ctx.lineWidth = selected ? 2.6 : 1.6;
    ctx.stroke();

    ctx.restore();
  }

  private drawSpawn(ctx: CanvasRenderingContext2D): void {
    const selected = this.isSelected('spawn');
    const hovered = this.isHovered('spawn');
    this.drawSingleSpawn(ctx, this.arena.spawn, this.arena.spawnAngle, selected, hovered);
  }

  private drawSingleSpawn(
    ctx: CanvasRenderingContext2D,
    pos: Vec2,
    angle: number,
    selected: boolean,
    hovered: boolean,
    isPreview = false
  ): void {
    ctx.save();
    ctx.translate(pos.x, pos.y);
    if (isPreview) ctx.globalAlpha = 0.78;

    // Dashed Launch Trajectory Ray
    ctx.save();
    ctx.rotate(angle);
    ctx.strokeStyle = 'rgba(125, 255, 179, 0.78)';
    ctx.lineWidth = 2.6;
    ctx.setLineDash([10, 7]);
    ctx.beginPath();
    ctx.moveTo(22, 0);
    ctx.lineTo(190, 0);
    ctx.stroke();
    ctx.setLineDash([]);

    // Arrowhead on ray
    ctx.beginPath();
    ctx.moveTo(176, -9);
    ctx.lineTo(194, 0);
    ctx.lineTo(176, 9);
    ctx.stroke();

    // Drone chevron body
    ctx.beginPath();
    ctx.moveTo(22, 0);
    ctx.lineTo(-14, -14);
    ctx.lineTo(-7, 0);
    ctx.lineTo(-14, 14);
    ctx.closePath();
    ctx.fillStyle = '#08221d';
    ctx.fill();
    ctx.strokeStyle = selected ? '#ffffff' : hovered ? '#b8ffd6' : '#7dffb3';
    ctx.lineWidth = selected ? 3.8 : 3;
    ctx.stroke();

    if (selected) {
      ctx.beginPath();
      ctx.arc(96, 0, Math.max(8, 7 / this.zoom), 0, Math.PI * 2);
      ctx.fillStyle = '#7dffb3';
      ctx.fill();
      ctx.strokeStyle = '#04101e';
      ctx.lineWidth = 2 / this.zoom;
      ctx.stroke();
    }
    ctx.restore();

    // Spawn ring + badge
    ctx.beginPath();
    ctx.arc(0, 0, 28, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(125, 255, 179, 0.38)';
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.fillStyle = '#7dffb3';
    ctx.font = '700 11px Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.fillText('SPAWN', 0, 44);

    ctx.restore();
  }

  private drawActiveToolOverlays(ctx: CanvasRenderingContext2D): void {
    const snapped = this.snapPoint(this.mouseWorld);

    // 1. Wall Chain rubber-band preview
    if ((this.tool === 'wall-safe' || this.tool === 'wall-hazard') && this.activeChain.length > 0) {
      const last = this.activeChain[this.activeChain.length - 1];
      const previewSeg: WallSegment = {
        a: last,
        b: snapped,
        kind: this.tool === 'wall-hazard' ? 'hazard' : 'safe',
        spikeSide: this.wallSpikeSide,
      };
      this.drawSingleWall(ctx, previewSeg, false, false, true);

      // Length CAD badge
      const segLen = Math.round(dist(last, snapped));
      ctx.save();
      ctx.fillStyle = '#ffd166';
      ctx.font = `700 ${Math.round(12 / this.zoom)}px Consolas, monospace`;
      ctx.fillText(`${segLen}px`, (last.x + snapped.x) * 0.5 + 10 / this.zoom, (last.y + snapped.y) * 0.5 - 10 / this.zoom);
      ctx.restore();
    }

    // 2. Mag-Rail Curve live Catmull-Rom preview
    if (this.tool === 'mag-rail' && this.activeRailControls.length > 0) {
      const ptsWithCursor = this.mouseInCanvas
        ? [...this.activeRailControls, snapped]
        : [...this.activeRailControls];
      if (ptsWithCursor.length >= 2) {
        const smooth = sampleCatmullRom(ptsWithCursor, 8);
        this.drawSingleMagRail(ctx, smooth, 34, this.defaultRailColor, false, false, true);
      }
      // Control pins
      const pinR = Math.max(6, 6 / this.zoom);
      this.activeRailControls.forEach((pt, idx) => {
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, pinR, 0, Math.PI * 2);
        ctx.fillStyle = idx === 0 ? '#7dffb3' : '#ffd166';
        ctx.fill();
        ctx.strokeStyle = '#04101e';
        ctx.lineWidth = 2 / this.zoom;
        ctx.stroke();
      });
    }

    // 2b. Master Flow Path live sketching preview
    if (this.tool === 'flow-path' && this.activeFlowControls.length > 0) {
      const ptsWithCursor = this.mouseInCanvas
        ? [...this.activeFlowControls, snapped]
        : [...this.activeFlowControls];
      if (ptsWithCursor.length >= 2) {
        const previewPts = this.flowSmoothCurve
          ? sampleCatmullRom(ptsWithCursor, 4)
          : ptsWithCursor;
        this.drawFlowRibbon(ctx, previewPts, false, false, -1, true);
      }
      const pinR = Math.max(6.5, 6 / this.zoom);
      this.activeFlowControls.forEach((pt, idx) => {
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, pinR, 0, Math.PI * 2);
        ctx.fillStyle = idx === 0 ? '#7dffb3' : '#ffd166';
        ctx.fill();
        ctx.strokeStyle = '#04101e';
        ctx.lineWidth = 2 / this.zoom;
        ctx.stroke();
      });
    }

    // 3. Boost Ring drag-aim preview
    if (this.drag?.kind === 'place-ring') {
      this.drawSingleBoostRing(ctx, this.drag.origin, this.drag.angle, 44, false, false, true);
      ctx.save();
      ctx.fillStyle = '#ffd166';
      ctx.font = `700 ${Math.round(12 / this.zoom)}px Consolas, monospace`;
      ctx.fillText(`${normalizeDeg(this.drag.angle)}°`, this.drag.origin.x + 52, this.drag.origin.y - 24);
      ctx.restore();
      return;
    }

    // 4. Spawn drag-aim preview
    if (this.drag?.kind === 'place-spawn') {
      this.drawSingleSpawn(ctx, this.drag.origin, this.drag.angle, false, false, true);
      return;
    }

    // 5. Arc Shard Brush live preview
    if (this.drag?.kind === 'arc-brush') {
      const preview = this.computeArcBrushPreview(this.drag);
      ctx.save();
      // Orbit construction ring
      ctx.beginPath();
      ctx.arc(this.drag.center.x, this.drag.center.y, this.drag.radius, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(255, 209, 102, 0.36)';
      ctx.lineWidth = 1.6 / this.zoom;
      ctx.setLineDash([8 / this.zoom, 7 / this.zoom]);
      ctx.stroke();
      ctx.setLineDash([]);

      // Active arc curve highlight
      const ccw = preview.endRad < preview.startRad;
      ctx.beginPath();
      ctx.arc(this.drag.center.x, this.drag.center.y, this.drag.radius, preview.startRad, preview.endRad, ccw);
      ctx.strokeStyle = 'rgba(56, 232, 255, 0.72)';
      ctx.lineWidth = 3 / this.zoom;
      ctx.stroke();

      // Center pin
      ctx.beginPath();
      ctx.arc(this.drag.center.x, this.drag.center.y, 7 / this.zoom, 0, Math.PI * 2);
      ctx.fillStyle = '#ffd166';
      ctx.fill();

      // Preview shards
      for (const s of preview.shards) {
        this.drawSingleShard(ctx, s.pos, s.color, false, false, true);
      }

      // Preview guides
      if (this.arcIncludeGuides) {
        for (const g of preview.guides) {
          ctx.save();
          ctx.translate(g.pos.x, g.pos.y);
          ctx.rotate(g.angle);
          ctx.strokeStyle = 'rgba(255, 209, 102, 0.85)';
          ctx.lineWidth = 2.4;
          ctx.beginPath();
          ctx.moveTo(-8, -8);
          ctx.lineTo(6, 0);
          ctx.lineTo(-8, 8);
          ctx.stroke();
          ctx.restore();
        }
      }

      // Readout badge
      ctx.fillStyle = '#ffd166';
      ctx.font = `700 ${Math.round(13 / this.zoom)}px Consolas, monospace`;
      ctx.textAlign = 'center';
      ctx.fillText(
        `R:${Math.round(this.drag.radius)}px · ${preview.shards.length} SHARDS`,
        this.drag.center.x,
        this.drag.center.y - this.drag.radius - 18 / this.zoom
      );
      ctx.restore();
      return;
    }

    // 6. Idle ghost placement preview under cursor
    if (!this.mouseInCanvas || this.panning || this.drag) return;

    switch (this.tool) {
      case 'hub':
        this.drawSingleHub(
          ctx,
          snapped,
          this.hubPlacementType === 'capacitor' ? 26 : 24,
          340,
          this.hubPlacementType,
          false,
          false,
          true
        );
        break;
      case 'bumper':
        this.drawSingleBumper(ctx, snapped, 34, false, false, true);
        break;
      case 'boost-ring':
        this.drawSingleBoostRing(ctx, snapped, 0, 44, false, false, true);
        break;
      case 'prism':
        this.drawSinglePrism(ctx, snapped, 25, false, false, true);
        break;
      case 'shard':
        this.drawSingleShard(
          ctx,
          snapped,
          SHARD_PALETTE[this.shardColorCursor % SHARD_PALETTE.length],
          false,
          false,
          true
        );
        break;
      case 'spawn':
        this.drawSingleSpawn(ctx, snapped, this.arena.spawnAngle, false, false, true);
        break;
      case 'wall-safe':
      case 'wall-hazard':
      case 'mag-rail':
      case 'flow-path': {
        ctx.save();
        ctx.beginPath();
        ctx.arc(snapped.x, snapped.y, 6 / this.zoom, 0, Math.PI * 2);
        ctx.fillStyle =
          this.tool === 'wall-hazard'
            ? '#ff3b5c'
            : this.tool === 'flow-path'
            ? '#ffd166'
            : '#38e8ff';
        ctx.fill();
        ctx.restore();
        break;
      }
      case 'arc-brush': {
        // Highlight nearby hub snap magnet
        let target = snapped;
        let snappedHub = false;
        for (const h of this.arena.hubs) {
          if (dist(this.mouseWorld, h.pos) <= h.radius + 54) {
            target = h.pos;
            snappedHub = true;
            break;
          }
        }
        ctx.save();
        ctx.beginPath();
        ctx.arc(target.x, target.y, snappedHub ? 48 : 26, 0, Math.PI * 2);
        ctx.strokeStyle = snappedHub ? '#ffd166' : 'rgba(255, 209, 102, 0.5)';
        ctx.lineWidth = 2 / this.zoom;
        ctx.setLineDash([6 / this.zoom, 5 / this.zoom]);
        ctx.stroke();
        ctx.restore();
        break;
      }
    }
  }
}
