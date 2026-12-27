import { describe, expect, it } from 'vitest';
import {
  add,
  clamp,
  closestPointOnSegment,
  cross,
  dist,
  dot,
  len,
  lenSq,
  lerp,
  normalize,
  raycastCircle,
  raycastSegment,
  reflect,
  scale,
  sub,
  vec,
} from './math';

describe('math utilities', () => {
  it('performs basic 2D vector operations accurately', () => {
    const a = vec(3, 4);
    const b = vec(1, -2);
    expect(add(a, b)).toEqual({ x: 4, y: 2 });
    expect(sub(a, b)).toEqual({ x: 2, y: 6 });
    expect(scale(a, 2)).toEqual({ x: 6, y: 8 });
    expect(dot(a, b)).toBe(-5);
    expect(cross(a, b)).toBe(-10);
    expect(lenSq(a)).toBe(25);
    expect(len(a)).toBe(5);
    expect(dist(vec(0, 0), a)).toBe(5);
  });

  it('normalizes vectors safely including zero-length fallback', () => {
    const n = normalize(vec(3, 4));
    expect(n.x).toBeCloseTo(0.6);
    expect(n.y).toBeCloseTo(0.8);
    expect(normalize(vec(0, 0))).toEqual({ x: 1, y: 0 });
  });

  it('clamps and lerps scalars', () => {
    expect(clamp(15, 0, 10)).toBe(10);
    expect(clamp(-5, 0, 10)).toBe(0);
    expect(clamp(4, 0, 10)).toBe(4);
    expect(lerp(10, 20, 0.25)).toBeCloseTo(12.5);
  });

  it('reflects velocity across a surface normal', () => {
    const r = reflect(vec(1, -1), vec(0, 1));
    expect(r.x).toBeCloseTo(1);
    expect(r.y).toBeCloseTo(1);
  });

  it('computes closestPointOnSegment for interior, endpoints, and degenerate segments', () => {
    const mid = closestPointOnSegment(vec(5, 3), vec(0, 0), vec(10, 0));
    expect(mid.point).toEqual({ x: 5, y: 0 });
    expect(mid.t).toBeCloseTo(0.5);
    expect(mid.distSq).toBeCloseTo(9);

    const before = closestPointOnSegment(vec(-4, 3), vec(0, 0), vec(10, 0));
    expect(before.point).toEqual({ x: 0, y: 0 });
    expect(before.t).toBe(0);
    expect(before.distSq).toBeCloseTo(25);

    const after = closestPointOnSegment(vec(12, 0), vec(0, 0), vec(10, 0));
    expect(after.point).toEqual({ x: 10, y: 0 });
    expect(after.t).toBe(1);

    const degen = closestPointOnSegment(vec(3, 4), vec(0, 0), vec(0, 0));
    expect(degen.point).toEqual({ x: 0, y: 0 });
    expect(degen.distSq).toBeCloseTo(25);
  });

  it('raycasts against wall segments and orients normals against the ray', () => {
    const hit = raycastSegment(vec(0, 0), vec(1, 0), vec(50, -30), vec(50, 30), 100, 'safe');
    expect(hit).not.toBeNull();
    expect(hit!.t).toBeCloseTo(50);
    expect(hit!.point.x).toBeCloseTo(50);
    expect(hit!.point.y).toBeCloseTo(0);
    expect(hit!.normal.x).toBeCloseTo(-1);
    expect(hit!.kind).toBe('safe');

    const miss = raycastSegment(vec(0, 0), vec(0, 1), vec(50, -30), vec(50, 30), 100, 'hazard');
    expect(miss).toBeNull();

    const tooFar = raycastSegment(vec(0, 0), vec(1, 0), vec(200, -30), vec(200, 30), 100, 'hazard');
    expect(tooFar).toBeNull();
  });

  it('raycasts against circles and returns outward bumper normal', () => {
    const hit = raycastCircle(vec(0, 0), vec(1, 0), vec(100, 0), 20, 200);
    expect(hit).not.toBeNull();
    expect(hit!.t).toBeCloseTo(80);
    expect(hit!.point.x).toBeCloseTo(80);
    expect(hit!.normal.x).toBeCloseTo(-1);
    expect(hit!.kind).toBe('bumper');

    expect(raycastCircle(vec(0, 0), vec(1, 0), vec(100, 50), 20, 200)).toBeNull();
    expect(raycastCircle(vec(0, 0), vec(1, 0), vec(100, 0), 20, 50)).toBeNull();
  });
});
