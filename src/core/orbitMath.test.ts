import { describe, expect, it } from 'vitest';
import { cross, dot, normalize, sub } from './math';
import {
  computeHubToHubTangent,
  computeHubToPointTangent,
  computePointToHubTangent,
  sampleOrbitArc,
} from './orbitMath';

describe('orbitMath tangent geometry', () => {
  it('computes exact hub-to-point tangents for both CW and CCW', () => {
    const center = { x: 100, y: -50 };
    const radius = 160;
    const target = { x: 640, y: 120 };

    for (const dir of [1, -1] as const) {
      const res = computeHubToPointTangent(center, radius, dir, target);
      expect(res).not.toBeNull();
      const rVec = sub(res!.releasePoint, center);
      const travel = normalize(sub(res!.arrivalPoint, res!.releasePoint));

      // Radius perpendicular to release tangent
      expect(dot(normalize(rVec), res!.releaseDir)).toBeCloseTo(0, 5);
      // Forward tangent points straight into target
      expect(dot(travel, res!.releaseDir)).toBeCloseTo(1, 5);
      // Orbit angular direction matches cross product sign
      expect(Math.sign(cross(rVec, res!.releaseDir))).toBe(dir);
    }
  });

  it('computes exact point-to-hub tangents for both CW and CCW', () => {
    const origin = { x: -400, y: 150 };
    const center = { x: 0, y: 0 };
    const radius = 150;

    for (const dir of [1, -1] as const) {
      const res = computePointToHubTangent(origin, center, radius, dir);
      expect(res).not.toBeNull();
      const rVec = sub(res!.arrivalPoint, center);
      const travel = normalize(sub(res!.arrivalPoint, res!.releasePoint));

      // Perpendicular to arrival radius
      expect(dot(normalize(rVec), travel)).toBeCloseTo(0, 5);
      // Direction of arrival matches releaseDir
      expect(dot(travel, res!.releaseDir)).toBeCloseTo(1, 5);
      // Cross product sign matches requested orbit direction
      expect(Math.sign(cross(rVec, travel))).toBe(dir);
    }
  });

  it('computes exact hub-to-hub external and internal cross-tangents', () => {
    const c1 = { x: -420, y: -60 };
    const c2 = { x: 420, y: 80 };
    const r1 = 165;
    const r2 = 175;

    for (const d1 of [1, -1] as const) {
      for (const d2 of [1, -1] as const) {
        const res = computeHubToHubTangent(c1, r1, d1, c2, r2, d2);
        expect(res).not.toBeNull();

        const r1Vec = sub(res!.releasePoint, c1);
        const r2Vec = sub(res!.arrivalPoint, c2);
        const travel = normalize(sub(res!.arrivalPoint, res!.releasePoint));

        // Perpendicular to both circles
        expect(dot(normalize(r1Vec), travel)).toBeCloseTo(0, 5);
        expect(dot(normalize(r2Vec), travel)).toBeCloseTo(0, 5);
        // Forward tangent matches travel direction
        expect(dot(travel, res!.releaseDir)).toBeCloseTo(1, 5);
        // Matches orbit directions on departure and arrival hubs
        expect(Math.sign(cross(r1Vec, travel))).toBe(d1);
        expect(Math.sign(cross(r2Vec, travel))).toBe(d2);
      }
    }
  });

  it('returns null when tangent geometry is impossible', () => {
    expect(computeHubToPointTangent({ x: 0, y: 0 }, 150, 1, { x: 100, y: 0 })).toBeNull();
    expect(computePointToHubTangent({ x: 80, y: 0 }, { x: 0, y: 0 }, 150, -1)).toBeNull();
    expect(computeHubToHubTangent({ x: 0, y: 0 }, 160, 1, { x: 200, y: 0 }, 160, -1)).toBeNull();
  });

  it('samples orbit arcs cleanly in requested direction', () => {
    const pts = sampleOrbitArc({ x: 0, y: 0 }, 150, 0, Math.PI / 2, 1);
    expect(pts.length).toBeGreaterThanOrEqual(4);
    expect(pts[0].x).toBeCloseTo(150, 0);
    expect(pts[pts.length - 1].y).toBeCloseTo(150, 0);

    // Full revolution when start === end
    const full = sampleOrbitArc({ x: 0, y: 0 }, 150, 0, 0, -1);
    expect(full.length).toBeGreaterThan(20);
  });
});
