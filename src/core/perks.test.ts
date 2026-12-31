import { describe, expect, it } from 'vitest';
import {
  PERK_CATALOG,
  applyPerkChoice,
  computeRunModifiers,
  createEndlessRun,
  rollPerkChoices,
  type PerkId,
} from './perks';

describe('perks & Endless run modifiers', () => {
  it('defines 12 unique perks with valid rarity and positive maxStacks', () => {
    expect(PERK_CATALOG.length).toBe(12);
    const ids = new Set<PerkId>();
    for (const spec of PERK_CATALOG) {
      expect(ids.has(spec.id)).toBe(false);
      ids.add(spec.id);
      expect(['common', 'rare', 'epic']).toContain(spec.rarity);
      expect(spec.maxStacks).toBeGreaterThanOrEqual(1);
      expect(spec.name.length).toBeGreaterThan(0);
      expect(spec.description.length).toBeGreaterThan(0);
    }
  });

  it('rolls deterministic, distinct perk choices and excludes maxed perks', () => {
    const first = rollPerkChoices({}, 1, 12345, 0, 3);
    const second = rollPerkChoices({}, 1, 12345, 0, 3);
    expect(first.map((p) => p.id)).toEqual(second.map((p) => p.id));
    expect(new Set(first.map((p) => p.id)).size).toBe(3);

    // Reroll index changes seed draw (check across several reroll offsets to avoid chance equality)
    const rerolledSets = [1, 2, 3].map((idx) =>
      rollPerkChoices({}, 1, 12345, idx, 3).map((p) => p.id).join(',')
    );
    expect(rerolledSets.some((sig) => sig !== first.map((p) => p.id).join(','))).toBe(true);

    // Max out every perk except two — only those two remain eligible
    const almostMaxed: Partial<Record<PerkId, number>> = {};
    for (const spec of PERK_CATALOG) {
      if (spec.id !== 'shield-aegis' && spec.id !== 'star-siphon') {
        almostMaxed[spec.id] = spec.maxStacks;
      }
    }
    const remaining = rollPerkChoices(almostMaxed, 5, 777, 0, 3);
    expect(remaining.map((p) => p.id).sort()).toEqual(['shield-aegis', 'star-siphon']);

    // Fully maxed returns empty list
    almostMaxed['shield-aegis'] = 1;
    almostMaxed['star-siphon'] = 2;
    expect(rollPerkChoices(almostMaxed, 5, 777, 0, 3)).toEqual([]);
  });

  it('computes stacked perk modifiers and respects cooldown floors and thresholds', () => {
    const mods = computeRunModifiers({
      'reinforced-hull': 2,
      'wide-tether': 2,
      'turbo-slingshot': 2,
      'combo-keeper': 2,
      'quick-pulse': 5,
      'magnet-overdrive': 2,
      'capacitor-nova': 2,
      'rail-afterburner': 2,
      'star-siphon': 2,
      'prism-breaker': 1,
      'shield-aegis': 1,
      'star-nova': 1,
    });

    expect(mods.maxShieldBonus).toBe(60);
    expect(mods.latchRangeBonus).toBe(110);
    expect(mods.releaseWindowBonusDeg).toBe(10);
    expect(mods.apexBoostBonus).toBeCloseTo(0.2, 5);
    expect(mods.surgeSpeedBonus).toBe(240);
    expect(mods.comboTimerBonusSec).toBeCloseTo(2.4, 5);
    expect(mods.pulseCooldownMult).toBe(0.35);
    expect(mods.pulseRadiusBonus).toBe(325);
    expect(mods.magnetDurationBonusSec).toBeCloseTo(7.0, 5);
    expect(mods.magnetRangeBonus).toBe(160);
    expect(mods.startSectorMagnetSec).toBeCloseTo(7.0, 5);
    expect(mods.capacitorChargeMult).toBeCloseTo(1.6, 5);
    expect(mods.capacitorShieldBonus).toBe(50);
    expect(mods.capacitorScoreBonus).toBe(400);
    expect(mods.railSpeedMult).toBeCloseTo(1.3, 5);
    expect(mods.railPassiveVacuumRadius).toBe(195);
    expect(mods.railSurgeBonusSec).toBeCloseTo(1.2, 5);
    expect(mods.starSiphonInterval).toBe(8);
    expect(mods.prismSurgeSec).toBeCloseTo(1.2, 5);
    expect(mods.prismShieldBonus).toBe(15);
    expect(mods.prismScoreBonus).toBe(150);
    expect(mods.aegisChargesPerSector).toBe(1);
    expect(mods.sectorClearHealBonus).toBe(15);
    expect(mods.scoreMult).toBeCloseTo(1.4 * 1.35, 5);

    const lvl1Siphon = computeRunModifiers({ 'star-siphon': 1 });
    expect(lvl1Siphon.starSiphonInterval).toBe(12);
  });

  it('applies stage mutators on top of perk modifiers', () => {
    const solar = computeRunModifiers({}, 'solar-wind');
    expect(solar.cruiseSpeedMult).toBeCloseTo(1.15, 5);
    expect(solar.surgeSpeedBonus).toBe(150);
    expect(solar.scoreMult).toBeCloseTo(1.15, 5);

    const mag = computeRunModifiers({ 'rail-afterburner': 1 }, 'mag-surge');
    expect(mag.railSpeedMult).toBeCloseTo(1.15 * 1.2, 5);
    expect(mag.scoreMult).toBeCloseTo(1.15, 5);

    const razor = computeRunModifiers({}, 'razor-corners');
    expect(razor.scoreMult).toBeCloseTo(1.25, 5);

    const storm = computeRunModifiers({}, 'star-storm');
    expect(storm.scoreMult).toBeCloseTo(1.2, 5);
  });

  it('applies immediate perk effects for Clay Plating and Golden Harvest', () => {
    const run = createEndlessRun(42);
    run.shield = 60;
    const initialRerolls = run.rerollsLeft;

    applyPerkChoice(run, 'reinforced-hull');
    expect(run.perks['reinforced-hull']).toBe(1);
    expect(run.maxShield).toBe(130);
    expect(run.shield).toBe(110);

    applyPerkChoice(run, 'star-nova');
    expect(run.perks['star-nova']).toBe(1);
    expect(run.rerollsLeft).toBe(initialRerolls + 1);

    // Enforces max stack cap (Clay Aegis maxStacks = 1)
    applyPerkChoice(run, 'shield-aegis');
    applyPerkChoice(run, 'shield-aegis');
    expect(run.perks['shield-aegis']).toBe(1);
  });
});
