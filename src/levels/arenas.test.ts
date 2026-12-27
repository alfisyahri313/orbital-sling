import { describe, expect, it } from 'vitest';
import { validateArenaRules } from './arenaRules';
import { TOY_ARENAS } from './arenas';

describe('built-in TOY_ARENAS procedural validation', () => {
  it('contains the 3 redesigned rule-generated arenas defaulting to Clay Cosmos with magnets', () => {
    expect(TOY_ARENAS.map((a) => a.id)).toEqual([
      'solar-cradle',
      'slipstream-foundry',
      'nebula-crucible',
    ]);
    const ids = new Set(TOY_ARENAS.map((a) => a.id));
    expect(ids.size).toBe(TOY_ARENAS.length);
    for (const arena of TOY_ARENAS) {
      expect(arena.themeId).toBe('clay-world');
      expect((arena.magnets ?? []).length).toBeGreaterThanOrEqual(1);
    }
  });

  it('passes every procedural map-design rule with zero violations', () => {
    for (const arena of TOY_ARENAS) {
      const violations = validateArenaRules(arena);
      expect(violations, `Arena "${arena.id}" rule violations`).toEqual([]);
    }
  });
});
