import type { ArenaDefinition, GuideChevron, MagRail, Shard, WallSegment } from '../core/types';
import type { Vec2 } from '../core/math';

const SHARD_PALETTE = ['#38e8ff', '#7dffb3', '#ffd166', '#ff3cac', '#a78bfa'];

function polygonWalls(
  points: Vec2[],
  kind: 'safe' | 'hazard' = 'safe',
  closed = true,
  spikeSide: 1 | -1 = 1,
  hazardIndices?: Set<number>
): WallSegment[] {
  const segs: WallSegment[] = [];
  const count = closed ? points.length : points.length - 1;
  for (let i = 0; i < count; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    const segKind = hazardIndices?.has(i) ? 'hazard' : kind;
    segs.push({ a, b, kind: segKind, spikeSide });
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

function catmullRomPoints(controlPoints: Vec2[], subdivisionsPerSpan = 5): Vec2[] {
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

/**
 * Arena 1: 1 · Clay Orbit (Grand Figure-8 Cosmic Roller-Coaster in Clay Cosmos)
 * Flow-first design: Spawn -> Starter Curved Mag-Rail -> Left Loop Hub -> Central Hyper-Ring
 * -> Central Capacitor Hub (2 Tether-Slice Prisms) -> Right Elastic Hub + Pinball Chicane
 * -> Bottom-Right Recovery Mag-Rail -> Cross-over -> Left Return Hub -> Starter Rail!
 */
function buildClayOrbit(): ArenaDefinition {
  // Clockwise perimeter (~3680 x 2160) so spikeSide: 1 points strictly INWARD
  // Hazard indices: 4 (far top-right accent) and 12 (far bottom-left accent)
  const outerPoints: Vec2[] = [
    { x: -1480, y: -1080 }, // 0
    { x: -520, y: -1080 },  // 1
    { x: 0, y: -930 },      // 2  gentle top figure-8 waist
    { x: 520, y: -1080 },   // 3
    { x: 960, y: -1080 },   // 4 -> 5: short top-right outer spike accent
    { x: 1380, y: -1080 },  // 5
    { x: 1840, y: -680 },   // 6
    { x: 1840, y: 680 },    // 7
    { x: 1480, y: 1080 },   // 8
    { x: 520, y: 1080 },    // 9
    { x: 0, y: 930 },       // 10 gentle bottom figure-8 waist
    { x: -520, y: 1080 },   // 11
    { x: -960, y: 1080 },   // 12 -> 13: short bottom-left outer spike accent
    { x: -1380, y: 1080 },  // 13
    { x: -1840, y: 680 },   // 14
    { x: -1840, y: -680 },  // 15
  ];

  const walls = polygonWalls(outerPoints, 'safe', true, 1, new Set([4, 12]));

  // Master Figure-8 golden trajectory designed FIRST
  const flowPath = catmullRomPoints(
    [
      { x: -1500, y: 240 },
      { x: -1580, y: -220 },
      { x: -1360, y: -700 },
      { x: -920, y: -740 },
      { x: -720, y: -380 },
      { x: -460, y: -120 },
      { x: 0, y: 0 },
      { x: 460, y: -140 },
      { x: 920, y: -380 },
      { x: 1200, y: -120 },
      { x: 1120, y: 280 },
      { x: 1360, y: 680 },
      { x: 840, y: 800 },
      { x: 380, y: 540 },
      { x: 0, y: 260 },
      { x: -460, y: 240 },
      { x: -920, y: 560 },
      { x: -1360, y: 580 },
      { x: -1500, y: 240 },
    ],
    4
  );

  // Curved Mag-Rails: starter roller-coaster + forgiving top & bottom recovery rails
  const magRails: MagRail[] = [
    {
      id: 'co_rail_start',
      points: cubicBezierPoints(
        { x: -1520, y: 80 },
        { x: -1620, y: -340 },
        { x: -1400, y: -780 },
        { x: -920, y: -760 },
        10
      ),
      boostSpeed: 1100,
      width: 34,
      color: '#ffae19',
    },
    {
      id: 'co_rail_north_rec',
      points: cubicBezierPoints(
        { x: -460, y: -790 },
        { x: 0, y: -670 },
        { x: 520, y: -790 },
        { x: 1020, y: -690 },
        10
      ),
      boostSpeed: 1140,
      width: 34,
      color: '#4db8ff',
    },
    {
      id: 'co_rail_se_rec',
      points: cubicBezierPoints(
        { x: 1560, y: 380 },
        { x: 1420, y: 780 },
        { x: 900, y: 840 },
        { x: 420, y: 580 },
        10
      ),
      boostSpeed: 1140,
      width: 34,
      color: '#ff6b9d',
    },
    {
      id: 'co_rail_sw_rec',
      points: cubicBezierPoints(
        { x: -360, y: 800 },
        { x: -860, y: 860 },
        { x: -1380, y: 760 },
        { x: -1560, y: 380 },
        10
      ),
      boostSpeed: 1120,
      width: 34,
      color: '#ffca28',
    },
  ];

  // Shard arcs aligned cleanly to orbital tangent trajectories
  const leftArc = arcShardsAndGuides('co_l', -920, -240, 215, -125, 65, 7, 9);
  const rightArc = arcShardsAndGuides('co_r', 920, -160, 215, -135, 95, 7, 9);
  const swArc = arcShardsAndGuides('co_sw', -920, 360, 205, -20, 175, 6, 8);
  const seArc = arcShardsAndGuides('co_se', 820, 380, 200, -50, 145, 5, 7);
  const centerDiagShards: Omit<Shard, 'collected' | 'collectAnim'>[] = [
    { id: 'co_c0', pos: { x: -165, y: -165 }, color: SHARD_PALETTE[0], value: 25 },
    { id: 'co_c1', pos: { x: 165, y: -165 }, color: SHARD_PALETTE[1], value: 25 },
    { id: 'co_c2', pos: { x: 165, y: 165 }, color: SHARD_PALETTE[2], value: 25 },
    { id: 'co_c3', pos: { x: -165, y: 165 }, color: SHARD_PALETTE[3], value: 25 },
  ];

  return {
    id: 'clay-orbit',
    name: '1 · Clay Orbit',
    subtitle: 'Grand Figure-8 clay roller-coaster — chain rails, central capacitor & tether-slice prisms',
    themeId: 'clay-world',
    bounds: { minX: -1900, minY: -1150, maxX: 1900, maxY: 1150 },
    spawn: { x: -1480, y: 240 },
    spawnAngle: -1.78,
    parTimeSec: 28,
    hubs: [
      { id: 'co_h_left', pos: { x: -920, y: -240 }, radius: 24, latchRadius: 340, type: 'standard' },
      { id: 'co_h_center', pos: { x: 0, y: 0 }, radius: 28, latchRadius: 360, type: 'capacitor' },
      { id: 'co_h_right', pos: { x: 920, y: -160 }, radius: 26, latchRadius: 350, type: 'elastic' },
      { id: 'co_h_se', pos: { x: 820, y: 380 }, radius: 24, latchRadius: 340, type: 'standard' },
      { id: 'co_h_sw', pos: { x: -920, y: 360 }, radius: 24, latchRadius: 340, type: 'standard' },
    ],
    walls,
    bumpers: [
      { id: 'co_b1', pos: { x: 1470, y: -340 }, radius: 36 },
      { id: 'co_b2', pos: { x: 1490, y: 110 }, radius: 36 },
      { id: 'co_b3', pos: { x: 1180, y: 470 }, radius: 34 },
      { id: 'co_b4', pos: { x: -410, y: -460 }, radius: 34 },
      { id: 'co_b5', pos: { x: -410, y: 500 }, radius: 34 },
    ],
    magRails,
    boostRings: [
      { id: 'co_br_cross_r', pos: { x: -460, y: -120 }, angle: 0.25, radius: 46, boostSpeed: 1220 },
      { id: 'co_br_east_in', pos: { x: 460, y: -140 }, angle: -0.22, radius: 46, boostSpeed: 1220 },
      { id: 'co_br_cross_l', pos: { x: -460, y: 240 }, angle: 2.86, radius: 46, boostSpeed: 1200 },
      { id: 'co_br_south', pos: { x: 0, y: 630 }, angle: Math.PI, radius: 46, boostSpeed: 1200 },
    ],
    prisms: [
      { id: 'co_p1', pos: { x: -1100, y: -110 }, radius: 25 },
      { id: 'co_p2', pos: { x: 0, y: -215 }, radius: 26 },
      { id: 'co_p3', pos: { x: 0, y: 215 }, radius: 26 },
      { id: 'co_p4', pos: { x: 1110, y: -270 }, radius: 25 },
      { id: 'co_p5', pos: { x: -750, y: 500 }, radius: 25 },
      { id: 'co_p6', pos: { x: 1240, y: -580 }, radius: 25 },
    ],
    shards: [
      ...leftArc.shards,
      ...rightArc.shards,
      ...swArc.shards,
      ...seArc.shards,
      ...centerDiagShards,
      ...polylineShards('co_r1', magRails[0].points, 5),
      ...polylineShards('co_r3', magRails[2].points, 4),
    ],
    guides: [...leftArc.guides, ...rightArc.guides, ...swArc.guides, ...seArc.guides],
    flowPath,
  };
}

/**
 * Arena 2: 2 · Mag-Rail Express (Dual-Tier Sonic/Pinball Roller-Coaster Circuit)
 * Upper High-Speed Express Route: curved Mag-Rails -> Hyper-Rings -> Prism Smash targets -> East Hairpin.
 * Lower Forgiving Recovery Route: curved Recovery Mag-Rails + Pinball Bumpers + Up-Ramp Boost Rings
 * that smoothly scoop missed shots right back up onto the golden express circuit!
 */
function buildMagRailExpress(): ArenaDefinition {
  // Clockwise perimeter (~4560 x 2320) so spikeSide: 1 points strictly INWARD
  // Hazard indices: 1 (upper-left ceiling thrill strip) and 3 (upper-right ceiling thrill strip)
  const outerPoints: Vec2[] = [
    { x: -1880, y: -1140 }, // 0
    { x: -1460, y: -1150 }, // 1 -> 2: upper-left ceiling hazard arc
    { x: -940, y: -1155 },  // 2
    { x: 940, y: -1155 },   // 3 -> 4: upper-right ceiling hazard arc
    { x: 1460, y: -1150 },  // 4
    { x: 1880, y: -1140 },  // 5
    { x: 2280, y: -640 },   // 6
    { x: 2280, y: 640 },    // 7
    { x: 1880, y: 1140 },   // 8
    { x: 620, y: 1160 },    // 9
    { x: -620, y: 1160 },   // 10
    { x: -1880, y: 1140 },  // 11
    { x: -2280, y: 640 },   // 12
    { x: -2280, y: -640 },  // 13
  ];

  // Two compact safe central tier-divider asteroids with massive >500px portals around them
  const leftDivider = polygonWalls(
    [
      { x: -900, y: -45 },
      { x: -650, y: -85 },
      { x: -620, y: 25 },
      { x: -870, y: 60 },
    ],
    'safe'
  );
  const rightDivider = polygonWalls(
    [
      { x: 650, y: -85 },
      { x: 900, y: -45 },
      { x: 870, y: 60 },
      { x: 620, y: 25 },
    ],
    'safe'
  );

  const walls = [
    ...polygonWalls(outerPoints, 'safe', true, 1, new Set([1, 3])),
    ...leftDivider,
    ...rightDivider,
  ];

  // Master Dual-Tier golden trajectory designed FIRST
  const flowPath = catmullRomPoints(
    [
      { x: -1960, y: -140 },
      { x: -1820, y: -660 },
      { x: -1300, y: -820 },
      { x: -560, y: -640 },
      { x: -40, y: -600 },
      { x: 520, y: -820 },
      { x: 1220, y: -760 },
      { x: 1680, y: -520 },
      { x: 2040, y: -140 },
      { x: 2040, y: 360 },
      { x: 1620, y: 780 },
      { x: 1220, y: 740 },
      { x: 760, y: 840 },
      { x: 140, y: 840 },
      { x: -260, y: 260 },
      { x: 0, y: 0 },
      { x: -480, y: 460 },
      { x: -1060, y: 780 },
      { x: -1680, y: 720 },
      { x: -1980, y: 240 },
      { x: -1960, y: -140 },
    ],
    4
  );

  const magRails: MagRail[] = [
    // Upper Express 1: launch out of west into upper-left arc
    {
      id: 'mre_rail_u1',
      points: cubicBezierPoints(
        { x: -1960, y: -320 },
        { x: -1820, y: -780 },
        { x: -1300, y: -860 },
        { x: -800, y: -700 },
        10
      ),
      boostSpeed: 1180,
      width: 34,
      color: '#ffae19',
    },
    // Upper Express 2: mid-upper slingshot across top ceiling
    {
      id: 'mre_rail_u2',
      points: cubicBezierPoints(
        { x: -40, y: -600 },
        { x: 440, y: -860 },
        { x: 1020, y: -870 },
        { x: 1440, y: -680 },
        10
      ),
      boostSpeed: 1240,
      width: 34,
      color: '#4db8ff',
    },
    // East Hairpin Express: sweeps gracefully down into the lower tier
    {
      id: 'mre_rail_east',
      points: cubicBezierPoints(
        { x: 2040, y: -240 },
        { x: 2120, y: 140 },
        { x: 2000, y: 600 },
        { x: 1580, y: 840 },
        10
      ),
      boostSpeed: 1200,
      width: 34,
      color: '#ff6b9d',
    },
    // Lower Recovery 1: scoops bottom-center drifts up toward central capacitor
    {
      id: 'mre_rail_l1',
      points: cubicBezierPoints(
        { x: 960, y: 860 },
        { x: 460, y: 940 },
        { x: -60, y: 880 },
        { x: -420, y: 660 },
        10
      ),
      boostSpeed: 1160,
      width: 34,
      color: '#6be09a',
    },
    // Lower Recovery 2: west outer return scooping back up into Upper Express 1
    {
      id: 'mre_rail_l2',
      points: cubicBezierPoints(
        { x: -820, y: 880 },
        { x: -1440, y: 900 },
        { x: -1940, y: 680 },
        { x: -2020, y: 160 },
        10
      ),
      boostSpeed: 1180,
      width: 34,
      color: '#ffca28',
    },
  ];

  const ulArc = arcShardsAndGuides('mre_ul', -1240, -400, 195, -155, 35, 5, 7);
  const urArc = arcShardsAndGuides('mre_ur', 1140, -420, 195, -165, 30, 5, 7);
  const eastArc = arcShardsAndGuides('mre_e', 1720, 60, 200, -105, 115, 6, 8);
  const lrArc = arcShardsAndGuides('mre_lr', 1060, 420, 195, 10, 195, 5, 7);
  const llArc = arcShardsAndGuides('mre_ll', -1060, 420, 195, -15, 175, 5, 7);

  return {
    id: 'mag-rail-express',
    name: '2 · Mag-Rail Express',
    subtitle: 'Dual-tier roller-coaster — blast Upper Express rails or ride Lower Recovery pinball loops',
    themeId: 'clay-world',
    bounds: { minX: -2340, minY: -1220, maxX: 2340, maxY: 1220 },
    spawn: { x: -1960, y: -120 },
    spawnAngle: -1.52,
    parTimeSec: 34,
    hubs: [
      { id: 'mre_h_ul', pos: { x: -1240, y: -400 }, radius: 24, latchRadius: 340, type: 'standard' },
      { id: 'mre_h_ur', pos: { x: 1140, y: -420 }, radius: 24, latchRadius: 340, type: 'standard' },
      { id: 'mre_h_east', pos: { x: 1720, y: 60 }, radius: 26, latchRadius: 350, type: 'elastic' },
      { id: 'mre_h_lr', pos: { x: 1060, y: 420 }, radius: 24, latchRadius: 340, type: 'standard' },
      { id: 'mre_h_center', pos: { x: 0, y: 0 }, radius: 28, latchRadius: 360, type: 'capacitor' },
      { id: 'mre_h_ll', pos: { x: -1060, y: 420 }, radius: 26, latchRadius: 350, type: 'elastic' },
    ],
    walls,
    bumpers: [
      { id: 'mre_b1', pos: { x: 1520, y: 440 }, radius: 36 },
      { id: 'mre_b2', pos: { x: 540, y: 540 }, radius: 36 },
      { id: 'mre_b3', pos: { x: -620, y: 520 }, radius: 36 },
      { id: 'mre_b4', pos: { x: -1540, y: 560 }, radius: 36 },
      { id: 'mre_b5', pos: { x: -340, y: -270 }, radius: 34 },
      { id: 'mre_b6', pos: { x: 350, y: -270 }, radius: 34 },
    ],
    magRails,
    boostRings: [
      { id: 'mre_br_u1', pos: { x: -560, y: -630 }, angle: 0.12, radius: 46, boostSpeed: 1280 },
      { id: 'mre_br_u2', pos: { x: 1660, y: -550 }, angle: 0.56, radius: 46, boostSpeed: 1280 },
      { id: 'mre_br_se', pos: { x: 1260, y: 740 }, angle: Math.PI + 0.12, radius: 46, boostSpeed: 1220 },
      { id: 'mre_br_up_mid', pos: { x: -240, y: 270 }, angle: -0.92, radius: 46, boostSpeed: 1240 },
      { id: 'mre_br_up_west', pos: { x: -1580, y: 240 }, angle: -1.35, radius: 46, boostSpeed: 1220 },
    ],
    prisms: [
      { id: 'mre_p1', pos: { x: -280, y: -595 }, radius: 26 },
      { id: 'mre_p2', pos: { x: 1870, y: -370 }, radius: 26 },
      { id: 'mre_p3', pos: { x: 0, y: -225 }, radius: 26 },
      { id: 'mre_p4', pos: { x: 0, y: 225 }, radius: 26 },
      { id: 'mre_p5', pos: { x: 1255, y: 315 }, radius: 25 },
      { id: 'mre_p6', pos: { x: -1255, y: 315 }, radius: 25 },
    ],
    shards: [
      ...ulArc.shards,
      ...urArc.shards,
      ...eastArc.shards,
      ...lrArc.shards,
      ...llArc.shards,
      ...polylineShards('mre_ru1', magRails[0].points, 4),
      ...polylineShards('mre_ru2', magRails[1].points, 4),
      ...polylineShards('mre_re', magRails[2].points, 3),
      ...polylineShards('mre_rl1', magRails[3].points, 3),
    ],
    guides: [...ulArc.guides, ...urArc.guides, ...eastArc.guides, ...lrArc.guides, ...llArc.guides],
    flowPath,
  };
}

/**
 * Arena 3: 3 · Vortex Core (Grand 4-Wing Turbine Pinball Reactor in Neon Cyber)
 * 4 wide sweeping turbine wings (East, South, West, North) feeding an open Central Capacitor Chamber.
 * Each wing features an outer curved Turbine Mag-Rail, alternating Standard/Elastic Hub + shard arc
 * + Tether-Slice Prism, and a diagonal exit Hyper-Ring launching straight into the central reactor!
 * Short crimson spike accents sit ONLY on the 4 beveled inner turbine tips pointing strictly inward.
 */
function buildVortexCore(): ArenaDefinition {
  const wings = 4;

  // Build clockwise 4-fold symmetric turbine perimeter (8 segments per wing = 32 total)
  // Segment 0 of each wing is the short beveled inner turbine tip (hazard, spikeSide: 1 -> strictly INWARD!)
  const localWingOuter: Vec2[] = [
    { x: 540, y: -680 },  // 0 -> 1: beveled inner turbine tip (HAZARD, normal points down-left toward origin!)
    { x: 680, y: -540 },  // 1
    { x: 1080, y: -620 }, // 2  wide north blade leading edge
    { x: 1500, y: -470 }, // 3  NE turbine outer shoulder
    { x: 1720, y: -150 }, // 4  East outer turbine wall top
    { x: 1720, y: 260 },  // 5  East outer turbine wall bottom
    { x: 1420, y: 580 },  // 6  SE curved turbine exhaust wall
    { x: 960, y: 540 },   // 7  South blade trailing edge (connects to next wing's point 0 = (680, 540)!)
  ];

  const outerPoints: Vec2[] = [];
  const hazardIndices = new Set<number>();
  for (let i = 0; i < wings; i++) {
    const baseAngle = (i * Math.PI) / 2;
    hazardIndices.add(i * localWingOuter.length);
    for (const pt of localWingOuter) {
      outerPoints.push(rotatePoint(pt, baseAngle));
    }
  }
  const walls = polygonWalls(outerPoints, 'safe', true, 1, hazardIndices);

  const hubs: ArenaDefinition['hubs'] = [
    { id: 'vc_h_center', pos: { x: 0, y: 0 }, radius: 30, latchRadius: 360, type: 'capacitor' },
  ];
  const bumpers: ArenaDefinition['bumpers'] = [];
  const magRails: MagRail[] = [];
  const boostRings: ArenaDefinition['boostRings'] = [];
  const prisms: ArenaDefinition['prisms'] = [];
  const shards: ArenaDefinition['shards'] = [];
  const guides: GuideChevron[] = [];

  // Sweeping turbine blade Mag-Rail template (local East wing, baseAngle = 0)
  const localWingRail = cubicBezierPoints(
    { x: 760, y: -380 },
    { x: 1320, y: -390 },
    { x: 1530, y: 130 },
    { x: 1250, y: 285 },
    10
  );

  const wingRailColors = ['#38e8ff', '#ff3cac', '#ffd166', '#7dffb3'];

  // Master 4-wing clover flow trajectory
  const localWingFlow: Vec2[] = [
    { x: 760, y: -380 },
    { x: 1320, y: -280 },
    { x: 1440, y: 120 },
    { x: 1120, y: 270 },
    { x: 760, y: 230 },
    { x: 260, y: 240 },
  ];
  const cloverControls: Vec2[] = [{ x: -160, y: -380 }];

  for (let i = 0; i < wings; i++) {
    const baseAngle = (i * Math.PI) / 2;
    const hubPos = rotatePoint({ x: 1120, y: 0 }, baseAngle);

    hubs.push({
      id: `vc_h_${i}`,
      pos: hubPos,
      radius: 25,
      latchRadius: 350,
      type: i % 2 === 0 ? 'standard' : 'elastic',
    });

    // Outer turbine blade Mag-Rail
    const railPts = localWingRail.map((p) => rotatePoint(p, baseAngle));
    magRails.push({
      id: `vc_rail_${i}`,
      points: railPts,
      boostSpeed: 1200,
      width: 34,
      color: wingRailColors[i % wingRailColors.length],
    });

    // Exit Hyper-Ring aiming diagonally across the central Capacitor Chamber
    const ringPos = rotatePoint({ x: 760, y: 230 }, baseAngle);
    boostRings.push({
      id: `vc_ring_${i}`,
      pos: ringPos,
      angle: baseAngle + 2.74,
      radius: 46,
      boostSpeed: 1260,
    });

    // Wing Tether-Slice Prism (inside wing hub's 350px latch radius)
    prisms.push({
      id: `vc_pw_${i}`,
      pos: rotatePoint({ x: 1120, y: 205 }, baseAngle),
      radius: 25,
    });

    // Central Capacitor Tether-Slice Prism (at 45° diagonals, 225px from center)
    const diagAngle = baseAngle + Math.PI / 4;
    prisms.push({
      id: `vc_pc_${i}`,
      pos: { x: Math.cos(diagAngle) * 225, y: Math.sin(diagAngle) * 225 },
      radius: 25,
    });

    // 2 bumpers per wing: 1 central safety bumper guarding the inner spike tip + 1 wing floor bumper
    bumpers.push({
      id: `vc_bc_${i}`,
      pos: { x: Math.cos(diagAngle) * 485, y: Math.sin(diagAngle) * 485 },
      radius: 36,
    });
    bumpers.push({
      id: `vc_bw_${i}`,
      pos: rotatePoint({ x: 1100, y: 395 }, baseAngle),
      radius: 34,
    });

    // 7-shard arc orbiting each wing hub cleanly
    const degBase = (baseAngle * 180) / Math.PI;
    const wingArc = arcShardsAndGuides(`vc_w${i}`, hubPos.x, hubPos.y, 200, degBase - 115, degBase + 95, 7, 8);
    shards.push(...wingArc.shards);
    guides.push(...wingArc.guides);

    for (const lp of localWingFlow) {
      cloverControls.push(rotatePoint(lp, baseAngle));
    }
  }

  // 2 Central Cross-Flow Recovery Mag-Rails (North & South plazas bridging wings at high speed)
  magRails.push(
    {
      id: 'vc_rail_core_n',
      points: cubicBezierPoints(
        { x: -160, y: -380 },
        { x: -60, y: -425 },
        { x: 60, y: -425 },
        { x: 160, y: -380 },
        8
      ),
      boostSpeed: 1180,
      width: 32,
      color: '#38e8ff',
    },
    {
      id: 'vc_rail_core_s',
      points: cubicBezierPoints(
        { x: 160, y: 380 },
        { x: 60, y: 425 },
        { x: -60, y: 425 },
        { x: -160, y: 380 },
        8
      ),
      boostSpeed: 1180,
      width: 32,
      color: '#ff3cac',
    }
  );

  // 8 central orbital shards ringing the Capacitor Chamber
  const centerArc = arcShardsAndGuides('vc_c', 0, 0, 290, 0, 315, 8, 12);
  shards.push(...centerArc.shards);
  guides.push(...centerArc.guides);

  cloverControls.push({ x: -160, y: -380 });
  const flowPath = catmullRomPoints(cloverControls, 3);

  return {
    id: 'vortex-core',
    name: '3 · Vortex Core',
    subtitle: 'Grand 4-wing turbine reactor — ride blade Mag-Rails, slice core prisms, rocket across the hub',
    themeId: 'neon-cyber',
    bounds: { minX: -1800, minY: -1800, maxX: 1800, maxY: 1800 },
    spawn: { x: -340, y: -110 },
    spawnAngle: -0.96,
    parTimeSec: 38,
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
  buildClayOrbit(),
  buildMagRailExpress(),
  buildVortexCore(),
];
