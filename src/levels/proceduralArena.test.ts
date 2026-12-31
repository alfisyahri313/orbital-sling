import { describe, expect, it } from 'vitest';
import { createSeededRng } from '../core/perks';
import { STAR_COLOR, validateArenaRules } from './arenaRules';
import {
  PROCEDURAL_TEMPLATES,
  computeDifficultyProfile,
  generateProceduralArena,
  type ProceduralTemplateId,
} from './proceduralArena';

describe('proceduralArena', () => {
  it('generates identical arenas deterministically for the same (seed, stage)', () => {
    const a = generateProceduralArena(987654, 4);
    const b = generateProceduralArena(987654, 4);
    expect(a.template).toBe(b.template);
    expect(a.difficulty).toEqual(b.difficulty);
    expect(a.arena).toEqual(b.arena);
  });

  it('uses all 5 layout templates and never repeats consecutive templates in a run', () => {
    const seen = new Set<ProceduralTemplateId>();
    const seeds = [101, 202, 303, 404];
    for (const seed of seeds) {
      let prev: ProceduralTemplateId | null = null;
      for (let stage = 1; stage <= 15; stage++) {
        const res = generateProceduralArena(seed, stage);
        seen.add(res.template);
        if (prev !== null) {
          expect(res.template).not.toBe(prev);
        }
        prev = res.template;
      }
    }
    expect(seen.size).toBe(PROCEDURAL_TEMPLATES.length);
  });

  it('passes all 9 validateArenaRules checks across 60 generated sectors with golden stars and magnets', () => {
    const seeds = [11, 2026, 77777];
    for (const seed of seeds) {
      for (let stage = 1; stage <= 20; stage++) {
        const res = generateProceduralArena(seed, stage);
        const violations = validateArenaRules(res.arena);
        expect(violations, `Seed ${seed} stage ${stage} (${res.template})`).toEqual([]);
        expect(res.arena.flowStages?.length ?? 0).toBeGreaterThanOrEqual(2);
        expect((res.arena.magnets ?? []).length).toBeGreaterThanOrEqual(1);
        for (const shard of res.arena.shards) {
          expect(shard.color).toBe(STAR_COLOR);
        }
      }
    }
  });

  it('escalates difficulty tiers, hubs, hazards, and rail speed at higher stages', () => {
    const d1 = computeDifficultyProfile(1, createSeededRng(100));
    const d8 = computeDifficultyProfile(8, createSeededRng(100));
    const d15 = computeDifficultyProfile(15, createSeededRng(100));

    expect(d1.tier).toBe(1);
    expect(d8.tier).toBeGreaterThan(d1.tier);
    expect(d15.tier).toBe(4);
    expect(d8.hubCount).toBeGreaterThanOrEqual(d1.hubCount);
    expect(d8.hazardTargetCount).toBeGreaterThan(d1.hazardTargetCount);
    expect(d8.railBoostSpeed).toBeGreaterThan(d1.railBoostSpeed);
    expect(d15.railBoostSpeed).toBeGreaterThan(d8.railBoostSpeed);
    expect(d15.hazardTargetCount).toBeGreaterThanOrEqual(d8.hazardTargetCount);
  });
});
