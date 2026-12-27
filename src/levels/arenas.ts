import type { Vec2 } from '../core/math';
import type { ArenaDefinition, GuideChevron, Hub, MagRail, PrismTarget, Shard } from '../core/types';
import {
  buildChamferedPerimeter,
  buildHubStation,
  buildMagnetPickup,
  buildSplineRail,
  buildTransferShards,
  computeParTimeSec,
  sampleArcPoints,
  type HubStationOutput,
  type SplineRailOutput,
} from './arenaRules';

function assembleStations(
  stations: HubStationOutput[],
  rails: SplineRailOutput[],
  extraShards: Omit<Shard, 'collected' | 'collectAnim'>[] = []
): {
  hubs: Omit<Hub, 'charge' | 'pulseAnim'>[];
  magRails: MagRail[];
  prisms: Omit<PrismTarget, 'destroyed' | 'hitFlash'>[];
  shards: Omit<Shard, 'collected' | 'collectAnim'>[];
  guides: GuideChevron[];
} {
  return {
    hubs: stations.map((s) => s.hub),
    magRails: rails.map((r) => r.rail),
    prisms: stations.flatMap((s) => s.prisms),
    shards: [
      ...rails.flatMap((r) => r.shards),
      ...stations.flatMap((s) => s.shards),
      ...extraShards,
    ],
    guides: stations.flatMap((s) => s.guides),
  };
}

/**
 * 1 · Solar Cradle (Clay Cosmos)
 * Welcoming Figure-8 orbital circuit with zero hazard walls.
 * Introduces consistent-radius orbiting, Mag-Rail entry, Capacitor overcharge,
 * tether-slice Prisms, Magnet Pickups, and a smooth Boost Ring return loop.
 */
function buildSolarCradle(): ArenaDefinition {
  const halfW = 1480;
  const halfH = 880;
  const chamfer = 260;
  const bounds = { minX: -halfW, minY: -halfH, maxX: halfW, maxY: halfH };
  const spawn: Vec2 = { x: -1240, y: 260 };

  const west = buildHubStation({
    id: 'sc_h_west',
    pos: { x: -820, y: 0 },
    type: 'standard',
    orbitRadius: 165,
    latchRadius: 340,
    shardArcs: [
      { startDeg: 130, endDeg: -45, count: 6, guides: 3 },
      { startDeg: 35, endDeg: 115, count: 4, guides: 2 },
    ],
  });

  const center = buildHubStation({
    id: 'sc_h_center',
    pos: { x: 0, y: 0 },
    type: 'capacitor',
    orbitRadius: 175,
    latchRadius: 360,
    shardArcs: [{ startDeg: -145, endDeg: 205, count: 10, guides: 4 }],
    prismAnglesDeg: [-90, 90],
  });

  const east = buildHubStation({
    id: 'sc_h_east',
    pos: { x: 820, y: 0 },
    type: 'standard',
    orbitRadius: 165,
    latchRadius: 340,
    shardArcs: [
      { startDeg: -140, endDeg: 120, count: 7, guides: 3 },
      { startDeg: 145, endDeg: 210, count: 3, guides: 1 },
    ],
    prismAnglesDeg: [0],
  });

  const introRail = buildSplineRail({
    id: 'sc_rail_intro',
    controlPoints: [
      { x: -1160, y: 200 },
      { x: -1020, y: 120 },
      { x: -910, y: 60 },
    ],
    boostSpeed: 760,
    width: 30,
    color: '#38e8ff',
    shardCount: 3,
  });

  const upperExpressRail = buildSplineRail({
    id: 'sc_rail_upper',
    controlPoints: [
      { x: -560, y: -400 },
      { x: 0, y: -500 },
      { x: 560, y: -400 },
    ],
    boostSpeed: 840,
    width: 28,
    color: '#ffd166',
    shardCount: 5,
  });

  const returnRail = buildSplineRail({
    id: 'sc_rail_return',
    controlPoints: [
      { x: 580, y: 420 },
      { x: 0, y: 500 },
      { x: -580, y: 420 },
    ],
    boostSpeed: 820,
    width: 28,
    color: '#7dffb3',
    shardCount: 5,
  });

  const transferShards = [
    ...buildTransferShards('sc_wc', { x: -655, y: 0 }, { x: -175, y: 0 }, 3),
    ...buildTransferShards('sc_ce', { x: 175, y: 0 }, { x: 655, y: 0 }, 3),
  ];

  const flowPath: Vec2[] = [
    spawn,
    ...introRail.rail.points.slice(0, -1),
    ...sampleArcPoints({ x: -820, y: 0 }, 165, 130, -35, 8),
    ...sampleArcPoints({ x: 0, y: 0 }, 175, -155, -25, 8),
    ...sampleArcPoints({ x: 820, y: 0 }, 165, -145, 75, 8),
    ...returnRail.rail.points,
    ...sampleArcPoints({ x: -820, y: 0 }, 165, 115, 25, 6),
    ...upperExpressRail.rail.points,
  ];

  const assembled = assembleStations([west, center, east], [introRail, upperExpressRail, returnRail], transferShards);

  return {
    id: 'solar-cradle',
    name: '1 · Solar Cradle',
    subtitle: 'Figure-8 clay circuit — ride the rails, lock onto hubs, and slice the central capacitor prisms',
    themeId: 'clay-world',
    bounds,
    spawn,
    spawnAngle: -Math.PI / 5.5,
    parTimeSec: computeParTimeSec(flowPath, 7),
    hubs: assembled.hubs,
    walls: buildChamferedPerimeter(halfW, halfH, chamfer),
    bumpers: [
      { id: 'sc_b1', pos: { x: -1200, y: -420 }, radius: 34 },
      { id: 'sc_b2', pos: { x: 1200, y: -420 }, radius: 34 },
      { id: 'sc_b3', pos: { x: 1200, y: 420 }, radius: 34 },
    ],
    magRails: assembled.magRails,
    boostRings: [
      { id: 'sc_br_east', pos: { x: 1090, y: 240 }, angle: (Math.PI * 3) / 4, radius: 42, boostSpeed: 1080 },
    ],
    prisms: assembled.prisms,
    magnets: [
      buildMagnetPickup('sc_mag_west', { x: -415, y: 0 }, 8),
      buildMagnetPickup('sc_mag_top', { x: 0, y: -500 }, 8),
    ],
    shards: assembled.shards,
    guides: assembled.guides,
    flowPath,
  };
}

/**
 * 2 · Slipstream Foundry (Clay Cosmos)
 * High-speed Mag-Rail & Elastic Hub relay with zero hazard walls.
 * Rewards overclocking spline rails into dual Elastic slingshots and Hyper-Rings.
 */
function buildSlipstreamFoundry(): ArenaDefinition {
  const halfW = 1560;
  const halfH = 920;
  const chamfer = 260;
  const bounds = { minX: -halfW, minY: -halfH, maxX: halfW, maxY: halfH };
  const spawn: Vec2 = { x: -1300, y: 0 };

  const westElastic = buildHubStation({
    id: 'sf_h_west',
    pos: { x: -880, y: 0 },
    type: 'elastic',
    orbitRadius: 160,
    latchRadius: 340,
    shardArcs: [
      { startDeg: 170, endDeg: 350, count: 6, guides: 3 },
      { startDeg: 20, endDeg: 150, count: 5, guides: 2 },
    ],
    prismAnglesDeg: [-90, 90],
  });

  const centerStd = buildHubStation({
    id: 'sf_h_center',
    pos: { x: 0, y: 0 },
    type: 'standard',
    orbitRadius: 165,
    latchRadius: 350,
    shardArcs: [{ startDeg: -180, endDeg: 160, count: 9, guides: 4 }],
  });

  const eastElastic = buildHubStation({
    id: 'sf_h_east',
    pos: { x: 880, y: 0 },
    type: 'elastic',
    orbitRadius: 160,
    latchRadius: 340,
    shardArcs: [
      { startDeg: -160, endDeg: 20, count: 6, guides: 3 },
      { startDeg: 40, endDeg: 170, count: 5, guides: 2 },
    ],
    prismAnglesDeg: [-90, 90],
  });

  const northRailW = buildSplineRail({
    id: 'sf_rail_nw',
    controlPoints: [
      { x: -720, y: -390 },
      { x: -380, y: -520 },
      { x: -40, y: -440 },
    ],
    boostSpeed: 900,
    width: 28,
    color: '#38e8ff',
    shardCount: 4,
  });

  const northRailE = buildSplineRail({
    id: 'sf_rail_ne',
    controlPoints: [
      { x: 40, y: -440 },
      { x: 380, y: -520 },
      { x: 720, y: -390 },
    ],
    boostSpeed: 940,
    width: 28,
    color: '#ffd166',
    shardCount: 4,
  });

  const southRailE = buildSplineRail({
    id: 'sf_rail_se',
    controlPoints: [
      { x: 720, y: 390 },
      { x: 380, y: 520 },
      { x: 40, y: 440 },
    ],
    boostSpeed: 920,
    width: 28,
    color: '#7dffb3',
    shardCount: 4,
  });

  const southRailW = buildSplineRail({
    id: 'sf_rail_sw',
    controlPoints: [
      { x: -40, y: 440 },
      { x: -380, y: 520 },
      { x: -720, y: 390 },
    ],
    boostSpeed: 900,
    width: 28,
    color: '#ff3cac',
    shardCount: 4,
  });

  const transferShards = [
    ...buildTransferShards('sf_spawn', spawn, { x: -1040, y: 0 }, 2),
    ...buildTransferShards('sf_wc', { x: -720, y: 0 }, { x: -165, y: 0 }, 3),
    ...buildTransferShards('sf_ce', { x: 165, y: 0 }, { x: 720, y: 0 }, 3),
  ];

  const flowPath: Vec2[] = [
    spawn,
    ...sampleArcPoints({ x: -880, y: 0 }, 160, 180, -85, 7),
    ...northRailW.rail.points,
    ...northRailE.rail.points,
    ...sampleArcPoints({ x: 880, y: 0 }, 160, -75, 95, 8),
    ...southRailE.rail.points,
    ...southRailW.rail.points,
    ...sampleArcPoints({ x: -880, y: 0 }, 160, 110, -20, 7),
    ...sampleArcPoints({ x: 0, y: 0 }, 165, -165, 15, 7),
  ];

  const assembled = assembleStations(
    [westElastic, centerStd, eastElastic],
    [northRailW, northRailE, southRailE, southRailW],
    transferShards
  );

  return {
    id: 'slipstream-foundry',
    name: '2 · Slipstream Foundry',
    subtitle: 'Twin elastic hubs linked by chained Mag-Rail expressways and Hyper Boost Rings',
    themeId: 'clay-world',
    bounds,
    spawn,
    spawnAngle: 0,
    parTimeSec: computeParTimeSec(flowPath, 8),
    hubs: assembled.hubs,
    walls: buildChamferedPerimeter(halfW, halfH, chamfer),
    bumpers: [
      { id: 'sf_b1', pos: { x: -1240, y: -420 }, radius: 36 },
      { id: 'sf_b2', pos: { x: 1240, y: -420 }, radius: 36 },
      { id: 'sf_b3', pos: { x: 1240, y: 420 }, radius: 36 },
      { id: 'sf_b4', pos: { x: -1240, y: 420 }, radius: 36 },
    ],
    magRails: assembled.magRails,
    boostRings: [
      { id: 'sf_br_top', pos: { x: 0, y: -440 }, angle: 0, radius: 42, boostSpeed: 1120 },
      { id: 'sf_br_bot', pos: { x: 0, y: 440 }, angle: Math.PI, radius: 42, boostSpeed: 1120 },
    ],
    prisms: assembled.prisms,
    magnets: [
      buildMagnetPickup('sf_mag_wc', { x: -440, y: 0 }, 8),
      buildMagnetPickup('sf_mag_ne', { x: 380, y: -520 }, 8),
    ],
    shards: assembled.shards,
    guides: assembled.guides,
    flowPath,
  };
}

/**
 * 3 · Nebula Crucible (Clay Cosmos)
 * High-tempo technical arena featuring chamfer-corner Hazard Spike walls
 * kept well clear of all hub orbits and the golden Master Flow Path.
 */
function buildNebulaCrucible(): ArenaDefinition {
  const halfW = 1620;
  const halfH = 960;
  const chamfer = 280;
  const bounds = { minX: -halfW, minY: -halfH, maxX: halfW, maxY: halfH };
  const spawn: Vec2 = { x: -1340, y: 0 };

  const core = buildHubStation({
    id: 'nc_h_core',
    pos: { x: 0, y: 0 },
    type: 'capacitor',
    orbitRadius: 180,
    latchRadius: 360,
    shardArcs: [{ startDeg: -180, endDeg: 155, count: 12, guides: 6 }],
    prismAnglesDeg: [-90, 30, 150],
  });

  const nw = buildHubStation({
    id: 'nc_h_nw',
    pos: { x: -860, y: -420 },
    type: 'elastic',
    orbitRadius: 155,
    latchRadius: 330,
    shardArcs: [{ startDeg: 140, endDeg: 380, count: 6, guides: 3 }],
    prismAnglesDeg: [45],
  });

  const ne = buildHubStation({
    id: 'nc_h_ne',
    pos: { x: 860, y: -420 },
    type: 'standard',
    orbitRadius: 155,
    latchRadius: 330,
    shardArcs: [{ startDeg: -150, endDeg: 90, count: 6, guides: 3 }],
    prismAnglesDeg: [135],
  });

  const se = buildHubStation({
    id: 'nc_h_se',
    pos: { x: 860, y: 420 },
    type: 'elastic',
    orbitRadius: 155,
    latchRadius: 330,
    shardArcs: [{ startDeg: -60, endDeg: 180, count: 6, guides: 3 }],
    prismAnglesDeg: [-135],
  });

  const sw = buildHubStation({
    id: 'nc_h_sw',
    pos: { x: -860, y: 420 },
    type: 'standard',
    orbitRadius: 155,
    latchRadius: 330,
    shardArcs: [{ startDeg: 30, endDeg: 270, count: 6, guides: 3 }],
    prismAnglesDeg: [-45],
  });

  const topRail = buildSplineRail({
    id: 'nc_rail_top',
    controlPoints: [
      { x: -560, y: -560 },
      { x: 0, y: -620 },
      { x: 560, y: -560 },
    ],
    boostSpeed: 980,
    width: 26,
    color: '#38e8ff',
    shardCount: 5,
  });

  const bottomRail = buildSplineRail({
    id: 'nc_rail_bot',
    controlPoints: [
      { x: 560, y: 560 },
      { x: 0, y: 620 },
      { x: -560, y: 560 },
    ],
    boostSpeed: 980,
    width: 26,
    color: '#ff3cac',
    shardCount: 5,
  });

  const transferShards = [
    ...buildTransferShards('nc_in', spawn, { x: -960, y: -260 }, 2),
    ...buildTransferShards('nc_ne_se', { x: 960, y: -260 }, { x: 960, y: 260 }, 3),
    ...buildTransferShards('nc_sw_core', { x: -720, y: 340 }, { x: -180, y: 40 }, 3),
  ];

  const flowPath: Vec2[] = [
    spawn,
    ...sampleArcPoints({ x: -860, y: -420 }, 155, 165, -45, 7),
    ...topRail.rail.points,
    ...sampleArcPoints({ x: 860, y: -420 }, 155, -135, 75, 7),
    ...sampleArcPoints({ x: 860, y: 420 }, 155, -75, 135, 7),
    ...bottomRail.rail.points,
    ...sampleArcPoints({ x: -860, y: 420 }, 155, 105, -25, 7),
    ...sampleArcPoints({ x: 0, y: 0 }, 180, 160, -170, 10),
  ];

  const assembled = assembleStations(
    [core, nw, ne, se, sw],
    [topRail, bottomRail],
    transferShards
  );

  // Outer chamfer corners (indices 1, 3, 5, 7) are hazard spike walls — far clear of every orbit & flowPath
  const hazardEdges = new Set([1, 3, 5, 7]);

  return {
    id: 'nebula-crucible',
    name: '3 · Nebula Crucible',
    subtitle: 'High-tempo gauntlet — spike-guarded corners, twin spline rails, and a 3-prism Capacitor Core',
    themeId: 'clay-world',
    bounds,
    spawn,
    spawnAngle: -Math.PI / 4,
    parTimeSec: computeParTimeSec(flowPath, 8),
    hubs: assembled.hubs,
    walls: buildChamferedPerimeter(halfW, halfH, chamfer, hazardEdges),
    bumpers: [
      { id: 'nc_b_west', pos: { x: -490, y: 0 }, radius: 34 },
      { id: 'nc_b_east', pos: { x: 490, y: 0 }, radius: 34 },
    ],
    magRails: assembled.magRails,
    boostRings: [
      { id: 'nc_br_e', pos: { x: 1020, y: 0 }, angle: Math.PI / 2, radius: 42, boostSpeed: 1160 },
      { id: 'nc_br_w', pos: { x: -1020, y: 0 }, angle: -Math.PI / 2, radius: 42, boostSpeed: 1160 },
    ],
    prisms: assembled.prisms,
    magnets: [
      buildMagnetPickup('nc_mag_top', { x: 0, y: -620 }, 8),
      buildMagnetPickup('nc_mag_e', { x: 960, y: 0 }, 8),
    ],
    shards: assembled.shards,
    guides: assembled.guides,
    flowPath,
  };
}

export const TOY_ARENAS: ArenaDefinition[] = [
  buildSolarCradle(),
  buildSlipstreamFoundry(),
  buildNebulaCrucible(),
];
