import { DEFAULT_RUN_MODIFIERS, type RunModifiers } from './types';

export type PerkRarity = 'common' | 'rare' | 'epic';

export type PerkId =
  | 'reinforced-hull'
  | 'wide-tether'
  | 'turbo-slingshot'
  | 'combo-keeper'
  | 'quick-pulse'
  | 'magnet-overdrive'
  | 'capacitor-nova'
  | 'rail-afterburner'
  | 'star-siphon'
  | 'prism-breaker'
  | 'shield-aegis'
  | 'star-nova';

export interface PerkSpec {
  id: PerkId;
  name: string;
  rarity: PerkRarity;
  maxStacks: number;
  icon: string;
  description: string;
}

export const PERK_CATALOG: readonly PerkSpec[] = [
  {
    id: 'reinforced-hull',
    name: 'Clay Plating',
    rarity: 'common',
    maxStacks: 3,
    icon: '🛡️',
    description: '+30 Max Shield & heal +50 immediately.',
  },
  {
    id: 'wide-tether',
    name: 'Long-Arm Latch',
    rarity: 'common',
    maxStacks: 3,
    icon: '◎',
    description: '+55 px Hub Latch Range & +5° Release Gate window.',
  },
  {
    id: 'turbo-slingshot',
    name: 'Hyper Slingshot',
    rarity: 'common',
    maxStacks: 3,
    icon: '⚡',
    description: '+10% Apex Boost & +120 u/s Surge Cap.',
  },
  {
    id: 'combo-keeper',
    name: 'Rhythm Keeper',
    rarity: 'common',
    maxStacks: 3,
    icon: '🔥',
    description: '+1.2 s Combo Timer & +20% Star Score.',
  },
  {
    id: 'quick-pulse',
    name: 'Pulse Dynamo',
    rarity: 'common',
    maxStacks: 3,
    icon: '〰',
    description: '-22% Kinetic Pulse Cooldown & +65 px Vacuum Radius.',
  },
  {
    id: 'magnet-overdrive',
    name: 'Super Magnet',
    rarity: 'rare',
    maxStacks: 3,
    icon: '🧲',
    description: '+3.5 s Magnet Duration, +80 px Range & 3.5 s Sector Start Magnet.',
  },
  {
    id: 'capacitor-nova',
    name: 'Solar Overcharge',
    rarity: 'rare',
    maxStacks: 2,
    icon: '☀',
    description: 'Capacitors charge 30% faster, +25 Shield & +200 Score on burst.',
  },
  {
    id: 'rail-afterburner',
    name: 'Rail Afterburner',
    rarity: 'rare',
    maxStacks: 2,
    icon: '🚄',
    description: '+15% Mag-Rail Speed, 140 px passive rail vacuum & +0.6 s Surge.',
  },
  {
    id: 'star-siphon',
    name: 'Star Siphon',
    rarity: 'rare',
    maxStacks: 2,
    icon: '★',
    description: 'Restore +10 Shield every 12 stars (8 stars at Lv.2).',
  },
  {
    id: 'prism-breaker',
    name: 'Prism Surge',
    rarity: 'rare',
    maxStacks: 2,
    icon: '◆',
    description: 'Shattering a Prism grants +1.2 s Surge, +15 Shield & +150 Score.',
  },
  {
    id: 'shield-aegis',
    name: 'Clay Aegis',
    rarity: 'epic',
    maxStacks: 1,
    icon: '💎',
    description: 'Survive 1 fatal hazard hit per sector with 40 Shield & 1.8 s invulnerability.',
  },
  {
    id: 'star-nova',
    name: 'Golden Harvest',
    rarity: 'epic',
    maxStacks: 2,
    icon: '✦',
    description: '+35% All Score, +15 extra Sector Repair & +1 Reroll right now.',
  },
];

const PERK_MAP = new Map<PerkId, PerkSpec>(PERK_CATALOG.map((p) => [p.id, p]));

export function getPerkSpec(id: PerkId): PerkSpec {
  const spec = PERK_MAP.get(id);
  if (!spec) {
    throw new Error(`Unknown perk id: ${id}`);
  }
  return spec;
}

export type StageMutatorId =
  | 'none'
  | 'solar-wind'
  | 'high-voltage'
  | 'mag-surge'
  | 'razor-corners'
  | 'star-storm';

export interface StageMutatorSpec {
  id: StageMutatorId;
  name: string;
  icon: string;
  description: string;
  scoreBonusPct: number;
}

export const STAGE_MUTATORS: Record<StageMutatorId, StageMutatorSpec> = {
  none: {
    id: 'none',
    name: 'Clear Sky',
    icon: '✧',
    description: 'Standard orbital drift conditions.',
    scoreBonusPct: 0,
  },
  'solar-wind': {
    id: 'solar-wind',
    name: 'Solar Wind',
    icon: '🌪️',
    description: '+15% cruise speed, +150 u/s surge cap, +15% score.',
    scoreBonusPct: 15,
  },
  'high-voltage': {
    id: 'high-voltage',
    name: 'High Voltage',
    icon: '⚡',
    description: 'Extra Capacitor hubs & Prisms, +20% score.',
    scoreBonusPct: 20,
  },
  'mag-surge': {
    id: 'mag-surge',
    name: 'Mag Surge',
    icon: '🚄',
    description: '+20% Mag-Rail speed, +15% score.',
    scoreBonusPct: 15,
  },
  'razor-corners': {
    id: 'razor-corners',
    name: 'Razor Corners',
    icon: '▲',
    description: 'Extra hazard spike walls, +25% score.',
    scoreBonusPct: 25,
  },
  'star-storm': {
    id: 'star-storm',
    name: 'Star Storm',
    icon: '★',
    description: 'Extra golden stars on every hub & lane, +20% score.',
    scoreBonusPct: 20,
  },
};

export const NON_TRIVIAL_MUTATORS: readonly StageMutatorId[] = [
  'solar-wind',
  'high-voltage',
  'mag-surge',
  'razor-corners',
  'star-storm',
];

/**
 * Deterministic 32-bit seed mixer.
 */
export function hashSeed(a: number, b: number, c = 0): number {
  let h = (a | 0) ^ Math.imul(b | 0, 0x9e3779b1) ^ Math.imul(c | 0, 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d);
  h = Math.imul(h ^ (h >>> 15), 0x846ca68b);
  return (h ^ (h >>> 16)) >>> 0;
}

/**
 * Mulberry32 deterministic PRNG returning values in [0, 1).
 */
export function createSeededRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Computes combined runtime modifiers from all owned perk stacks and the active stage mutator.
 */
export function computeRunModifiers(
  perks: Partial<Record<PerkId, number>>,
  mutator: StageMutatorId = 'none'
): RunModifiers {
  const mods: RunModifiers = { ...DEFAULT_RUN_MODIFIERS };
  const s = (id: PerkId) => Math.max(0, perks[id] ?? 0);

  const plating = s('reinforced-hull');
  mods.maxShieldBonus = plating * 30;

  const latch = s('wide-tether');
  mods.latchRangeBonus = latch * 55;
  mods.releaseWindowBonusDeg = latch * 5;

  const turbo = s('turbo-slingshot');
  mods.apexBoostBonus = turbo * 0.1;
  mods.surgeSpeedBonus = turbo * 120;

  const combo = s('combo-keeper');
  mods.comboTimerBonusSec = combo * 1.2;
  mods.scoreMult *= 1 + combo * 0.2;

  const pulse = s('quick-pulse');
  mods.pulseCooldownMult = Math.max(0.35, Math.pow(0.78, pulse));
  mods.pulseRadiusBonus = pulse * 65;

  const magnet = s('magnet-overdrive');
  mods.magnetDurationBonusSec = magnet * 3.5;
  mods.magnetRangeBonus = magnet * 80;
  mods.startSectorMagnetSec = magnet * 3.5;

  const cap = s('capacitor-nova');
  mods.capacitorChargeMult = 1 + cap * 0.3;
  mods.capacitorShieldBonus = cap * 25;
  mods.capacitorScoreBonus = cap * 200;

  const rail = s('rail-afterburner');
  mods.railSpeedMult = 1 + rail * 0.15;
  mods.railPassiveVacuumRadius = rail > 0 ? 140 + (rail - 1) * 55 : 0;
  mods.railSurgeBonusSec = rail * 0.6;

  const siphon = s('star-siphon');
  mods.starSiphonInterval = siphon === 0 ? 0 : siphon === 1 ? 12 : 8;

  const prism = s('prism-breaker');
  mods.prismSurgeSec = prism * 1.2;
  mods.prismShieldBonus = prism * 15;
  mods.prismScoreBonus = prism * 150;

  const aegis = s('shield-aegis');
  mods.aegisChargesPerSector = aegis;

  const harvest = s('star-nova');
  mods.scoreMult *= 1 + harvest * 0.35;
  mods.sectorClearHealBonus = harvest * 15;

  // Apply stage mutator modifiers
  if (mutator === 'solar-wind') {
    mods.cruiseSpeedMult *= 1.15;
    mods.surgeSpeedBonus += 150;
    mods.scoreMult *= 1.15;
  } else if (mutator === 'high-voltage') {
    mods.scoreMult *= 1.2;
  } else if (mutator === 'mag-surge') {
    mods.railSpeedMult *= 1.2;
    mods.scoreMult *= 1.15;
  } else if (mutator === 'razor-corners') {
    mods.scoreMult *= 1.25;
  } else if (mutator === 'star-storm') {
    mods.scoreMult *= 1.2;
  }

  return mods;
}

function getRarityWeights(stage: number): Record<PerkRarity, number> {
  if (stage <= 2) return { common: 65, rare: 27, epic: 8 };
  if (stage <= 5) return { common: 50, rare: 35, epic: 15 };
  return { common: 38, rare: 40, epic: 22 };
}

/**
 * Deterministically draws up to `count` distinct eligible perks weighted by rarity and stage depth.
 */
export function rollPerkChoices(
  perks: Partial<Record<PerkId, number>>,
  stage: number,
  seed: number,
  rerollIndex = 0,
  count = 3
): PerkSpec[] {
  const eligible = PERK_CATALOG.filter((p) => (perks[p.id] ?? 0) < p.maxStacks);
  if (eligible.length <= count) {
    return eligible.slice();
  }

  const rng = createSeededRng(hashSeed(seed, stage, rerollIndex + 97));
  const weights = getRarityWeights(stage);
  const pool = eligible.slice();
  const picked: PerkSpec[] = [];

  for (let i = 0; i < count && pool.length > 0; i++) {
    let totalWeight = 0;
    for (const item of pool) {
      totalWeight += weights[item.rarity];
    }
    let roll = rng() * totalWeight;
    let chosenIdx = pool.length - 1;
    for (let j = 0; j < pool.length; j++) {
      roll -= weights[pool[j].rarity];
      if (roll <= 0) {
        chosenIdx = j;
        break;
      }
    }
    picked.push(pool[chosenIdx]);
    pool.splice(chosenIdx, 1);
  }

  return picked;
}

export interface EndlessRunState {
  seed: number;
  stage: number;
  clearedSectors: number;
  totalScore: number;
  totalTimeSec: number;
  bestComboInRun: number;
  shield: number;
  maxShield: number;
  perks: Partial<Record<PerkId, number>>;
  rerollsLeft: number;
  rerollIndex: number;
}

export interface EndlessRecords {
  bestSector: number;
  bestScore: number;
  totalRuns: number;
}

export const ENDLESS_STORAGE_KEY = 'orbital-sling-endless-v1';

export function createEndlessRun(seed?: number): EndlessRunState {
  const runSeed =
    seed !== undefined
      ? seed >>> 0
      : hashSeed(Date.now() & 0xffffffff, Math.floor(Math.random() * 0x7fffffff), 13);
  return {
    seed: runSeed,
    stage: 1,
    clearedSectors: 0,
    totalScore: 0,
    totalTimeSec: 0,
    bestComboInRun: 0,
    shield: 100,
    maxShield: 100,
    perks: {},
    rerollsLeft: 1,
    rerollIndex: 0,
  };
}

/**
 * Applies a chosen perk stack to the active Endless run state, including immediate effects.
 */
export function applyPerkChoice(run: EndlessRunState, perkId: PerkId): void {
  const spec = getPerkSpec(perkId);
  const current = run.perks[perkId] ?? 0;
  if (current >= spec.maxStacks) return;

  run.perks[perkId] = current + 1;

  if (perkId === 'reinforced-hull') {
    run.maxShield = 100 + (run.perks['reinforced-hull'] ?? 0) * 30;
    run.shield = Math.min(run.maxShield, run.shield + 50);
  } else if (perkId === 'star-nova') {
    run.rerollsLeft += 1;
  }
}

function getStorage(): Storage | null {
  try {
    if (typeof globalThis === 'undefined' || !('localStorage' in globalThis)) {
      return null;
    }
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

export function loadEndlessRecords(): EndlessRecords {
  const storage = getStorage();
  if (!storage) {
    return { bestSector: 0, bestScore: 0, totalRuns: 0 };
  }
  try {
    const raw = storage.getItem(ENDLESS_STORAGE_KEY);
    if (!raw) return { bestSector: 0, bestScore: 0, totalRuns: 0 };
    const parsed = JSON.parse(raw) as Partial<EndlessRecords>;
    return {
      bestSector: typeof parsed.bestSector === 'number' && Number.isFinite(parsed.bestSector) ? parsed.bestSector : 0,
      bestScore: typeof parsed.bestScore === 'number' && Number.isFinite(parsed.bestScore) ? parsed.bestScore : 0,
      totalRuns: typeof parsed.totalRuns === 'number' && Number.isFinite(parsed.totalRuns) ? parsed.totalRuns : 0,
    };
  } catch {
    return { bestSector: 0, bestScore: 0, totalRuns: 0 };
  }
}

export function recordEndlessRun(
  run: EndlessRunState,
  incrementRuns = false
): { records: EndlessRecords; isNewBestSector: boolean; isNewBestScore: boolean } {
  const prev = loadEndlessRecords();
  const sectorReached = Math.max(run.clearedSectors, 0);
  const isNewBestSector = sectorReached > prev.bestSector;
  const isNewBestScore = run.totalScore > prev.bestScore;

  const next: EndlessRecords = {
    bestSector: Math.max(prev.bestSector, sectorReached),
    bestScore: Math.max(prev.bestScore, run.totalScore),
    totalRuns: prev.totalRuns + (incrementRuns ? 1 : 0),
  };

  const storage = getStorage();
  if (storage) {
    try {
      storage.setItem(ENDLESS_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage quota failures
    }
  }

  return { records: next, isNewBestSector, isNewBestScore };
}
