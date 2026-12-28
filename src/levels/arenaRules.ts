import { closestPointOnSegment, dist, type Vec2 } from '../core/math';
import {
  computeHubToHubTangent,
  computeHubToPointTangent,
  computePointToHubTangent,
  sampleOrbitArc,
} from '../core/orbitMath';
import type {
  ArenaDefinition,
  DesiredPathStage,
  GuideChevron,
  Hub,
  HubType,
  MagRail,
  MagnetPickup,
  PrismTarget,
  Shard,
  WallSegment,
} from '../core/types';

export const STAR_COLOR = '#ffd93d';
export const SHARD_PALETTE = [STAR_COLOR];

export const ARENA_RULES = {
  MIN_ORBIT_RADIUS: 135,
  MAX_ORBIT_RADIUS: 195,
  DEFAULT_ORBIT_RADIUS: 165,
  DEFAULT_LATCH_RADIUS: 340,
  PRISM_ORBIT_RATIO: 0.56,
  MIN_WALL_ORBIT_CLEARANCE: 105,
  MIN_WALL_SPAWN_CLEARANCE: 90,
  MIN_WALL_RAIL_CLEARANCE: 60,
  MIN_HAZARD_FLOW_CLEARANCE: 125,
  MAX_SHARD_FLOW_DEVIATION: 28,
  MAX_MAGNET_FLOW_DEVIATION: 28,
  MIN_BUMPER_FLOW_CLEARANCE: 36,
  CRUISE_PAR_SPEED: 540,
} as const;

export interface ShardArcSpec {
  startDeg: number;
  endDeg: number;
  count: number;
  guides?: number;
}

export interface HubStationSpec {
  id: string;
  pos: Vec2;
  type: HubType;
  radius?: number;
  orbitRadius?: number;
  latchRadius?: number;
  shardArcs: ShardArcSpec[];
  prismAnglesDeg?: number[];
}

export interface HubStationOutput {
  hub: Omit<Hub, 'charge' | 'pulseAnim'>;
  shards: Omit<Shard, 'collected' | 'collectAnim'>[];
  prisms: Omit<PrismTarget, 'destroyed' | 'hitFlash'>[];
  guides: GuideChevron[];
}

export interface SplineRailSpec {
  id: string;
  controlPoints: Vec2[];
  boostSpeed: number;
  width?: number;
  color?: string;
  shardCount?: number;
  subdivisionsPerSpan?: number;
}

export interface SplineRailOutput {
  rail: MagRail;
  shards: Omit<Shard, 'collected' | 'collectAnim'>[];
}

/**
 * Builds a closed chamfered-octagon arena perimeter with consistent inward spike orientation.
 */
export function buildChamferedPerimeter(
  halfW: number,
  halfH: number,
  chamfer: number,
  hazardEdgeIndices?: Set<number>
): WallSegment[] {
  const c = Math.max(0, Math.min(chamfer, halfW * 0.45, halfH * 0.45));
  // Clockwise vertices in screen/world coords (+Y down), so inward normal is consistently right/inward
  const pts: Vec2[] = [
    { x: -halfW + c, y: -halfH }, // 0: top edge -> right
    { x: halfW - c, y: -halfH },  // 1: top-right chamfer
    { x: halfW, y: -halfH + c },  // 2: right edge -> down
    { x: halfW, y: halfH - c },   // 3: bottom-right chamfer
    { x: halfW - c, y: halfH },   // 4: bottom edge -> left
    { x: -halfW + c, y: halfH },  // 5: bottom-left chamfer
    { x: -halfW, y: halfH - c },  // 6: left edge -> up
    { x: -halfW, y: -halfH + c }, // 7: top-left chamfer
  ];

  const segs: WallSegment[] = [];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    segs.push({
      a,
      b,
      kind: hazardEdgeIndices?.has(i) ? 'hazard' : 'safe',
      spikeSide: 1,
    });
  }
  return segs;
}

/**
 * Builds a closed arbitrary-polygon arena perimeter with consistent inward spike orientation
 * for clockwise vertices in screen/world coordinates (+Y down).
 */
export function buildPolygonPerimeter(
  vertices: Vec2[],
  hazardEdgeIndices?: Set<number>
): WallSegment[] {
  const segs: WallSegment[] = [];
  for (let i = 0; i < vertices.length; i++) {
    const a = vertices[i];
    const b = vertices[(i + 1) % vertices.length];
    segs.push({
      a: { x: a.x, y: a.y },
      b: { x: b.x, y: b.y },
      kind: hazardEdgeIndices?.has(i) ? 'hazard' : 'safe',
      spikeSide: 1,
    });
  }
  return segs;
}

/**
 * Samples smooth Catmull-Rom points along a sequence of control waypoints.
 */
export function catmullRomPoints(controlPoints: Vec2[], subdivisionsPerSpan = 6): Vec2[] {
  if (controlPoints.length < 2) return controlPoints.map((p) => ({ x: p.x, y: p.y }));
  const out: Vec2[] = [];
  const n = controlPoints.length;
  for (let i = 0; i < n - 1; i++) {
    const p0 = controlPoints[Math.max(0, i - 1)];
    const p1 = controlPoints[i];
    const p2 = controlPoints[i + 1];
    const p3 = controlPoints[Math.min(n - 1, i + 2)];
    for (let s = 0; s < subdivisionsPerSpan; s++) {
      const t = s / subdivisionsPerSpan;
      const t2 = t * t;
      const t3 = t2 * t;
      out.push({
        x: Math.round(
          0.5 *
            (2 * p1.x +
              (-p0.x + p2.x) * t +
              (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 +
              (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3)
        ),
        y: Math.round(
          0.5 *
            (2 * p1.y +
              (-p0.y + p2.y) * t +
              (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 +
              (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3)
        ),
      });
    }
  }
  const last = controlPoints[n - 1];
  out.push({ x: Math.round(last.x), y: Math.round(last.y) });
  return out;
}

/**
 * Samples evenly spaced points along a circular arc (degrees).
 */
export function sampleArcPoints(
  center: Vec2,
  radius: number,
  startDeg: number,
  endDeg: number,
  steps: number
): Vec2[] {
  const out: Vec2[] = [];
  if (steps <= 0) return out;
  const start = (startDeg * Math.PI) / 180;
  const end = (endDeg * Math.PI) / 180;
  for (let i = 0; i < steps; i++) {
    const t = steps === 1 ? 0.5 : i / (steps - 1);
    const a = start + (end - start) * t;
    out.push({
      x: Math.round(center.x + Math.cos(a) * radius),
      y: Math.round(center.y + Math.sin(a) * radius),
    });
  }
  return out;
}

/**
 * Builds a rule-compliant hub station: every shard sits strictly on `orbitRadius`,
 * every prism sits strictly at `orbitRadius * PRISM_ORBIT_RATIO` (guaranteed tether-sliceable),
 * and guide chevrons point tangentially around the orbit direction.
 */
export function buildHubStation(spec: HubStationSpec): HubStationOutput {
  const radius = spec.radius ?? (spec.type === 'capacitor' ? 28 : spec.type === 'elastic' ? 26 : 24);
  const orbitRadius = spec.orbitRadius ?? ARENA_RULES.DEFAULT_ORBIT_RADIUS;
  const latchRadius = spec.latchRadius ?? Math.max(ARENA_RULES.DEFAULT_LATCH_RADIUS, orbitRadius + 150);

  const hub: Omit<Hub, 'charge' | 'pulseAnim'> = {
    id: spec.id,
    pos: { x: spec.pos.x, y: spec.pos.y },
    radius,
    latchRadius,
    orbitRadius,
    type: spec.type,
  };

  const shards: Omit<Shard, 'collected' | 'collectAnim'>[] = [];
  const guides: GuideChevron[] = [];
  let shardIdx = 0;

  for (const arc of spec.shardArcs) {
    const start = (arc.startDeg * Math.PI) / 180;
    const end = (arc.endDeg * Math.PI) / 180;
    const dir = end >= start ? 1 : -1;

    for (let i = 0; i < arc.count; i++) {
      const t = arc.count === 1 ? 0.5 : i / (arc.count - 1);
      const a = start + (end - start) * t;
      shards.push({
        id: `${spec.id}_s${shardIdx++}`,
        pos: {
          x: Math.round(spec.pos.x + Math.cos(a) * orbitRadius),
          y: Math.round(spec.pos.y + Math.sin(a) * orbitRadius),
        },
        color: SHARD_PALETTE[shardIdx % SHARD_PALETTE.length],
        value: 25,
      });
    }

    const guideCount = arc.guides ?? 0;
    for (let i = 0; i < guideCount; i++) {
      const t = guideCount === 1 ? 0.5 : i / (guideCount - 1);
      const a = start + (end - start) * t;
      guides.push({
        pos: {
          x: Math.round(spec.pos.x + Math.cos(a) * (orbitRadius + 30)),
          y: Math.round(spec.pos.y + Math.sin(a) * (orbitRadius + 30)),
        },
        angle: a + (Math.PI / 2) * dir,
      });
    }
  }

  const prisms: Omit<PrismTarget, 'destroyed' | 'hitFlash'>[] = (spec.prismAnglesDeg ?? []).map(
    (deg, idx) => {
      const a = (deg * Math.PI) / 180;
      const pr = orbitRadius * ARENA_RULES.PRISM_ORBIT_RATIO;
      return {
        id: `${spec.id}_p${idx}`,
        pos: {
          x: Math.round(spec.pos.x + Math.cos(a) * pr),
          y: Math.round(spec.pos.y + Math.sin(a) * pr),
        },
        radius: 20,
      };
    }
  );

  return { hub, shards, prisms, guides };
}

function samplePolylineInterior(points: Vec2[], count: number): Vec2[] {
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
        const u = segLens[s] > 1e-4 ? (target - acc) / segLens[s] : 0;
        pt = {
          x: Math.round(points[s].x + (points[s + 1].x - points[s].x) * u),
          y: Math.round(points[s].y + (points[s + 1].y - points[s].y) * u),
        };
        break;
      }
      acc += segLens[s];
    }
    out.push(pt);
  }
  return out;
}

/**
 * Builds a smooth Catmull-Rom Mag-Rail with shards positioned strictly along its centerline.
 */
export function buildSplineRail(spec: SplineRailSpec): SplineRailOutput {
  const points = catmullRomPoints(spec.controlPoints, spec.subdivisionsPerSpan ?? 6);
  const rail: MagRail = {
    id: spec.id,
    points,
    boostSpeed: spec.boostSpeed,
    width: spec.width ?? 28,
    ...(spec.color ? { color: spec.color } : {}),
  };

  const shardCount = spec.shardCount ?? 0;
  const shardPts = samplePolylineInterior(points, shardCount);
  const shards: Omit<Shard, 'collected' | 'collectAnim'>[] = shardPts.map((pos, idx) => ({
    id: `${spec.id}_rs${idx}`,
    pos,
    color: SHARD_PALETTE[idx % SHARD_PALETTE.length],
    value: 25,
  }));

  return { rail, shards };
}

/**
 * Places evenly spaced transfer shards strictly along the line between two waypoints.
 */
export function buildTransferShards(
  idPrefix: string,
  from: Vec2,
  to: Vec2,
  count: number
): Omit<Shard, 'collected' | 'collectAnim'>[] {
  const shards: Omit<Shard, 'collected' | 'collectAnim'>[] = [];
  for (let i = 0; i < count; i++) {
    const t = (i + 1) / (count + 1);
    shards.push({
      id: `${idPrefix}_t${i}`,
      pos: {
        x: Math.round(from.x + (to.x - from.x) * t),
        y: Math.round(from.y + (to.y - from.y) * t),
      },
      color: SHARD_PALETTE[i % SHARD_PALETTE.length],
      value: 25,
    });
  }
  return shards;
}

/**
 * Creates a Magnet Pickup powerup that boosts the player's shard attraction radius.
 */
export function buildMagnetPickup(
  id: string,
  pos: Vec2,
  durationSec = 8,
  radius = 20
): Omit<MagnetPickup, 'collected'> {
  return {
    id,
    pos: { x: Math.round(pos.x), y: Math.round(pos.y) },
    radius,
    durationSec,
  };
}

/**
 * Computes a fair par time from the master flow path polyline length.
 */
export function computeParTimeSec(flowPath: Vec2[], extraSec = 6): number {
  let totalLen = 0;
  for (let i = 0; i < flowPath.length - 1; i++) {
    totalLen += dist(flowPath[i], flowPath[i + 1]);
  }
  return Math.max(10, Math.round(totalLen / ARENA_RULES.CRUISE_PAR_SPEED + extraSec));
}

export interface FlowStageInput {
  kind: 'hub';
  hubId: string;
  dir: 1 | -1;
  label?: string;
  fullOrbit?: boolean;
}

export interface FlowRailInput {
  kind: 'rail';
  railId: string;
  label?: string;
}

export type FlowStageSpec = FlowStageInput | FlowRailInput;

export interface FlowTransferSegment {
  from: Vec2;
  to: Vec2;
  fromStageIdx: number;
  toStageIdx: number;
}

/**
 * Stitches an exact, physically flyable desired path from `spawn` through hub orbits,
 * Mag-Rails, and exact common/point-to-circle tangents between every pair of stages.
 */
export function buildExactFlowPath(
  spawn: Vec2,
  hubs: Omit<Hub, 'charge' | 'pulseAnim'>[],
  rails: MagRail[],
  stageSpecs: FlowStageSpec[]
): {
  flowPath: Vec2[];
  flowStages: DesiredPathStage[];
  transferSegments: FlowTransferSegment[];
  spawnAngle: number;
} {
  const hubMap = new Map(hubs.map((h) => [h.id, h]));
  const railMap = new Map(rails.map((r) => [r.id, r]));

  const flowPath: Vec2[] = [{ x: Math.round(spawn.x), y: Math.round(spawn.y) }];
  const flowStages: DesiredPathStage[] = [];
  const transferSegments: FlowTransferSegment[] = [];
  let spawnAngle = 0;

  if (stageSpecs.length === 0) {
    return { flowPath, flowStages, transferSegments, spawnAngle };
  }

  const getHubR = (h: Omit<Hub, 'charge' | 'pulseAnim'>) => h.orbitRadius ?? ARENA_RULES.DEFAULT_ORBIT_RADIUS;

  // Compute exact entry/exit points and angles for each stage transition
  const entryAngles: number[] = new Array(stageSpecs.length).fill(0);
  const exitAngles: number[] = new Array(stageSpecs.length).fill(0);
  const entryPoints: Vec2[] = new Array(stageSpecs.length);
  const exitPoints: Vec2[] = new Array(stageSpecs.length);

  // Spawn -> Stage 0
  const first = stageSpecs[0];
  if (first.kind === 'rail') {
    const rail = railMap.get(first.railId);
    if (!rail || rail.points.length < 2) {
      throw new Error(`Unknown or invalid rail "${first.railId}" in buildExactFlowPath`);
    }
    entryPoints[0] = rail.points[0];
    exitPoints[0] = rail.points[rail.points.length - 1];
    spawnAngle = Math.atan2(entryPoints[0].y - spawn.y, entryPoints[0].x - spawn.x);
  } else {
    const hub = hubMap.get(first.hubId);
    if (!hub) {
      throw new Error(`Unknown hub "${first.hubId}" in buildExactFlowPath`);
    }
    const r = getHubR(hub);
    const tan = computePointToHubTangent(spawn, hub.pos, r, first.dir);
    if (!tan || tan.arrivalAngle === undefined) {
      throw new Error(`Could not compute spawn tangent to hub "${first.hubId}"`);
    }
    entryPoints[0] = tan.arrivalPoint;
    entryAngles[0] = tan.arrivalAngle;
    spawnAngle = Math.atan2(tan.arrivalPoint.y - spawn.y, tan.arrivalPoint.x - spawn.x);
    transferSegments.push({
      from: { x: Math.round(spawn.x), y: Math.round(spawn.y) },
      to: { x: Math.round(tan.arrivalPoint.x), y: Math.round(tan.arrivalPoint.y) },
      fromStageIdx: -1,
      toStageIdx: 0,
    });
  }

  // Pairwise transitions i -> i + 1
  for (let i = 0; i < stageSpecs.length - 1; i++) {
    const cur = stageSpecs[i];
    const nxt = stageSpecs[i + 1];

    if (cur.kind === 'rail' && nxt.kind === 'rail') {
      const rA = railMap.get(cur.railId)!;
      const rB = railMap.get(nxt.railId)!;
      exitPoints[i] = rA.points[rA.points.length - 1];
      entryPoints[i + 1] = rB.points[0];
      transferSegments.push({
        from: { ...exitPoints[i] },
        to: { ...entryPoints[i + 1] },
        fromStageIdx: i,
        toStageIdx: i + 1,
      });
    } else if (cur.kind === 'rail' && nxt.kind === 'hub') {
      const rA = railMap.get(cur.railId)!;
      const hB = hubMap.get(nxt.hubId)!;
      const railEnd = rA.points[rA.points.length - 1];
      exitPoints[i] = railEnd;
      const tan = computePointToHubTangent(railEnd, hB.pos, getHubR(hB), nxt.dir);
      if (!tan || tan.arrivalAngle === undefined) {
        throw new Error(`Could not compute rail "${cur.railId}" -> hub "${nxt.hubId}" tangent`);
      }
      entryPoints[i + 1] = tan.arrivalPoint;
      entryAngles[i + 1] = tan.arrivalAngle;
      transferSegments.push({
        from: { ...railEnd },
        to: { x: Math.round(tan.arrivalPoint.x), y: Math.round(tan.arrivalPoint.y) },
        fromStageIdx: i,
        toStageIdx: i + 1,
      });
    } else if (cur.kind === 'hub' && nxt.kind === 'rail') {
      const hA = hubMap.get(cur.hubId)!;
      const rB = railMap.get(nxt.railId)!;
      const railStart = rB.points[0];
      const tan = computeHubToPointTangent(hA.pos, getHubR(hA), cur.dir, railStart);
      if (!tan) {
        throw new Error(`Could not compute hub "${cur.hubId}" -> rail "${nxt.railId}" tangent`);
      }
      exitAngles[i] = tan.releaseAngle;
      exitPoints[i] = tan.releasePoint;
      entryPoints[i + 1] = railStart;
      transferSegments.push({
        from: { x: Math.round(tan.releasePoint.x), y: Math.round(tan.releasePoint.y) },
        to: { ...railStart },
        fromStageIdx: i,
        toStageIdx: i + 1,
      });
    } else if (cur.kind === 'hub' && nxt.kind === 'hub') {
      const hA = hubMap.get(cur.hubId)!;
      const hB = hubMap.get(nxt.hubId)!;
      const tan = computeHubToHubTangent(hA.pos, getHubR(hA), cur.dir, hB.pos, getHubR(hB), nxt.dir);
      if (!tan || tan.arrivalAngle === undefined) {
        throw new Error(`Could not compute hub "${cur.hubId}" -> hub "${nxt.hubId}" tangent`);
      }
      exitAngles[i] = tan.releaseAngle;
      exitPoints[i] = tan.releasePoint;
      entryAngles[i + 1] = tan.arrivalAngle;
      entryPoints[i + 1] = tan.arrivalPoint;
      transferSegments.push({
        from: { x: Math.round(tan.releasePoint.x), y: Math.round(tan.releasePoint.y) },
        to: { x: Math.round(tan.arrivalPoint.x), y: Math.round(tan.arrivalPoint.y) },
        fromStageIdx: i,
        toStageIdx: i + 1,
      });
    }
  }

  // Last stage exit if hub
  const lastIdx = stageSpecs.length - 1;
  const lastSpec = stageSpecs[lastIdx];
  if (lastSpec.kind === 'hub') {
    exitAngles[lastIdx] = entryAngles[lastIdx];
  } else {
    const lastRail = railMap.get(lastSpec.railId)!;
    exitPoints[lastIdx] = lastRail.points[lastRail.points.length - 1];
  }

  // Stitch polyline + flowStages
  for (let i = 0; i < stageSpecs.length; i++) {
    const spec = stageSpecs[i];
    if (spec.kind === 'rail') {
      const rail = railMap.get(spec.railId)!;
      for (const pt of rail.points) {
        flowPath.push({ x: Math.round(pt.x), y: Math.round(pt.y) });
      }
      flowStages.push({
        kind: 'rail',
        railId: spec.railId,
        ...(spec.label ? { label: spec.label } : {}),
      });
    } else {
      const hub = hubMap.get(spec.hubId)!;
      const r = getHubR(hub);
      if (spec.fullOrbit) {
        // Guaranteed full 360-degree revolution starting and ending at entry, then continuing to exit
        const fullLoop = sampleOrbitArc(hub.pos, r, entryAngles[i], entryAngles[i], spec.dir, 6.2);
        flowPath.push(...fullLoop);
        const exitArc = sampleOrbitArc(hub.pos, r, entryAngles[i], exitAngles[i], spec.dir, 0.05);
        flowPath.push(...exitArc.slice(1));
      } else {
        const arc = sampleOrbitArc(hub.pos, r, entryAngles[i], exitAngles[i], spec.dir);
        flowPath.push(...arc);
      }
      flowStages.push({
        kind: 'hub',
        hubId: spec.hubId,
        dir: spec.dir,
        entryAngle: entryAngles[i],
        exitAngle: exitAngles[i],
        ...(spec.label ? { label: spec.label } : {}),
        ...(spec.fullOrbit ? { fullOrbit: spec.fullOrbit } : {}),
      });
    }
  }

  return { flowPath, flowStages, transferSegments, spawnAngle };
}

function segmentsIntersect(a: Vec2, b: Vec2, c: Vec2, d: Vec2): boolean {
  const orient = (p: Vec2, q: Vec2, r: Vec2) => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
  const onSeg = (p: Vec2, q: Vec2, r: Vec2) =>
    q.x <= Math.max(p.x, r.x) + 1e-6 &&
    q.x >= Math.min(p.x, r.x) - 1e-6 &&
    q.y <= Math.max(p.y, r.y) + 1e-6 &&
    q.y >= Math.min(p.y, r.y) - 1e-6;

  const o1 = orient(a, b, c);
  const o2 = orient(a, b, d);
  const o3 = orient(c, d, a);
  const o4 = orient(c, d, b);

  if (((o1 > 0 && o2 < 0) || (o1 < 0 && o2 > 0)) && ((o3 > 0 && o4 < 0) || (o3 < 0 && o4 > 0))) {
    return true;
  }
  if (Math.abs(o1) < 1e-6 && onSeg(a, c, b)) return true;
  if (Math.abs(o2) < 1e-6 && onSeg(a, d, b)) return true;
  if (Math.abs(o3) < 1e-6 && onSeg(c, a, d)) return true;
  if (Math.abs(o4) < 1e-6 && onSeg(c, b, d)) return true;
  return false;
}

/**
 * Validates an arena against all procedural map-design rules.
 * Returns an empty array when the arena is flawless.
 */
export function validateArenaRules(arena: ArenaDefinition): string[] {
  const errors: string[] = [];
  const b = arena.bounds;

  // Rule 1: Finite bounds, parTimeSec, and spawn clearance
  if (
    !Number.isFinite(b.minX) ||
    !Number.isFinite(b.minY) ||
    !Number.isFinite(b.maxX) ||
    !Number.isFinite(b.maxY) ||
    b.maxX <= b.minX ||
    b.maxY <= b.minY
  ) {
    errors.push(`[${arena.id}] Invalid arena bounds.`);
  }
  if (!Number.isFinite(arena.parTimeSec) || arena.parTimeSec <= 0) {
    errors.push(`[${arena.id}] parTimeSec must be positive.`);
  }
  if (
    !Number.isFinite(arena.spawn.x) ||
    !Number.isFinite(arena.spawn.y) ||
    arena.spawn.x < b.minX ||
    arena.spawn.x > b.maxX ||
    arena.spawn.y < b.minY ||
    arena.spawn.y > b.maxY
  ) {
    errors.push(`[${arena.id}] Spawn is outside arena bounds.`);
  } else {
    for (let wi = 0; wi < arena.walls.length; wi++) {
      const w = arena.walls[wi];
      const d = Math.sqrt(closestPointOnSegment(arena.spawn, w.a, w.b).distSq);
      if (d < ARENA_RULES.MIN_WALL_SPAWN_CLEARANCE) {
        errors.push(
          `[${arena.id}] Spawn is too close to wall #${wi} (${Math.round(d)}px < ${ARENA_RULES.MIN_WALL_SPAWN_CLEARANCE}px).`
        );
      }
    }
  }

  // Rule 2 & 3: Hub orbitRadius, latchRadius, and wall clearance
  for (const h of arena.hubs) {
    if (h.orbitRadius === undefined || !Number.isFinite(h.orbitRadius)) {
      errors.push(`[${arena.id}] Hub "${h.id}" is missing an explicit orbitRadius.`);
      continue;
    }
    if (h.orbitRadius < ARENA_RULES.MIN_ORBIT_RADIUS || h.orbitRadius > ARENA_RULES.MAX_ORBIT_RADIUS) {
      errors.push(
        `[${arena.id}] Hub "${h.id}" orbitRadius ${h.orbitRadius} is outside [${ARENA_RULES.MIN_ORBIT_RADIUS}, ${ARENA_RULES.MAX_ORBIT_RADIUS}].`
      );
    }
    if (h.latchRadius < h.orbitRadius + 100) {
      errors.push(
        `[${arena.id}] Hub "${h.id}" latchRadius (${h.latchRadius}) must be >= orbitRadius + 100 (${h.orbitRadius + 100}).`
      );
    }
    const minWallDist = h.orbitRadius + ARENA_RULES.MIN_WALL_ORBIT_CLEARANCE;
    for (let wi = 0; wi < arena.walls.length; wi++) {
      const w = arena.walls[wi];
      const d = Math.sqrt(closestPointOnSegment(h.pos, w.a, w.b).distSq);
      if (d < minWallDist) {
        errors.push(
          `[${arena.id}] Hub "${h.id}" is too close to wall #${wi} (${Math.round(d)}px < ${minWallDist}px).`
        );
      }
    }
  }

  // Rule 4: Prisms inside a hub's orbit must lie strictly in the tether-slice zone
  for (const p of arena.prisms) {
    for (const h of arena.hubs) {
      if (h.orbitRadius === undefined) continue;
      const d = dist(p.pos, h.pos);
      if (d < h.orbitRadius + 20) {
        const minPrismDist = h.radius + p.radius + 10;
        const maxPrismDist = h.orbitRadius - 12;
        if (d < minPrismDist || d > maxPrismDist) {
          errors.push(
            `[${arena.id}] Prism "${p.id}" near hub "${h.id}" sits at ${Math.round(d)}px (must be in [${minPrismDist}, ${maxPrismDist}]).`
          );
        }
      }
    }
  }

  // Rule 5: Mag-Rail wall clearance
  for (const r of arena.magRails) {
    for (let pi = 0; pi < r.points.length; pi++) {
      const pt = r.points[pi];
      for (let wi = 0; wi < arena.walls.length; wi++) {
        const w = arena.walls[wi];
        const d = Math.sqrt(closestPointOnSegment(pt, w.a, w.b).distSq);
        if (d < ARENA_RULES.MIN_WALL_RAIL_CLEARANCE) {
          errors.push(
            `[${arena.id}] Mag-Rail "${r.id}" point #${pi} is too close to wall #${wi} (${Math.round(d)}px < ${ARENA_RULES.MIN_WALL_RAIL_CLEARANCE}px).`
          );
          break;
        }
      }
    }
  }

  // Rule 6: Flow path continuity, zero wall intersections, and hazard clearance
  const fp = arena.flowPath ?? [];
  if (fp.length < 2) {
    errors.push(`[${arena.id}] Arena must define a flowPath with at least 2 waypoints.`);
  } else {
    for (let i = 0; i < fp.length - 1; i++) {
      const a = fp[i];
      const c = fp[i + 1];
      for (let wi = 0; wi < arena.walls.length; wi++) {
        const w = arena.walls[wi];
        if (segmentsIntersect(a, c, w.a, w.b)) {
          errors.push(`[${arena.id}] flowPath segment ${i}->${i + 1} intersects wall #${wi}.`);
        }
      }
    }
    for (let i = 0; i < fp.length; i++) {
      const pt = fp[i];
      for (let wi = 0; wi < arena.walls.length; wi++) {
        const w = arena.walls[wi];
        if (w.kind !== 'hazard') continue;
        const d = Math.sqrt(closestPointOnSegment(pt, w.a, w.b).distSq);
        if (d < ARENA_RULES.MIN_HAZARD_FLOW_CLEARANCE) {
          errors.push(
            `[${arena.id}] flowPath waypoint #${i} is too close to hazard wall #${wi} (${Math.round(d)}px < ${ARENA_RULES.MIN_HAZARD_FLOW_CLEARANCE}px).`
          );
        }
      }
    }
  }

  // Rule 7: Every shard is finite and strictly inside arena bounds
  for (const s of arena.shards) {
    if (
      !Number.isFinite(s.pos.x) ||
      !Number.isFinite(s.pos.y) ||
      s.pos.x < b.minX ||
      s.pos.x > b.maxX ||
      s.pos.y < b.minY ||
      s.pos.y > b.maxY
    ) {
      errors.push(`[${arena.id}] Shard "${s.id}" is non-finite or outside arena bounds.`);
    }
  }

  for (const m of arena.magnets ?? []) {
    if (
      !Number.isFinite(m.pos.x) ||
      !Number.isFinite(m.pos.y) ||
      m.pos.x < b.minX ||
      m.pos.x > b.maxX ||
      m.pos.y < b.minY ||
      m.pos.y > b.maxY
    ) {
      errors.push(`[${arena.id}] Magnet "${m.id}" is non-finite or outside arena bounds.`);
    }
    if (!Number.isFinite(m.radius) || m.radius <= 0) {
      errors.push(`[${arena.id}] Magnet "${m.id}" must have positive radius.`);
    }
    if (!Number.isFinite(m.durationSec) || m.durationSec <= 0) {
      errors.push(`[${arena.id}] Magnet "${m.id}" must have positive durationSec.`);
    }
  }

  // Rule 8: Every star and magnet must sit strictly on the desired flowPath (no orphan items in empty space)
  const minDistToFlowPath = (pt: Vec2): number => {
    if (fp.length < 2) return Infinity;
    let bestSq = Infinity;
    for (let i = 0; i < fp.length - 1; i++) {
      const cp = closestPointOnSegment(pt, fp[i], fp[i + 1]);
      if (cp.distSq < bestSq) bestSq = cp.distSq;
    }
    return Math.sqrt(bestSq);
  };

  if (fp.length >= 2) {
    for (const s of arena.shards) {
      const d = minDistToFlowPath(s.pos);
      if (d > ARENA_RULES.MAX_SHARD_FLOW_DEVIATION) {
        errors.push(
          `[${arena.id}] Star "${s.id}" sits ${Math.round(d)}px off flowPath (max ${ARENA_RULES.MAX_SHARD_FLOW_DEVIATION}px).`
        );
      }
    }
    for (const m of arena.magnets ?? []) {
      const d = minDistToFlowPath(m.pos);
      if (d > ARENA_RULES.MAX_MAGNET_FLOW_DEVIATION) {
        errors.push(
          `[${arena.id}] Magnet "${m.id}" sits ${Math.round(d)}px off flowPath (max ${ARENA_RULES.MAX_MAGNET_FLOW_DEVIATION}px).`
        );
      }
    }

    // Rule 9: Bumpers must stay clear of the desired flowPath
    for (const bmp of arena.bumpers) {
      const d = minDistToFlowPath(bmp.pos);
      const minClear = bmp.radius + ARENA_RULES.MIN_BUMPER_FLOW_CLEARANCE;
      if (d < minClear) {
        errors.push(
          `[${arena.id}] Bumper "${bmp.id}" blocks flowPath (${Math.round(d)}px < ${minClear}px).`
        );
      }
    }
  }

  return errors;
}
