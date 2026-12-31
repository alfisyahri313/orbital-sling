import { describe, expect, it, vi } from 'vitest';
import { dot, len, normalize, sub } from './math';
import { computeRunModifiers } from './perks';
import { FIXED_DT, GameSimulation } from './simulation';
import type { ArenaDefinition, InputState } from './types';

function makeInput(overrides: Partial<InputState> = {}): InputState {
  return {
    primaryHeld: false,
    secondaryHeld: false,
    secondaryJustPressed: false,
    mouseWorld: { x: 0, y: 0 },
    hasMouseMoved: false,
    ...overrides,
  };
}

function makeArena(partial: Partial<ArenaDefinition> = {}): ArenaDefinition {
  return {
    id: 'test-arena',
    name: 'Test Arena',
    subtitle: 'Unit test arena',
    bounds: { minX: -1000, minY: -1000, maxX: 1000, maxY: 1000 },
    spawn: { x: 0, y: 0 },
    spawnAngle: 0,
    parTimeSec: 20,
    hubs: [],
    walls: [],
    bumpers: [],
    magRails: [],
    boostRings: [],
    prisms: [],
    shards: [{ id: 'far_shard', pos: { x: 800, y: 800 }, color: '#38e8ff', value: 25 }],
    guides: [],
    ...partial,
  };
}

function stepFrames(sim: GameSimulation, count: number, input: InputState): void {
  for (let i = 0; i < count; i++) {
    sim.step(FIXED_DT, input);
    input.secondaryJustPressed = false;
  }
}

describe('GameSimulation', () => {
  it('is deterministic across identical runs with identical inputs', () => {
    const arena = makeArena({
      hubs: [{ id: 'h1', pos: { x: 240, y: 120 }, radius: 24, latchRadius: 340, type: 'standard' }],
      shards: [
        { id: 's1', pos: { x: 180, y: 0 }, color: '#38e8ff', value: 25 },
        { id: 's2', pos: { x: 800, y: 800 }, color: '#ffd166', value: 25 },
      ],
    });

    const run = () => {
      const sim = new GameSimulation(arena);
      stepFrames(sim, 1, makeInput({ primaryHeld: true }));
      stepFrames(sim, 30, makeInput({ primaryHeld: false }));
      stepFrames(sim, 45, makeInput({ primaryHeld: true, secondaryHeld: true }));
      stepFrames(sim, 30, makeInput({ primaryHeld: false }));
      return {
        pos: { ...sim.drone.pos },
        vel: { ...sim.drone.vel },
        score: sim.score,
        elapsed: sim.elapsedSec,
      };
    };

    expect(run()).toEqual(run());
  });

  it('launches from ready to playing with launchSpeed along launchAimAngle', () => {
    const onRelease = vi.fn();
    const sim = new GameSimulation(makeArena({ spawnAngle: Math.PI / 3 }), { onRelease });
    expect(sim.status).toBe('ready');

    sim.step(FIXED_DT, makeInput({ primaryHeld: true }));
    expect(sim.status).toBe('playing');
    expect(onRelease).toHaveBeenCalledTimes(1);
    expect(len(sim.drone.vel)).toBeCloseTo(sim.tuning.launchSpeed, 0);
    expect(Math.atan2(sim.drone.vel.y, sim.drone.vel.x)).toBeCloseTo(Math.PI / 3, 2);
  });

  it('latches to a hub, caps angular speed, reels in, and triggers apex boost on release', () => {
    const onLatch = vi.fn();
    const onRelease = vi.fn();
    const sim = new GameSimulation(
      makeArena({
        hubs: [{ id: 'h1', pos: { x: 0, y: -140 }, radius: 24, latchRadius: 340, type: 'standard' }],
      }),
      { onLatch, onRelease }
    );

    // Launch
    sim.step(FIXED_DT, makeInput({ primaryHeld: true }));
    // Release briefly so we can re-press to latch onto h1
    sim.step(FIXED_DT, makeInput({ primaryHeld: false }));
    // Latch and reel in
    sim.step(FIXED_DT, makeInput({ primaryHeld: true, secondaryHeld: true }));
    expect(sim.drone.tether).not.toBeNull();
    expect(onLatch).toHaveBeenCalledWith('standard');

    const initialRadius = sim.drone.tether!.radius;
    const initialSpeed = sim.drone.tether!.storedSpeed;

    // Step 1 second while reeling in
    let maxObservedOmega = 0;
    let prevAngle = sim.drone.tether!.angle;
    for (let i = 0; i < 120; i++) {
      sim.step(FIXED_DT, makeInput({ primaryHeld: true, secondaryHeld: true }));
      if (!sim.drone.tether) break;
      const dAngle = Math.abs(sim.drone.tether.angle - prevAngle);
      prevAngle = sim.drone.tether.angle;
      maxObservedOmega = Math.max(maxObservedOmega, dAngle / FIXED_DT);
    }

    expect(sim.drone.tether).not.toBeNull();
    expect(sim.drone.tether!.radius).toBeLessThan(initialRadius);
    expect(sim.drone.tether!.storedSpeed).toBeGreaterThan(initialSpeed);
    expect(sim.drone.tether!.apexReady).toBe(true);
    expect(maxObservedOmega).toBeLessThanOrEqual(sim.tuning.maxAngularSpeed * 1.18 + 0.05);

    // Release for apex surge
    const speedBeforeRelease = sim.drone.tether!.storedSpeed;
    sim.step(FIXED_DT, makeInput({ primaryHeld: false }));
    expect(sim.drone.tether).toBeNull();
    expect(onRelease).toHaveBeenLastCalledWith(true, expect.any(Number));
    expect(len(sim.drone.vel)).toBeGreaterThanOrEqual(speedBeforeRelease);
    expect(sim.drone.surgeTimer).toBeGreaterThan(0);
  });

  it('discharges capacitor hub after a full orbit', () => {
    const onCapacitorBurst = vi.fn();
    const sim = new GameSimulation(
      makeArena({
        hubs: [{ id: 'cap', pos: { x: 0, y: -110 }, radius: 24, latchRadius: 340, type: 'capacitor' }],
      }),
      { onCapacitorBurst }
    );

    sim.step(FIXED_DT, makeInput({ primaryHeld: true }));
    sim.step(FIXED_DT, makeInput({ primaryHeld: false }));
    stepFrames(sim, 260, makeInput({ primaryHeld: true, secondaryHeld: true }));

    expect(onCapacitorBurst).toHaveBeenCalled();
    expect(sim.score).toBeGreaterThanOrEqual(150);
    expect(sim.drone.surgeTimer).toBeGreaterThan(0);
  });

  it('rides a mag-rail, overclocks on secondaryHeld, and tether-snaps off on primary press', () => {
    const onRailStart = vi.fn();
    const onRailLaunch = vi.fn();
    const sim = new GameSimulation(
      makeArena({
        magRails: [
          {
            id: 'r1',
            points: [
              { x: 40, y: 0 },
              { x: 600, y: 0 },
            ],
            boostSpeed: 900,
            width: 28,
          },
        ],
        hubs: [{ id: 'snapHub', pos: { x: 300, y: -160 }, radius: 22, latchRadius: 340, type: 'standard' }],
      }),
      { onRailStart, onRailLaunch }
    );

    // Launch into the rail
    sim.step(FIXED_DT, makeInput({ primaryHeld: true }));
    stepFrames(sim, 20, makeInput({ primaryHeld: false, secondaryHeld: true }));
    expect(sim.drone.railRide).not.toBeNull();
    expect(sim.drone.railRide!.overclocked).toBe(true);
    expect(onRailStart).toHaveBeenCalledTimes(1);

    // Tether-snap off the rail onto snapHub
    sim.step(FIXED_DT, makeInput({ primaryHeld: true }));
    expect(sim.drone.railRide).toBeNull();
    expect(sim.drone.tether?.hubId).toBe('snapHub');
  });

  it('triggers boost ring speed kick and cooldown', () => {
    const onBoostRing = vi.fn();
    const sim = new GameSimulation(
      makeArena({
        boostRings: [{ id: 'br1', pos: { x: 80, y: 0 }, angle: 0, radius: 40, boostSpeed: 1180 }],
      }),
      { onBoostRing }
    );

    sim.step(FIXED_DT, makeInput({ primaryHeld: true }));
    stepFrames(sim, 30, makeInput({ primaryHeld: false }));
    expect(onBoostRing).toHaveBeenCalledTimes(1);
    expect(sim.score).toBeGreaterThanOrEqual(100);
    expect(sim.boostRings[0].cooldown).toBeGreaterThan(0);
    expect(len(sim.drone.vel)).toBeGreaterThanOrEqual(1000);
  });

  it('slices a prism with the tether beam and awards bonus points', () => {
    const onPrismShatter = vi.fn();
    const sim = new GameSimulation(
      makeArena({
        hubs: [{ id: 'h1', pos: { x: 0, y: -200 }, radius: 24, latchRadius: 340, type: 'standard' }],
        prisms: [{ id: 'p1', pos: { x: 0, y: -100 }, radius: 20 }],
      }),
      { onPrismShatter }
    );

    sim.step(FIXED_DT, makeInput({ primaryHeld: true }));
    sim.step(FIXED_DT, makeInput({ primaryHeld: false }));
    sim.step(FIXED_DT, makeInput({ primaryHeld: true }));
    stepFrames(sim, 10, makeInput({ primaryHeld: true }));

    expect(sim.prisms[0].destroyed).toBe(true);
    expect(onPrismShatter).toHaveBeenCalledWith(true);
    expect(sim.score).toBeGreaterThanOrEqual(200);
  });

  it('applies hazard wall damage with invulnerability frames and triggers death on zero shield', () => {
    const onDeath = vi.fn();
    const sim = new GameSimulation(
      makeArena({
        walls: [
          { a: { x: 40, y: -200 }, b: { x: 40, y: 200 }, kind: 'hazard' },
          { a: { x: -40, y: -200 }, b: { x: -40, y: 200 }, kind: 'hazard' },
        ],
      }),
      { onDeath }
    );

    sim.step(FIXED_DT, makeInput({ primaryHeld: true }));
    stepFrames(sim, 20, makeInput({ primaryHeld: false }));

    expect(sim.drone.shield).toBe(50);
    expect(sim.damageTaken).toBe(50);
    expect(sim.drone.invulnTimer).toBeGreaterThan(0);

    // Wait out invulnerability and hit hazard walls again
    stepFrames(sim, 140, makeInput({ primaryHeld: false }));
    expect(sim.drone.shield).toBe(0);
    expect(sim.status).toBe('respawning');
    expect(onDeath).toHaveBeenCalledTimes(1);
  });

  it('collects final shard, transitions to cleared, and records/interpolates ghost replay', () => {
    const onClear = vi.fn();
    const sim = new GameSimulation(
      makeArena({
        shards: [{ id: 'only', pos: { x: 60, y: 0 }, color: '#38e8ff', value: 25 }],
      }),
      { onClear }
    );

    sim.setActiveGhost([
      { t: 0, x: 0, y: 0, angle: 0, surge: false },
      { t: 1, x: 400, y: 0, angle: 0, surge: true },
    ]);

    sim.step(FIXED_DT, makeInput({ primaryHeld: true }));
    expect(sim.getGhostPose()).not.toBeNull();

    stepFrames(sim, 40, makeInput({ primaryHeld: false }));
    expect(sim.status).toBe('cleared');
    expect(onClear).toHaveBeenCalledTimes(1);
    expect(sim.recordedGhost.length).toBeGreaterThanOrEqual(2);
    expect(sim.getGhostPose()).toBeNull();
  });

  it('locks onto hub.orbitRadius and sweeps orbit shards automatically without reeling in', () => {
    const orbitR = 165;
    const hubPos = { x: 0, y: -260 };
    const sim = new GameSimulation(
      makeArena({
        spawn: { x: 0, y: 0 },
        spawnAngle: 0,
        hubs: [
          {
            id: 'orbitHub',
            pos: hubPos,
            radius: 24,
            latchRadius: 340,
            orbitRadius: orbitR,
            type: 'standard',
          },
        ],
        shards: [
          { id: 's_e', pos: { x: hubPos.x + orbitR, y: hubPos.y }, color: '#38e8ff', value: 25 },
          { id: 's_n', pos: { x: hubPos.x, y: hubPos.y - orbitR }, color: '#ffd166', value: 25 },
          { id: 's_w', pos: { x: hubPos.x - orbitR, y: hubPos.y }, color: '#7dffb3', value: 25 },
          { id: 'far', pos: { x: 900, y: 900 }, color: '#ff3cac', value: 25 },
        ],
      })
    );

    // Launch and latch from distance 260px (well outside orbitR = 165)
    sim.step(FIXED_DT, makeInput({ primaryHeld: true }));
    sim.step(FIXED_DT, makeInput({ primaryHeld: false }));
    sim.step(FIXED_DT, makeInput({ primaryHeld: true }));

    expect(sim.drone.tether).not.toBeNull();
    expect(sim.drone.tether!.targetRadius).toBe(orbitR);

    // Hold ONLY primary (no Reel-In) and let the drone settle and orbit around
    stepFrames(sim, 260, makeInput({ primaryHeld: true, secondaryHeld: false }));

    expect(sim.drone.tether).not.toBeNull();
    expect(sim.drone.tether!.radius).toBeCloseTo(orbitR, 0);
    expect(sim.shards.filter((s) => s.id !== 'far' && s.collected)).toHaveLength(3);
  });

  it('auto-detects consistent orbit radius from surrounding shards when hub.orbitRadius is omitted', () => {
    const hubPos = { x: 0, y: -250 };
    const sim = new GameSimulation(
      makeArena({
        spawn: { x: 0, y: 0 },
        spawnAngle: 0,
        hubs: [{ id: 'autoHub', pos: hubPos, radius: 24, latchRadius: 340, type: 'elastic' }],
        shards: [
          { id: 'a0', pos: { x: hubPos.x + 150, y: hubPos.y }, color: '#38e8ff', value: 25 },
          { id: 'a1', pos: { x: hubPos.x, y: hubPos.y - 150 }, color: '#ffd166', value: 25 },
          { id: 'a2', pos: { x: hubPos.x - 150, y: hubPos.y }, color: '#7dffb3', value: 25 },
          { id: 'far', pos: { x: 900, y: 900 }, color: '#ff3cac', value: 25 },
        ],
      })
    );

    sim.step(FIXED_DT, makeInput({ primaryHeld: true }));
    sim.step(FIXED_DT, makeInput({ primaryHeld: false }));
    sim.step(FIXED_DT, makeInput({ primaryHeld: true }));

    expect(sim.drone.tether).not.toBeNull();
    expect(sim.drone.tether!.targetRadius).toBeCloseTo(150, 1);
  });

  it('locks camera onto the tethered hub center while orbiting', () => {
    const hubPos = { x: 240, y: -160 };
    const sim = new GameSimulation(
      makeArena({
        spawn: { x: 0, y: 0 },
        spawnAngle: 0,
        hubs: [
          {
            id: 'camHub',
            pos: hubPos,
            radius: 24,
            latchRadius: 360,
            orbitRadius: 165,
            type: 'standard',
          },
        ],
      })
    );

    sim.step(FIXED_DT, makeInput({ primaryHeld: true }));
    sim.step(FIXED_DT, makeInput({ primaryHeld: false }));
    stepFrames(sim, 120, makeInput({ primaryHeld: true }));

    expect(sim.drone.tether?.hubId).toBe('camHub');
    expect(sim.camera.x).toBeCloseTo(hubPos.x, 0);
    expect(sim.camera.y).toBeCloseTo(hubPos.y, 0);
    expect(sim.camera.zoom).toBeCloseTo(0.72, 1);
  });

  it('has no passive magnet by default and leaves nearby stars untouched without a Magnet Pickup', () => {
    const sim = new GameSimulation(
      makeArena({
        spawn: { x: 0, y: 0 },
        spawnAngle: 0,
        shards: [
          { id: 'near', pos: { x: 60, y: 80 }, color: '#ffd93d', value: 25 },
          { id: 'far', pos: { x: 900, y: 900 }, color: '#ffd93d', value: 25 },
        ],
      })
    );

    expect(sim.getEffectiveMagnetRange()).toBe(0);
    sim.step(FIXED_DT, makeInput({ primaryHeld: true }));
    stepFrames(sim, 30, makeInput({ primaryHeld: false }));

    const near = sim.shards.find((s) => s.id === 'near')!;
    expect(near.collected).toBe(false);
    expect(near.magnetized).toBe(false);
    expect(near.pos).toEqual({ x: 60, y: 80 });
  });

  it('activates a 320px homing magnet on pickup that accelerates stars to reach the plane even at surge speed', () => {
    const onMagnetPickup = vi.fn();
    const sim = new GameSimulation(
      makeArena({
        spawn: { x: 0, y: 0 },
        spawnAngle: 0,
        magnets: [{ id: 'mag1', pos: { x: 20, y: 0 }, radius: 20, durationSec: 8 }],
        shards: [
          { id: 'near', pos: { x: 60, y: 120 }, color: '#ffd93d', value: 25 },
          { id: 'mid', pos: { x: 60, y: 240 }, color: '#ffd93d', value: 25 },
          { id: 'far', pos: { x: 900, y: 900 }, color: '#ffd93d', value: 25 },
        ],
      }),
      { onMagnetPickup }
    );

    // Launch into mag1 -> expands effective range to 320px
    sim.step(FIXED_DT, makeInput({ primaryHeld: true }));
    stepFrames(sim, 8, makeInput({ primaryHeld: false }));
    expect(sim.magnets[0].collected).toBe(true);
    expect(onMagnetPickup).toHaveBeenCalledTimes(1);
    expect(sim.drone.magnetTimer).toBeGreaterThan(0);
    expect(sim.getEffectiveMagnetRange()).toBe(320);

    // Push drone to extreme surge speed to verify magnetized stars never stall mid-space
    sim.drone.surgeTimer = 2.0;
    sim.drone.vel = { x: 1420, y: 0 };

    // Confirm mid star latches as magnetized and accelerates all the way into the plane
    stepFrames(sim, 6, makeInput({ primaryHeld: false }));
    const mid = sim.shards.find((s) => s.id === 'mid')!;
    expect(mid.magnetized || mid.collected).toBe(true);

    // Expire magnet timer mid-pull to ensure already-magnetized stars finish homing!
    sim.drone.magnetTimer = 0;
    stepFrames(sim, 60, makeInput({ primaryHeld: false }));
    expect(sim.shards.find((s) => s.id === 'near')?.collected).toBe(true);
    expect(sim.shards.find((s) => s.id === 'mid')?.collected).toBe(true);
  });

  it('computes tangent release guidance, fires cue on window entry, and slings straight to target on release', () => {
    const onReleaseWindowEnter = vi.fn();
    const hub1Pos = { x: 0, y: -165 };
    const hub2Pos = { x: 820, y: -165 };
    const sim = new GameSimulation(
      makeArena({
        spawn: { x: -300, y: 0 },
        spawnAngle: 0,
        hubs: [
          { id: 'h1', pos: hub1Pos, radius: 24, latchRadius: 360, orbitRadius: 165, type: 'standard' },
          { id: 'h2', pos: hub2Pos, radius: 24, latchRadius: 360, orbitRadius: 165, type: 'standard' },
        ],
        shards: [
          { id: 'h2_s', pos: { x: hub2Pos.x, y: hub2Pos.y + 165 }, color: '#ffd93d', value: 25 },
        ],
        flowStages: [
          { kind: 'hub', hubId: 'h1', dir: -1, entryAngle: Math.PI / 2, exitAngle: 0, label: 'HUB 2' },
          { kind: 'hub', hubId: 'h2', dir: 1, entryAngle: Math.PI, exitAngle: 0, label: 'HUB 2' },
        ],
      }),
      { onReleaseWindowEnter }
    );

    // Launch and latch onto h1 (orbiting around h1 with zero uncollected stars on h1)
    sim.step(FIXED_DT, makeInput({ primaryHeld: true }));
    stepFrames(sim, 40, makeInput({ primaryHeld: false }));
    sim.step(FIXED_DT, makeInput({ primaryHeld: true }));
    expect(sim.drone.tether?.hubId).toBe('h1');

    // Orbit until release window opens
    let entered = false;
    for (let i = 0; i < 360; i++) {
      sim.step(FIXED_DT, makeInput({ primaryHeld: true }));
      if (sim.releaseGuidance?.inWindow && !sim.releaseGuidance.finishHubStarsFirst) {
        entered = true;
        break;
      }
    }

    expect(entered).toBe(true);
    expect(onReleaseWindowEnter).toHaveBeenCalledTimes(1);
    const rg = sim.releaseGuidance!;
    expect(rg.targetLabel).toBe('HUB 2');

    // Release inside the window and verify drone velocity aligns closely toward targetPoint
    sim.step(FIXED_DT, makeInput({ primaryHeld: false }));
    expect(sim.drone.tether).toBeNull();
    const velDir = normalize(sim.drone.vel);
    const toTarget = normalize(sub(rg.targetPoint, sim.drone.pos));
    expect(dot(velDir, toTarget)).toBeGreaterThan(0.95);
  });

  it('applies Clay Plating maxShieldBonus and carryShield across Endless sectors', () => {
    const sim = new GameSimulation(makeArena());
    sim.setEndlessMode(true);
    sim.setRunModifiers(computeRunModifiers({ 'reinforced-hull': 2 }));
    sim.loadArena(makeArena(), { carryShield: 120 });

    expect(sim.drone.maxShield).toBe(160);
    expect(sim.drone.shield).toBe(120);

    // Clamp carryShield to maxShield if higher
    sim.loadArena(makeArena(), { carryShield: 999 });
    expect(sim.drone.shield).toBe(160);
  });

  it('triggers Clay Aegis save on first fatal hit and enters gameover on second fatal hit in Endless mode', () => {
    const onAegisSave = vi.fn();
    const onDeath = vi.fn();
    const hazardCorridor = makeArena({
      walls: [
        { a: { x: 40, y: -200 }, b: { x: 40, y: 200 }, kind: 'hazard' },
        { a: { x: -40, y: -200 }, b: { x: -40, y: 200 }, kind: 'hazard' },
      ],
    });
    const sim = new GameSimulation(hazardCorridor, { onAegisSave, onDeath });
    sim.setEndlessMode(true);
    sim.setRunModifiers(computeRunModifiers({ 'shield-aegis': 1 }));
    sim.loadArena(hazardCorridor, { carryShield: 50 });

    expect(sim.aegisChargesLeft).toBe(1);

    // First hit would be lethal (50 - 50 <= 0) -> Aegis saves with 40 shield and 1.8s invuln
    sim.step(FIXED_DT, makeInput({ primaryHeld: true }));
    stepFrames(sim, 20, makeInput({ primaryHeld: false }));
    expect(onAegisSave).toHaveBeenCalledTimes(1);
    expect(sim.aegisChargesLeft).toBe(0);
    expect(sim.drone.shield).toBe(40);
    expect(sim.drone.invulnTimer).toBeGreaterThan(1.0);
    expect(sim.status).toBe('playing');

    // Wait out 1.8s invuln and hit hazard again -> gameover (no auto-respawn in Endless)
    stepFrames(sim, 240, makeInput({ primaryHeld: false }));
    expect(sim.drone.shield).toBe(0);
    expect(sim.status).toBe('gameover');
    expect(onDeath).toHaveBeenCalledTimes(1);
  });

  it('heals shield via Star Siphon every 12 collected stars at Lv.1', () => {
    const stars = Array.from({ length: 13 }, (_, i) => ({
      id: `s${i}`,
      pos: { x: 40 + i * 20, y: 0 },
      color: '#ffd93d',
      value: 25,
    }));
    const arena = makeArena({ shards: stars });
    const sim = new GameSimulation(arena);
    sim.setEndlessMode(true);
    sim.setRunModifiers(computeRunModifiers({ 'star-siphon': 1 }));
    sim.loadArena(arena, { carryShield: 60 });

    sim.step(FIXED_DT, makeInput({ primaryHeld: true }));
    stepFrames(sim, 90, makeInput({ primaryHeld: false }));

    expect(sim.shards.filter((s) => s.collected).length).toBeGreaterThanOrEqual(12);
    expect(sim.drone.shield).toBe(70);
  });

  it('grants sector-start magnet and expanded range with Super Magnet perk', () => {
    const sim = new GameSimulation(makeArena());
    sim.setEndlessMode(true);
    sim.setRunModifiers(computeRunModifiers({ 'magnet-overdrive': 2 }));
    sim.loadArena(makeArena());

    expect(sim.drone.magnetTimer).toBeCloseTo(7.0, 2);
    expect(sim.getEffectiveMagnetRange()).toBe(480);
  });
});
