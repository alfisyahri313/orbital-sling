import { describe, expect, it } from 'vitest';
import { TOY_ARENAS } from './arenas';

describe('built-in TOY_ARENAS validation', () => {
  it('contains 3 uniquely identified arenas with valid metadata', () => {
    expect(TOY_ARENAS.length).toBeGreaterThanOrEqual(3);
    const ids = new Set<string>();
    for (const arena of TOY_ARENAS) {
      expect(arena.id.trim().length).toBeGreaterThan(0);
      expect(ids.has(arena.id)).toBe(false);
      ids.add(arena.id);
      expect(arena.name.trim().length).toBeGreaterThan(0);
      expect(arena.parTimeSec).toBeGreaterThan(0);
      expect(Number.isFinite(arena.spawnAngle)).toBe(true);
    }
  });

  it('has finite bounds containing spawn, hubs, shards, rails, prisms, rings, bumpers, and flow paths', () => {
    const isFinitePoint = (p: { x: number; y: number }) =>
      Number.isFinite(p.x) && Number.isFinite(p.y);

    const isInside = (
      p: { x: number; y: number },
      b: { minX: number; minY: number; maxX: number; maxY: number },
      margin = 200
    ) =>
      p.x >= b.minX - margin &&
      p.x <= b.maxX + margin &&
      p.y >= b.minY - margin &&
      p.y <= b.maxY + margin;

    for (const arena of TOY_ARENAS) {
      const b = arena.bounds;
      expect(Number.isFinite(b.minX)).toBe(true);
      expect(Number.isFinite(b.minY)).toBe(true);
      expect(Number.isFinite(b.maxX)).toBe(true);
      expect(Number.isFinite(b.maxY)).toBe(true);
      expect(b.maxX).toBeGreaterThan(b.minX);
      expect(b.maxY).toBeGreaterThan(b.minY);

      expect(isFinitePoint(arena.spawn)).toBe(true);
      expect(isInside(arena.spawn, b, 0)).toBe(true);

      expect(arena.hubs.length).toBeGreaterThan(0);
      expect(arena.shards.length).toBeGreaterThan(0);

      for (const h of arena.hubs) {
        expect(isFinitePoint(h.pos)).toBe(true);
        expect(isInside(h.pos, b)).toBe(true);
        expect(h.radius).toBeGreaterThan(0);
        expect(h.latchRadius).toBeGreaterThan(h.radius);
      }

      for (const s of arena.shards) {
        expect(isFinitePoint(s.pos)).toBe(true);
        expect(isInside(s.pos, b)).toBe(true);
        expect(s.value).toBeGreaterThan(0);
      }

      for (const r of arena.magRails) {
        expect(r.points.length).toBeGreaterThanOrEqual(2);
        expect(r.boostSpeed).toBeGreaterThan(0);
        for (const p of r.points) {
          expect(isFinitePoint(p)).toBe(true);
          expect(isInside(p, b)).toBe(true);
        }
      }

      for (const pr of arena.prisms) {
        expect(isFinitePoint(pr.pos)).toBe(true);
        expect(isInside(pr.pos, b)).toBe(true);
        expect(pr.radius).toBeGreaterThan(0);
      }

      for (const br of arena.boostRings) {
        expect(isFinitePoint(br.pos)).toBe(true);
        expect(isInside(br.pos, b)).toBe(true);
        expect(br.radius).toBeGreaterThan(0);
      }

      for (const bmp of arena.bumpers) {
        expect(isFinitePoint(bmp.pos)).toBe(true);
        expect(isInside(bmp.pos, b)).toBe(true);
        expect(bmp.radius).toBeGreaterThan(0);
      }

      if (arena.flowPath) {
        expect(arena.flowPath.length).toBeGreaterThanOrEqual(2);
        for (const fp of arena.flowPath) {
          expect(isFinitePoint(fp)).toBe(true);
          expect(isInside(fp, b)).toBe(true);
        }
      }
    }
  });
});
