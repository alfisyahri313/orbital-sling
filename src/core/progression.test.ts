import { describe, expect, it, beforeEach } from 'vitest';
import {
  PROGRESS_STORAGE_KEY,
  downsampleGhost,
  evaluateClear,
  getArenaProgress,
  getCampaignSummary,
  interpolateGhost,
  loadAllProgress,
  recordArenaClear,
  type GhostSample,
} from './progression';

function installMockLocalStorage() {
  const store = new Map<string, string>();
  const mock: Storage = {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
  };
  Object.defineProperty(globalThis, 'localStorage', {
    value: mock,
    configurable: true,
    writable: true,
  });
  return mock;
}

describe('progression evaluation', () => {
  it('awards 3 stars and S grade for par + no damage + combo >= 6', () => {
    const res = evaluateClear(1500, 25, 30, 6, 0);
    expect(res).toEqual({ stars: 3, grade: 'S', parBeat: true, noDamage: true });
  });

  it('awards 3 stars and A grade for par + no damage + combo < 6', () => {
    const res = evaluateClear(900, 30, 30, 4, 0);
    expect(res).toEqual({ stars: 3, grade: 'A', parBeat: true, noDamage: true });
  });

  it('awards 2 stars and A grade for par beaten with damage', () => {
    const res = evaluateClear(800, 20, 30, 2, 50);
    expect(res).toEqual({ stars: 2, grade: 'A', parBeat: true, noDamage: false });
  });

  it('awards 2 stars and B grade for no damage over par', () => {
    const res = evaluateClear(800, 45, 30, 10, 0);
    expect(res).toEqual({ stars: 2, grade: 'B', parBeat: false, noDamage: true });
  });

  it('awards 1 star and C grade for over par with damage', () => {
    const res = evaluateClear(400, 50, 30, 1, 50);
    expect(res).toEqual({ stars: 1, grade: 'C', parBeat: false, noDamage: false });
  });
});

describe('ghost interpolation and downsampling', () => {
  const samples: GhostSample[] = [
    { t: 0, x: 0, y: 0, angle: Math.PI - 0.1, surge: false },
    { t: 1, x: 100, y: 50, angle: -Math.PI + 0.1, surge: true },
    { t: 2, x: 200, y: 0, angle: 0, surge: false },
  ];

  it('returns null for empty samples or timestamps past the fade-out window', () => {
    expect(interpolateGhost([], 0.5)).toBeNull();
    expect(interpolateGhost(samples, 2.6)).toBeNull();
  });

  it('interpolates exact and midpoint poses with shortest-arc angle wrap across ±π', () => {
    expect(interpolateGhost(samples, 0)).toEqual({
      x: 0,
      y: 0,
      angle: Math.PI - 0.1,
      surge: false,
    });

    const mid = interpolateGhost(samples, 0.5);
    expect(mid).not.toBeNull();
    expect(mid!.x).toBeCloseTo(50);
    expect(mid!.y).toBeCloseTo(25);
    // Shortest arc between (π - 0.1) and (-π + 0.1) passes through ±π, NOT 0
    expect(Math.abs(Math.abs(mid!.angle) - Math.PI)).toBeLessThan(0.01);
  });

  it('holds final sample briefly up to +0.5s', () => {
    const held = interpolateGhost(samples, 2.3);
    expect(held).toEqual({ x: 200, y: 0, angle: 0, surge: false });
  });

  it('downsamples long ghost arrays while preserving endpoints', () => {
    const long: GhostSample[] = Array.from({ length: 1500 }, (_, i) => ({
      t: i / 15,
      x: i,
      y: i * 2,
      angle: 0,
      surge: false,
    }));
    const compact = downsampleGhost(long, 300);
    expect(compact).toHaveLength(300);
    expect(compact[0]).toEqual(long[0]);
    expect(compact[compact.length - 1]).toEqual(long[long.length - 1]);
  });
});

describe('progression storage and campaign summary', () => {
  beforeEach(() => {
    installMockLocalStorage();
  });

  it('handles corrupt localStorage gracefully', () => {
    globalThis.localStorage.setItem(PROGRESS_STORAGE_KEY, '{not-json');
    expect(loadAllProgress()).toEqual({});
    expect(getArenaProgress('clay-orbit')).toBeNull();
  });

  it('records bests, recentRuns, and saves bestGhost only when time improves', () => {
    const ghost1: GhostSample[] = [
      { t: 0, x: 0, y: 0, angle: 0, surge: false },
      { t: 25, x: 500, y: 0, angle: 0, surge: true },
    ];
    const ghost2: GhostSample[] = [
      { t: 0, x: 0, y: 0, angle: 0, surge: false },
      { t: 40, x: 500, y: 0, angle: 0, surge: false },
    ];
    const ghost3: GhostSample[] = [
      { t: 0, x: 0, y: 0, angle: 0, surge: false },
      { t: 18, x: 500, y: 0, angle: 0, surge: true },
    ];

    const first = recordArenaClear('clay-orbit', {
      score: 1000,
      timeSec: 25,
      parTimeSec: 30,
      maxCombo: 4,
      damageTaken: 50,
      ghostSamples: ghost1,
      nowIso: '2026-01-01T00:00:00.000Z',
    });
    expect(first.isNewBestScore).toBe(true);
    expect(first.isNewBestTime).toBe(true);
    expect(first.isNewBestStars).toBe(true);
    expect(first.progress.bestGhost).toEqual(ghost1);

    // Slower run with higher score should keep ghost1 but update bestScore
    const second = recordArenaClear('clay-orbit', {
      score: 1400,
      timeSec: 40,
      parTimeSec: 30,
      maxCombo: 7,
      damageTaken: 0,
      ghostSamples: ghost2,
      nowIso: '2026-01-02T00:00:00.000Z',
    });
    expect(second.isNewBestScore).toBe(true);
    expect(second.isNewBestTime).toBe(false);
    expect(second.progress.bestScore).toBe(1400);
    expect(second.progress.bestTimeSec).toBe(25);
    expect(second.progress.bestGhost).toEqual(ghost1);

    // Faster run with S grade should replace ghost with ghost3
    const third = recordArenaClear('clay-orbit', {
      score: 1200,
      timeSec: 18,
      parTimeSec: 30,
      maxCombo: 8,
      damageTaken: 0,
      ghostSamples: ghost3,
      nowIso: '2026-01-03T00:00:00.000Z',
    });
    expect(third.isNewBestTime).toBe(true);
    expect(third.isNewBestStars).toBe(true);
    expect(third.progress.bestStars).toBe(3);
    expect(third.progress.bestGrade).toBe('S');
    expect(third.progress.bestGhost).toEqual(ghost3);
    expect(third.progress.clears).toBe(3);
    expect(third.progress.recentRuns).toHaveLength(3);
  });

  it('computes campaign summary across built-in arena IDs', () => {
    const ids = ['a1', 'a2', 'a3'];
    expect(getCampaignSummary(ids)).toEqual({
      clearedCount: 0,
      totalCount: 3,
      earnedStars: 0,
      maxStars: 9,
      allCleared: false,
    });

    recordArenaClear('a1', { score: 500, timeSec: 10, parTimeSec: 20, maxCombo: 6, damageTaken: 0 });
    recordArenaClear('a2', { score: 400, timeSec: 25, parTimeSec: 20, maxCombo: 2, damageTaken: 0 });
    expect(getCampaignSummary(ids)).toEqual({
      clearedCount: 2,
      totalCount: 3,
      earnedStars: 5,
      maxStars: 9,
      allCleared: false,
    });

    recordArenaClear('a3', { score: 300, timeSec: 30, parTimeSec: 20, maxCombo: 1, damageTaken: 50 });
    expect(getCampaignSummary(ids)).toEqual({
      clearedCount: 3,
      totalCount: 3,
      earnedStars: 6,
      maxStars: 9,
      allCleared: true,
    });
  });
});
