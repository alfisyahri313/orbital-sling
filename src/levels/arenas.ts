import type { ArenaDefinition, GuideChevron, MagRail, Shard, WallSegment } from '../core/types';
import type { Vec2 } from '../core/math';

const SHARD_PALETTE = ['#38e8ff', '#7dffb3', '#ffd166', '#ff3cac', '#a78bfa'];

function polygonWalls(points: Vec2[], kind: 'safe' | 'hazard', closed = true, spikeSide: 1 | -1 = 1): WallSegment[] {
  const segs: WallSegment[] = [];
  const count = closed ? points.length : points.length - 1;
  for (let i = 0; i < count; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    segs.push({ a, b, kind, spikeSide });
  }
  return segs;
}

function cubicBezierPoints(p0: Vec2, p1: Vec2, p2: Vec2, p3: Vec2, steps: number): Vec2[] {
  const pts: Vec2[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const u = 1 - t;
    const tt = t * t;
    const uu = u * u;
    const uuu = uu * u;
    const ttt = tt * t;
    pts.push({
      x: uuu * p0.x + 3 * uu * t * p1.x + 3 * u * tt * p2.x + ttt * p3.x,
      y: uuu * p0.y + 3 * uu * t * p1.y + 3 * u * tt * p2.y + ttt * p3.y,
    });
  }
  return pts;
}

function rotatePoint(p: Vec2, angle: number): Vec2 {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return {
    x: p.x * c - p.y * s,
    y: p.x * s + p.y * c,
  };
}

function catmullRomPoints(controlPoints: Vec2[], subdivisionsPerSpan = 6): Vec2[] {
  if (controlPoints.length < 2) return controlPoints.map((p) => ({ ...p }));
  const out: Vec2[] = [];
  const n = controlPoints.length;
  for (let i = 0; i < n - 1; i++) {
    const p0 = controlPoints[Math.max(0, i - 1)];
    const p1 = controlPoints[i];
    const p2 = controlPoints[i + 1];
    const p3 = controlPoints[Math.min(n - 1, i + 2)];
    for (let s = 0; s < subdivisionsPerSpan; s++) {
      const t = s / subdivisionsPerSpan;
      const t2 = t * t;
      const t3 = t2 * t;
      out.push({
        x:
          0.5 *
          (2 * p1.x +
            (-p0.x + p2.x) * t +
            (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 +
            (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3),
        y:
          0.5 *
          (2 * p1.y +
            (-p0.y + p2.y) * t +
            (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 +
            (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3),
      });
    }
  }
  out.push({ ...controlPoints[n - 1] });
  return out;
}

function arcShardsAndGuides(
  idPrefix: string,
  cx: number,
  cy: number,
  radius: number,
  startDeg: number,
  endDeg: number,
  shardCount: number,
  guideCount: number
): { shards: Omit<Shard, 'collected' | 'collectAnim'>[]; guides: GuideChevron[] } {
  const shards: Omit<Shard, 'collected' | 'collectAnim'>[] = [];
  const guides: GuideChevron[] = [];
  const start = (startDeg * Math.PI) / 180;
  const end = (endDeg * Math.PI) / 180;
  const dir = end >= start ? 1 : -1;

  for (let i = 0; i < shardCount; i++) {
    const t = shardCount === 1 ? 0.5 : i / (shardCount - 1);
    const a = start + (end - start) * t;
    shards.push({
      id: `${idPrefix}_s${i}`,
      pos: { x: cx + Math.cos(a) * radius, y: cy + Math.sin(a) * radius },
      color: SHARD_PALETTE[i % SHARD_PALETTE.length],
      value: 25,
    });
  }

  for (let i = 0; i < guideCount; i++) {
    const t = guideCount === 1 ? 0.5 : i / (guideCount - 1);
    const a = start + (end - start) * t;
    const tangentAngle = a + (Math.PI / 2) * dir;
    guides.push({
      pos: { x: cx + Math.cos(a) * (radius + 32), y: cy + Math.sin(a) * (radius + 32) },
      angle: tangentAngle,
    });
  }

  return { shards, guides };
}

function lineShards(
  idPrefix: string,
  a: Vec2,
  b: Vec2,
  count: number
): Omit<Shard, 'collected' | 'collectAnim'>[] {
  const out: Omit<Shard, 'collected' | 'collectAnim'>[] = [];
  for (let i = 0; i < count; i++) {
    const t = count === 1 ? 0.5 : i / (count - 1);
    out.push({
      id: `${idPrefix}_l${i}`,
      pos: { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t },
      color: SHARD_PALETTE[i % SHARD_PALETTE.length],
      value: 25,
    });
  }
  return out;
}

function polylineShards(
  idPrefix: string,
  points: Vec2[],
  count: number
): Omit<Shard, 'collected' | 'collectAnim'>[] {
  if (points.length < 2 || count <= 0) return [];
  const segLens: number[] = [];
  let total = 0;
  for (let i = 0; i < points.length - 1; i++) {
    const d = Math.hypot(points[i + 1].x - points[i].x, points[i + 1].y - points[i].y);
    segLens.push(d);
    total += d;
  }
  const out: Omit<Shard, 'collected' | 'collectAnim'>[] = [];
  for (let i = 0; i < count; i++) {
    const targetDist = count === 1 ? total * 0.5 : (total * (i + 0.5)) / count;
    let acc = 0;
    let pos = points[0];
    for (let s = 0; s < segLens.length; s++) {
      if (acc + segLens[s] >= targetDist || s === segLens.length - 1) {
        const localT = segLens[s] > 1e-4 ? Math.max(0, Math.min(1, (targetDist - acc) / segLens[s])) : 0;
        pos = {
          x: points[s].x + (points[s + 1].x - points[s].x) * localT,
          y: points[s].y + (points[s + 1].y - points[s].y) * localT,
        };
        break;
      }
      acc += segLens[s];
    }
    out.push({
      id: `${idPrefix}_pl${i}`,
      pos,
      color: SHARD_PALETTE[i % SHARD_PALETTE.length],
      value: 25,
    });
  }
  return out;
}

function buildSlingshotPark(): ArenaDefinition {
  // ~3600 x 2200 open sandbox with sweeping Mag-Rails, Hyper-Ring highways, and Tether-Slice Prisms
  const outer = polygonWalls(
    [
      { x: -1560, y: -1040 },
      { x: 1560, y: -1040 },
      { x: 1760, y: -760 },
      { x: 1760, y: 760 },
      { x: 1560, y: 1040 },
      { x: -1560, y: 1040 },
      { x: -1760, y: 760 },
      { x: -1760, y: -760 },
    ],
    'safe'
  );

  // Two compact island baffles far apart for playful high-speed slingshots
  const islandLeft = polygonWalls(
    [
      { x: -530, y: -95 },
      { x: -410, y: -35 },
      { x: -460, y: 100 },
      { x: -580, y: 30 },
    ],
    'safe'
  );

  const islandRight = polygonWalls(
    [
      { x: 530, y: -95 },
      { x: 585, y: 40 },
      { x: 455, y: 95 },
      { x: 415, y: -40 },
    ],
    'safe'
  );

  // Two short outer red hazard strips on top/bottom center walls
  const hazards: WallSegment[] = [
    { a: { x: -240, y: -1032 }, b: { x: 240, y: -1032 }, kind: 'hazard', spikeSide: 1 },
    { a: { x: 240, y: 1032 }, b: { x: -240, y: 1032 }, kind: 'hazard', spikeSide: 1 },
  ];

  const magRails: MagRail[] = [
    {
      id: 'mr_west_arc',
      points: cubicBezierPoints(
        { x: -1500, y: 380 },
        { x: -1580, y: -160 },
        { x: -1380, y: -780 },
        { x: -780, y: -860 },
        10
      ),
      boostSpeed: 1080,
      width: 34,
      color: '#38e8ff',
    },
    {
      id: 'mr_east_arc',
      points: cubicBezierPoints(
        { x: 760, y: -860 },
        { x: 1380, y: -800 },
        { x: 1580, y: -220 },
        { x: 1520, y: 320 },
        10
      ),
      boostSpeed: 1120,
      width: 34,
      color: '#38e8ff',
    },
    {
      id: 'mr_south_east',
      points: cubicBezierPoints(
        { x: 1460, y: 520 },
        { x: 1280, y: 860 },
        { x: 860, y: 900 },
        { x: 380, y: 860 },
        8
      ),
      boostSpeed: 1100,
      width: 34,
      color: '#ff3cac',
    },
    {
      id: 'mr_south_west',
      points: cubicBezierPoints(
        { x: -380, y: 860 },
        { x: -880, y: 900 },
        { x: -1320, y: 820 },
        { x: -1490, y: 540 },
        8
      ),
      boostSpeed: 1100,
      width: 34,
      color: '#ffd166',
    },
  ];

  const arc1 = arcShardsAndGuides('p1', -880, -340, 210, -155, 75, 6, 8);
  const arc2 = arcShardsAndGuides('p2', 0, -490, 195, 165, 15, 6, 8);
  const arc3 = arcShardsAndGuides('p3', 880, -340, 210, -110, 120, 6, 8);
  const arc4 = arcShardsAndGuides('p4', 0, 490, 195, -20, 200, 6, 8);

  const flowPath = catmullRomPoints(
    [
      { x: -1180, y: 300 },
      { x: -1040, y: 50 },
      { x: -1040, y: -420 },
      { x: -720, y: -640 },
      { x: -420, y: -720 },
      { x: 0, y: -690 },
      { x: 420, y: -720 },
      { x: 960, y: -560 },
      { x: 1380, y: -180 },
      { x: 1220, y: 460 },
      { x: 860, y: 690 },
      { x: 420, y: 740 },
      { x: 0, y: 685 },
      { x: -240, y: 320 },
      { x: 0, y: 0 },
      { x: 260, y: 260 },
      { x: -160, y: 660 },
      { x: -420, y: 740 },
      { x: -960, y: 680 },
      { x: -1460, y: 420 },
      { x: -1480, y: -180 },
      { x: -1140, y: -740 },
    ],
    4
  );

  return {
    id: 'slingshot-park',
    name: '1 · Slingshot Park',
    subtitle: 'Open-scale playground — ride Mag-Rails, blast Hyper-Rings, slice Prism Targets',
    themeId: 'clay-world',
    bounds: { minX: -1820, minY: -1100, maxX: 1820, maxY: 1100 },
    spawn: { x: -1180, y: 300 },
    spawnAngle: -1.04,
    parTimeSec: 36,
    hubs: [
      { id: 'h1', pos: { x: -880, y: -340 }, radius: 24, latchRadius: 340, type: 'standard' },
      { id: 'h2', pos: { x: 0, y: -490 }, radius: 26, latchRadius: 350, type: 'capacitor' },
      { id: 'h3', pos: { x: 880, y: -340 }, radius: 24, latchRadius: 340, type: 'standard' },
      { id: 'h4', pos: { x: 960, y: 380 }, radius: 24, latchRadius: 340, type: 'elastic' },
      { id: 'h5', pos: { x: 0, y: 490 }, radius: 24, latchRadius: 340, type: 'standard' },
      { id: 'h6', pos: { x: -900, y: 440 }, radius: 24, latchRadius: 340, type: 'elastic' },
      { id: 'h7', pos: { x: 0, y: 0 }, radius: 26, latchRadius: 350, type: 'capacitor' },
    ],
    walls: [...outer, ...islandLeft, ...islandRight, ...hazards],
    bumpers: [
      { id: 'b1', pos: { x: -1200, y: -560 }, radius: 34 },
      { id: 'b2', pos: { x: 1220, y: -540 }, radius: 34 },
      { id: 'b3', pos: { x: 1240, y: 540 }, radius: 34 },
      { id: 'b4', pos: { x: -1240, y: 600 }, radius: 34 },
    ],
    magRails,
    boostRings: [
      { id: 'br_1', pos: { x: -1040, y: 50 }, angle: -1.04, radius: 44, boostSpeed: 1180 },
      { id: 'br_2', pos: { x: -420, y: -720 }, angle: 0, radius: 46, boostSpeed: 1240 },
      { id: 'br_3', pos: { x: 420, y: -720 }, angle: 0, radius: 46, boostSpeed: 1240 },
      { id: 'br_4', pos: { x: 420, y: 740 }, angle: Math.PI, radius: 46, boostSpeed: 1240 },
      { id: 'br_5', pos: { x: -420, y: 740 }, angle: Math.PI, radius: 46, boostSpeed: 1240 },
    ],
    prisms: [
      { id: 'pr_1', pos: { x: -750, y: -155 }, radius: 25 },
      { id: 'pr_2', pos: { x: -1020, y: -500 }, radius: 25 },
      { id: 'pr_3', pos: { x: 0, y: -255 }, radius: 26 },
      { id: 'pr_4', pos: { x: 750, y: -155 }, radius: 25 },
      { id: 'pr_5', pos: { x: 820, y: 245 }, radius: 25 },
      { id: 'pr_6', pos: { x: 0, y: 255 }, radius: 26 },
    ],
    shards: [
      ...arc1.shards,
      ...arc2.shards,
      ...arc3.shards,
      ...arc4.shards,
      ...polylineShards('r1', magRails[0].points, 5),
      ...polylineShards('r2', magRails[1].points, 5),
      ...lineShards('mid', { x: -340, y: 0 }, { x: 340, y: 0 }, 4),
    ],
    guides: [...arc1.guides, ...arc2.guides, ...arc3.guides, ...arc4.guides],
    flowPath,
  };
}

function buildPinballGauntlet(): ArenaDefinition {
  // ~4600 x 2100 sweeping S-curve highway with long Mag-Rail chicanes & wide bumper chambers
  const topWall: Vec2[] = [
    { x: -2220, y: -340 },
    { x: -1540, y: -960 },
    { x: -360, y: -960 },
    { x: 380, y: -340 },
    { x: 1180, y: -960 },
    { x: 2100, y: -800 },
    { x: 2260, y: 0 },
  ];

  const bottomWall: Vec2[] = [
    { x: 2260, y: 0 },
    { x: 2100, y: 800 },
    { x: 1080, y: 920 },
    { x: 280, y: 420 },
    { x: -520, y: 960 },
    { x: -1680, y: 860 },
    { x: -2220, y: 340 },
    { x: -2220, y: -340 },
  ];

  const walls: WallSegment[] = [
    ...polygonWalls(topWall, 'safe', false),
    ...polygonWalls(bottomWall, 'safe', false),
    // Well-spaced outer spike hazards on high-risk apex walls
    { a: { x: -1400, y: -948 }, b: { x: -500, y: -948 }, kind: 'hazard', spikeSide: 1 },
    { a: { x: 1260, y: -938 }, b: { x: 1980, y: -810 }, kind: 'hazard', spikeSide: 1 },
    { a: { x: -620, y: 948 }, b: { x: -1540, y: 865 }, kind: 'hazard', spikeSide: 1 },
    { a: { x: 1980, y: 798 }, b: { x: 1180, y: 902 }, kind: 'hazard', spikeSide: 1 },
  ];

  const magRails: MagRail[] = [
    {
      id: 'gmr_entry',
      points: cubicBezierPoints(
        { x: -1960, y: -120 },
        { x: -1660, y: -640 },
        { x: -1080, y: -740 },
        { x: -460, y: -600 },
        10
      ),
      boostSpeed: 1140,
      width: 34,
      color: '#38e8ff',
    },
    {
      id: 'gmr_chicane',
      points: cubicBezierPoints(
        { x: -120, y: -440 },
        { x: 260, y: -80 },
        { x: 680, y: -360 },
        { x: 1180, y: -660 },
        10
      ),
      boostSpeed: 1180,
      width: 34,
      color: '#ffd166',
    },
    {
      id: 'gmr_hairpin',
      points: cubicBezierPoints(
        { x: 1980, y: 240 },
        { x: 1800, y: 620 },
        { x: 1280, y: 690 },
        { x: 700, y: 540 },
        10
      ),
      boostSpeed: 1160,
      width: 34,
      color: '#ff3cac',
    },
    {
      id: 'gmr_south_return',
      points: cubicBezierPoints(
        { x: -460, y: 740 },
        { x: -1040, y: 760 },
        { x: -1580, y: 690 },
        { x: -1940, y: 310 },
        10
      ),
      boostSpeed: 1120,
      width: 34,
      color: '#7dffb3',
    },
  ];

  const a1 = arcShardsAndGuides('g1', -1260, -100, 210, -160, 40, 6, 8);
  const a2 = arcShardsAndGuides('g2', -380, 140, 195, 190, 20, 6, 8);
  const a3 = arcShardsAndGuides('g3', 1020, -140, 210, -165, 35, 6, 8);
  const a4 = arcShardsAndGuides('g4', 1760, 0, 205, -120, 120, 7, 9);

  const flowPath = catmullRomPoints(
    [
      { x: -1960, y: 150 },
      { x: -1560, y: 120 },
      { x: -1420, y: -260 },
      { x: -1120, y: -420 },
      { x: -720, y: -280 },
      { x: -540, y: 140 },
      { x: -240, y: 280 },
      { x: 200, y: -120 },
      { x: 660, y: -60 },
      { x: 960, y: -360 },
      { x: 1480, y: -480 },
      { x: 1920, y: -180 },
      { x: 1960, y: 220 },
      { x: 1560, y: 580 },
      { x: 1020, y: 580 },
      { x: 520, y: 320 },
      { x: 80, y: 200 },
      { x: -460, y: 740 },
      { x: -1180, y: 720 },
      { x: -1860, y: 340 },
    ],
    4
  );

  return {
    id: 'pinball-gauntlet',
    name: '2 · Pinball Gauntlet',
    subtitle: 'Grand S-curve highway — Mag-Rail chicanes, pinball chambers, and outer spike zones',
    themeId: 'clay-world',
    bounds: { minX: -2300, minY: -1050, maxX: 2300, maxY: 1050 },
    spawn: { x: -1960, y: 150 },
    spawnAngle: -0.32,
    parTimeSec: 40,
    hubs: [
      { id: 'gh1', pos: { x: -1260, y: -100 }, radius: 24, latchRadius: 340, type: 'standard' },
      { id: 'gh2', pos: { x: -380, y: 140 }, radius: 24, latchRadius: 340, type: 'elastic' },
      { id: 'gh3', pos: { x: 260, y: 40 }, radius: 26, latchRadius: 350, type: 'capacitor' },
      { id: 'gh4', pos: { x: 1020, y: -140 }, radius: 24, latchRadius: 340, type: 'standard' },
      { id: 'gh5', pos: { x: 1760, y: 0 }, radius: 26, latchRadius: 350, type: 'elastic' },
      { id: 'gh6', pos: { x: 1020, y: 380 }, radius: 24, latchRadius: 340, type: 'standard' },
    ],
    walls,
    bumpers: [
      { id: 'gb1', pos: { x: -1560, y: 480 }, radius: 34 },
      { id: 'gb2', pos: { x: -860, y: 500 }, radius: 36 },
      { id: 'gb3', pos: { x: -80, y: 560 }, radius: 36 },
      { id: 'gb4', pos: { x: 640, y: 260 }, radius: 36 },
      { id: 'gb5', pos: { x: 1460, y: -240 }, radius: 34 },
      { id: 'gb6', pos: { x: 1440, y: 320 }, radius: 34 },
    ],
    magRails,
    boostRings: [
      { id: 'gbr_1', pos: { x: -1560, y: 120 }, angle: -0.22, radius: 46, boostSpeed: 1200 },
      { id: 'gbr_2', pos: { x: -720, y: -280 }, angle: 0.32, radius: 46, boostSpeed: 1240 },
      { id: 'gbr_3', pos: { x: 660, y: -60 }, angle: -0.22, radius: 46, boostSpeed: 1260 },
      { id: 'gbr_4', pos: { x: 1480, y: -480 }, angle: 0.45, radius: 46, boostSpeed: 1240 },
    ],
    prisms: [
      { id: 'gpr_1', pos: { x: -1100, y: 80 }, radius: 25 },
      { id: 'gpr_2', pos: { x: -240, y: 320 }, radius: 25 },
      { id: 'gpr_3', pos: { x: 380, y: -120 }, radius: 26 },
      { id: 'gpr_4', pos: { x: 1180, y: 40 }, radius: 25 },
      { id: 'gpr_5', pos: { x: 1620, y: 185 }, radius: 25 },
    ],
    shards: [
      ...a1.shards,
      ...a2.shards,
      ...a3.shards,
      ...a4.shards,
      ...polylineShards('gr1', magRails[0].points, 4),
      ...polylineShards('gr2', magRails[1].points, 4),
      ...polylineShards('gr3', magRails[2].points, 4),
    ],
    guides: [...a1.guides, ...a2.guides, ...a3.guides, ...a4.guides],
    flowPath,
  };
}

function buildStarLoop(): ArenaDefinition {
  // ~3400 x 3400 grand 5-petal star arena with curved Mag-Rails lining every petal entry!
  const petals = 5;
  const walls: WallSegment[] = [];
  const hubs: ArenaDefinition['hubs'] = [
    { id: 'star_center', pos: { x: 0, y: 0 }, radius: 30, latchRadius: 380, type: 'capacitor' },
  ];
  const bumpers: ArenaDefinition['bumpers'] = [];
  const magRails: MagRail[] = [];
  const boostRings: ArenaDefinition['boostRings'] = [];
  const prisms: ArenaDefinition['prisms'] = [
    { id: 'st_prism_c0', pos: { x: 205, y: -110 }, radius: 25 },
    { id: 'st_prism_c1', pos: { x: -205, y: 110 }, radius: 25 },
  ];
  const shards: ArenaDefinition['shards'] = [];
  const guides: GuideChevron[] = [];

  const innerNeckDist = 560;
  const petalCenterDist = 1140;
  const petalRadius = 430;
  const neckHalfAngle = 0.27;

  // Base local curved Mag-Rail template (for baseAngle = 0, curving cleanly into petal & around hub)
  const localRailTemplate = cubicBezierPoints(
    { x: 420, y: -55 },
    { x: 740, y: -165 },
    { x: 1180, y: -320 },
    { x: 1355, y: -35 },
    10
  );

  for (let i = 0; i < petals; i++) {
    const baseAngle = (i * Math.PI * 2) / petals - Math.PI / 2;
    const nextAngle = ((i + 1) * Math.PI * 2) / petals - Math.PI / 2;

    const px = Math.cos(baseAngle) * petalCenterDist;
    const py = Math.sin(baseAngle) * petalCenterDist;

    hubs.push({
      id: `petal_hub_${i}`,
      pos: { x: px, y: py },
      radius: 24,
      latchRadius: 340,
      type: i % 2 === 0 ? 'standard' : 'elastic',
    });

    // Pinball bumper centered between adjacent petals in the grand plaza
    const midAngle = baseAngle + Math.PI / petals;
    bumpers.push({
      id: `sb_mid_${i}`,
      pos: { x: Math.cos(midAngle) * 415, y: Math.sin(midAngle) * 415 },
      radius: 34,
    });

    // Curved Mag-Rail sweeping from central plaza into this petal bulb
    const railColors = ['#38e8ff', '#ff3cac', '#ffd166', '#38e8ff', '#7dffb3'];
    const railPts = localRailTemplate.map((pt) => rotatePoint(pt, baseAngle));
    magRails.push({
      id: `star_rail_${i}`,
      points: railPts,
      boostSpeed: 1150,
      width: 34,
      color: railColors[i % railColors.length],
    });

    // Hyper-Ring positioned on the petal exit corridor shooting back into the central Capacitor
    const ringPos = rotatePoint({ x: 670, y: 90 }, baseAngle);
    boostRings.push({
      id: `star_ring_${i}`,
      pos: ringPos,
      angle: baseAngle + Math.PI + 0.12,
      radius: 44,
      boostSpeed: 1250,
    });

    // Prism Target tucked inside the petal hub's latch radius for Tether-Slicing
    const prismPos = rotatePoint({ x: petalCenterDist - 20, y: 195 }, baseAngle);
    prisms.push({
      id: `st_prism_${i}`,
      pos: prismPos,
      radius: 25,
    });

    // Outer petal loop wall (12 smooth segments around the petal bulb)
    const petalPts: Vec2[] = [];
    const arcSpan = Math.PI * 1.44;
    const segs = 12;
    const startA = baseAngle - arcSpan / 2;
    for (let s = 0; s <= segs; s++) {
      const a = startA + (arcSpan * s) / segs;
      petalPts.push({
        x: px + Math.cos(a) * petalRadius,
        y: py + Math.sin(a) * petalRadius,
      });
    }

    // Neck transition points
    const neckStart: Vec2 = {
      x: Math.cos(baseAngle - neckHalfAngle) * innerNeckDist,
      y: Math.sin(baseAngle - neckHalfAngle) * innerNeckDist,
    };
    const neckEnd: Vec2 = {
      x: Math.cos(baseAngle + neckHalfAngle) * innerNeckDist,
      y: Math.sin(baseAngle + neckHalfAngle) * innerNeckDist,
    };

    // Safe rail leading into petal
    walls.push({ a: neckStart, b: petalPts[0], kind: 'safe' });

    // Petal tip segments: middle 4 segments are lethal red spikes; sides are safe rails
    for (let s = 0; s < segs; s++) {
      const isTipHazard = s >= 4 && s <= 7;
      walls.push({
        a: petalPts[s],
        b: petalPts[s + 1],
        kind: isTipHazard ? 'hazard' : 'safe',
        spikeSide: 1,
      });
    }

    // Safe rail leading back to hub
    walls.push({ a: petalPts[segs], b: neckEnd, kind: 'safe' });

    // Connector wall between this petal's right neck and next petal's left neck
    const nextNeckStart: Vec2 = {
      x: Math.cos(nextAngle - neckHalfAngle) * innerNeckDist,
      y: Math.sin(nextAngle - neckHalfAngle) * innerNeckDist,
    };
    walls.push({ a: neckEnd, b: nextNeckStart, kind: 'safe' });

    // Ring of 5 shards orbiting each petal hub
    const degBase = (baseAngle * 180) / Math.PI;
    const petalArc = arcShardsAndGuides(`st_${i}`, px, py, 200, degBase - 110, degBase + 110, 5, 6);
    shards.push(...petalArc.shards);
    guides.push(...petalArc.guides);
  }

  // Central orbit shards around the Capacitor hub
  const centerArc = arcShardsAndGuides('st_c', 0, 0, 260, 0, 288, 5, 10);
  shards.push(...centerArc.shards);
  guides.push(...centerArc.guides);

  // Master 5-petal golden flow path: central plaza -> each petal Mag-Rail -> hub orbit -> exit Boost Ring
  const starFlowControls: Vec2[] = [{ x: 0, y: 245 }];
  const localPetalLoop: Vec2[] = [
    { x: 420, y: -55 },
    { x: 790, y: -155 },
    { x: 1180, y: -235 },
    { x: 1355, y: 0 },
    { x: 1160, y: 225 },
    { x: 670, y: 90 },
    { x: 260, y: 120 },
  ];
  for (let i = 0; i < petals; i++) {
    const baseAngle = (i * Math.PI * 2) / petals - Math.PI / 2;
    for (const lp of localPetalLoop) {
      starFlowControls.push(rotatePoint(lp, baseAngle));
    }
  }
  starFlowControls.push({ x: 0, y: 245 });
  const flowPath = catmullRomPoints(starFlowControls, 3);

  return {
    id: 'star-loop',
    name: '3 · Star Loop',
    subtitle: 'Grand 5-petal radial star — curve in on Mag-Rails, slice Prisms, blast Hyper-Rings home',
    themeId: 'neon-cyber',
    bounds: { minX: -1700, minY: -1700, maxX: 1700, maxY: 1700 },
    spawn: { x: 0, y: 245 },
    spawnAngle: -0.25,
    parTimeSec: 45,
    hubs,
    walls,
    bumpers,
    magRails,
    boostRings,
    prisms,
    shards,
    guides,
    flowPath,
  };
}

export const TOY_ARENAS: ArenaDefinition[] = [
  buildSlingshotPark(),
  buildPinballGauntlet(),
  buildStarLoop(),
];
