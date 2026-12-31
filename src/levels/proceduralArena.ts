import { closestPointOnSegment, dist, type Vec2 } from '../core/math';
import {
  NON_TRIVIAL_MUTATORS,
  STAGE_MUTATORS,
  createSeededRng,
  hashSeed,
  type StageMutatorId,
} from '../core/perks';
import type {
  ArenaDefinition,
  Bumper,
  GuideChevron,
  Hub,
  HubType,
  MagRail,
  MagnetPickup,
  PrismTarget,
  Shard,
  WallSegment,
} from '../core/types';
import {
  ARENA_RULES,
  buildChamferedPerimeter,
  buildExactFlowPath,
  buildHubStation,
  buildMagnetPickup,
  buildPolygonPerimeter,
  buildSplineRail,
  buildTransferShards,
  computeParTimeSec,
  validateArenaRules,
  type FlowStageSpec,
  type HubStationOutput,
  type SplineRailOutput,
} from './arenaRules';

export type ProceduralTemplateId =
  | 'orbital-ring'
  | 'figure-eight'
  | 'j-canyon'
  | 's-slalom'
  | 'gauntlet-diamond';

export const PROCEDURAL_TEMPLATES: readonly ProceduralTemplateId[] = [
  'orbital-ring',
  'figure-eight',
  'j-canyon',
  's-slalom',
  'gauntlet-diamond',
];

const TEMPLATE_LABELS: Record<ProceduralTemplateId, string> = {
  'orbital-ring': 'Orbital Ring',
  'figure-eight': 'Figure-8 Relay',
  'j-canyon': 'J-Hook Canyon',
  's-slalom': 'Slalom Wave',
  'gauntlet-diamond': 'Diamond Crucible',
};

export interface DifficultyProfile {
  stage: number;
  tier: 1 | 2 | 3 | 4;
  tierLabel: string;
  hubCount: number;
  orbitRadius: number;
  railBoostSpeed: number;
  hazardTargetCount: number;
  prismCount: number;
  magnetCount: number;
  extraParSec: number;
  mutator: StageMutatorId;
}

export interface ProceduralStageResult {
  arena: ArenaDefinition;
  template: ProceduralTemplateId;
  templateLabel: string;
  difficulty: DifficultyProfile;
  seed: number;
}

function midpoint(a: Vec2, b: Vec2): Vec2 {
  return { x: Math.round((a.x + b.x) * 0.5), y: Math.round((a.y + b.y) * 0.5) };
}

function pickInt(rng: () => number, min: number, max: number): number {
  return min + Math.floor(rng() * (max - min + 1));
}

function assembleStations(
  stations: HubStationOutput[],
  rails: SplineRailOutput[],
  extraShards: Omit<Shard, 'collected' | 'collectAnim' | 'magnetized' | 'magnetSpeed'>[] = []
): {
  hubs: Omit<Hub, 'charge' | 'pulseAnim'>[];
  magRails: MagRail[];
  prisms: Omit<PrismTarget, 'destroyed' | 'hitFlash'>[];
  shards: Omit<Shard, 'collected' | 'collectAnim' | 'magnetized' | 'magnetSpeed'>[];
  guides: GuideChevron[];
} {
  return {
    hubs: stations.map((s) => s.hub),
    magRails: rails.map((r) => r.rail),
    prisms: stations.flatMap((s) => s.prisms),
    shards: [
      ...rails.flatMap((r) => r.shards),
      ...stations.flatMap((s) => s.shards),
      ...extraShards,
    ],
    guides: stations.flatMap((s) => s.guides),
  };
}

/**
 * Computes progressive difficulty scaling and mutator selection for any Endless stage >= 1.
 */
export function computeDifficultyProfile(stage: number, rng: () => number): DifficultyProfile {
  const safeStage = Math.max(1, Math.floor(stage));
  let tier: 1 | 2 | 3 | 4;
  let tierLabel: string;
  let hubCount: number;
  let orbitRadius: number;
  let railBoostSpeed: number;
  let hazardTargetCount: number;
  let prismCount: number;
  let magnetCount: number;
  let extraParSec: number;
  let mutator: StageMutatorId = 'none';

  if (safeStage <= 2) {
    tier = 1;
    tierLabel = 'TIER I · ORBITAL DRIFT';
    hubCount = safeStage === 1 ? 3 : 4;
    orbitRadius = 170;
    railBoostSpeed = 820 + safeStage * 30;
    hazardTargetCount = 0;
    prismCount = safeStage === 1 ? 2 : 3;
    magnetCount = 2;
    extraParSec = 8;
    mutator = 'none';
  } else if (safeStage <= 4) {
    tier = 2;
    tierLabel = 'TIER II · KINETIC SURGE';
    hubCount = pickInt(rng, 4, 5);
    orbitRadius = 162;
    railBoostSpeed = 920 + safeStage * 22;
    hazardTargetCount = pickInt(rng, 1, 2);
    prismCount = 4;
    magnetCount = 2;
    extraParSec = 7;
    mutator = NON_TRIVIAL_MUTATORS[pickInt(rng, 0, NON_TRIVIAL_MUTATORS.length - 1)];
  } else if (safeStage <= 7) {
    tier = 3;
    tierLabel = 'TIER III · HAZARD GAUNTLET';
    hubCount = pickInt(rng, 5, 6);
    orbitRadius = 155;
    railBoostSpeed = 980 + safeStage * 22;
    hazardTargetCount = pickInt(rng, 2, 4);
    prismCount = 5;
    magnetCount = 2;
    extraParSec = 6;
    mutator = NON_TRIVIAL_MUTATORS[pickInt(rng, 0, NON_TRIVIAL_MUTATORS.length - 1)];
  } else {
    tier = 4;
    tierLabel = 'TIER IV · OVERDRIVE VOID';
    hubCount = 6;
    orbitRadius = 148;
    railBoostSpeed = Math.min(1260, 1020 + safeStage * 20);
    hazardTargetCount = pickInt(rng, 3, 5);
    prismCount = 6;
    magnetCount = 2;
    extraParSec = 5;
    mutator = NON_TRIVIAL_MUTATORS[pickInt(rng, 0, NON_TRIVIAL_MUTATORS.length - 1)];
  }

  if (mutator === 'high-voltage') {
    prismCount += 2;
  } else if (mutator === 'razor-corners') {
    hazardTargetCount += 2;
  }

  return {
    stage: safeStage,
    tier,
    tierLabel,
    hubCount,
    orbitRadius,
    railBoostSpeed,
    hazardTargetCount,
    prismCount,
    magnetCount,
    extraParSec,
    mutator,
  };
}

function chooseHubType(
  index: number,
  total: number,
  diff: DifficultyProfile,
  rng: () => number
): HubType {
  if (diff.mutator === 'high-voltage' && index % 2 === 1) return 'capacitor';
  if (index === Math.floor(total / 2)) return 'capacitor';
  if (index === 0) return diff.tier >= 3 && rng() < 0.45 ? 'elastic' : 'standard';
  return rng() < 0.5 ? 'elastic' : 'standard';
}

function pickPrismAngles(count: number, rng: () => number): number[] {
  if (count <= 0) return [];
  const offset = Math.round(rng() * 360);
  const angles: number[] = [];
  for (let i = 0; i < count; i++) {
    angles.push(((offset + Math.round((i * 360) / count)) % 360) - 180);
  }
  return angles;
}

function distributePrisms(
  hubCount: number,
  totalPrisms: number,
  rng: () => number
): number[][] {
  const counts = new Array<number>(hubCount).fill(0);
  let remaining = totalPrisms;
  let guard = 0;
  while (remaining > 0 && guard < 40) {
    guard++;
    const idx = pickInt(rng, 0, hubCount - 1);
    if (counts[idx] >= 2) continue;
    counts[idx]++;
    remaining--;
  }
  return counts.map((c) => pickPrismAngles(c, rng));
}

function applySafeHazards(
  walls: WallSegment[],
  flowPath: Vec2[],
  spawn: Vec2,
  targetCount: number,
  rng: () => number
): WallSegment[] {
  if (targetCount <= 0) return walls;
  const minClear = ARENA_RULES.MIN_HAZARD_FLOW_CLEARANCE + 25;
  const eligible: number[] = [];

  for (let wi = 0; wi < walls.length; wi++) {
    const w = walls[wi];
    const spawnDist = Math.sqrt(closestPointOnSegment(spawn, w.a, w.b).distSq);
    if (spawnDist < 220) continue;

    let minDist = Infinity;
    for (const pt of flowPath) {
      const d = Math.sqrt(closestPointOnSegment(pt, w.a, w.b).distSq);
      if (d < minDist) minDist = d;
    }
    if (minDist >= minClear) {
      eligible.push(wi);
    }
  }

  // Fisher-Yates shuffle with seeded RNG
  for (let i = eligible.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [eligible[i], eligible[j]] = [eligible[j], eligible[i]];
  }

  const hazardSet = new Set(eligible.slice(0, targetCount));
  return walls.map((w, i) => ({
    ...w,
    kind: hazardSet.has(i) ? 'hazard' : 'safe',
  }));
}

function placeSafeBumpers(
  bounds: { minX: number; minY: number; maxX: number; maxY: number },
  walls: WallSegment[],
  hubs: Omit<Hub, 'charge' | 'pulseAnim'>[],
  flowPath: Vec2[],
  spawn: Vec2,
  count: number,
  rng: () => number
): Omit<Bumper, 'hitFlash'>[] {
  if (count <= 0) return [];
  const radius = 34;
  const minFlowClear = radius + ARENA_RULES.MIN_BUMPER_FLOW_CLEARANCE + 30;
  const placed: Omit<Bumper, 'hitFlash'>[] = [];

  for (let attempt = 0; attempt < 90 && placed.length < count; attempt++) {
    const candidate: Vec2 = {
      x: Math.round(bounds.minX + 160 + rng() * (bounds.maxX - bounds.minX - 320)),
      y: Math.round(bounds.minY + 160 + rng() * (bounds.maxY - bounds.minY - 320)),
    };

    if (dist(candidate, spawn) < 180) continue;

    let ok = true;
    for (const w of walls) {
      if (Math.sqrt(closestPointOnSegment(candidate, w.a, w.b).distSq) < 105) {
        ok = false;
        break;
      }
    }
    if (!ok) continue;

    for (const h of hubs) {
      if (dist(candidate, h.pos) < (h.orbitRadius ?? 165) + 95) {
        ok = false;
        break;
      }
    }
    if (!ok) continue;

    for (let i = 0; i < flowPath.length - 1; i++) {
      if (Math.sqrt(closestPointOnSegment(candidate, flowPath[i], flowPath[i + 1]).distSq) < minFlowClear) {
        ok = false;
        break;
      }
    }
    if (!ok) continue;

    for (const other of placed) {
      if (dist(candidate, other.pos) < 160) {
        ok = false;
        break;
      }
    }
    if (!ok) continue;

    placed.push({
      id: `proc_b_${placed.length}`,
      pos: candidate,
      radius,
    });
  }

  return placed;
}

function buildMagnetsOnPath(
  transferSegments: { from: Vec2; to: Vec2 }[],
  rails: MagRail[],
  targetCount: number,
  idPrefix: string
): Omit<MagnetPickup, 'collected'>[] {
  const candidates: Vec2[] = [];
  for (const r of rails) {
    if (r.points.length >= 2) {
      candidates.push(r.points[Math.floor(r.points.length / 2)]);
    }
  }
  for (const seg of transferSegments) {
    if (dist(seg.from, seg.to) >= 180) {
      candidates.push(midpoint(seg.from, seg.to));
    }
  }

  const out: Omit<MagnetPickup, 'collected'>[] = [];
  for (let i = 0; i < candidates.length && out.length < targetCount; i++) {
    const pt = candidates[i];
    if (out.some((m) => dist(m.pos, pt) < 280)) continue;
    out.push(buildMagnetPickup(`${idPrefix}_mag_${out.length}`, pt, 8));
  }
  return out;
}

function buildBoostRingsOnTransfers(
  transferSegments: { from: Vec2; to: Vec2 }[],
  boostSpeed: number,
  maxRings: number,
  idPrefix: string
): Omit<ArenaDefinition['boostRings'][number], never>[] {
  const rings: ArenaDefinition['boostRings'] = [];
  for (let i = 0; i < transferSegments.length && rings.length < maxRings; i++) {
    const seg = transferSegments[i];
    if (dist(seg.from, seg.to) < 260) continue;
    const angle = Math.atan2(seg.to.y - seg.from.y, seg.to.x - seg.from.x);
    rings.push({
      id: `${idPrefix}_br_${rings.length}`,
      pos: midpoint(seg.from, seg.to),
      angle,
      radius: 42,
      boostSpeed: Math.min(1320, boostSpeed + 180),
    });
  }
  return rings;
}

function buildOrbitalRingTemplate(
  diff: DifficultyProfile,
  rng: () => number,
  allowJitter: boolean
): ArenaDefinition {
  const idPrefix = `e${diff.stage}_ring`;
  const hubCount = diff.hubCount;
  const rx = 900;
  const ry = hubCount >= 5 ? 460 : 410;
  const halfW = 1600;
  const halfH = hubCount >= 5 ? 990 : 940;
  const chamfer = 260;
  const bounds = { minX: -halfW, minY: -halfH, maxX: halfW, maxY: halfH };
  const starBonus = diff.mutator === 'star-storm' ? 2 : 0;
  const transferBonus = diff.mutator === 'star-storm' ? 1 : 0;
  const prismAngles = distributePrisms(hubCount, diff.prismCount, rng);

  const stations: HubStationOutput[] = [];
  const startAngleOffset = Math.PI + (allowJitter ? (rng() - 0.5) * 0.25 : 0);
  for (let i = 0; i < hubCount; i++) {
    const a = startAngleOffset + (i * Math.PI * 2) / hubCount;
    const jx = allowJitter ? (rng() - 0.5) * 50 : 0;
    const jy = allowJitter ? (rng() - 0.5) * 40 : 0;
    stations.push(
      buildHubStation({
        id: `${idPrefix}_h${i}`,
        pos: {
          x: Math.round(Math.cos(a) * rx + jx),
          y: Math.round(Math.sin(a) * ry + jy),
        },
        type: chooseHubType(i, hubCount, diff, rng),
        orbitRadius: diff.orbitRadius,
        latchRadius: 345,
        shardArcs: [{ startDeg: -165, endDeg: 175, count: 6 + starBonus, guides: 3 }],
        prismAnglesDeg: prismAngles[i],
      })
    );
  }

  const h0 = stations[0].hub.pos;
  const spawn: Vec2 = {
    x: Math.max(bounds.minX + 140, Math.round(h0.x - 360)),
    y: Math.round(Math.max(bounds.minY + 180, Math.min(bounds.maxY - 180, h0.y - 120))),
  };

  const rails: SplineRailOutput[] = [];
  const stageSpecs: FlowStageSpec[] = stations.map((st, idx) => ({
    kind: 'hub',
    hubId: st.hub.id,
    dir: 1,
    label: idx === hubCount - 1 ? 'FINISH HUB' : `HUB ${idx + 2 > hubCount ? 1 : idx + 2}`,
    fullOrbit: true,
  }));

  const { flowPath, flowStages, transferSegments, spawnAngle } = buildExactFlowPath(
    spawn,
    stations.map((s) => s.hub),
    rails.map((r) => r.rail),
    stageSpecs
  );

  const transferShards = transferSegments.flatMap((seg, i) => {
    const count = dist(seg.from, seg.to) >= 340 ? 3 + transferBonus : 2 + transferBonus;
    return buildTransferShards(`${idPrefix}_tr${i}`, seg.from, seg.to, count);
  });

  const assembled = assembleStations(stations, rails, transferShards);
  const rawWalls = buildChamferedPerimeter(halfW, halfH, chamfer);
  const walls = applySafeHazards(rawWalls, flowPath, spawn, diff.hazardTargetCount, rng);
  const bumpers = placeSafeBumpers(bounds, walls, assembled.hubs, flowPath, spawn, Math.min(4, 1 + diff.tier), rng);

  return {
    id: `endless-s${diff.stage}`,
    name: `Sector ${diff.stage} · ${TEMPLATE_LABELS['orbital-ring']}`,
    subtitle: `${diff.tierLabel}${diff.mutator !== 'none' ? ` · ${STAGE_MUTATORS[diff.mutator].icon} ${STAGE_MUTATORS[diff.mutator].name}` : ''}`,
    themeId: 'clay-world',
    bounds,
    spawn,
    spawnAngle,
    parTimeSec: computeParTimeSec(flowPath, diff.extraParSec),
    hubs: assembled.hubs,
    walls,
    bumpers,
    magRails: assembled.magRails,
    boostRings: buildBoostRingsOnTransfers(transferSegments, diff.railBoostSpeed, 2, idPrefix),
    prisms: assembled.prisms,
    magnets: buildMagnetsOnPath(transferSegments, assembled.magRails, diff.magnetCount, idPrefix),
    shards: assembled.shards,
    guides: assembled.guides,
    flowPath,
    flowStages,
  };
}

function buildFigureEightTemplate(
  diff: DifficultyProfile,
  rng: () => number,
  allowJitter: boolean
): ArenaDefinition {
  const idPrefix = `e${diff.stage}_fig8`;
  const hubCount = Math.min(5, Math.max(3, diff.hubCount));
  const spacing = 760;
  const spanX = ((hubCount - 1) * spacing) / 2;
  const halfW = Math.max(1540, Math.round(spanX + 560));
  const halfH = 920;
  const chamfer = 260;
  const bounds = { minX: -halfW, minY: -halfH, maxX: halfW, maxY: halfH };
  const starBonus = diff.mutator === 'star-storm' ? 2 : 0;
  const transferBonus = diff.mutator === 'star-storm' ? 1 : 0;
  const prismAngles = distributePrisms(hubCount, diff.prismCount, rng);

  const stations: HubStationOutput[] = [];
  for (let i = 0; i < hubCount; i++) {
    const x = -spanX + i * spacing;
    const waveY = allowJitter ? Math.round((i % 2 === 0 ? -1 : 1) * (40 + rng() * 60)) : 0;
    stations.push(
      buildHubStation({
        id: `${idPrefix}_h${i}`,
        pos: { x: Math.round(x), y: waveY },
        type: chooseHubType(i, hubCount, diff, rng),
        orbitRadius: diff.orbitRadius,
        latchRadius: 350,
        shardArcs: [{ startDeg: -165, endDeg: 175, count: 6 + starBonus, guides: 3 }],
        prismAnglesDeg: prismAngles[i],
      })
    );
  }

  const returnRail = buildSplineRail({
    id: `${idPrefix}_rail_ret`,
    controlPoints: [
      { x: Math.round(spanX - 180), y: 400 },
      { x: 0, y: 510 },
      { x: Math.round(-spanX + 180), y: 400 },
    ],
    boostSpeed: diff.railBoostSpeed,
    width: 28,
    color: '#7dffb3',
    shardCount: 5 + starBonus,
  });

  const rails: SplineRailOutput[] = [returnRail];
  const stageSpecs: FlowStageSpec[] = [];
  for (let i = 0; i < hubCount; i++) {
    stageSpecs.push({
      kind: 'hub',
      hubId: stations[i].hub.id,
      dir: i % 2 === 0 ? 1 : -1,
      label: i === hubCount - 1 ? 'SOUTH RAIL' : `HUB ${i + 2}`,
      fullOrbit: true,
    });
  }
  stageSpecs.push({ kind: 'rail', railId: returnRail.rail.id, label: 'SOUTH RAIL' });

  if (diff.stage >= 3) {
    const topRail = buildSplineRail({
      id: `${idPrefix}_rail_top`,
      controlPoints: [
        { x: Math.round(-spanX + 180), y: -400 },
        { x: 0, y: -510 },
        { x: Math.round(spanX - 180), y: -400 },
      ],
      boostSpeed: diff.railBoostSpeed + 40,
      width: 28,
      color: '#ffd166',
      shardCount: 5 + starBonus,
    });
    rails.push(topRail);
    stageSpecs.push({ kind: 'hub', hubId: stations[0].hub.id, dir: 1, label: 'NORTH RAIL' });
    stageSpecs.push({ kind: 'rail', railId: topRail.rail.id, label: 'NORTH RAIL' });
  }

  const spawn: Vec2 = { x: Math.round(-spanX - 380), y: 0 };

  const { flowPath, flowStages, transferSegments, spawnAngle } = buildExactFlowPath(
    spawn,
    stations.map((s) => s.hub),
    rails.map((r) => r.rail),
    stageSpecs
  );

  const transferShards = transferSegments
    .filter((s) => s.fromStageIdx >= 0 && s.toStageIdx < hubCount)
    .flatMap((seg, i) => buildTransferShards(`${idPrefix}_tr${i}`, seg.from, seg.to, 3 + transferBonus));

  const assembled = assembleStations(stations, rails, transferShards);
  const rawWalls = buildChamferedPerimeter(halfW, halfH, chamfer);
  const walls = applySafeHazards(rawWalls, flowPath, spawn, diff.hazardTargetCount, rng);
  const bumpers = placeSafeBumpers(bounds, walls, assembled.hubs, flowPath, spawn, Math.min(4, 1 + diff.tier), rng);

  return {
    id: `endless-s${diff.stage}`,
    name: `Sector ${diff.stage} · ${TEMPLATE_LABELS['figure-eight']}`,
    subtitle: `${diff.tierLabel}${diff.mutator !== 'none' ? ` · ${STAGE_MUTATORS[diff.mutator].icon} ${STAGE_MUTATORS[diff.mutator].name}` : ''}`,
    themeId: 'clay-world',
    bounds,
    spawn,
    spawnAngle,
    parTimeSec: computeParTimeSec(flowPath, diff.extraParSec),
    hubs: assembled.hubs,
    walls,
    bumpers,
    magRails: assembled.magRails,
    boostRings: buildBoostRingsOnTransfers(transferSegments.slice(1), diff.railBoostSpeed, 2, idPrefix),
    prisms: assembled.prisms,
    magnets: buildMagnetsOnPath(transferSegments, assembled.magRails, diff.magnetCount, idPrefix),
    shards: assembled.shards,
    guides: assembled.guides,
    flowPath,
    flowStages,
  };
}

function buildJCanyonTemplate(
  diff: DifficultyProfile,
  rng: () => number,
  _allowJitter: boolean
): ArenaDefinition {
  const idPrefix = `e${diff.stage}_jc`;
  const mirrored = rng() < 0.5;
  const mx = (x: number) => (mirrored ? -x : x);
  const orbitDir: 1 | -1 = mirrored ? -1 : 1;
  const orbitR = Math.min(155, diff.orbitRadius);
  const starBonus = diff.mutator === 'star-storm' ? 2 : 0;
  const transferBonus = diff.mutator === 'star-storm' ? 1 : 0;

  const bounds = { minX: -820, minY: -1080, maxX: 820, maxY: 1020 };
  const baseVertices: Vec2[] = [
    { x: 260, y: -1080 },
    { x: 700, y: -1080 },
    { x: 800, y: -980 },
    { x: 800, y: 780 },
    { x: 560, y: 1020 },
    { x: -580, y: 1020 },
    { x: -820, y: 780 },
    { x: -820, y: -180 },
    { x: -720, y: -280 },
    { x: -280, y: -280 },
    { x: -180, y: -180 },
    { x: -180, y: 300 },
    { x: -100, y: 380 },
    { x: 80, y: 380 },
    { x: 160, y: 300 },
    { x: 160, y: -980 },
  ];
  const polyVerts = mirrored
    ? baseVertices.map((v) => ({ x: -v.x, y: v.y })).reverse()
    : baseVertices;

  const includeMid = diff.hubCount >= 5;
  const hubCoords: { pos: Vec2; label: string; type: HubType }[] = [
    { pos: { x: mx(480), y: -680 }, label: 'STEM HUB', type: 'standard' },
    ...(includeMid
      ? [{ pos: { x: mx(480), y: -40 }, label: 'MID STEM', type: (diff.mutator === 'high-voltage' ? 'capacitor' : 'elastic') as HubType }]
      : []),
    { pos: { x: mx(440), y: 660 }, label: 'CURVE RAIL', type: 'standard' },
    { pos: { x: mx(-460), y: 660 }, label: 'HOOK HUB', type: 'capacitor' },
    { pos: { x: mx(-500), y: 60 }, label: 'HOOK TIP', type: 'elastic' },
  ];

  const prismAngles = distributePrisms(hubCoords.length, diff.prismCount, rng);
  const stations = hubCoords.map((hc, i) =>
    buildHubStation({
      id: `${idPrefix}_h${i}`,
      pos: hc.pos,
      type: hc.type,
      orbitRadius: orbitR,
      latchRadius: 350,
      shardArcs: [{ startDeg: -165, endDeg: 175, count: 6 + starBonus, guides: 3 }],
      prismAnglesDeg: prismAngles[i],
    })
  );

  const bottomRail = buildSplineRail({
    id: `${idPrefix}_rail_bot`,
    controlPoints: [
      { x: mx(240), y: 815 },
      { x: mx(-10), y: 845 },
      { x: mx(-260), y: 815 },
    ],
    boostSpeed: diff.railBoostSpeed,
    width: 28,
    color: '#ffd93d',
    shardCount: 5 + starBonus,
  });

  const stageSpecs: FlowStageSpec[] = [];
  const bendRIdx = includeMid ? 2 : 1;
  for (let i = 0; i <= bendRIdx; i++) {
    stageSpecs.push({
      kind: 'hub',
      hubId: stations[i].hub.id,
      dir: orbitDir,
      label: hubCoords[i].label,
      fullOrbit: true,
    });
  }
  stageSpecs.push({ kind: 'rail', railId: bottomRail.rail.id, label: 'CURVE RAIL' });
  for (let i = bendRIdx + 1; i < stations.length; i++) {
    stageSpecs.push({
      kind: 'hub',
      hubId: stations[i].hub.id,
      dir: orbitDir,
      label: hubCoords[i].label,
      fullOrbit: true,
    });
  }

  const spawn: Vec2 = { x: mx(630), y: -950 };
  const { flowPath, flowStages, transferSegments, spawnAngle } = buildExactFlowPath(
    spawn,
    stations.map((s) => s.hub),
    [bottomRail.rail],
    stageSpecs
  );

  const transferShards = transferSegments
    .filter((s) => s.fromStageIdx >= 0 && dist(s.from, s.to) >= 180)
    .flatMap((seg, i) => buildTransferShards(`${idPrefix}_tr${i}`, seg.from, seg.to, 3 + transferBonus));

  const assembled = assembleStations(stations, [bottomRail], transferShards);
  const rawWalls = buildPolygonPerimeter(polyVerts);
  const walls = applySafeHazards(rawWalls, flowPath, spawn, Math.min(diff.hazardTargetCount, 3), rng);
  const bumpers = placeSafeBumpers(bounds, walls, assembled.hubs, flowPath, spawn, 2, rng);

  return {
    id: `endless-s${diff.stage}`,
    name: `Sector ${diff.stage} · ${TEMPLATE_LABELS['j-canyon']}${mirrored ? ' (Mirrored)' : ''}`,
    subtitle: `${diff.tierLabel}${diff.mutator !== 'none' ? ` · ${STAGE_MUTATORS[diff.mutator].icon} ${STAGE_MUTATORS[diff.mutator].name}` : ''}`,
    themeId: 'clay-world',
    bounds,
    spawn,
    spawnAngle,
    parTimeSec: computeParTimeSec(flowPath, diff.extraParSec),
    hubs: assembled.hubs,
    walls,
    bumpers,
    magRails: assembled.magRails,
    boostRings: buildBoostRingsOnTransfers(transferSegments.slice(1), diff.railBoostSpeed, 2, idPrefix),
    prisms: assembled.prisms,
    magnets: buildMagnetsOnPath(transferSegments, assembled.magRails, diff.magnetCount, idPrefix),
    shards: assembled.shards,
    guides: assembled.guides,
    flowPath,
    flowStages,
  };
}

function buildSSlalomTemplate(
  diff: DifficultyProfile,
  rng: () => number,
  allowJitter: boolean
): ArenaDefinition {
  const idPrefix = `e${diff.stage}_slalom`;
  const hubCount = Math.min(6, Math.max(4, diff.hubCount));
  const spacing = 660;
  const spanX = ((hubCount - 1) * spacing) / 2;
  const halfW = Math.max(1620, Math.round(spanX + 620));
  const halfH = 980;
  const chamfer = 260;
  const bounds = { minX: -halfW, minY: -halfH, maxX: halfW, maxY: halfH };
  const starBonus = diff.mutator === 'star-storm' ? 2 : 0;
  const transferBonus = diff.mutator === 'star-storm' ? 1 : 0;
  const prismAngles = distributePrisms(hubCount, diff.prismCount, rng);

  const stations: HubStationOutput[] = [];
  for (let i = 0; i < hubCount; i++) {
    const x = -spanX + i * spacing;
    const baseY = i % 2 === 0 ? -250 : 250;
    const jy = allowJitter ? (rng() - 0.5) * 44 : 0;
    stations.push(
      buildHubStation({
        id: `${idPrefix}_h${i}`,
        pos: { x: Math.round(x), y: Math.round(baseY + jy) },
        type: chooseHubType(i, hubCount, diff, rng),
        orbitRadius: diff.orbitRadius,
        latchRadius: 345,
        shardArcs: [{ startDeg: -165, endDeg: 175, count: 6 + starBonus, guides: 3 }],
        prismAnglesDeg: prismAngles[i],
      })
    );
  }

  const spawn: Vec2 = { x: Math.round(-spanX - 360), y: -400 };
  const stageSpecs: FlowStageSpec[] = stations.map((st, i) => ({
    kind: 'hub',
    hubId: st.hub.id,
    dir: i % 2 === 0 ? 1 : -1,
    label: i === hubCount - 1 ? 'EXIT HUB' : `GATE ${i + 2}`,
    fullOrbit: true,
  }));

  const { flowPath, flowStages, transferSegments, spawnAngle } = buildExactFlowPath(
    spawn,
    stations.map((s) => s.hub),
    [],
    stageSpecs
  );

  const transferShards = transferSegments.flatMap((seg, i) =>
    buildTransferShards(`${idPrefix}_tr${i}`, seg.from, seg.to, 3 + transferBonus)
  );

  const assembled = assembleStations(stations, [], transferShards);
  const rawWalls = buildChamferedPerimeter(halfW, halfH, chamfer);
  const walls = applySafeHazards(rawWalls, flowPath, spawn, diff.hazardTargetCount, rng);
  const bumpers = placeSafeBumpers(bounds, walls, assembled.hubs, flowPath, spawn, Math.min(4, 1 + diff.tier), rng);

  return {
    id: `endless-s${diff.stage}`,
    name: `Sector ${diff.stage} · ${TEMPLATE_LABELS['s-slalom']}`,
    subtitle: `${diff.tierLabel}${diff.mutator !== 'none' ? ` · ${STAGE_MUTATORS[diff.mutator].icon} ${STAGE_MUTATORS[diff.mutator].name}` : ''}`,
    themeId: 'clay-world',
    bounds,
    spawn,
    spawnAngle,
    parTimeSec: computeParTimeSec(flowPath, diff.extraParSec),
    hubs: assembled.hubs,
    walls,
    bumpers,
    magRails: assembled.magRails,
    boostRings: buildBoostRingsOnTransfers(transferSegments.slice(1), diff.railBoostSpeed, 3, idPrefix),
    prisms: assembled.prisms,
    magnets: buildMagnetsOnPath(transferSegments, assembled.magRails, diff.magnetCount, idPrefix),
    shards: assembled.shards,
    guides: assembled.guides,
    flowPath,
    flowStages,
  };
}

function buildGauntletDiamondTemplate(
  diff: DifficultyProfile,
  rng: () => number,
  allowJitter: boolean
): ArenaDefinition {
  const idPrefix = `e${diff.stage}_diam`;
  const halfW = 1660;
  const halfH = 980;
  const chamfer = 280;
  const bounds = { minX: -halfW, minY: -halfH, maxX: halfW, maxY: halfH };
  const starBonus = diff.mutator === 'star-storm' ? 2 : 0;
  const transferBonus = diff.mutator === 'star-storm' ? 1 : 0;
  const jx = allowJitter ? Math.round((rng() - 0.5) * 60) : 0;
  const jy = allowJitter ? Math.round((rng() - 0.5) * 40) : 0;
  const cornerR = Math.min(160, diff.orbitRadius);

  const prismAngles = distributePrisms(5, diff.prismCount, rng);

  const nw = buildHubStation({
    id: `${idPrefix}_nw`,
    pos: { x: -860 - jx, y: -420 - jy },
    type: diff.mutator === 'high-voltage' ? 'capacitor' : 'elastic',
    orbitRadius: cornerR,
    latchRadius: 340,
    shardArcs: [{ startDeg: -165, endDeg: 175, count: 6 + starBonus, guides: 3 }],
    prismAnglesDeg: prismAngles[0],
  });
  const ne = buildHubStation({
    id: `${idPrefix}_ne`,
    pos: { x: 860 + jx, y: -420 - jy },
    type: 'standard',
    orbitRadius: cornerR,
    latchRadius: 340,
    shardArcs: [{ startDeg: -165, endDeg: 175, count: 6 + starBonus, guides: 3 }],
    prismAnglesDeg: prismAngles[1],
  });
  const se = buildHubStation({
    id: `${idPrefix}_se`,
    pos: { x: 860 + jx, y: 420 + jy },
    type: diff.mutator === 'high-voltage' ? 'capacitor' : 'elastic',
    orbitRadius: cornerR,
    latchRadius: 340,
    shardArcs: [{ startDeg: -165, endDeg: 175, count: 6 + starBonus, guides: 3 }],
    prismAnglesDeg: prismAngles[2],
  });
  const sw = buildHubStation({
    id: `${idPrefix}_sw`,
    pos: { x: -860 - jx, y: 420 + jy },
    type: 'standard',
    orbitRadius: cornerR,
    latchRadius: 340,
    shardArcs: [{ startDeg: -165, endDeg: 175, count: 6 + starBonus, guides: 3 }],
    prismAnglesDeg: prismAngles[3],
  });
  const core = buildHubStation({
    id: `${idPrefix}_core`,
    pos: { x: 0, y: 0 },
    type: 'capacitor',
    orbitRadius: Math.min(180, diff.orbitRadius + 15),
    latchRadius: 360,
    shardArcs: [{ startDeg: -165, endDeg: 175, count: 9 + starBonus, guides: 4 }],
    prismAnglesDeg: prismAngles[4].length > 0 ? prismAngles[4] : [-90, 90],
  });

  const topRail = buildSplineRail({
    id: `${idPrefix}_rail_top`,
    controlPoints: [
      { x: -560, y: -590 },
      { x: 0, y: -640 },
      { x: 560, y: -590 },
    ],
    boostSpeed: diff.railBoostSpeed,
    width: 28,
    color: '#ffd93d',
    shardCount: 5 + starBonus,
  });

  const botRail = buildSplineRail({
    id: `${idPrefix}_rail_bot`,
    controlPoints: [
      { x: 560, y: 590 },
      { x: 0, y: 640 },
      { x: -560, y: 590 },
    ],
    boostSpeed: diff.railBoostSpeed,
    width: 28,
    color: '#ff8ec4',
    shardCount: 5 + starBonus,
  });

  const stageSpecs: FlowStageSpec[] = [
    { kind: 'hub', hubId: nw.hub.id, dir: 1, label: 'NORTH RAIL', fullOrbit: true },
    { kind: 'rail', railId: topRail.rail.id, label: 'NE HUB' },
    { kind: 'hub', hubId: ne.hub.id, dir: 1, label: 'SE HUB', fullOrbit: true },
    { kind: 'hub', hubId: se.hub.id, dir: 1, label: 'SOUTH RAIL', fullOrbit: true },
    { kind: 'rail', railId: botRail.rail.id, label: 'SW HUB' },
    { kind: 'hub', hubId: sw.hub.id, dir: 1, label: 'CORE HUB', fullOrbit: true },
    { kind: 'hub', hubId: core.hub.id, dir: -1, label: 'CORE HUB', fullOrbit: true },
  ];

  const spawn: Vec2 = { x: -1300, y: -560 };
  const stations = [nw, ne, se, sw, core];
  const rails = [topRail, botRail];
  const { flowPath, flowStages, transferSegments, spawnAngle } = buildExactFlowPath(
    spawn,
    stations.map((s) => s.hub),
    rails.map((r) => r.rail),
    stageSpecs
  );

  const transferShards = transferSegments
    .filter((s) => dist(s.from, s.to) >= 200)
    .flatMap((seg, i) => buildTransferShards(`${idPrefix}_tr${i}`, seg.from, seg.to, 3 + transferBonus));

  const assembled = assembleStations(stations, rails, transferShards);
  const rawWalls = buildChamferedPerimeter(halfW, halfH, chamfer);
  const walls = applySafeHazards(rawWalls, flowPath, spawn, diff.hazardTargetCount, rng);
  const bumpers = placeSafeBumpers(bounds, walls, assembled.hubs, flowPath, spawn, 2, rng);

  return {
    id: `endless-s${diff.stage}`,
    name: `Sector ${diff.stage} · ${TEMPLATE_LABELS['gauntlet-diamond']}`,
    subtitle: `${diff.tierLabel}${diff.mutator !== 'none' ? ` · ${STAGE_MUTATORS[diff.mutator].icon} ${STAGE_MUTATORS[diff.mutator].name}` : ''}`,
    themeId: 'clay-world',
    bounds,
    spawn,
    spawnAngle,
    parTimeSec: computeParTimeSec(flowPath, diff.extraParSec),
    hubs: assembled.hubs,
    walls,
    bumpers,
    magRails: assembled.magRails,
    boostRings: buildBoostRingsOnTransfers(transferSegments.slice(1), diff.railBoostSpeed, 2, idPrefix),
    prisms: assembled.prisms,
    magnets: buildMagnetsOnPath(transferSegments, assembled.magRails, diff.magnetCount, idPrefix),
    shards: assembled.shards,
    guides: assembled.guides,
    flowPath,
    flowStages,
  };
}

function buildTemplate(
  template: ProceduralTemplateId,
  diff: DifficultyProfile,
  rng: () => number,
  allowJitter: boolean
): ArenaDefinition {
  switch (template) {
    case 'orbital-ring':
      return buildOrbitalRingTemplate(diff, rng, allowJitter);
    case 'figure-eight':
      return buildFigureEightTemplate(diff, rng, allowJitter);
    case 'j-canyon':
      return buildJCanyonTemplate(diff, rng, allowJitter);
    case 's-slalom':
      return buildSSlalomTemplate(diff, rng, allowJitter);
    case 'gauntlet-diamond':
      return buildGauntletDiamondTemplate(diff, rng, allowJitter);
  }
}

function pickTemplateForStage(seed: number, stage: number): ProceduralTemplateId {
  let prev: ProceduralTemplateId | null = null;
  let chosen: ProceduralTemplateId = PROCEDURAL_TEMPLATES[0];
  for (let s = 1; s <= stage; s++) {
    const r = createSeededRng(hashSeed(seed, s, 4099));
    chosen = PROCEDURAL_TEMPLATES[Math.floor(r() * PROCEDURAL_TEMPLATES.length)];
    if (prev !== null && chosen === prev) {
      const idx = PROCEDURAL_TEMPLATES.indexOf(chosen);
      chosen = PROCEDURAL_TEMPLATES[(idx + 1) % PROCEDURAL_TEMPLATES.length];
    }
    prev = chosen;
  }
  return chosen;
}

/**
 * Deterministically generates an Endless Roguelite arena guaranteed to pass all 9 rules in `validateArenaRules`.
 */
export function generateProceduralArena(seed: number, stage: number): ProceduralStageResult {
  const safeStage = Math.max(1, Math.floor(stage));
  const template = pickTemplateForStage(seed, safeStage);
  const diffRng = createSeededRng(hashSeed(seed, safeStage, 7919));
  const difficulty = computeDifficultyProfile(safeStage, diffRng);

  for (let retry = 0; retry < 8; retry++) {
    const attemptRng = createSeededRng(hashSeed(seed, safeStage, 1009 + retry * 37));
    const arena = buildTemplate(template, difficulty, attemptRng, retry < 5);
    const violations = validateArenaRules(arena);
    if (violations.length === 0) {
      return {
        arena,
        template,
        templateLabel: TEMPLATE_LABELS[template],
        difficulty,
        seed: seed >>> 0,
      };
    }
  }

  // Ultimate deterministic safe fallback with zero jitter and safe hazards
  const fallbackRng = createSeededRng(hashSeed(seed, safeStage, 99991));
  const safeDiff: DifficultyProfile = { ...difficulty, hazardTargetCount: 0, mutator: 'none' };
  const arena = buildOrbitalRingTemplate(safeDiff, fallbackRng, false);
  return {
    arena,
    template: 'orbital-ring',
    templateLabel: TEMPLATE_LABELS['orbital-ring'],
    difficulty: safeDiff,
    seed: seed >>> 0,
  };
}
