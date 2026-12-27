export interface GhostSample {
  t: number;
  x: number;
  y: number;
  angle: number;
  surge: boolean;
}

export interface GhostPose {
  x: number;
  y: number;
  angle: number;
  surge: boolean;
}

export type RunGrade = 'S' | 'A' | 'B' | 'C';

export interface RunRecord {
  score: number;
  timeSec: number;
  stars: 1 | 2 | 3;
  grade: RunGrade;
  maxCombo: number;
  damageTaken: number;
  dateIso: string;
}

export interface ArenaProgress {
  arenaId: string;
  bestScore: number;
  bestTimeSec: number;
  bestStars: 1 | 2 | 3;
  bestGrade: RunGrade;
  bestMaxCombo: number;
  clears: number;
  recentRuns: RunRecord[];
  bestGhost?: GhostSample[];
}

export interface ClearEvaluation {
  stars: 1 | 2 | 3;
  grade: RunGrade;
  parBeat: boolean;
  noDamage: boolean;
  isNewBestScore: boolean;
  isNewBestTime: boolean;
  isNewBestStars: boolean;
  progress: ArenaProgress;
}

export interface RecordClearParams {
  score: number;
  timeSec: number;
  parTimeSec: number;
  maxCombo: number;
  damageTaken: number;
  ghostSamples?: GhostSample[];
  nowIso?: string;
}

export interface CampaignSummary {
  clearedCount: number;
  totalCount: number;
  earnedStars: number;
  maxStars: number;
  allCleared: boolean;
}

export const PROGRESS_STORAGE_KEY = 'orbital-sling-progress-v1';

const GRADE_RANK: Record<RunGrade, number> = { C: 1, B: 2, A: 3, S: 4 };
const MAX_RECENT_RUNS = 5;

export function evaluateClear(
  _score: number,
  timeSec: number,
  parTimeSec: number,
  maxCombo: number,
  damageTaken: number
): { stars: 1 | 2 | 3; grade: RunGrade; parBeat: boolean; noDamage: boolean } {
  const parBeat = timeSec <= parTimeSec;
  const noDamage = damageTaken === 0;
  const stars: 1 | 2 | 3 = parBeat && noDamage ? 3 : parBeat || noDamage ? 2 : 1;
  const grade: RunGrade =
    stars === 3 && maxCombo >= 6
      ? 'S'
      : stars === 3 || (stars === 2 && parBeat)
        ? 'A'
        : stars === 2
          ? 'B'
          : 'C';

  return { stars, grade, parBeat, noDamage };
}

function lerpAngle(a: number, b: number, t: number): number {
  let diff = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return a + diff * t;
}

export function interpolateGhost(samples: GhostSample[], t: number): GhostPose | null {
  if (!samples || samples.length === 0) return null;
  if (t < 0) {
    const first = samples[0];
    return { x: first.x, y: first.y, angle: first.angle, surge: first.surge };
  }

  const last = samples[samples.length - 1];
  if (t > last.t + 0.5) return null;
  if (t >= last.t) {
    return { x: last.x, y: last.y, angle: last.angle, surge: last.surge };
  }

  if (samples.length === 1) {
    return { x: last.x, y: last.y, angle: last.angle, surge: last.surge };
  }

  // Binary search for index `hi` such that samples[hi - 1].t <= t <= samples[hi].t
  let lo = 0;
  let hi = samples.length - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (samples[mid].t <= t) {
      lo = mid;
    } else {
      hi = mid;
    }
  }

  const a = samples[lo];
  const b = samples[hi];
  const span = b.t - a.t;
  if (span <= 1e-6) {
    return { x: a.x, y: a.y, angle: a.angle, surge: a.surge };
  }

  const u = Math.max(0, Math.min(1, (t - a.t) / span));
  return {
    x: a.x + (b.x - a.x) * u,
    y: a.y + (b.y - a.y) * u,
    angle: lerpAngle(a.angle, b.angle, u),
    surge: u < 0.5 ? a.surge : b.surge,
  };
}

export function downsampleGhost(samples: GhostSample[], maxSamples = 900): GhostSample[] {
  if (maxSamples <= 0) return [];
  if (samples.length <= maxSamples) return samples.slice();
  if (maxSamples === 1) return [samples[0]];

  const out: GhostSample[] = [];
  const lastIdx = samples.length - 1;
  for (let i = 0; i < maxSamples; i++) {
    const srcIdx = Math.round((i / (maxSamples - 1)) * lastIdx);
    out.push(samples[srcIdx]);
  }
  return out;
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

export function loadAllProgress(): Record<string, ArenaProgress> {
  const storage = getStorage();
  if (!storage) return {};

  try {
    const raw = storage.getItem(PROGRESS_STORAGE_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return parsed as Record<string, ArenaProgress>;
  } catch {
    return {};
  }
}

function saveAllProgress(progressMap: Record<string, ArenaProgress>): void {
  const storage = getStorage();
  if (!storage) return;

  try {
    storage.setItem(PROGRESS_STORAGE_KEY, JSON.stringify(progressMap));
  } catch {
    // Ignore storage quota or private-browsing failures
  }
}

export function getArenaProgress(arenaId: string): ArenaProgress | null {
  const all = loadAllProgress();
  return all[arenaId] ?? null;
}

export function recordArenaClear(arenaId: string, params: RecordClearParams): ClearEvaluation {
  const { score, timeSec, parTimeSec, maxCombo, damageTaken, ghostSamples = [], nowIso } = params;
  const { stars, grade, parBeat, noDamage } = evaluateClear(
    score,
    timeSec,
    parTimeSec,
    maxCombo,
    damageTaken
  );

  const all = loadAllProgress();
  const prev = all[arenaId];

  const runRecord: RunRecord = {
    score,
    timeSec,
    stars,
    grade,
    maxCombo,
    damageTaken,
    dateIso: nowIso ?? new Date().toISOString(),
  };

  const isNewBestScore = !prev || score > prev.bestScore;
  const isNewBestTime = !prev || timeSec < prev.bestTimeSec;
  const isNewBestStars = !prev || stars > prev.bestStars;

  const recentRuns = [runRecord, ...(prev?.recentRuns ?? [])]
    .sort((a, b) => (b.score !== a.score ? b.score - a.score : a.timeSec - b.timeSec))
    .slice(0, MAX_RECENT_RUNS);

  const compactedGhost =
    ghostSamples.length > 0 ? downsampleGhost(ghostSamples, 900) : undefined;
  const shouldSaveGhost =
    compactedGhost !== undefined && (isNewBestTime || !prev?.bestGhost || prev.bestGhost.length === 0);

  const progress: ArenaProgress = {
    arenaId,
    bestScore: prev ? Math.max(prev.bestScore, score) : score,
    bestTimeSec: prev ? Math.min(prev.bestTimeSec, timeSec) : timeSec,
    bestStars: prev ? (Math.max(prev.bestStars, stars) as 1 | 2 | 3) : stars,
    bestGrade: prev && GRADE_RANK[prev.bestGrade] > GRADE_RANK[grade] ? prev.bestGrade : grade,
    bestMaxCombo: prev ? Math.max(prev.bestMaxCombo, maxCombo) : maxCombo,
    clears: (prev?.clears ?? 0) + 1,
    recentRuns,
    ...(shouldSaveGhost
      ? { bestGhost: compactedGhost }
      : prev?.bestGhost
        ? { bestGhost: prev.bestGhost }
        : {}),
  };

  all[arenaId] = progress;
  saveAllProgress(all);

  return {
    stars,
    grade,
    parBeat,
    noDamage,
    isNewBestScore,
    isNewBestTime,
    isNewBestStars,
    progress,
  };
}

export function getCampaignSummary(builtInIds: string[]): CampaignSummary {
  const all = loadAllProgress();
  let clearedCount = 0;
  let earnedStars = 0;

  for (const id of builtInIds) {
    const entry = all[id];
    if (entry && entry.clears > 0) {
      clearedCount++;
      earnedStars += entry.bestStars;
    }
  }

  const totalCount = builtInIds.length;
  const maxStars = totalCount * 3;
  return {
    clearedCount,
    totalCount,
    earnedStars,
    maxStars,
    allCleared: totalCount > 0 && clearedCount === totalCount,
  };
}
