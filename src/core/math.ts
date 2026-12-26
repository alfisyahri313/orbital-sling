export interface Vec2 {
  x: number;
  y: number;
}

export function vec(x: number, y: number): Vec2 {
  return { x, y };
}

export function add(a: Vec2, b: Vec2): Vec2 {
  return { x: a.x + b.x, y: a.y + b.y };
}

export function sub(a: Vec2, b: Vec2): Vec2 {
  return { x: a.x - b.x, y: a.y - b.y };
}

export function scale(v: Vec2, s: number): Vec2 {
  return { x: v.x * s, y: v.y * s };
}

export function dot(a: Vec2, b: Vec2): number {
  return a.x * b.x + a.y * b.y;
}

export function cross(a: Vec2, b: Vec2): number {
  return a.x * b.y - a.y * b.x;
}

export function lenSq(v: Vec2): number {
  return v.x * v.x + v.y * v.y;
}

export function len(v: Vec2): number {
  return Math.hypot(v.x, v.y);
}

export function dist(a: Vec2, b: Vec2): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

export function normalize(v: Vec2): Vec2 {
  const l = Math.hypot(v.x, v.y);
  if (l < 1e-6) return { x: 1, y: 0 };
  return { x: v.x / l, y: v.y / l };
}

export function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function reflect(v: Vec2, normal: Vec2): Vec2 {
  const d = dot(v, normal);
  return {
    x: v.x - 2 * d * normal.x,
    y: v.y - 2 * d * normal.y,
  };
}

export interface ClosestPointResult {
  point: Vec2;
  distSq: number;
  t: number;
}

export function closestPointOnSegment(p: Vec2, a: Vec2, b: Vec2): ClosestPointResult {
  const abx = b.x - a.x;
  const aby = b.y - a.y;
  const abLenSq = abx * abx + aby * aby;
  if (abLenSq < 1e-8) {
    const dx = p.x - a.x;
    const dy = p.y - a.y;
    return { point: { x: a.x, y: a.y }, distSq: dx * dx + dy * dy, t: 0 };
  }
  const t = clamp(((p.x - a.x) * abx + (p.y - a.y) * aby) / abLenSq, 0, 1);
  const cx = a.x + abx * t;
  const cy = a.y + aby * t;
  const dx = p.x - cx;
  const dy = p.y - cy;
  return { point: { x: cx, y: cy }, distSq: dx * dx + dy * dy, t };
}

export interface RayHit {
  t: number;
  point: Vec2;
  normal: Vec2;
  kind: 'safe' | 'hazard' | 'bumper';
}

export function raycastSegment(
  origin: Vec2,
  dir: Vec2,
  a: Vec2,
  b: Vec2,
  maxDist: number,
  kind: 'safe' | 'hazard'
): RayHit | null {
  const v1x = origin.x - a.x;
  const v1y = origin.y - a.y;
  const v2x = b.x - a.x;
  const v2y = b.y - a.y;
  const v3x = -dir.y;
  const v3y = dir.x;

  const denom = v2x * v3x + v2y * v3y;
  if (Math.abs(denom) < 1e-6) return null;

  const t1 = (v2x * v1y - v2y * v1x) / denom;
  const t2 = (v1x * v3x + v1y * v3y) / denom;

  if (t1 >= 2 && t1 <= maxDist && t2 >= 0 && t2 <= 1) {
    const segLen = Math.hypot(v2x, v2y) || 1;
    let nx = -v2y / segLen;
    let ny = v2x / segLen;
    if (nx * dir.x + ny * dir.y > 0) {
      nx = -nx;
      ny = -ny;
    }
    return {
      t: t1,
      point: { x: origin.x + dir.x * t1, y: origin.y + dir.y * t1 },
      normal: { x: nx, y: ny },
      kind,
    };
  }
  return null;
}

export function raycastCircle(
  origin: Vec2,
  dir: Vec2,
  center: Vec2,
  radius: number,
  maxDist: number
): RayHit | null {
  const ocx = origin.x - center.x;
  const ocy = origin.y - center.y;
  const b = ocx * dir.x + ocy * dir.y;
  const c = ocx * ocx + ocy * ocy - radius * radius;
  const disc = b * b - c;
  if (disc < 0) return null;
  const t = -b - Math.sqrt(disc);
  if (t >= 2 && t <= maxDist) {
    const px = origin.x + dir.x * t;
    const py = origin.y + dir.y * t;
    const n = normalize({ x: px - center.x, y: py - center.y });
    return { t, point: { x: px, y: py }, normal: n, kind: 'bumper' };
  }
  return null;
}
