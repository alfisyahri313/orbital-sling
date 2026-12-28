import type { Vec2 } from '../core/math';
import type { ArenaDefinition, GuideChevron, Hub, MagRail, PrismTarget, Shard } from '../core/types';
import {
  buildChamferedPerimeter,
  buildExactFlowPath,
  buildHubStation,
  buildMagnetPickup,
  buildPolygonPerimeter,
  buildSplineRail,
  buildTransferShards,
  computeParTimeSec,
  type FlowStageSpec,
  type HubStationOutput,
  type SplineRailOutput,
} from './arenaRules';

function assembleStations(
  stations: HubStationOutput[],
  rails: SplineRailOutput[],
  extraShards: Omit<Shard, 'collected' | 'collectAnim' | 'magnetized' | 'magnetSpeed'>[] = []
): {
  hubs: Omit<Hub, 'charge' | 'pulseAnim'>[];
  magRails: MagRail[];
  prisms: Omit<PrismTarget, 'destroyed' | 'hitFlash'>[];
  shards: Omit<Shard, 'collected' | 'collectAnim' | 'magnetized' | 'magnetSpeed'>[];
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

function midpoint(a: Vec2, b: Vec2): Vec2 {
  return { x: Math.round((a.x + b.x) * 0.5), y: Math.round((a.y + b.y) * 0.5) };
}

/**
 * 1 · Solar Cradle (Clay Cosmos)
 * Welcoming Figure-8 orbital circuit with zero hazard walls.
 * Every golden star and magnet sits strictly on the exact tangent/orbit/rail flow path.
 */
function buildSolarCradle(): ArenaDefinition {
  const halfW = 1480;
  const halfH = 880;
  const chamfer = 260;
  const bounds = { minX: -halfW, minY: -halfH, maxX: halfW, maxY: halfH };
  const spawn: Vec2 = { x: -1260, y: 220 };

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
      { x: -1200, y: 190 },
      { x: -1080, y: 140 },
      { x: -985, y: 80 },
    ],
    boostSpeed: 760,
    width: 30,
    color: '#ffd93d',
    shardCount: 3,
  });

  const upperExpressRail = buildSplineRail({
    id: 'sc_rail_upper',
    controlPoints: [
      { x: -620, y: -240 },
      { x: 0, y: -440 },
      { x: 620, y: -240 },
    ],
    boostSpeed: 840,
    width: 28,
    color: '#ffd166',
    shardCount: 5,
  });

  const returnRail = buildSplineRail({
    id: 'sc_rail_return',
    controlPoints: [
      { x: 620, y: 240 },
      { x: 0, y: 440 },
      { x: -620, y: 240 },
    ],
    boostSpeed: 820,
    width: 28,
    color: '#7dffb3',
    shardCount: 5,
  });

  const stageSpecs: FlowStageSpec[] = [
    { kind: 'rail', railId: 'sc_rail_intro', label: 'INTRO RAIL' },
    { kind: 'hub', hubId: 'sc_h_west', dir: 1, label: 'WEST HUB', fullOrbit: true },
    { kind: 'hub', hubId: 'sc_h_center', dir: -1, label: 'CAPACITOR', fullOrbit: true },
    { kind: 'hub', hubId: 'sc_h_east', dir: 1, label: 'EAST HUB', fullOrbit: true },
    { kind: 'rail', railId: 'sc_rail_return', label: 'SOUTH RAIL' },
    { kind: 'hub', hubId: 'sc_h_west', dir: 1, label: 'WEST HUB' },
    { kind: 'rail', railId: 'sc_rail_upper', label: 'NORTH RAIL' },
  ];

  const baseHubs = [west.hub, center.hub, east.hub];
  const baseRails = [introRail.rail, upperExpressRail.rail, returnRail.rail];
  const { flowPath, flowStages, transferSegments, spawnAngle } = buildExactFlowPath(
    spawn,
    baseHubs,
    baseRails,
    stageSpecs
  );

  const wcSeg = transferSegments.find((s) => s.fromStageIdx === 1 && s.toStageIdx === 2)!;
  const ceSeg = transferSegments.find((s) => s.fromStageIdx === 2 && s.toStageIdx === 3)!;
  const eastReturnSeg = transferSegments.find((s) => s.fromStageIdx === 3 && s.toStageIdx === 4)!;

  const transferShards = [
    ...buildTransferShards('sc_wc', wcSeg.from, wcSeg.to, 3),
    ...buildTransferShards('sc_ce', ceSeg.from, ceSeg.to, 3),
  ];

  const assembled = assembleStations([west, center, east], [introRail, upperExpressRail, returnRail], transferShards);
  const eastReturnAngle = Math.atan2(
    eastReturnSeg.to.y - eastReturnSeg.from.y,
    eastReturnSeg.to.x - eastReturnSeg.from.x
  );
  const upperMid = upperExpressRail.rail.points[Math.floor(upperExpressRail.rail.points.length / 2)];

  return {
    id: 'solar-cradle',
    name: '1 · Solar Cradle',
    subtitle: 'Figure-8 clay circuit — follow the golden tangents, lock onto hubs, and slice the capacitor prisms',
    themeId: 'clay-world',
    bounds,
    spawn,
    spawnAngle,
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
      {
        id: 'sc_br_east',
        pos: midpoint(eastReturnSeg.from, eastReturnSeg.to),
        angle: eastReturnAngle,
        radius: 42,
        boostSpeed: 1080,
      },
    ],
    prisms: assembled.prisms,
    magnets: [
      buildMagnetPickup('sc_mag_west', midpoint(wcSeg.from, wcSeg.to), 8),
      buildMagnetPickup('sc_mag_top', upperMid, 8),
    ],
    shards: assembled.shards,
    guides: assembled.guides,
    flowPath,
    flowStages,
  };
}

/**
 * 2 · Slipstream Foundry (Clay Cosmos)
 * High-speed Mag-Rail & Elastic Hub relay with zero hazard walls.
 * Every star and magnet sits strictly on the exact tangent/orbit/rail flow path.
 */
function buildSlipstreamFoundry(): ArenaDefinition {
  const halfW = 1560;
  const halfH = 920;
  const chamfer = 260;
  const bounds = { minX: -halfW, minY: -halfH, maxX: halfW, maxY: halfH };
  const spawn: Vec2 = { x: -1300, y: -160 };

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
      { x: -660, y: -240 },
      { x: -350, y: -440 },
      { x: -45, y: -440 },
    ],
    boostSpeed: 900,
    width: 28,
    color: '#ffd93d',
    shardCount: 4,
  });

  const northRailE = buildSplineRail({
    id: 'sf_rail_ne',
    controlPoints: [
      { x: 45, y: -440 },
      { x: 350, y: -440 },
      { x: 660, y: -240 },
    ],
    boostSpeed: 940,
    width: 28,
    color: '#ffd166',
    shardCount: 4,
  });

  const southRailE = buildSplineRail({
    id: 'sf_rail_se',
    controlPoints: [
      { x: 660, y: 240 },
      { x: 350, y: 440 },
      { x: 45, y: 440 },
    ],
    boostSpeed: 920,
    width: 28,
    color: '#7dffb3',
    shardCount: 4,
  });

  const southRailW = buildSplineRail({
    id: 'sf_rail_sw',
    controlPoints: [
      { x: -45, y: 440 },
      { x: -350, y: 440 },
      { x: -660, y: 240 },
    ],
    boostSpeed: 900,
    width: 28,
    color: '#ff8ec4',
    shardCount: 4,
  });

  const stageSpecs: FlowStageSpec[] = [
    { kind: 'hub', hubId: 'sf_h_west', dir: 1, label: 'WEST HUB', fullOrbit: true },
    { kind: 'rail', railId: 'sf_rail_nw', label: 'NW RAIL' },
    { kind: 'rail', railId: 'sf_rail_ne', label: 'NE RAIL' },
    { kind: 'hub', hubId: 'sf_h_east', dir: 1, label: 'EAST HUB', fullOrbit: true },
    { kind: 'rail', railId: 'sf_rail_se', label: 'SE RAIL' },
    { kind: 'rail', railId: 'sf_rail_sw', label: 'SW RAIL' },
    { kind: 'hub', hubId: 'sf_h_west', dir: 1, label: 'WEST HUB' },
    { kind: 'hub', hubId: 'sf_h_center', dir: -1, label: 'CENTER HUB', fullOrbit: true },
    { kind: 'hub', hubId: 'sf_h_east', dir: 1, label: 'EAST HUB' },
  ];

  const baseHubs = [westElastic.hub, centerStd.hub, eastElastic.hub];
  const baseRails = [northRailW.rail, northRailE.rail, southRailE.rail, southRailW.rail];
  const { flowPath, flowStages, transferSegments, spawnAngle } = buildExactFlowPath(
    spawn,
    baseHubs,
    baseRails,
    stageSpecs
  );

  const spawnSeg = transferSegments.find((s) => s.fromStageIdx === -1 && s.toStageIdx === 0)!;
  const wcSeg = transferSegments.find((s) => s.fromStageIdx === 6 && s.toStageIdx === 7)!;
  const ceSeg = transferSegments.find((s) => s.fromStageIdx === 7 && s.toStageIdx === 8)!;

  const transferShards = [
    ...buildTransferShards('sf_spawn', spawnSeg.from, spawnSeg.to, 2),
    ...buildTransferShards('sf_wc', wcSeg.from, wcSeg.to, 3),
    ...buildTransferShards('sf_ce', ceSeg.from, ceSeg.to, 3),
  ];

  const assembled = assembleStations(
    [westElastic, centerStd, eastElastic],
    [northRailW, northRailE, southRailE, southRailW],
    transferShards
  );
  const neMid = northRailE.rail.points[Math.floor(northRailE.rail.points.length / 2)];

  return {
    id: 'slipstream-foundry',
    name: '2 · Slipstream Foundry',
    subtitle: 'Twin elastic hubs linked by chained Mag-Rail expressways and Hyper Boost Rings',
    themeId: 'clay-world',
    bounds,
    spawn,
    spawnAngle,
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
      buildMagnetPickup('sf_mag_wc', midpoint(wcSeg.from, wcSeg.to), 8),
      buildMagnetPickup('sf_mag_ne', neMid, 8),
    ],
    shards: assembled.shards,
    guides: assembled.guides,
    flowPath,
    flowStages,
  };
}

/**
 * 3 · Nebula Crucible (Clay Cosmos)
 * High-tempo technical arena featuring chamfer-corner Hazard Spike walls
 * kept well clear of all hub orbits and the exact tangent flow path.
 */
function buildNebulaCrucible(): ArenaDefinition {
  const halfW = 1620;
  const halfH = 960;
  const chamfer = 280;
  const bounds = { minX: -halfW, minY: -halfH, maxX: halfW, maxY: halfH };
  const spawn: Vec2 = { x: -1300, y: -575 };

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
      { x: -580, y: -575 },
      { x: 0, y: -620 },
      { x: 580, y: -575 },
    ],
    boostSpeed: 980,
    width: 26,
    color: '#ffd93d',
    shardCount: 5,
  });

  const bottomRail = buildSplineRail({
    id: 'nc_rail_bot',
    controlPoints: [
      { x: 580, y: 575 },
      { x: 0, y: 620 },
      { x: -580, y: 575 },
    ],
    boostSpeed: 980,
    width: 26,
    color: '#ff8ec4',
    shardCount: 5,
  });

  const stageSpecs: FlowStageSpec[] = [
    { kind: 'hub', hubId: 'nc_h_nw', dir: 1, label: 'NW HUB', fullOrbit: true },
    { kind: 'rail', railId: 'nc_rail_top', label: 'NORTH RAIL' },
    { kind: 'hub', hubId: 'nc_h_ne', dir: 1, label: 'NE HUB', fullOrbit: true },
    { kind: 'hub', hubId: 'nc_h_se', dir: 1, label: 'SE HUB', fullOrbit: true },
    { kind: 'rail', railId: 'nc_rail_bot', label: 'SOUTH RAIL' },
    { kind: 'hub', hubId: 'nc_h_sw', dir: 1, label: 'SW HUB', fullOrbit: true },
    { kind: 'hub', hubId: 'nc_h_core', dir: -1, label: 'CORE HUB', fullOrbit: true },
  ];

  const baseHubs = [core.hub, nw.hub, ne.hub, se.hub, sw.hub];
  const baseRails = [topRail.rail, bottomRail.rail];
  const { flowPath, flowStages, transferSegments, spawnAngle } = buildExactFlowPath(
    spawn,
    baseHubs,
    baseRails,
    stageSpecs
  );

  const spawnSeg = transferSegments.find((s) => s.fromStageIdx === -1 && s.toStageIdx === 0)!;
  const neSeSeg = transferSegments.find((s) => s.fromStageIdx === 2 && s.toStageIdx === 3)!;
  const swCoreSeg = transferSegments.find((s) => s.fromStageIdx === 5 && s.toStageIdx === 6)!;

  const transferShards = [
    ...buildTransferShards('nc_in', spawnSeg.from, spawnSeg.to, 2),
    ...buildTransferShards('nc_ne_se', neSeSeg.from, neSeSeg.to, 3),
    ...buildTransferShards('nc_sw_core', swCoreSeg.from, swCoreSeg.to, 3),
  ];

  const assembled = assembleStations(
    [core, nw, ne, se, sw],
    [topRail, bottomRail],
    transferShards
  );

  const swCoreAngle = Math.atan2(
    swCoreSeg.to.y - swCoreSeg.from.y,
    swCoreSeg.to.x - swCoreSeg.from.x
  );
  const topMid = topRail.rail.points[Math.floor(topRail.rail.points.length / 2)];
  const eastMagPos: Vec2 = {
    x: Math.round(neSeSeg.from.x * 0.68 + neSeSeg.to.x * 0.32),
    y: Math.round(neSeSeg.from.y * 0.68 + neSeSeg.to.y * 0.32),
  };

  // Outer chamfer corners (indices 1, 3, 5, 7) are hazard spike walls — far clear of every orbit & flowPath
  const hazardEdges = new Set([1, 3, 5, 7]);

  return {
    id: 'nebula-crucible',
    name: '3 · Nebula Crucible',
    subtitle: 'High-tempo gauntlet — spike-guarded corners, twin spline rails, and a 3-prism Capacitor Core',
    themeId: 'clay-world',
    bounds,
    spawn,
    spawnAngle,
    parTimeSec: computeParTimeSec(flowPath, 8),
    hubs: assembled.hubs,
    walls: buildChamferedPerimeter(halfW, halfH, chamfer, hazardEdges),
    bumpers: [
      { id: 'nc_b_west', pos: { x: -520, y: -140 }, radius: 34 },
      { id: 'nc_b_east', pos: { x: 520, y: 140 }, radius: 34 },
    ],
    magRails: assembled.magRails,
    boostRings: [
      {
        id: 'nc_br_e',
        pos: midpoint(neSeSeg.from, neSeSeg.to),
        angle: Math.PI / 2,
        radius: 42,
        boostSpeed: 1160,
      },
      {
        id: 'nc_br_w',
        pos: midpoint(swCoreSeg.from, swCoreSeg.to),
        angle: swCoreAngle,
        radius: 42,
        boostSpeed: 1160,
      },
    ],
    prisms: assembled.prisms,
    magnets: [
      buildMagnetPickup('nc_mag_top', topMid, 8),
      buildMagnetPickup('nc_mag_e', eastMagPos, 8),
    ],
    shards: assembled.shards,
    guides: assembled.guides,
    flowPath,
    flowStages,
  };
}

/**
 * 4 · J-Hook Drift (Clay Cosmos)
 * Bold letter-J clay canyon — dive down the right stem, rail across the bottom curve,
 * charge the SW Capacitor, and slingshot straight up the hook.
 */
function buildJHookDrift(): ArenaDefinition {
  const bounds = { minX: -820, minY: -1080, maxX: 800, maxY: 1020 };
  const spawn: Vec2 = { x: 630, y: -950 };

  // Clockwise 16-vertex J silhouette (+Y down) so spikeSide=1 points cleanly inward
  const jVertices: Vec2[] = [
    { x: 260, y: -1080 }, // 0: stem top
    { x: 700, y: -1080 }, // 1: top-right chamfer
    { x: 800, y: -980 },  // 2: right outer stem wall
    { x: 800, y: 780 },   // 3: bottom-right chamfer
    { x: 560, y: 1020 },  // 4: bottom floor
    { x: -580, y: 1020 }, // 5: bottom-left chamfer
    { x: -820, y: 780 },  // 6: left outer hook wall
    { x: -820, y: -180 }, // 7: hook top-left chamfer
    { x: -720, y: -280 }, // 8: hook top cap
    { x: -280, y: -280 }, // 9: hook top-right chamfer
    { x: -180, y: -180 }, // 10: inner hook wall going down
    { x: -180, y: 300 },  // 11: inner bottom-left fillet
    { x: -100, y: 380 },  // 12: inner U-notch floor (hazard)
    { x: 80, y: 380 },    // 13: inner bottom-right fillet
    { x: 160, y: 300 },   // 14: inner stem wall going up
    { x: 160, y: -980 },  // 15: stem top-left chamfer
  ];
  const hazardEdges = new Set([12]);

  const top = buildHubStation({
    id: 'j_h_top',
    pos: { x: 480, y: -680 },
    type: 'standard',
    orbitRadius: 150,
    latchRadius: 340,
    shardArcs: [{ startDeg: -135, endDeg: 185, count: 7, guides: 3 }],
  });

  const mid = buildHubStation({
    id: 'j_h_mid',
    pos: { x: 480, y: -40 },
    type: 'elastic',
    orbitRadius: 150,
    latchRadius: 340,
    shardArcs: [{ startDeg: -145, endDeg: 175, count: 7, guides: 3 }],
    prismAnglesDeg: [180],
  });

  const bendR = buildHubStation({
    id: 'j_h_bend_r',
    pos: { x: 440, y: 660 },
    type: 'standard',
    orbitRadius: 155,
    latchRadius: 345,
    shardArcs: [{ startDeg: -110, endDeg: 210, count: 7, guides: 3 }],
    prismAnglesDeg: [-45],
  });

  const bendL = buildHubStation({
    id: 'j_h_bend_l',
    pos: { x: -460, y: 660 },
    type: 'capacitor',
    orbitRadius: 155,
    latchRadius: 350,
    shardArcs: [{ startDeg: -160, endDeg: 180, count: 9, guides: 4 }],
    prismAnglesDeg: [-90, 90],
  });

  const hook = buildHubStation({
    id: 'j_h_hook',
    pos: { x: -500, y: 60 },
    type: 'elastic',
    orbitRadius: 150,
    latchRadius: 340,
    shardArcs: [{ startDeg: -180, endDeg: 150, count: 8, guides: 4 }],
    prismAnglesDeg: [0],
  });

  const bottomRail = buildSplineRail({
    id: 'j_rail_bottom',
    controlPoints: [
      { x: 240, y: 815 },
      { x: -10, y: 845 },
      { x: -260, y: 815 },
    ],
    boostSpeed: 920,
    width: 28,
    color: '#ffd93d',
    shardCount: 5,
  });

  const stageSpecs: FlowStageSpec[] = [
    { kind: 'hub', hubId: 'j_h_top', dir: 1, label: 'TOP HUB', fullOrbit: true },
    { kind: 'hub', hubId: 'j_h_mid', dir: 1, label: 'STEM HUB', fullOrbit: true },
    { kind: 'hub', hubId: 'j_h_bend_r', dir: 1, label: 'SE BEND', fullOrbit: true },
    { kind: 'rail', railId: 'j_rail_bottom', label: 'CURVE RAIL' },
    { kind: 'hub', hubId: 'j_h_bend_l', dir: 1, label: 'SW CAPACITOR', fullOrbit: true },
    { kind: 'hub', hubId: 'j_h_hook', dir: 1, label: 'HOOK TIP', fullOrbit: true },
  ];

  const baseHubs = [top.hub, mid.hub, bendR.hub, bendL.hub, hook.hub];
  const baseRails = [bottomRail.rail];
  const { flowPath, flowStages, transferSegments, spawnAngle } = buildExactFlowPath(
    spawn,
    baseHubs,
    baseRails,
    stageSpecs
  );

  const topMidSeg = transferSegments.find((s) => s.fromStageIdx === 0 && s.toStageIdx === 1)!;
  const midBendRSeg = transferSegments.find((s) => s.fromStageIdx === 1 && s.toStageIdx === 2)!;
  const bendLHookSeg = transferSegments.find((s) => s.fromStageIdx === 4 && s.toStageIdx === 5)!;

  const transferShards = [
    ...buildTransferShards('j_tm', topMidSeg.from, topMidSeg.to, 3),
    ...buildTransferShards('j_mb', midBendRSeg.from, midBendRSeg.to, 3),
    ...buildTransferShards('j_bh', bendLHookSeg.from, bendLHookSeg.to, 3),
  ];

  const assembled = assembleStations(
    [top, mid, bendR, bendL, hook],
    [bottomRail],
    transferShards
  );

  const bottomMid = bottomRail.rail.points[Math.floor(bottomRail.rail.points.length / 2)];
  const bendLHookAngle = Math.atan2(
    bendLHookSeg.to.y - bendLHookSeg.from.y,
    bendLHookSeg.to.x - bendLHookSeg.from.x
  );
  const lerpPt = (a: Vec2, b: Vec2, t: number): Vec2 => ({
    x: Math.round(a.x + (b.x - a.x) * t),
    y: Math.round(a.y + (b.y - a.y) * t),
  });

  return {
    id: 'j-hook-drift',
    name: '4 · J-Hook Drift',
    subtitle: 'Bold J-shaped clay canyon — dive down the right stem, rail across the curve, and slingshot up the hook',
    themeId: 'clay-world',
    bounds,
    spawn,
    spawnAngle,
    parTimeSec: computeParTimeSec(flowPath, 8),
    hubs: assembled.hubs,
    walls: buildPolygonPerimeter(jVertices, hazardEdges),
    bumpers: [
      { id: 'j_b_stem_upper', pos: { x: 250, y: -360 }, radius: 34 },
      { id: 'j_b_stem_lower', pos: { x: 250, y: 290 }, radius: 34 },
    ],
    magRails: assembled.magRails,
    boostRings: [
      {
        id: 'j_br_stem',
        pos: midpoint(topMidSeg.from, topMidSeg.to),
        angle: Math.PI / 2,
        radius: 42,
        boostSpeed: 1080,
      },
      {
        id: 'j_br_curve',
        pos: bottomMid,
        angle: Math.PI,
        radius: 42,
        boostSpeed: 1120,
      },
      {
        id: 'j_br_hook',
        pos: midpoint(bendLHookSeg.from, bendLHookSeg.to),
        angle: bendLHookAngle,
        radius: 42,
        boostSpeed: 1120,
      },
    ],
    prisms: assembled.prisms,
    magnets: [
      buildMagnetPickup('j_mag_stem', lerpPt(midBendRSeg.from, midBendRSeg.to, 0.35), 8),
      buildMagnetPickup('j_mag_hook', lerpPt(bendLHookSeg.from, bendLHookSeg.to, 0.3), 8),
    ],
    shards: assembled.shards,
    guides: assembled.guides,
    flowPath,
    flowStages,
  };
}

export const TOY_ARENAS: ArenaDefinition[] = [
  buildSolarCradle(),
  buildSlipstreamFoundry(),
  buildNebulaCrucible(),
  buildJHookDrift(),
];
