import { describe, expect, it } from 'vitest';
import { STAR_COLOR, validateArenaRules } from './arenaRules';
import { TOY_ARENAS } from './arenas';

describe('built-in TOY_ARENAS procedural validation', () => {
  it('contains the 4 redesigned rule-generated arenas defaulting to Clay Cosmos with magnets, flowStages, and single-color stars', () => {
    expect(TOY_ARENAS.map((a) => a.id)).toEqual([
      'solar-cradle',
      'slipstream-foundry',
      'nebula-crucible',
      'j-hook-drift',
    ]);
    const ids = new Set(TOY_ARENAS.map((a) => a.id));
    expect(ids.size).toBe(TOY_ARENAS.length);
    for (const arena of TOY_ARENAS) {
      expect(arena.themeId).toBe('clay-world');
      expect((arena.magnets ?? []).length).toBeGreaterThanOrEqual(1);
      expect((arena.flowStages ?? []).length).toBeGreaterThanOrEqual(2);
      for (const s of arena.shards) {
        expect(s.color).toBe(STAR_COLOR);
      }
    }
  });

  it('passes every procedural map-design rule with zero violations', () => {
    for (const arena of TOY_ARENAS) {
      const violations = validateArenaRules(arena);
      expect(violations, `Arena "${arena.id}" rule violations`).toEqual([]);
    }
  });
});
