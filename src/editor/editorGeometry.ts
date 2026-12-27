import { clamp, dist, type Vec2 } from '../core/math';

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

export const SHARD_PALETTE = ['#38e8ff', '#7dffb3', '#ffd166', '#ff3cac', '#a78bfa'];
export const RAIL_COLORS = ['#38e8ff', '#ff3cac', '#ffd166', '#7dffb3', '#a78bfa'];
export const MAX_HISTORY = 40;
export const GRID_STEP = 40;

export interface ToolMeta {
  id: EditorTool;
  label: string;
  hotkey: string;
  icon: string;
  accent?: 'tool-hazard' | 'tool-gold' | 'tool-magenta';
  hint: string;
}

export const TOOLS: ToolMeta[] = [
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

export function uniqueId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

export function sampleCatmullRom(controls: Vec2[], stepsPerSpan = 8): Vec2[] {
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

export function samplePolylinePoints(points: Vec2[], count: number): Vec2[] {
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

export function normalizeDeg(rad: number): number {
  let deg = Math.round((rad * 180) / Math.PI);
  while (deg > 180) deg -= 360;
  while (deg <= -180) deg += 360;
  return deg;
}
