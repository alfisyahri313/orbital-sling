import type {
  ArenaDefinition,
  BoostRing,
  Bumper,
  GuideChevron,
  Hub,
  HubType,
  MagRail,
  PrismTarget,
  Shard,
  ThemeId,
  WallKind,
  WallSegment,
} from '../core/types';
import type { Vec2 } from '../core/math';
import { TOY_ARENAS } from '../levels/arenas';
import { DEFAULT_THEME_ID, isValidThemeId } from '../themes/themes';

export const CUSTOM_ARENAS_STORAGE_KEY = 'orbital-sling-custom-arenas-v1';

const SHARD_PALETTE = ['#38e8ff', '#7dffb3', '#ffd166', '#ff3cac', '#a78bfa'];

export function isBuiltInArenaId(id: string): boolean {
  return TOY_ARENAS.some((arena) => arena.id === id);
}

export function generateCustomArenaId(): string {
  const ts = Date.now().toString(36);
  const rand = Math.random().toString(36).slice(2, 7);
  return `custom-${ts}-${rand}`;
}

function cloneVec(v: Vec2): Vec2 {
  return { x: v.x, y: v.y };
}

export function deepCopyArena(arena: ArenaDefinition): ArenaDefinition {
  return {
    id: arena.id,
    name: arena.name,
    subtitle: arena.subtitle ?? '',
    themeId: isValidThemeId(arena.themeId) ? arena.themeId : DEFAULT_THEME_ID,
    bounds: { ...arena.bounds },
    spawn: cloneVec(arena.spawn),
    spawnAngle: arena.spawnAngle,
    parTimeSec: arena.parTimeSec,
    hubs: arena.hubs.map((h) => ({
      id: h.id,
      pos: cloneVec(h.pos),
      radius: h.radius,
      latchRadius: h.latchRadius,
      ...(h.orbitRadius !== undefined ? { orbitRadius: h.orbitRadius } : {}),
      type: h.type,
    })),
    walls: arena.walls.map((w) => ({
      a: cloneVec(w.a),
      b: cloneVec(w.b),
      kind: w.kind,
      ...(w.spikeSide !== undefined ? { spikeSide: w.spikeSide } : {}),
    })),
    bumpers: arena.bumpers.map((b) => ({
      id: b.id,
      pos: cloneVec(b.pos),
      radius: b.radius,
    })),
    magRails: (arena.magRails ?? []).map((r) => ({
      id: r.id,
      points: r.points.map(cloneVec),
      boostSpeed: r.boostSpeed,
      width: r.width,
      ...(r.color ? { color: r.color } : {}),
    })),
    boostRings: (arena.boostRings ?? []).map((br) => ({
      id: br.id,
      pos: cloneVec(br.pos),
      angle: br.angle,
      radius: br.radius,
      boostSpeed: br.boostSpeed,
    })),
    prisms: (arena.prisms ?? []).map((p) => ({
      id: p.id,
      pos: cloneVec(p.pos),
      radius: p.radius,
    })),
    ...(arena.magnets && arena.magnets.length > 0
      ? {
          magnets: arena.magnets.map((m) => ({
            id: m.id,
            pos: cloneVec(m.pos),
            radius: m.radius,
            durationSec: m.durationSec,
          })),
        }
      : {}),
    shards: arena.shards.map((s) => ({
      id: s.id,
      pos: cloneVec(s.pos),
      color: s.color,
      value: s.value,
    })),
    guides: (arena.guides ?? []).map((g) => ({
      pos: cloneVec(g.pos),
      angle: g.angle,
    })),
    ...(arena.flowPath && arena.flowPath.length > 0
      ? { flowPath: arena.flowPath.map(cloneVec) }
      : {}),
    ...(arena.flowStages && arena.flowStages.length > 0
      ? { flowStages: arena.flowStages.map((st) => ({ ...st })) }
      : {}),
  };
}

export function cloneArena(arena: ArenaDefinition, newName?: string): ArenaDefinition {
  const copy = deepCopyArena(arena);
  copy.id = generateCustomArenaId();
  if (newName !== undefined && newName.trim().length > 0) {
    copy.name = newName.trim();
  }
  copy.bounds = computeArenaBounds(copy);
  return copy;
}

export function computeArenaBounds(arena: ArenaDefinition): {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
} {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  const include = (x: number, y: number, pad = 0): void => {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    if (x - pad < minX) minX = x - pad;
    if (x + pad > maxX) maxX = x + pad;
    if (y - pad < minY) minY = y - pad;
    if (y + pad > maxY) maxY = y + pad;
  };

  include(arena.spawn.x, arena.spawn.y, 120);

  for (const w of arena.walls) {
    include(w.a.x, w.a.y, 40);
    include(w.b.x, w.b.y, 40);
  }
  for (const h of arena.hubs) {
    include(h.pos.x, h.pos.y, Math.max(h.radius + 40, h.latchRadius * 0.45));
  }
  for (const b of arena.bumpers) {
    include(b.pos.x, b.pos.y, b.radius + 40);
  }
  for (const r of arena.magRails ?? []) {
    for (const pt of r.points) {
      include(pt.x, pt.y, r.width + 40);
    }
  }
  for (const br of arena.boostRings ?? []) {
    include(br.pos.x, br.pos.y, br.radius + 40);
  }
  for (const p of arena.prisms ?? []) {
    include(p.pos.x, p.pos.y, p.radius + 40);
  }
  for (const s of arena.shards) {
    include(s.pos.x, s.pos.y, 40);
  }
  for (const g of arena.guides ?? []) {
    include(g.pos.x, g.pos.y, 30);
  }
  for (const fp of arena.flowPath ?? []) {
    include(fp.x, fp.y, 40);
  }

  if (!Number.isFinite(minX) || !Number.isFinite(minY)) {
    return { minX: -1700, minY: -1050, maxX: 1700, maxY: 1050 };
  }

  const margin = 120;
  minX = Math.floor(minX - margin);
  minY = Math.floor(minY - margin);
  maxX = Math.ceil(maxX + margin);
  maxY = Math.ceil(maxY + margin);

  // Ensure a healthy minimum viewport span for compact custom arenas
  const minW = 1200;
  const minH = 800;
  if (maxX - minX < minW) {
    const cx = (minX + maxX) * 0.5;
    minX = Math.floor(cx - minW * 0.5);
    maxX = Math.ceil(cx + minW * 0.5);
  }
  if (maxY - minY < minH) {
    const cy = (minY + maxY) * 0.5;
    minY = Math.floor(cy - minH * 0.5);
    maxY = Math.ceil(cy + minH * 0.5);
  }

  return { minX, minY, maxX, maxY };
}

function sampleCubicBezier(p0: Vec2, p1: Vec2, p2: Vec2, p3: Vec2, steps: number): Vec2[] {
  const pts: Vec2[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const u = 1 - t;
    const uu = u * u;
    const tt = t * t;
    pts.push({
      x: Math.round(uu * u * p0.x + 3 * uu * t * p1.x + 3 * u * tt * p2.x + tt * t * p3.x),
      y: Math.round(uu * u * p0.y + 3 * uu * t * p1.y + 3 * u * tt * p2.y + tt * t * p3.y),
    });
  }
  return pts;
}

export function createBlankArena(
  name = 'Custom Blueprint',
  themeId: ThemeId = DEFAULT_THEME_ID
): ArenaDefinition {
  // Spacious 3400 x 2100 open octagon sandbox ready to sculpt immediately
  const halfW = 1700;
  const halfH = 1050;
  const chamfer = 240;

  const octagon: Vec2[] = [
    { x: -halfW + chamfer, y: -halfH },
    { x: halfW - chamfer, y: -halfH },
    { x: halfW, y: -halfH + chamfer },
    { x: halfW, y: halfH - chamfer },
    { x: halfW - chamfer, y: halfH },
    { x: -halfW + chamfer, y: halfH },
    { x: -halfW, y: halfH - chamfer },
    { x: -halfW, y: -halfH + chamfer },
  ];

  const walls: WallSegment[] = octagon.map((a, idx) => ({
    a,
    b: octagon[(idx + 1) % octagon.length],
    kind: 'safe',
  }));

  const hubA: Omit<Hub, 'charge' | 'pulseAnim'> = {
    id: 'hub_starter_1',
    pos: { x: -560, y: -160 },
    radius: 24,
    latchRadius: 340,
    type: 'standard',
  };
  const hubB: Omit<Hub, 'charge' | 'pulseAnim'> = {
    id: 'hub_starter_2',
    pos: { x: 560, y: 120 },
    radius: 26,
    latchRadius: 340,
    type: 'capacitor',
  };

  const starterRail: MagRail = {
    id: 'rail_starter_1',
    points: sampleCubicBezier(
      { x: -1360, y: 200 },
      { x: -1400, y: -440 },
      { x: -920, y: -780 },
      { x: -240, y: -760 },
      10
    ),
    boostSpeed: 1120,
    width: 34,
    color: '#38e8ff',
  };

  // 5 starter shards arcing cleanly around starter hub 1
  const shards: Omit<Shard, 'collected' | 'collectAnim'>[] = [];
  const guides: GuideChevron[] = [];
  const startRad = (-155 * Math.PI) / 180;
  const endRad = (25 * Math.PI) / 180;
  const arcR = 200;

  for (let i = 0; i < 5; i++) {
    const t = i / 4;
    const angle = startRad + (endRad - startRad) * t;
    shards.push({
      id: `shard_starter_${i}`,
      pos: {
        x: Math.round(hubA.pos.x + Math.cos(angle) * arcR),
        y: Math.round(hubA.pos.y + Math.sin(angle) * arcR),
      },
      color: SHARD_PALETTE[i % SHARD_PALETTE.length],
      value: 25,
    });
    guides.push({
      pos: {
        x: Math.round(hubA.pos.x + Math.cos(angle) * (arcR + 32)),
        y: Math.round(hubA.pos.y + Math.sin(angle) * (arcR + 32)),
      },
      angle: angle + Math.PI / 2,
    });
  }

  // Starter golden flow trajectory loop connecting Spawn -> Mag-Rail -> Hub 1 -> Hub 2 -> return sweep
  const flowPath: Vec2[] = [
    ...sampleCubicBezier(
      { x: -1080, y: 260 },
      { x: -1360, y: 200 },
      { x: -1400, y: -440 },
      { x: -920, y: -780 },
      6
    ),
    ...sampleCubicBezier(
      { x: -920, y: -780 },
      { x: -320, y: -820 },
      { x: 460, y: -540 },
      { x: 860, y: 120 },
      6
    ).slice(1),
    ...sampleCubicBezier(
      { x: 860, y: 120 },
      { x: 760, y: 660 },
      { x: -420, y: 740 },
      { x: -1040, y: 340 },
      6
    ).slice(1),
  ];

  const arena: ArenaDefinition = {
    id: generateCustomArenaId(),
    name: name.trim() || 'Custom Blueprint',
    subtitle: 'Custom arena crafted in the Orbital Sling Level Designer',
    themeId: isValidThemeId(themeId) ? themeId : DEFAULT_THEME_ID,
    bounds: { minX: -1820, minY: -1170, maxX: 1820, maxY: 1170 },
    spawn: { x: -1080, y: 260 },
    spawnAngle: -0.78,
    parTimeSec: 32,
    hubs: [hubA, hubB],
    walls,
    bumpers: [],
    magRails: [starterRail],
    boostRings: [],
    prisms: [],
    shards,
    guides,
    flowPath,
  };

  arena.bounds = computeArenaBounds(arena);
  return arena;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readNum(val: unknown, fallback: number): number {
  return typeof val === 'number' && Number.isFinite(val) ? val : fallback;
}

function readVec2(val: unknown): Vec2 | null {
  if (!isRecord(val)) return null;
  const x = val.x;
  const y = val.y;
  if (typeof x !== 'number' || typeof y !== 'number' || !Number.isFinite(x) || !Number.isFinite(y)) {
    return null;
  }
  return { x, y };
}

function sanitizeHubType(val: unknown): HubType {
  if (val === 'capacitor' || val === 'elastic' || val === 'standard') return val;
  return 'standard';
}

function sanitizeWallKind(val: unknown): WallKind {
  return val === 'hazard' ? 'hazard' : 'safe';
}

export function sanitizeArena(raw: unknown, ensureCustomId = false): ArenaDefinition {
  if (!isRecord(raw)) {
    throw new Error('Arena JSON must be an object.');
  }

  const rawId = typeof raw.id === 'string' && raw.id.trim().length > 0 ? raw.id.trim() : generateCustomArenaId();
  const id = ensureCustomId && isBuiltInArenaId(rawId) ? generateCustomArenaId() : rawId;
  const name = typeof raw.name === 'string' && raw.name.trim().length > 0 ? raw.name.trim() : 'Imported Blueprint';
  const subtitle = typeof raw.subtitle === 'string' ? raw.subtitle : 'Custom Orbital Sling blueprint';
  const themeId: ThemeId = isValidThemeId(raw.themeId) ? raw.themeId : DEFAULT_THEME_ID;
  const spawn = readVec2(raw.spawn) ?? { x: -600, y: 200 };
  const spawnAngle = readNum(raw.spawnAngle, -0.5);
  const parTimeSec = Math.max(5, Math.min(600, Math.round(readNum(raw.parTimeSec, 35))));

  const hubs: Omit<Hub, 'charge' | 'pulseAnim'>[] = [];
  if (Array.isArray(raw.hubs)) {
    raw.hubs.forEach((item, idx) => {
      if (!isRecord(item)) return;
      const pos = readVec2(item.pos);
      if (!pos) return;
      hubs.push({
        id: typeof item.id === 'string' && item.id ? item.id : `hub_${idx}`,
        pos,
        radius: Math.max(14, Math.min(60, readNum(item.radius, 24))),
        latchRadius: Math.max(120, Math.min(640, readNum(item.latchRadius, 340))),
        type: sanitizeHubType(item.type),
      });
    });
  }

  const walls: WallSegment[] = [];
  if (Array.isArray(raw.walls)) {
    raw.walls.forEach((item) => {
      if (!isRecord(item)) return;
      const a = readVec2(item.a);
      const b = readVec2(item.b);
      if (!a || !b) return;
      const kind = sanitizeWallKind(item.kind);
      const spikeSide: 1 | -1 | undefined =
        item.spikeSide === -1 ? -1 : item.spikeSide === 1 ? 1 : kind === 'hazard' ? 1 : undefined;
      walls.push({ a, b, kind, ...(spikeSide !== undefined ? { spikeSide } : {}) });
    });
  }

  const bumpers: Omit<Bumper, 'hitFlash'>[] = [];
  if (Array.isArray(raw.bumpers)) {
    raw.bumpers.forEach((item, idx) => {
      if (!isRecord(item)) return;
      const pos = readVec2(item.pos);
      if (!pos) return;
      bumpers.push({
        id: typeof item.id === 'string' && item.id ? item.id : `bumper_${idx}`,
        pos,
        radius: Math.max(16, Math.min(80, readNum(item.radius, 34))),
      });
    });
  }

  const magRails: MagRail[] = [];
  if (Array.isArray(raw.magRails)) {
    raw.magRails.forEach((item, idx) => {
      if (!isRecord(item) || !Array.isArray(item.points)) return;
      const points: Vec2[] = [];
      for (const p of item.points) {
        const pt = readVec2(p);
        if (pt) points.push(pt);
      }
      if (points.length < 2) return;
      magRails.push({
        id: typeof item.id === 'string' && item.id ? item.id : `rail_${idx}`,
        points,
        boostSpeed: Math.max(500, Math.min(2200, readNum(item.boostSpeed, 1140))),
        width: Math.max(18, Math.min(72, readNum(item.width, 34))),
        color: typeof item.color === 'string' && item.color ? item.color : '#38e8ff',
      });
    });
  }

  const boostRings: Omit<BoostRing, 'cooldown'>[] = [];
  if (Array.isArray(raw.boostRings)) {
    raw.boostRings.forEach((item, idx) => {
      if (!isRecord(item)) return;
      const pos = readVec2(item.pos);
      if (!pos) return;
      boostRings.push({
        id: typeof item.id === 'string' && item.id ? item.id : `ring_${idx}`,
        pos,
        angle: readNum(item.angle, 0),
        radius: Math.max(24, Math.min(88, readNum(item.radius, 44))),
        boostSpeed: Math.max(600, Math.min(2200, readNum(item.boostSpeed, 1220))),
      });
    });
  }

  const prisms: Omit<PrismTarget, 'destroyed' | 'hitFlash'>[] = [];
  if (Array.isArray(raw.prisms)) {
    raw.prisms.forEach((item, idx) => {
      if (!isRecord(item)) return;
      const pos = readVec2(item.pos);
      if (!pos) return;
      prisms.push({
        id: typeof item.id === 'string' && item.id ? item.id : `prism_${idx}`,
        pos,
        radius: Math.max(14, Math.min(60, readNum(item.radius, 25))),
      });
    });
  }

  const shards: Omit<Shard, 'collected' | 'collectAnim'>[] = [];
  if (Array.isArray(raw.shards)) {
    raw.shards.forEach((item, idx) => {
      if (!isRecord(item)) return;
      const pos = readVec2(item.pos);
      if (!pos) return;
      shards.push({
        id: typeof item.id === 'string' && item.id ? item.id : `shard_${idx}`,
        pos,
        color: typeof item.color === 'string' && item.color ? item.color : SHARD_PALETTE[idx % SHARD_PALETTE.length],
        value: Math.max(5, Math.min(500, Math.round(readNum(item.value, 25)))),
      });
    });
  }

  const guides: GuideChevron[] = [];
  if (Array.isArray(raw.guides)) {
    raw.guides.forEach((item) => {
      if (!isRecord(item)) return;
      const pos = readVec2(item.pos);
      if (!pos) return;
      guides.push({
        pos,
        angle: readNum(item.angle, 0),
      });
    });
  }

  const flowPath: Vec2[] = [];
  if (Array.isArray(raw.flowPath)) {
    for (const item of raw.flowPath) {
      const pt = readVec2(item);
      if (pt) flowPath.push(pt);
    }
  }

  const arena: ArenaDefinition = {
    id,
    name,
    subtitle,
    themeId,
    bounds: { minX: -1700, minY: -1050, maxX: 1700, maxY: 1050 },
    spawn,
    spawnAngle,
    parTimeSec,
    hubs,
    walls,
    bumpers,
    magRails,
    boostRings,
    prisms,
    shards,
    guides,
    ...(flowPath.length >= 2 ? { flowPath } : {}),
  };

  arena.bounds = computeArenaBounds(arena);
  return arena;
}

export function loadCustomArenas(): ArenaDefinition[] {
  try {
    const raw = window.localStorage.getItem(CUSTOM_ARENAS_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const valid: ArenaDefinition[] = [];
    for (const item of parsed) {
      try {
        valid.push(sanitizeArena(item, false));
      } catch {
        // Ignore corrupted entries while preserving healthy maps
      }
    }
    return valid;
  } catch {
    return [];
  }
}

function persistCustomArenas(arenas: ArenaDefinition[]): void {
  try {
    window.localStorage.setItem(CUSTOM_ARENAS_STORAGE_KEY, JSON.stringify(arenas));
  } catch {
    // Storage quota or private mode error — silently ignore
  }
}

export function saveCustomArena(arena: ArenaDefinition): ArenaDefinition[] {
  const clean = deepCopyArena(arena);
  if (!clean.id || isBuiltInArenaId(clean.id)) {
    clean.id = generateCustomArenaId();
  }
  clean.name = clean.name.trim() || 'Custom Blueprint';
  clean.bounds = computeArenaBounds(clean);

  const list = loadCustomArenas();
  const idx = list.findIndex((a) => a.id === clean.id);
  if (idx >= 0) {
    list[idx] = clean;
  } else {
    list.push(clean);
  }
  persistCustomArenas(list);
  return list;
}

export function deleteCustomArena(id: string): ArenaDefinition[] {
  const list = loadCustomArenas().filter((a) => a.id !== id);
  persistCustomArenas(list);
  return list;
}

export function exportArenaJson(arena: ArenaDefinition): void {
  const clean = deepCopyArena(arena);
  clean.bounds = computeArenaBounds(clean);
  const payload = JSON.stringify(clean, null, 2);
  const blob = new Blob([payload], { type: 'application/json' });
  const url = URL.createObjectURL(blob);

  const slug =
    clean.name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'orbital-sling-arena';

  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `${slug}.json`;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function parseArenaJson(raw: string): ArenaDefinition {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error('Invalid JSON syntax in arena file.');
  }

  if (!isRecord(parsed)) {
    throw new Error('Arena JSON must contain a top-level object.');
  }

  const hasGeometry =
    Array.isArray(parsed.walls) ||
    Array.isArray(parsed.hubs) ||
    Array.isArray(parsed.shards) ||
    Array.isArray(parsed.magRails);

  if (!hasGeometry) {
    throw new Error('JSON does not look like an Orbital Sling arena definition.');
  }

  return sanitizeArena(parsed, true);
}
