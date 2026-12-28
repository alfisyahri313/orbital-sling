# ORBITAL SLING — Procedural Map Design Rules

Every built-in arena is procedurally constructed with [`src/levels/arenaRules.ts`](src/levels/arenaRules.ts) and verified automatically by `validateArenaRules(arena)` in [`src/levels/arenas.test.ts`](src/levels/arenas.test.ts).

## Core Constants (`ARENA_RULES`)

| Constant | Value | Purpose |
| --- | --- | --- |
| `MIN_ORBIT_RADIUS` | `135 px` | Prevents dizzying micro-orbits |
| `MAX_ORBIT_RADIUS` | `195 px` | Keeps orbit rings readable inside one viewport |
| `DEFAULT_ORBIT_RADIUS` | `165 px` | Standard sweet-spot item orbit radius |
| `DEFAULT_LATCH_RADIUS` | `340 px` | Generous tether grab envelope |
| `PRISM_ORBIT_RATIO` | `0.56` | Places prisms squarely inside the tether beam sweep |
| `MIN_WALL_ORBIT_CLEARANCE` | `105 px` | Extra buffer outside `orbitRadius` to every wall |
| `MIN_WALL_SPAWN_CLEARANCE` | `90 px` | Prevents cramped or unfair spawns |
| `MIN_WALL_RAIL_CLEARANCE` | `60 px` | Keeps Mag-Rail grinding clear of wall collisions |
| `MIN_HAZARD_FLOW_CLEARANCE` | `125 px` | Ensures hazard spikes punish wide mistakes, not ideal flow |
| `MAX_SHARD_FLOW_DEVIATION` | `28 px` | Keeps every collectible star strictly on the desired flow path |
| `MAX_MAGNET_FLOW_DEVIATION` | `28 px` | Keeps every Magnet Pickup strictly on the desired flow path |
| `MIN_BUMPER_FLOW_CLEARANCE` | `36 px` | Prevents bumpers from blocking the slingshot lane |
| `CRUISE_PAR_SPEED` | `540 u/s` | Baseline speed used to derive fair `parTimeSec` |

## The 9 Automated Rules

1. **Valid Bounds & Spawn Safety:** Finite bounds (`maxX > minX`, `maxY > minY`), positive `parTimeSec`, and `spawn` inside bounds with at least `90 px` clearance from every wall.
2. **Consistent Hub Orbit Envelope:** Every hub defines an explicit `orbitRadius` within `[135, 195]` and `latchRadius >= orbitRadius + 100`. When tethered without reeling in, the drone smoothly locks to `orbitRadius` so it sweeps every item immediately.
3. **Wall-to-Orbit Clearance:** Every hub clears every wall segment by at least `orbitRadius + 105 px`.
4. **Tether-Slice Prism Placement:** Any prism inside a hub's orbit envelope must lie within `[hub.radius + prism.radius + 10, hub.orbitRadius - 12]` so the tether beam cleanly slices it during normal orbiting.
5. **Mag-Rail Clearance:** Every sampled spline point on every `MagRail` stays at least `60 px` from every wall segment.
6. **Flawless Master Flow Path:** Every arena includes a `flowPath` with at least 2 waypoints, zero wall intersections across all segments, and at least `125 px` distance from every waypoint to any `hazard` wall.
7. **Star & Magnet Containment:** Every collectible star and Magnet Pickup has finite coordinates strictly inside arena bounds (and positive radius/duration for magnets).
8. **Strict Desired-Path Reachability:** Every collectible star and Magnet Pickup sits within `<= 28 px` of `arena.flowPath` — zero orphan items in open space outside the exact orbit, rail, or tangent path.
9. **Flow-Path Bumper Clearance:** Every bumper clears every `flowPath` segment by at least `bumper.radius + 36 px`.

## Builder Utilities

- `STAR_COLOR` (`#ffd93d`) — unified single golden color for every collectible star
- `buildChamferedPerimeter(halfW, halfH, chamfer, hazardEdgeIndices?)`
- `buildPolygonPerimeter(vertices, hazardEdgeIndices?)`
- `buildHubStation({ id, pos, type, orbitRadius, shardArcs, prismAnglesDeg })`
- `buildSplineRail({ id, controlPoints, boostSpeed, width, color, shardCount })`
- `buildExactFlowPath(spawn, hubs, rails, stageSpecs)` — computes exact point-to-hub, hub-to-rail, and hub-to-hub common tangents + `flowStages`
- `buildTransferShards(idPrefix, from, to, count)`
- `buildMagnetPickup(id, pos, durationSec, radius)`
- `sampleArcPoints(center, radius, startDeg, endDeg, steps)`
- `computeParTimeSec(flowPath, extraSec)`
- `validateArenaRules(arena)` — returns `string[]` (empty array means flawless)
