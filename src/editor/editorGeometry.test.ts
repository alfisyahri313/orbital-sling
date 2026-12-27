import { describe, expect, it } from 'vitest';
import { normalizeDeg, sampleCatmullRom, samplePolylinePoints } from './editorGeometry';

describe('editorGeometry helpers', () => {
  it('samples a 2-point Catmull-Rom line cleanly with start and end preserved', () => {
    const pts = sampleCatmullRom([
      { x: 0, y: 0 },
      { x: 100, y: 0 },
    ]);
    expect(pts.length).toBeGreaterThanOrEqual(2);
    expect(pts[0]).toEqual({ x: 0, y: 0 });
    expect(pts[pts.length - 1]).toEqual({ x: 100, y: 0 });
  });

  it('samples smooth multi-point Catmull-Rom curves preserving endpoints', () => {
    const controls = [
      { x: 0, y: 0 },
      { x: 100, y: 120 },
      { x: 240, y: -40 },
      { x: 360, y: 0 },
    ];
    const pts = sampleCatmullRom(controls, 8);
    expect(pts.length).toBeGreaterThan(controls.length);
    expect(pts[0]).toEqual(controls[0]);
    expect(pts[pts.length - 1]).toEqual(controls[controls.length - 1]);
  });

  it('returns empty array for degenerate polyline inputs', () => {
    expect(samplePolylinePoints([], 3)).toEqual([]);
    expect(samplePolylinePoints([{ x: 0, y: 0 }], 3)).toEqual([]);
    expect(
      samplePolylinePoints(
        [
          { x: 0, y: 0 },
          { x: 100, y: 0 },
        ],
        0
      )
    ).toEqual([]);
  });

  it('samples evenly spaced interior points along a polyline', () => {
    const pts = samplePolylinePoints(
      [
        { x: 0, y: 0 },
        { x: 100, y: 0 },
      ],
      2
    );
    expect(pts).toEqual([
      { x: 25, y: 0 },
      { x: 75, y: 0 },
    ]);

    const mid = samplePolylinePoints(
      [
        { x: 0, y: 0 },
        { x: 100, y: 0 },
      ],
      1
    );
    expect(mid).toEqual([{ x: 50, y: 0 }]);
  });

  it('normalizes radian angles to (-180, 180] degrees', () => {
    expect(normalizeDeg(0)).toBe(0);
    expect(normalizeDeg(Math.PI)).toBe(180);
    expect(normalizeDeg(-Math.PI)).toBe(180);
    expect(normalizeDeg(Math.PI * 1.5)).toBe(-90);
    expect(normalizeDeg(-Math.PI * 1.5)).toBe(90);
  });
});
