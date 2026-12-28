import { clamp, dist, normalize, sub, type Vec2 } from './math';

export interface OrbitTangentResult {
  releasePoint: Vec2;
  releaseAngle: number;
  releaseDir: Vec2;
  arrivalPoint: Vec2;
  arrivalAngle?: number;
  length: number;
}

/**
 * Wraps an angle in radians into [-PI, PI].
 */
export function wrapAngle(rad: number): number {
  let a = rad;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

/**
 * Wraps an angle in radians into [0, 2*PI).
 */
export function wrapPositiveAngle(rad: number): number {
  const twoPi = Math.PI * 2;
  let a = rad % twoPi;
  if (a < 0) a += twoPi;
  return a;
}

/**
 * Returns the world-space point on a circle at the given angle (+X right, +Y down).
 */
export function orbitPoint(center: Vec2, radius: number, angle: number): Vec2 {
  return {
    x: center.x + Math.cos(angle) * radius,
    y: center.y + Math.sin(angle) * radius,
  };
}

/**
 * Returns the unit tangent vector on a circle at `angle` moving in orbit direction `dir`
 * (`+1` = increasing angle / visual CW, `-1` = decreasing angle / visual CCW).
 */
export function orbitTangent(angle: number, dir: 1 | -1): Vec2 {
  return {
    x: -Math.sin(angle) * dir,
    y: Math.cos(angle) * dir,
  };
}

/**
 * Computes the exact tangential release point from an orbit circle `(center, radius, dir)`
 * whose forward tangent passes directly through `target`.
 */
export function computeHubToPointTangent(
  center: Vec2,
  radius: number,
  dir: 1 | -1,
  target: Vec2
): OrbitTangentResult | null {
  const dx = target.x - center.x;
  const dy = target.y - center.y;
  const d = Math.hypot(dx, dy);
  if (d <= radius + 1e-3) return null;

  const alpha = Math.atan2(dy, dx);
  const phi = Math.acos(clamp(radius / d, -1, 1));
  const releaseAngle = wrapAngle(alpha - dir * phi);
  const releasePoint = orbitPoint(center, radius, releaseAngle);
  const releaseDir = orbitTangent(releaseAngle, dir);

  return {
    releasePoint,
    releaseAngle,
    releaseDir,
    arrivalPoint: { x: target.x, y: target.y },
    length: dist(releasePoint, target),
  };
}

/**
 * Computes the exact incoming tangent line from `origin` onto an orbit circle `(center, radius)`
 * entering with orbit direction `dir`.
 */
export function computePointToHubTangent(
  origin: Vec2,
  center: Vec2,
  radius: number,
  dir: 1 | -1
): OrbitTangentResult | null {
  const vx = origin.x - center.x;
  const vy = origin.y - center.y;
  const d = Math.hypot(vx, vy);
  if (d <= radius + 1e-3) return null;

  const beta = Math.atan2(vy, vx);
  const phi = Math.acos(clamp(radius / d, -1, 1));
  const arrivalAngle = wrapAngle(beta + dir * phi);
  const arrivalPoint = orbitPoint(center, radius, arrivalAngle);
  const releaseDir = normalize(sub(arrivalPoint, origin));

  return {
    releasePoint: { x: origin.x, y: origin.y },
    releaseAngle: Math.atan2(releaseDir.y, releaseDir.x),
    releaseDir,
    arrivalPoint,
    arrivalAngle,
    length: dist(origin, arrivalPoint),
  };
}

/**
 * Computes the exact common tangent between two hub orbit circles:
 * - Same direction (`d1 === d2`): external common tangent
 * - Opposite direction (`d1 !== d2`): internal figure-8 cross-tangent
 */
export function computeHubToHubTangent(
  c1: Vec2,
  r1: number,
  d1: 1 | -1,
  c2: Vec2,
  r2: number,
  d2: 1 | -1
): OrbitTangentResult | null {
  const dx = c2.x - c1.x;
  const dy = c2.y - c1.y;
  const D = Math.hypot(dx, dy);
  const alpha = Math.atan2(dy, dx);

  let releaseAngle: number;
  let arrivalAngle: number;

  if (d1 === d2) {
    if (D <= Math.abs(r1 - r2) + 1e-3) return null;
    const ratio = (r1 - r2) / D;
    const phi = Math.acos(clamp(ratio, -1, 1));
    releaseAngle = wrapAngle(alpha - d1 * phi);
    arrivalAngle = releaseAngle;
  } else {
    if (D <= r1 + r2 + 1e-3) return null;
    const ratio = (r1 + r2) / D;
    const phi = Math.acos(clamp(ratio, -1, 1));
    releaseAngle = wrapAngle(alpha - d1 * phi);
    arrivalAngle = wrapAngle(releaseAngle + Math.PI);
  }

  const releasePoint = orbitPoint(c1, r1, releaseAngle);
  const arrivalPoint = orbitPoint(c2, r2, arrivalAngle);
  const releaseDir = orbitTangent(releaseAngle, d1);

  return {
    releasePoint,
    releaseAngle,
    releaseDir,
    arrivalPoint,
    arrivalAngle,
    length: dist(releasePoint, arrivalPoint),
  };
}

/**
 * Samples points along an orbit arc moving in direction `dir` from `startAngle` to `endAngle`.
 * Wraps around a full extra revolution if the positive sweep is smaller than `minArcRad`.
 */
export function sampleOrbitArc(
  center: Vec2,
  radius: number,
  startAngle: number,
  endAngle: number,
  dir: 1 | -1,
  minArcRad = 0.25,
  stepRad = 0.26
): Vec2[] {
  let sweep = wrapPositiveAngle((endAngle - startAngle) * dir);
  if (sweep < minArcRad) {
    sweep += Math.PI * 2;
  }
  const steps = Math.max(4, Math.ceil(sweep / stepRad) + 1);
  const out: Vec2[] = [];
  for (let i = 0; i < steps; i++) {
    const t = i / (steps - 1);
    const a = startAngle + dir * sweep * t;
    out.push({
      x: Math.round(center.x + Math.cos(a) * radius),
      y: Math.round(center.y + Math.sin(a) * radius),
    });
  }
  return out;
}
