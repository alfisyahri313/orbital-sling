import {
  add,
  clamp,
  closestPointOnSegment,
  cross,
  dist,
  dot,
  len,
  lerp,
  normalize,
  raycastCircle,
  raycastSegment,
  reflect,
  scale,
  sub,
  type RayHit,
  type Vec2,
} from './math';
import {
  computeHubToHubTangent,
  computeHubToPointTangent,
  wrapAngle,
  wrapPositiveAngle,
} from './orbitMath';
import {
  DEFAULT_RUN_MODIFIERS,
  DEFAULT_TUNING,
  type ArenaDefinition,
  type BoostRing,
  type Bumper,
  type DesiredPathStage,
  type DroneState,
  type FloatingText,
  type GuideChevron,
  type Hub,
  type InputState,
  type MagRail,
  type MagnetPickup,
  type Particle,
  type PhaseStatus,
  type PrismTarget,
  type PulseRing,
  type RecoveryTarget,
  type ReleaseGuidance,
  type RunModifiers,
  type Shard,
  type SightlinePreview,
  type SimulationCallbacks,
  type TuningConfig,
  type WallSegment,
} from './types';
import { interpolateGhost, type GhostPose, type GhostSample } from './progression';

export const FIXED_DT = 1 / 120;
const GHOST_SAMPLE_INTERVAL = 1 / 15;
const MAX_GHOST_RAW_SAMPLES = 1800;

export class GameSimulation {
  public arena!: ArenaDefinition;
  public tuning: TuningConfig = { ...DEFAULT_TUNING };
  public modifiers: RunModifiers = { ...DEFAULT_RUN_MODIFIERS };
  public endlessMode = false;
  public aegisChargesLeft = 0;
  public status: PhaseStatus = 'ready';

  public drone!: DroneState;
  public hubs: Hub[] = [];
  public walls: WallSegment[] = [];
  public bumpers: Bumper[] = [];
  public magRails: MagRail[] = [];
  public boostRings: BoostRing[] = [];
  public prisms: PrismTarget[] = [];
  public magnets: MagnetPickup[] = [];
  public shards: Shard[] = [];
  public guides: GuideChevron[] = [];

  public particles: Particle[] = [];
  public rings: PulseRing[] = [];
  public texts: FloatingText[] = [];

  public score = 0;
  public elapsedSec = 0;
  public combo = 0;
  public maxCombo = 0;
  public comboTimer = 0;
  public damageTaken = 0;

  public nearestHubId: string | null = null;
  public sightline: SightlinePreview | null = null;
  public releaseGuidance: ReleaseGuidance | null = null;
  public showDesiredPath = true;
  public launchAimAngle = 0;

  public timeSinceProgress = 0;
  public recoveryTarget: RecoveryTarget | null = null;

  public camera = {
    x: 0,
    y: 0,
    zoom: 1,
    shake: 0,
  };

  public hitStopTimer = 0;
  public respawnTimer = 0;
  public simTime = 0;

  public recordedGhost: GhostSample[] = [];
  public activeGhost: GhostSample[] | null = null;
  public showGhost = true;

  private prevPrimaryHeld = false;
  private prevReleaseInWindow = false;
  private recoveryUrgency = 0;
  private ghostSampleAccum = 0;
  private starsSinceSiphon = 0;
  private callbacks: SimulationCallbacks;

  constructor(arena: ArenaDefinition, callbacks: SimulationCallbacks = {}) {
    this.callbacks = callbacks;
    this.loadArena(arena);
  }

  public setEndlessMode(enabled: boolean): void {
    this.endlessMode = enabled;
  }

  public setRunModifiers(mods: RunModifiers): void {
    this.modifiers = { ...mods };
  }

  public loadArena(arena: ArenaDefinition, options?: { carryShield?: number }): void {
    this.arena = arena;
    this.hubs = arena.hubs.map((h) => ({ ...h, pos: { ...h.pos }, charge: 0, pulseAnim: 0 }));
    this.walls = arena.walls.map((w) => ({ ...w, a: { ...w.a }, b: { ...w.b } }));
    this.bumpers = arena.bumpers.map((b) => ({ ...b, pos: { ...b.pos }, hitFlash: 0 }));
    this.magRails = (arena.magRails ?? []).map((r) => ({
      ...r,
      points: r.points.map((p) => ({ ...p })),
    }));
    this.boostRings = (arena.boostRings ?? []).map((r) => ({
      ...r,
      pos: { ...r.pos },
      cooldown: 0,
    }));
    this.prisms = (arena.prisms ?? []).map((p) => ({
      ...p,
      pos: { ...p.pos },
      destroyed: false,
      hitFlash: 0,
    }));
    this.magnets = (arena.magnets ?? []).map((m) => ({
      ...m,
      pos: { ...m.pos },
      collected: false,
    }));
    this.shards = arena.shards.map((s) => ({
      ...s,
      pos: { ...s.pos },
      collected: false,
      collectAnim: 0,
      magnetized: false,
      magnetSpeed: 0,
    }));
    this.guides = arena.guides.map((g) => ({ ...g, pos: { ...g.pos } }));

    this.particles = [];
    this.rings = [];
    this.texts = [];

    this.score = 0;
    this.elapsedSec = 0;
    this.combo = 0;
    this.maxCombo = 0;
    this.comboTimer = 0;
    this.damageTaken = 0;
    this.hitStopTimer = 0;
    this.respawnTimer = 0;
    this.status = 'ready';
    this.launchAimAngle = arena.spawnAngle;
    this.prevPrimaryHeld = false;
    this.prevReleaseInWindow = false;
    this.releaseGuidance = null;
    this.timeSinceProgress = 0;
    this.recoveryTarget = null;
    this.recoveryUrgency = 0;
    this.recordedGhost = [];
    this.ghostSampleAccum = 0;
    this.starsSinceSiphon = 0;
    this.aegisChargesLeft = this.modifiers.aegisChargesPerSector;
    if (this.arena && this.arena.id !== arena.id) {
      this.activeGhost = null;
    }

    const maxShield = 100 + this.modifiers.maxShieldBonus;
    const startShield =
      options?.carryShield !== undefined ? clamp(options.carryShield, 1, maxShield) : maxShield;
    const startMagnetSec = Math.max(0, this.modifiers.startSectorMagnetSec);

    this.drone = {
      pos: { ...arena.spawn },
      vel: { x: 0, y: 0 },
      radius: 11,
      shield: startShield,
      maxShield,
      invulnTimer: 0,
      surgeTimer: 0,
      magnetTimer: startMagnetSec,
      magnetMaxDuration: Math.max(8, startMagnetSec),
      pulseCooldown: 0,
      pulseMaxCooldown: Math.max(0.35, 1.15 * this.modifiers.pulseCooldownMult),
      tether: null,
      railRide: null,
      railCooldown: 0,
      trail: [],
      alive: true,
    };

    this.camera.x = arena.spawn.x;
    this.camera.y = arena.spawn.y;
    this.camera.zoom = 0.85;
    this.camera.shake = 0;

    this.updateNearestHub();
    this.updateSightline();
  }

  public reset(): void {
    this.loadArena(this.arena);
  }

  public setActiveGhost(samples: GhostSample[] | null): void {
    this.activeGhost = samples && samples.length > 0 ? samples : null;
  }

  public getGhostPose(): GhostPose | null {
    if (!this.showGhost || !this.activeGhost || this.status !== 'playing') {
      return null;
    }
    return interpolateGhost(this.activeGhost, this.elapsedSec);
  }

  private recordGhostSample(): void {
    if (this.recordedGhost.length >= MAX_GHOST_RAW_SAMPLES) return;
    const vx = this.drone.vel.x;
    const vy = this.drone.vel.y;
    const angle = vx * vx + vy * vy > 25 ? Math.atan2(vy, vx) : this.launchAimAngle;
    this.recordedGhost.push({
      t: Math.round(this.elapsedSec * 1000) / 1000,
      x: Math.round(this.drone.pos.x * 10) / 10,
      y: Math.round(this.drone.pos.y * 10) / 10,
      angle: Math.round(angle * 1000) / 1000,
      surge: this.drone.surgeTimer > 0,
    });
  }

  public remainingShards(): number {
    let count = 0;
    for (const s of this.shards) {
      if (!s.collected) count++;
    }
    return count;
  }

  public remainingPrisms(): number {
    let count = 0;
    for (const p of this.prisms) {
      if (!p.destroyed) count++;
    }
    return count;
  }

  public getTetherAngularSpeedNormalized(): number {
    const tether = this.drone.tether;
    if (!tether) return 0;
    const rawOmega = tether.storedSpeed / Math.max(tether.radius, this.tuning.minOrbitRadius);
    const maxOmega = tether.reeling ? this.tuning.maxAngularSpeed * 1.18 : this.tuning.maxAngularSpeed;
    const omega = Math.min(rawOmega, maxOmega);
    return clamp(omega / Math.max(maxOmega, 0.1), 0, 1);
  }

  public getRailGrindNormalized(): number {
    const ride = this.drone.railRide;
    if (!ride) return 0;
    const rail = this.magRails.find((r) => r.id === ride.railId);
    const minS = this.tuning.minSpeed;
    const maxS = (rail ? rail.boostSpeed : this.tuning.maxSpeed) * 1.28;
    return clamp((ride.speed - minS) / Math.max(maxS - minS, 1), 0, 1);
  }

  public step(dt: number, input: InputState): void {
    this.simTime += dt;

    // Update purely visual fx even during hit-stop
    this.updateParticles(dt);
    this.updateRings(dt);
    this.updateTexts(dt);

    if (this.hitStopTimer > 0) {
      this.hitStopTimer = Math.max(0, this.hitStopTimer - dt);
      this.camera.shake = Math.max(0, this.camera.shake - dt * 28);
      return;
    }

    const primaryJustPressed = input.primaryHeld && !this.prevPrimaryHeld;
    const primaryJustReleased = !input.primaryHeld && this.prevPrimaryHeld;
    this.prevPrimaryHeld = input.primaryHeld;

    if (this.status === 'ready') {
      this.releaseGuidance = null;
      this.prevReleaseInWindow = false;
      if (input.hasMouseMoved) {
        const dx = input.mouseWorld.x - this.drone.pos.x;
        const dy = input.mouseWorld.y - this.drone.pos.y;
        if (dx * dx + dy * dy > 16) {
          this.launchAimAngle = Math.atan2(dy, dx);
        }
      }
      if (primaryJustPressed) {
        this.launchDrone();
      }
      this.updateCamera(dt);
      this.updateSightline();
      return;
    }

    if (this.status === 'respawning') {
      this.releaseGuidance = null;
      this.prevReleaseInWindow = false;
      this.respawnTimer -= dt;
      this.updateCamera(dt);
      if (this.respawnTimer <= 0) {
        this.reset();
      }
      return;
    }

    if (this.status === 'cleared') {
      this.releaseGuidance = null;
      this.prevReleaseInWindow = false;
      // Slow gentle coast on clear
      this.drone.pos.x += this.drone.vel.x * dt * 0.25;
      this.drone.pos.y += this.drone.vel.y * dt * 0.25;
      this.drone.vel.x *= 0.985;
      this.drone.vel.y *= 0.985;
      this.updateTrail(dt);
      this.updateCamera(dt);
      return;
    }

    // Active gameplay
    this.elapsedSec += dt;

    if (this.drone.invulnTimer > 0) this.drone.invulnTimer = Math.max(0, this.drone.invulnTimer - dt);
    if (this.drone.surgeTimer > 0) this.drone.surgeTimer = Math.max(0, this.drone.surgeTimer - dt);
    if (this.drone.magnetTimer > 0) this.drone.magnetTimer = Math.max(0, this.drone.magnetTimer - dt);
    if (this.drone.pulseCooldown > 0) this.drone.pulseCooldown = Math.max(0, this.drone.pulseCooldown - dt);
    if (this.drone.railCooldown > 0) this.drone.railCooldown = Math.max(0, this.drone.railCooldown - dt);

    if (this.combo > 0) {
      this.comboTimer -= dt;
      if (this.comboTimer <= 0) {
        this.combo = 0;
      }
    }

    for (const h of this.hubs) {
      if (h.pulseAnim > 0) h.pulseAnim = Math.max(0, h.pulseAnim - dt * 2.5);
      if (!this.drone.tether || this.drone.tether.hubId !== h.id) {
        h.charge = Math.max(0, h.charge - dt * 0.35);
      }
    }
    for (const b of this.bumpers) {
      if (b.hitFlash > 0) b.hitFlash = Math.max(0, b.hitFlash - dt * 4.5);
    }
    for (const r of this.boostRings) {
      if (r.cooldown > 0) r.cooldown = Math.max(0, r.cooldown - dt);
    }
    for (const p of this.prisms) {
      if (p.hitFlash > 0) p.hitFlash = Math.max(0, p.hitFlash - dt * 4.5);
    }

    // Handle secondary Kinetic Pulse while free-flying (not tethered and not grinding a rail)
    if (input.secondaryJustPressed && !this.drone.tether && !this.drone.railRide && this.drone.pulseCooldown <= 0) {
      this.triggerKineticPulse();
    }

    // Latch / release / Rail Tether-Snap logic
    this.updateNearestHub();

    if (this.drone.railRide) {
      // Instant Tether-Snap off a Mag-Rail into an in-range hub on Primary press
      if (primaryJustPressed && this.nearestHubId) {
        this.drone.railRide = null;
        this.drone.railCooldown = 0.25;
        this.attachToHub(this.nearestHubId);
      }
    } else if (input.primaryHeld && !this.drone.tether && this.nearestHubId) {
      this.attachToHub(this.nearestHubId);
    } else if (primaryJustReleased && this.drone.tether) {
      this.releaseTether();
    }

    // Integrate motion
    if (this.drone.tether) {
      this.stepTethered(dt, input.secondaryHeld);
      this.resolveTetherPrismSlice();
    } else if (this.drone.railRide) {
      this.stepRailRide(dt, input.secondaryHeld);
    } else {
      this.stepFreeFly(dt);
      this.checkMagRailEntry();
    }

    // Collisions & collectibles
    this.resolveBoostRings();
    this.resolvePrisms();
    if (!this.drone.railRide) {
      this.resolveBumpers();
      this.resolveWalls();
    }
    this.collectMagnets();
    this.collectShards(dt);

    // Sample ghost replay path during active play
    this.ghostSampleAccum += dt;
    if (this.ghostSampleAccum >= GHOST_SAMPLE_INTERVAL) {
      this.ghostSampleAccum -= GHOST_SAMPLE_INTERVAL;
      this.recordGhostSample();
    }

    // Check stage completion
    if (this.remainingShards() === 0 && this.status === 'playing') {
      this.recordGhostSample();
      this.status = 'cleared';
      this.drone.tether = null;
      this.drone.railRide = null;
      this.releaseGuidance = null;
      this.prevReleaseInWindow = false;
      this.recoveryTarget = null;
      this.recoveryUrgency = 0;
      this.spawnRing(this.drone.pos, 320, '#38e8ff', 0.55);
      this.spawnBurst(this.drone.pos, 32, '#38e8ff', 420);
      this.callbacks.onClear?.();
    } else {
      this.updateRecoveryTarget(dt);
    }

    this.updateTrail(dt);
    this.updateCamera(dt);
    this.updateSightline();
    this.updateReleaseGuidance();
  }

  private launchDrone(): void {
    this.status = 'playing';
    const speed = this.tuning.launchSpeed;
    this.drone.vel = {
      x: Math.cos(this.launchAimAngle) * speed,
      y: Math.sin(this.launchAimAngle) * speed,
    };
    this.recordedGhost = [];
    this.ghostSampleAccum = 0;
    this.recordGhostSample();
    this.spawnRing(this.drone.pos, 90, '#38e8ff', 0.3);
    this.spawnBurst(this.drone.pos, 16, '#38e8ff', 280);
    this.callbacks.onRelease?.(false, speed);
  }

  private updateNearestHub(): void {
    if (this.drone.tether) {
      this.nearestHubId = this.drone.tether.hubId;
      return;
    }
    let bestId: string | null = null;
    let bestDist = Infinity;

    for (const hub of this.hubs) {
      const d = dist(this.drone.pos, hub.pos);
      const effectiveRange = Math.max(hub.latchRadius, this.tuning.latchRange) + this.modifiers.latchRangeBonus;
      if (d <= effectiveRange && d < bestDist) {
        bestDist = d;
        bestId = hub.id;
      }
    }
    this.nearestHubId = bestId;
  }

  private computeHubOrbitRadius(hub: Hub, fallbackRadius: number): number {
    if (hub.orbitRadius !== undefined && Number.isFinite(hub.orbitRadius)) {
      return clamp(hub.orbitRadius, this.tuning.minOrbitRadius, hub.latchRadius * 0.88);
    }

    const minR = this.tuning.minOrbitRadius;
    const maxR = hub.latchRadius * 0.9;
    let sum = 0;
    let count = 0;
    for (const s of this.shards) {
      if (s.collected) continue;
      const d = dist(hub.pos, s.pos);
      if (d >= minR && d <= maxR) {
        sum += d;
        count++;
      }
    }
    if (count >= 2) {
      return clamp(sum / count, minR, hub.latchRadius * 0.88);
    }
    return clamp(fallbackRadius, minR, hub.latchRadius * 0.82);
  }

  private attachToHub(hubId: string): void {
    const hub = this.hubs.find((h) => h.id === hubId);
    if (!hub) return;

    const toDrone = sub(this.drone.pos, hub.pos);
    const currentRadius = Math.max(len(toDrone), this.tuning.minOrbitRadius);
    const targetRadius = this.computeHubOrbitRadius(hub, currentRadius);
    const angle = Math.atan2(toDrone.y, toDrone.x);

    // Determine smooth orbit direction from cross product of radius and velocity
    const c = cross(toDrone, this.drone.vel);
    const angularDir: 1 | -1 = c >= 0 ? 1 : -1;

    // Ensure healthy orbital speed on latch
    const surgeCap = this.tuning.surgeSpeed + this.modifiers.surgeSpeedBonus;
    const currentSpeed = clamp(len(this.drone.vel), this.tuning.minSpeed * 1.1, surgeCap);
    const tangent = {
      x: -Math.sin(angle) * angularDir,
      y: Math.cos(angle) * angularDir,
    };
    this.drone.vel = scale(tangent, currentSpeed);

    this.drone.tether = {
      hubId: hub.id,
      angle,
      radius: currentRadius,
      targetRadius,
      angularDir,
      orbitAccumRad: 0,
      apexReady: false,
      reeling: false,
      elasticStretch: 0,
      storedSpeed: currentSpeed,
    };

    hub.pulseAnim = 1;
    this.spawnRing(hub.pos, hub.radius + 36, this.getHubColor(hub.type), 0.24);
    this.callbacks.onLatch?.(hub.type);
  }

  private stepTethered(dt: number, secondaryHeld: boolean): void {
    const tether = this.drone.tether;
    if (!tether) return;
    const hub = this.hubs.find((h) => h.id === tether.hubId);
    if (!hub) {
      this.drone.tether = null;
      return;
    }

    const surgeCap = this.tuning.surgeSpeed + this.modifiers.surgeSpeedBonus;
    let storedSpeed = tether.storedSpeed;
    tether.reeling = secondaryHeld;

    if (hub.type === 'elastic') {
      // Elastic hub: stores kinetic energy while keeping the consistent item orbit radius unless reeling in
      tether.elasticStretch = clamp(tether.elasticStretch + dt * 1.6, 0, 1);
      storedSpeed = Math.min(surgeCap * 0.96, storedSpeed + 310 * dt);
      if (secondaryHeld) {
        const prevR = tether.radius;
        tether.radius = Math.max(this.tuning.minOrbitRadius, tether.radius - this.tuning.reelRate * dt);
        const shrunk = prevR - tether.radius;
        storedSpeed = Math.min(surgeCap * 0.96, storedSpeed + shrunk * 1.8);
      } else {
        tether.radius = lerp(tether.radius, tether.targetRadius, 1 - Math.exp(-9.0 * dt));
      }
    } else {
      // Secondary input = REEL-IN (builds stored kinetic slingshot speed without dizzying spin)
      if (secondaryHeld) {
        const prevR = tether.radius;
        tether.radius = Math.max(this.tuning.minOrbitRadius, tether.radius - this.tuning.reelRate * dt);
        const shrunk = prevR - tether.radius;
        storedSpeed += shrunk * 2.4 + this.tuning.reelAccel * dt;
        storedSpeed = Math.min(surgeCap * 0.95, storedSpeed);
        if (Math.random() < 0.35) {
          this.spawnBurst(this.drone.pos, 1, '#ffd166', 90);
        }
      } else {
        // Lock cleanly onto the hub's consistent item orbit radius so orbiting grabs shards immediately
        tether.radius = lerp(tether.radius, tether.targetRadius, 1 - Math.exp(-9.5 * dt));
        // Gentle orbital momentum sustenance
        const targetCruise = Math.max(storedSpeed, this.tuning.minSpeed * 1.35);
        storedSpeed = lerp(storedSpeed, Math.min(targetCruise, this.tuning.maxSpeed * this.modifiers.cruiseSpeedMult), dt * 1.2);
      }
    }

    tether.storedSpeed = storedSpeed;

    // Cap angular velocity so tight orbits stay fast and aimable without dizzying spin
    const rawOmega = tether.storedSpeed / Math.max(tether.radius, this.tuning.minOrbitRadius);
    const maxOmega = tether.reeling ? this.tuning.maxAngularSpeed * 1.18 : this.tuning.maxAngularSpeed;
    const omega = Math.min(rawOmega, maxOmega);
    const dAngle = omega * dt;
    tether.angle += dAngle * tether.angularDir;
    tether.orbitAccumRad += dAngle;

    // Apex release window unlocks once threshold arc is orbited or strong reel-in tension built
    const apexRad = (this.tuning.apexThresholdDeg * Math.PI) / 180;
    if (!tether.apexReady && (tether.orbitAccumRad >= apexRad || (secondaryHeld && tether.radius <= this.tuning.minOrbitRadius + 14))) {
      tether.apexReady = true;
      this.spawnRing(this.drone.pos, 46, '#ffd166', 0.2);
    }

    // Capacitor Hub: 1 full orbit discharges EMP & grants instant surge!
    if (hub.type === 'capacitor') {
      const chargeReq = (Math.PI * 1.85) / Math.max(0.25, this.modifiers.capacitorChargeMult);
      hub.charge = clamp(tether.orbitAccumRad / chargeReq, 0, 1);
      if (hub.charge >= 1) {
        hub.charge = 0;
        tether.orbitAccumRad = 0;
        this.drone.surgeTimer = Math.max(this.drone.surgeTimer, 1.35);
        this.drone.shield = Math.min(this.drone.maxShield, this.drone.shield + 15 + this.modifiers.capacitorShieldBonus);
        tether.storedSpeed = surgeCap;
        this.camera.shake = Math.max(this.camera.shake, 9);
        this.hitStopTimer = 0.03;
        this.spawnRing(hub.pos, 320, '#ffd166', 0.42);
        this.spawnBurst(hub.pos, 26, '#ffd166', 380);
        this.spawnText(hub.pos, 'CAPACITOR OVERCHARGE!', '#ffd166', 1.15);
        this.score += Math.round((150 + this.modifiers.capacitorScoreBonus) * this.modifiers.scoreMult);
        this.vacuumShards(hub.pos, 340);
        this.callbacks.onCapacitorBurst?.();
      }
    }

    // Update drone position and exact tangential velocity (carrying full stored kinetic speed)
    this.drone.pos.x = hub.pos.x + Math.cos(tether.angle) * tether.radius;
    this.drone.pos.y = hub.pos.y + Math.sin(tether.angle) * tether.radius;

    const tangent = {
      x: -Math.sin(tether.angle) * tether.angularDir,
      y: Math.cos(tether.angle) * tether.angularDir,
    };
    this.drone.vel = scale(tangent, tether.storedSpeed);
  }

  private releaseTether(): void {
    const tether = this.drone.tether;
    if (!tether) return;
    const hub = this.hubs.find((h) => h.id === tether.hubId);
    const isApex = tether.apexReady || (hub?.type === 'elastic' && tether.elasticStretch > 0.35);

    const surgeCap = this.tuning.surgeSpeed + this.modifiers.surgeSpeedBonus;
    let speed = tether.storedSpeed;
    const dir = normalize(this.drone.vel);

    if (isApex) {
      const baseMult = this.tuning.apexBoostMult + this.modifiers.apexBoostBonus;
      const mult = hub?.type === 'elastic' ? baseMult * 1.12 : baseMult;
      speed = clamp(speed * mult, this.tuning.launchSpeed * 1.25, surgeCap);
      this.drone.surgeTimer = Math.max(this.drone.surgeTimer, 0.95);
      this.camera.shake = Math.max(this.camera.shake, 5.5);
      this.spawnRing(this.drone.pos, 72, '#ffd166', 0.25);
      this.spawnBurst(this.drone.pos, 14, '#ffd166', 300);
      this.spawnText(
        { x: this.drone.pos.x, y: this.drone.pos.y - 22 },
        hub?.type === 'elastic' ? 'SLINGSHOT!' : 'APEX SURGE!',
        '#ffd166',
        0.95
      );
    } else {
      speed = clamp(speed, this.tuning.minSpeed, this.tuning.maxSpeed * this.modifiers.cruiseSpeedMult);
    }

    this.drone.vel = scale(dir, speed);
    this.drone.tether = null;
    this.callbacks.onRelease?.(isApex, speed);
  }

  private triggerKineticPulse(): void {
    this.drone.pulseCooldown = this.drone.pulseMaxCooldown;
    const speed = len(this.drone.vel);
    const dir = normalize(this.drone.vel);
    const pulseRadius = 240 + this.modifiers.pulseRadiusBonus;

    // Stabilize low speed or grant micro-kick in flight direction
    const boosted = clamp(
      Math.max(speed + 130, this.tuning.launchSpeed),
      this.tuning.minSpeed,
      this.tuning.maxSpeed * this.modifiers.cruiseSpeedMult
    );
    this.drone.vel = scale(dir, boosted);

    this.spawnRing(this.drone.pos, pulseRadius, '#38e8ff', 0.32);
    this.spawnBurst(this.drone.pos, 14, '#38e8ff', 240);
    this.camera.shake = Math.max(this.camera.shake, 3.5);
    this.vacuumShards(this.drone.pos, pulseRadius);
    this.callbacks.onPulse?.();
  }

  private vacuumShards(origin: Vec2, radius: number): void {
    for (const s of this.shards) {
      if (s.collected) continue;
      const d = dist(origin, s.pos);
      if (d <= radius) {
        this.grantShard(s);
      }
    }
  }

  private stepFreeFly(dt: number): void {
    let speed = len(this.drone.vel);
    const dir = normalize(this.drone.vel);

    // Smoothly bleed excess surge velocity back toward maxSpeed once surge ends
    const upperCap =
      this.drone.surgeTimer > 0
        ? this.tuning.surgeSpeed + this.modifiers.surgeSpeedBonus
        : this.tuning.maxSpeed * this.modifiers.cruiseSpeedMult;
    if (speed > upperCap) {
      speed = lerp(speed, upperCap, dt * 2.8);
    } else if (speed < this.tuning.minSpeed) {
      // Never allow sluggish dead-zone drift
      speed = lerp(speed, this.tuning.minSpeed, dt * 5.0);
    } else {
      // Very slight space drag so momentum feels crisp
      speed = Math.max(this.tuning.minSpeed, speed * (1 - 0.08 * dt));
    }

    this.drone.vel = scale(dir, speed);
    this.drone.pos.x += this.drone.vel.x * dt;
    this.drone.pos.y += this.drone.vel.y * dt;
  }

  private checkMagRailEntry(): void {
    if (this.drone.railCooldown > 0 || this.drone.railRide || this.drone.tether) return;

    let bestRail: MagRail | null = null;
    let bestSegIndex = 0;
    let bestT = 0;
    let bestPoint: Vec2 = this.drone.pos;
    let bestDistSq = Infinity;

    for (const rail of this.magRails) {
      if (rail.points.length < 2) continue;
      const grabRadius = rail.width * 0.5 + this.drone.radius + 10;
      const grabRadiusSq = grabRadius * grabRadius;

      for (let i = 0; i < rail.points.length - 1; i++) {
        const cp = closestPointOnSegment(this.drone.pos, rail.points[i], rail.points[i + 1]);
        if (cp.distSq <= grabRadiusSq && cp.distSq < bestDistSq) {
          bestDistSq = cp.distSq;
          bestRail = rail;
          bestSegIndex = i;
          bestT = cp.t;
          bestPoint = cp.point;
        }
      }
    }

    if (!bestRail) return;

    const p0 = bestRail.points[bestSegIndex];
    const p1 = bestRail.points[bestSegIndex + 1];
    const segDir = normalize(sub(p1, p0));
    const entrySpeed = clamp(
      Math.max(len(this.drone.vel), this.tuning.launchSpeed * 1.05, bestRail.boostSpeed * 0.72),
      this.tuning.minSpeed,
      Math.max(this.tuning.surgeSpeed, bestRail.boostSpeed * 1.28)
    );

    this.drone.tether = null;
    this.drone.pos = { ...bestPoint };
    this.drone.vel = scale(segDir, entrySpeed);
    this.drone.railRide = {
      railId: bestRail.id,
      segIndex: bestSegIndex,
      t: bestT,
      speed: entrySpeed,
      overclocked: false,
    };

    const railColor = bestRail.color ?? '#38e8ff';
    this.timeSinceProgress = 0;
    this.camera.shake = Math.max(this.camera.shake, 3.5);
    this.spawnRing(this.drone.pos, 68, railColor, 0.24);
    this.spawnBurst(this.drone.pos, 12, railColor, 240);
    this.callbacks.onRailStart?.();
  }

  private stepRailRide(dt: number, secondaryHeld: boolean): void {
    const ride = this.drone.railRide;
    if (!ride) return;

    const rail = this.magRails.find((r) => r.id === ride.railId);
    if (!rail || rail.points.length < 2) {
      this.drone.railRide = null;
      return;
    }

    ride.overclocked = secondaryHeld;
    const baseRailSpeed = rail.boostSpeed * this.modifiers.railSpeedMult;
    const targetSpeed = secondaryHeld ? baseRailSpeed * 1.28 : baseRailSpeed;

    if (ride.speed < targetSpeed) {
      const accel = secondaryHeld ? 980 : 700;
      ride.speed = Math.min(targetSpeed, ride.speed + accel * dt);
    } else {
      ride.speed = lerp(ride.speed, targetSpeed, 1 - Math.exp(-3.5 * dt));
    }

    if (secondaryHeld) {
      this.vacuumShards(this.drone.pos, Math.max(170, this.modifiers.railPassiveVacuumRadius + 30));
      if (Math.random() < 0.65) {
        this.spawnBurst(this.drone.pos, 2, '#ffd166', 185);
      }
    } else {
      if (this.modifiers.railPassiveVacuumRadius > 0) {
        this.vacuumShards(this.drone.pos, this.modifiers.railPassiveVacuumRadius);
      }
      if (Math.random() < 0.25) {
        this.spawnBurst(this.drone.pos, 1, rail.color ?? '#38e8ff', 130);
      }
    }

    let remaining = ride.speed * dt;
    let segIdx = ride.segIndex;
    let t = ride.t;

    while (remaining > 0 && segIdx < rail.points.length - 1) {
      const a = rail.points[segIdx];
      const b = rail.points[segIdx + 1];
      const segLen = dist(a, b);
      if (segLen < 1e-4) {
        segIdx++;
        t = 0;
        continue;
      }
      const distLeft = (1 - t) * segLen;
      if (remaining < distLeft) {
        t += remaining / segLen;
        remaining = 0;
      } else {
        remaining -= distLeft;
        segIdx++;
        t = 0;
      }
    }

    if (segIdx >= rail.points.length - 1) {
      // Launch off the end of the Mag-Rail along exit tangent
      const lastIdx = rail.points.length - 1;
      const exitDir = normalize(sub(rail.points[lastIdx], rail.points[lastIdx - 1]));
      const wasOverclocked = ride.overclocked;
      const exitBase = wasOverclocked ? baseRailSpeed * 1.28 : baseRailSpeed;
      const surgeCap = this.tuning.surgeSpeed + this.modifiers.surgeSpeedBonus;
      const exitSpeed = clamp(
        Math.max(ride.speed, exitBase),
        this.tuning.launchSpeed * 1.2,
        surgeCap
      );

      this.drone.pos = add(rail.points[lastIdx], scale(exitDir, remaining));
      this.drone.vel = scale(exitDir, exitSpeed);
      this.drone.surgeTimer = Math.max(this.drone.surgeTimer, 1.1 + this.modifiers.railSurgeBonusSec);
      this.drone.railCooldown = 0.25;
      this.drone.railRide = null;

      const fxColor = wasOverclocked ? '#ffd166' : (rail.color ?? '#38e8ff');
      this.camera.shake = Math.max(this.camera.shake, wasOverclocked ? 8.5 : 5.5);
      this.spawnRing(this.drone.pos, wasOverclocked ? 135 : 98, fxColor, 0.34);
      this.spawnBurst(this.drone.pos, wasOverclocked ? 24 : 16, fxColor, wasOverclocked ? 400 : 320);
      this.spawnText(
        { x: this.drone.pos.x, y: this.drone.pos.y - 26 },
        wasOverclocked ? 'OVERCLOCK LAUNCH!' : 'MAG-RAIL LAUNCH!',
        fxColor,
        wasOverclocked ? 1.12 : 1.0
      );
      this.callbacks.onRailLaunch?.(wasOverclocked);
      return;
    }

    ride.segIndex = segIdx;
    ride.t = t;
    const a = rail.points[segIdx];
    const b = rail.points[segIdx + 1];
    this.drone.pos = {
      x: lerp(a.x, b.x, t),
      y: lerp(a.y, b.y, t),
    };
    const tangent = normalize(sub(b, a));
    this.drone.vel = scale(tangent, ride.speed);
  }

  private resolveBoostRings(): void {
    const surgeCap = this.tuning.surgeSpeed + this.modifiers.surgeSpeedBonus;
    for (const ring of this.boostRings) {
      if (ring.cooldown > 0) continue;
      const triggerDist = ring.radius + this.drone.radius;
      if (dist(this.drone.pos, ring.pos) <= triggerDist) {
        ring.cooldown = 0.65;

        const ringDir = { x: Math.cos(ring.angle), y: Math.sin(ring.angle) };
        if (this.drone.railRide) {
          this.drone.railRide.speed = Math.max(this.drone.railRide.speed, ring.boostSpeed);
        } else {
          if (this.drone.tether) {
            this.drone.tether = null;
          }
          const curDir = normalize(this.drone.vel);
          const alignment = dot(curDir, ringDir);
          const blendedDir =
            alignment > 0.2 ? normalize(add(scale(curDir, 0.22), scale(ringDir, 0.78))) : ringDir;
          const boostedSpeed = clamp(
            Math.max(len(this.drone.vel) * 1.12, ring.boostSpeed),
            this.tuning.launchSpeed * 1.2,
            surgeCap
          );
          this.drone.vel = scale(blendedDir, boostedSpeed);
        }

        this.drone.surgeTimer = Math.max(this.drone.surgeTimer, 0.85);
        this.timeSinceProgress = 0;
        this.comboTimer += 2.0 + this.modifiers.comboTimerBonusSec * 0.5;
        this.score += Math.round(100 * this.modifiers.scoreMult);
        this.camera.shake = Math.max(this.camera.shake, 5.5);
        this.spawnRing(ring.pos, ring.radius * 3.1, '#38e8ff', 0.36);
        this.spawnRing(ring.pos, ring.radius * 2.1, '#ffd166', 0.26);
        this.spawnBurst(ring.pos, 18, '#38e8ff', 360);
        this.spawnText({ x: ring.pos.x, y: ring.pos.y - ring.radius - 12 }, 'HYPER-RING! +100', '#38e8ff', 1.0);
        this.callbacks.onBoostRing?.();
      }
    }
  }

  private resolveTetherPrismSlice(): void {
    const tether = this.drone.tether;
    if (!tether) return;
    const hub = this.hubs.find((h) => h.id === tether.hubId);
    if (!hub) return;

    for (const p of this.prisms) {
      if (p.destroyed) continue;
      const cp = closestPointOnSegment(p.pos, hub.pos, this.drone.pos);
      const sliceRadius = p.radius + 4;
      if (cp.distSq <= sliceRadius * sliceRadius) {
        this.shatterPrism(p, true);
      }
    }
  }

  private resolvePrisms(): void {
    for (const p of this.prisms) {
      if (p.destroyed) continue;
      const dx = this.drone.pos.x - p.pos.x;
      const dy = this.drone.pos.y - p.pos.y;
      const minDist = this.drone.radius + p.radius;
      const dSq = dx * dx + dy * dy;

      if (dSq < minDist * minDist) {
        const speed = len(this.drone.vel);
        if (this.drone.surgeTimer > 0 || speed >= 760) {
          this.shatterPrism(p, false);
        } else {
          const d = Math.sqrt(dSq) || 0.001;
          const nx = dx / d;
          const ny = dy / d;

          this.drone.pos.x = p.pos.x + nx * (minDist + 1.5);
          this.drone.pos.y = p.pos.y + ny * (minDist + 1.5);

          const bounced = reflect(this.drone.vel, { x: nx, y: ny });
          const outSpeed = clamp(len(bounced) * 1.05, this.tuning.minSpeed, this.tuning.maxSpeed);
          this.drone.vel = scale(normalize(bounced), outSpeed);

          p.hitFlash = 1;
          this.camera.shake = Math.max(this.camera.shake, 3);
          this.spawnBurst({ x: p.pos.x + nx * p.radius, y: p.pos.y + ny * p.radius }, 10, '#a78bfa', 200);
          this.spawnText({ x: p.pos.x, y: p.pos.y - p.radius - 10 }, 'SURGE OR SLICE!', '#a78bfa', 0.92);
          this.callbacks.onWallBounce?.(false);
        }
      }
    }
  }

  private shatterPrism(p: PrismTarget, sliced: boolean): void {
    p.destroyed = true;
    p.hitFlash = 1;
    this.timeSinceProgress = 0;
    const pts = Math.round((200 + this.modifiers.prismScoreBonus) * this.modifiers.scoreMult);
    this.score += pts;
    this.combo += 2;
    if (this.combo > this.maxCombo) this.maxCombo = this.combo;
    this.comboTimer = Math.max(this.comboTimer, 2.8 + this.modifiers.comboTimerBonusSec);
    if (this.modifiers.prismSurgeSec > 0) {
      this.drone.surgeTimer = Math.max(this.drone.surgeTimer, this.modifiers.prismSurgeSec);
    }
    this.drone.shield = Math.min(this.drone.maxShield, this.drone.shield + 10 + this.modifiers.prismShieldBonus);
    this.hitStopTimer = Math.max(this.hitStopTimer, 0.028);
    this.camera.shake = Math.max(this.camera.shake, 7.5);

    const color = sliced ? '#ff3cac' : '#ffd166';
    this.spawnRing(p.pos, p.radius * 4.2, color, 0.36);
    this.spawnRing(p.pos, p.radius * 2.5, '#38e8ff', 0.24);
    this.spawnBurst(p.pos, 26, color, 380);
    this.spawnBurst(p.pos, 14, '#38e8ff', 280);
    this.spawnText(
      { x: p.pos.x, y: p.pos.y - p.radius - 12 },
      sliced ? `TETHER SLICE! +${pts}` : `PRISM SMASH! +${pts}`,
      color,
      1.1
    );
    this.callbacks.onPrismShatter?.(sliced);
  }

  private resolveBumpers(): void {
    const surgeCap = this.tuning.surgeSpeed + this.modifiers.surgeSpeedBonus;
    for (const b of this.bumpers) {
      const dx = this.drone.pos.x - b.pos.x;
      const dy = this.drone.pos.y - b.pos.y;
      const minDist = this.drone.radius + b.radius;
      const dSq = dx * dx + dy * dy;

      if (dSq < minDist * minDist) {
        const d = Math.sqrt(dSq) || 0.001;
        const nx = dx / d;
        const ny = dy / d;

        // Push drone out cleanly
        this.drone.pos.x = b.pos.x + nx * (minDist + 1);
        this.drone.pos.y = b.pos.y + ny * (minDist + 1);

        // Detach tether on bumper strike for crisp pinball ricochet
        this.drone.tether = null;

        const speed = len(this.drone.vel);
        const reflected = reflect(this.drone.vel, { x: nx, y: ny });
        const outDir = normalize(add(reflected, scale({ x: nx, y: ny }, speed * 0.35)));
        const newSpeed = clamp(speed + this.tuning.bumperKick, this.tuning.launchSpeed, surgeCap);

        this.drone.vel = scale(outDir, newSpeed);
        b.hitFlash = 1;
        this.score += Math.round(50 * this.modifiers.scoreMult);
        this.hitStopTimer = 0.022;
        this.camera.shake = Math.max(this.camera.shake, 6);
        this.spawnRing(b.pos, b.radius + 54, '#ff3cac', 0.25);
        this.spawnBurst({ x: b.pos.x + nx * b.radius, y: b.pos.y + ny * b.radius }, 14, '#ff3cac', 320);
        this.callbacks.onBumper?.(newSpeed);
      }
    }
  }

  private resolveWalls(): void {
    const surgeCap = this.tuning.surgeSpeed + this.modifiers.surgeSpeedBonus;
    for (const w of this.walls) {
      const cp = closestPointOnSegment(this.drone.pos, w.a, w.b);
      const r = this.drone.radius;
      if (cp.distSq < r * r) {
        const d = Math.sqrt(cp.distSq) || 0.001;
        const nx = (this.drone.pos.x - cp.point.x) / d;
        const ny = (this.drone.pos.y - cp.point.y) / d;

        // Resolve overlap
        this.drone.pos.x = cp.point.x + nx * (r + 1.2);
        this.drone.pos.y = cp.point.y + ny * (r + 1.2);

        // Bounce velocity if moving into the wall
        const vn = dot(this.drone.vel, { x: nx, y: ny });
        if (vn < 0) {
          const bounced = reflect(this.drone.vel, { x: nx, y: ny });
          const speed = clamp(len(bounced) * (w.kind === 'safe' ? 1.02 : 0.92), this.tuning.minSpeed, surgeCap);
          this.drone.vel = scale(normalize(bounced), speed);
        }

        // Release tether on wall impact so drone never clips through geometry
        if (this.drone.tether) {
          this.drone.tether = null;
        }

        if (w.kind === 'hazard') {
          this.handleHazardHit(cp.point);
        } else {
          this.spawnBurst(cp.point, 7, '#38e8ff', 170);
          this.camera.shake = Math.max(this.camera.shake, 2.2);
          this.callbacks.onWallBounce?.(false);
        }
      }
    }
  }

  private handleHazardHit(hitPoint: Vec2): void {
    if (this.drone.invulnTimer > 0) return;

    this.combo = 0;
    this.comboTimer = 0;
    this.damageTaken += 50;
    this.drone.shield = Math.max(0, this.drone.shield - 50);
    this.drone.invulnTimer = 0.65;
    this.camera.shake = 12;
    this.hitStopTimer = 0.045;
    this.spawnRing(hitPoint, 95, '#ff3b5c', 0.3);
    this.spawnBurst(hitPoint, 22, '#ff3b5c', 340);

    if (this.drone.shield <= 0) {
      if (this.aegisChargesLeft > 0) {
        this.aegisChargesLeft -= 1;
        this.drone.shield = Math.min(this.drone.maxShield, 40);
        this.drone.invulnTimer = 1.8;
        this.spawnRing(this.drone.pos, 220, '#ffd93d', 0.45);
        this.spawnBurst(this.drone.pos, 32, '#ffd93d', 420);
        this.spawnText(this.drone.pos, 'CLAY AEGIS!', '#ffd93d', 1.25);
        this.callbacks.onAegisSave?.();
        return;
      }

      if (this.endlessMode) {
        this.drone.alive = false;
        this.status = 'gameover';
        this.spawnRing(this.drone.pos, 180, '#ff3b5c', 0.45);
        this.spawnBurst(this.drone.pos, 40, '#ff3b5c', 480);
        this.spawnText(this.drone.pos, 'RUN ENDED', '#ff3b5c', 1.25);
        this.callbacks.onDeath?.();
        return;
      }

      this.drone.alive = false;
      this.status = 'respawning';
      this.respawnTimer = 0.42;
      this.spawnRing(this.drone.pos, 160, '#ff3b5c', 0.4);
      this.spawnBurst(this.drone.pos, 36, '#ff3b5c', 450);
      this.spawnText(this.drone.pos, 'HULL SHATTERED', '#ff3b5c', 1.15);
      this.callbacks.onDeath?.();
    } else {
      this.spawnText(this.drone.pos, '-50 SHIELD', '#ff3b5c', 1.0);
      this.callbacks.onWallBounce?.(true);
    }
  }

  public getEffectiveMagnetRange(): number {
    return this.drone.magnetTimer > 0 ? 320 + this.modifiers.magnetRangeBonus : 0;
  }

  private collectMagnets(): void {
    for (const m of this.magnets) {
      if (m.collected) continue;
      if (dist(this.drone.pos, m.pos) <= this.drone.radius + m.radius + 14) {
        m.collected = true;
        this.timeSinceProgress = 0;
        const dur = m.durationSec + this.modifiers.magnetDurationBonusSec;
        this.drone.magnetTimer = Math.max(this.drone.magnetTimer, dur);
        this.drone.magnetMaxDuration = Math.max(this.drone.magnetMaxDuration, dur);
        this.score += Math.round(75 * this.modifiers.scoreMult);
        this.camera.shake = Math.max(this.camera.shake, 4.5);
        this.spawnRing(m.pos, 320 + this.modifiers.magnetRangeBonus, '#ff3cac', 0.42);
        this.spawnRing(m.pos, 160, '#ffd93d', 0.28);
        this.spawnBurst(m.pos, 20, '#ff3cac', 320);
        this.spawnText(
          { x: m.pos.x, y: m.pos.y - m.radius - 14 },
          'MAGNET BOOST! +75',
          '#ff3cac',
          1.1
        );
        this.callbacks.onMagnetPickup?.();
      }
    }
  }

  private collectShards(dt: number): void {
    const magnetRange = this.getEffectiveMagnetRange();
    const pickupDist = this.drone.radius + 26;
    const droneSpeed = len(this.drone.vel);
    const normBase = Math.max(320, 320 + this.modifiers.magnetRangeBonus);

    for (const s of this.shards) {
      if (s.collected) continue;
      const d = dist(this.drone.pos, s.pos);
      if (d <= pickupDist) {
        this.grantShard(s);
        continue;
      }
      if (!s.magnetized && magnetRange > 0 && d <= magnetRange) {
        s.magnetized = true;
        s.magnetSpeed = Math.max(droneSpeed * 1.15, 780);
      }
      if (s.magnetized) {
        // Accelerate strongly as the star closes in so even at surge speed it always reaches the plane
        const closeness = 1 - clamp(d / normBase, 0, 1);
        const accel = 1800 + closeness * 2400;
        const minChaseSpeed = droneSpeed + 420 + closeness * 680;
        s.magnetSpeed = Math.max((s.magnetSpeed ?? 780) + accel * dt, minChaseSpeed);
        const stepDist = s.magnetSpeed * dt;
        if (stepDist >= d - pickupDist) {
          this.grantShard(s);
        } else {
          const pull = normalize(sub(this.drone.pos, s.pos));
          s.pos.x += pull.x * stepDist;
          s.pos.y += pull.y * stepDist;
        }
      }
    }
  }

  private grantShard(s: Shard): void {
    s.collected = true;
    this.timeSinceProgress = 0;
    this.combo += 1;
    if (this.combo > this.maxCombo) this.maxCombo = this.combo;
    this.comboTimer = Math.max(this.comboTimer, 2.6 + this.modifiers.comboTimerBonusSec);

    const mult = 1 + Math.floor(this.combo / 5) * 0.5;
    const pts = Math.round(s.value * mult * this.modifiers.scoreMult);
    this.score += pts;

    if (this.modifiers.starSiphonInterval > 0) {
      this.starsSinceSiphon += 1;
      if (this.starsSinceSiphon >= this.modifiers.starSiphonInterval) {
        this.starsSinceSiphon = 0;
        this.drone.shield = Math.min(this.drone.maxShield, this.drone.shield + 10);
        this.spawnText(this.drone.pos, '+10 SHIELD', '#7dffb3', 1.0);
      }
    }

    this.spawnBurst(s.pos, 8, s.color, 180);
    if (this.combo > 0 && this.combo % 5 === 0) {
      this.spawnText(s.pos, `${this.combo}x COMBO! +${pts}`, '#ff3cac', 1.05);
    }
    this.callbacks.onShard?.(this.combo);
  }

  private updateRecoveryTarget(dt: number): void {
    if (this.status !== 'playing' || this.remainingShards() === 0) {
      this.recoveryUrgency = 0;
      this.recoveryTarget = null;
      return;
    }

    this.timeSinceProgress += dt;

    // Find nearest uncollected shard
    let targetShard: Shard | null = null;
    let nearestShardDist = Infinity;
    for (const s of this.shards) {
      if (s.collected) continue;
      const d = dist(this.drone.pos, s.pos);
      if (d < nearestShardDist) {
        nearestShardDist = d;
        targetShard = s;
      }
    }

    if (!targetShard) {
      this.recoveryUrgency = 0;
      this.recoveryTarget = null;
      return;
    }

    const needsGuidance = this.timeSinceProgress >= 2.8 || nearestShardDist > 520;
    const backOnTrack = this.timeSinceProgress < 1.2 && nearestShardDist <= 480;

    if (needsGuidance) {
      this.recoveryUrgency = clamp(this.recoveryUrgency + dt / 1.5, 0, 1);
    } else if (backOnTrack) {
      this.recoveryUrgency = clamp(this.recoveryUrgency - dt / 0.35, 0, 1);
    } else {
      this.recoveryUrgency = clamp(this.recoveryUrgency - dt / 0.6, 0, 1);
    }

    if (this.recoveryUrgency <= 0.001) {
      this.recoveryTarget = null;
      return;
    }

    // 1. Prefer a nearby Mag-Rail entry that carries the drone closer to the target shard
    if (!this.drone.railRide) {
      let bestRailEntry: Vec2 | null = null;
      let bestEntryDist = Infinity;
      for (const rail of this.magRails) {
        if (rail.points.length < 2) continue;
        const entry = rail.points[0];
        const exit = rail.points[rail.points.length - 1];
        const entryDist = dist(this.drone.pos, entry);
        if (entryDist <= 780 && entryDist > 40) {
          const exitToShard = dist(exit, targetShard.pos);
          if (exitToShard < nearestShardDist - 40 || exitToShard <= 520) {
            if (entryDist < bestEntryDist) {
              bestEntryDist = entryDist;
              bestRailEntry = entry;
            }
          }
        }
      }

      if (bestRailEntry) {
        this.recoveryTarget = {
          pos: { ...bestRailEntry },
          kind: 'rail',
          label: 'RAIL',
          urgency: this.recoveryUrgency,
        };
        return;
      }
    }

    // 2. Otherwise check if an anchor hub bridges a long gap between drone and targetShard
    const toShardDir = normalize(sub(targetShard.pos, this.drone.pos));
    let bestHub: Hub | null = null;
    let bestHubScore = Infinity;
    if (nearestShardDist > 680) {
      for (const hub of this.hubs) {
        if (this.drone.tether && this.drone.tether.hubId === hub.id) continue;
        const hubDist = dist(this.drone.pos, hub.pos);
        if (hubDist <= 650 && hubDist >= 110) {
          const hubToShard = dist(hub.pos, targetShard.pos);
          const toHubDir = normalize(sub(hub.pos, this.drone.pos));
          if (hubToShard < nearestShardDist - 150 && dot(toHubDir, toShardDir) > 0.45) {
            if (hubDist < bestHubScore) {
              bestHubScore = hubDist;
              bestHub = hub;
            }
          }
        }
      }
    }

    if (bestHub) {
      this.recoveryTarget = {
        pos: { ...bestHub.pos },
        kind: 'hub',
        label: 'TRACK',
        urgency: this.recoveryUrgency,
      };
      return;
    }

    // 3. Direct guidance back onto the nearest uncollected shard on the golden track
    this.recoveryTarget = {
      pos: { ...targetShard.pos },
      kind: 'shard',
      label: 'TRACK',
      urgency: this.recoveryUrgency,
    };
  }

  private updateTrail(dt: number): void {
    this.drone.trail.push({
      x: this.drone.pos.x,
      y: this.drone.pos.y,
      age: 0,
      surge: this.drone.surgeTimer > 0,
    });
    for (let i = this.drone.trail.length - 1; i >= 0; i--) {
      this.drone.trail[i].age += dt;
      if (this.drone.trail[i].age > 0.32) {
        this.drone.trail.splice(i, 1);
      }
    }
  }

  private updateCamera(dt: number): void {
    const tetheredHub = this.drone.tether
      ? this.hubs.find((h) => h.id === this.drone.tether!.hubId) ?? null
      : null;

    if (tetheredHub) {
      // Lock camera squarely onto the hub while orbiting so the ring and exit paths stay rock-steady
      this.camera.x = lerp(this.camera.x, tetheredHub.pos.x, 1 - Math.exp(-9.0 * dt));
      this.camera.y = lerp(this.camera.y, tetheredHub.pos.y, 1 - Math.exp(-9.0 * dt));
      this.camera.zoom = lerp(this.camera.zoom, 0.72, 1 - Math.exp(-5.0 * dt));
      this.camera.shake = Math.max(0, this.camera.shake - dt * 26);
      return;
    }

    const speed = len(this.drone.vel);
    const lookX = this.drone.vel.x * this.tuning.cameraLookAhead;
    const lookY = this.drone.vel.y * this.tuning.cameraLookAhead;

    const targetX = this.drone.pos.x + lookX;
    const targetY = this.drone.pos.y + lookY;

    this.camera.x = lerp(this.camera.x, targetX, 1 - Math.exp(-7.5 * dt));
    this.camera.y = lerp(this.camera.y, targetY, 1 - Math.exp(-7.5 * dt));

    // Smoothly zoom out as speed rises for clear far-ahead visibility across open arenas
    const speedRatio = clamp((speed - this.tuning.minSpeed) / (this.tuning.surgeSpeed - this.tuning.minSpeed), 0, 1);
    const targetZoom = this.status === 'ready' ? 0.85 : lerp(0.86, 0.54, speedRatio);
    this.camera.zoom = lerp(this.camera.zoom, targetZoom, 1 - Math.exp(-4.0 * dt));

    this.camera.shake = Math.max(0, this.camera.shake - dt * 26);
  }

  private updateSightline(): void {
    let dir: Vec2;
    if (this.status === 'ready') {
      dir = { x: Math.cos(this.launchAimAngle), y: Math.sin(this.launchAimAngle) };
    } else {
      dir = normalize(this.drone.vel);
    }

    const maxPrimary = this.drone.tether ? 820 : 480;
    const hit = this.castRay(this.drone.pos, dir, maxPrimary);

    if (!hit) {
      this.sightline = {
        origin: { ...this.drone.pos },
        end: add(this.drone.pos, scale(dir, maxPrimary)),
        bounceEnd: null,
        hitKind: 'none',
        apex: Boolean(this.drone.tether?.apexReady),
      };
      return;
    }

    // Modern upgrade: show first bounce reflection on safe walls and bumpers!
    let bounceEnd: Vec2 | null = null;
    if (hit.kind !== 'hazard') {
      const refl = normalize(reflect(dir, hit.normal));
      const bounceDist = 260;
      const hit2 = this.castRay(hit.point, refl, bounceDist);
      bounceEnd = hit2 ? hit2.point : add(hit.point, scale(refl, bounceDist));
    }

    this.sightline = {
      origin: { ...this.drone.pos },
      end: hit.point,
      bounceEnd,
      hitKind: hit.kind,
      apex: Boolean(this.drone.tether?.apexReady),
    };
  }

  private stageHasUncollectedStars(stage: DesiredPathStage): boolean {
    if (stage.kind === 'hub') {
      const h = this.hubs.find((hub) => hub.id === stage.hubId);
      if (!h) return false;
      const r = h.orbitRadius ?? 165;
      for (const s of this.shards) {
        if (s.collected) continue;
        if (Math.abs(dist(s.pos, h.pos) - r) <= 42) {
          return true;
        }
      }
      return false;
    }

    const rail = this.magRails.find((r) => r.id === stage.railId);
    if (!rail || rail.points.length < 2) return false;
    for (const s of this.shards) {
      if (s.collected) continue;
      for (let i = 0; i < rail.points.length - 1; i++) {
        if (closestPointOnSegment(s.pos, rail.points[i], rail.points[i + 1]).distSq <= 54 * 54) {
          return true;
        }
      }
    }
    return false;
  }

  private segmentHasUncollectedStars(a: Vec2, b: Vec2, tol = 52): boolean {
    const tolSq = tol * tol;
    for (const s of this.shards) {
      if (s.collected) continue;
      if (closestPointOnSegment(s.pos, a, b).distSq <= tolSq) {
        return true;
      }
    }
    return false;
  }

  private computeTangentToStage(
    hub: Hub,
    orbitR: number,
    dir: 1 | -1,
    nextStage: DesiredPathStage
  ): {
    releasePoint: Vec2;
    releaseAngle: number;
    releaseDir: Vec2;
    targetPoint: Vec2;
    targetLabel: string;
  } | null {
    if (nextStage.kind === 'hub') {
      const nextHub = this.hubs.find((h) => h.id === nextStage.hubId);
      if (!nextHub) return null;
      const nextR = nextHub.orbitRadius ?? 165;
      const tan =
        computeHubToHubTangent(hub.pos, orbitR, dir, nextHub.pos, nextR, nextStage.dir) ??
        computeHubToHubTangent(hub.pos, orbitR, dir, nextHub.pos, nextR, (nextStage.dir === 1 ? -1 : 1)) ??
        computeHubToPointTangent(hub.pos, orbitR, dir, nextHub.pos);
      if (!tan) return null;
      return {
        releasePoint: tan.releasePoint,
        releaseAngle: tan.releaseAngle,
        releaseDir: tan.releaseDir,
        targetPoint: tan.arrivalPoint,
        targetLabel: nextStage.label ?? 'NEXT HUB',
      };
    }

    const rail = this.magRails.find((r) => r.id === nextStage.railId);
    if (!rail || rail.points.length < 2) return null;
    const tan = computeHubToPointTangent(hub.pos, orbitR, dir, rail.points[0]);
    if (!tan) return null;
    return {
      releasePoint: tan.releasePoint,
      releaseAngle: tan.releaseAngle,
      releaseDir: tan.releaseDir,
      targetPoint: tan.arrivalPoint,
      targetLabel: nextStage.label ?? 'MAG-RAIL',
    };
  }

  private updateReleaseGuidance(): void {
    const tether = this.drone.tether;
    if (!tether || !this.drone.alive || this.status !== 'playing') {
      this.releaseGuidance = null;
      this.prevReleaseInWindow = false;
      return;
    }

    const hub = this.hubs.find((h) => h.id === tether.hubId);
    if (!hub) {
      this.releaseGuidance = null;
      this.prevReleaseInWindow = false;
      return;
    }

    const hubOrbitR = hub.orbitRadius ?? tether.targetRadius;
    let remainingHubStars = 0;
    for (const s of this.shards) {
      if (s.collected) continue;
      const d = dist(s.pos, hub.pos);
      if (Math.abs(d - hubOrbitR) <= 38 && d <= hubOrbitR + 45) {
        remainingHubStars++;
      }
    }
    const finishHubStarsFirst = remainingHubStars > 0;

    type ExitCandidate = {
      releasePoint: Vec2;
      releaseAngle: number;
      releaseDir: Vec2;
      targetPoint: Vec2;
      targetLabel: string;
    };
    let bestExit: ExitCandidate | null = null;

    // Priority 1: follow arena.flowStages
    const stages = this.arena.flowStages;
    if (stages && stages.length >= 2) {
      let fallbackExit: ExitCandidate | null = null;
      for (let i = 0; i < stages.length - 1; i++) {
        const st = stages[i];
        if (st.kind !== 'hub' || st.hubId !== hub.id) continue;
        const nextSt = stages[i + 1];
        const candidate = this.computeTangentToStage(hub, tether.radius, tether.angularDir, nextSt);
        if (!candidate) continue;
        if (!fallbackExit) fallbackExit = candidate;
        if (
          this.stageHasUncollectedStars(nextSt) ||
          this.segmentHasUncollectedStars(candidate.releasePoint, candidate.targetPoint, 52)
        ) {
          bestExit = candidate;
          break;
        }
      }

      if (!bestExit) {
        for (let i = 0; i < stages.length; i++) {
          const st = stages[i];
          if (st.kind === 'hub' && st.hubId === hub.id) continue;
          if (!this.stageHasUncollectedStars(st)) continue;
          const candidate = this.computeTangentToStage(hub, tether.radius, tether.angularDir, st);
          if (candidate) {
            bestExit = candidate;
            break;
          }
        }
      }

      if (!bestExit) {
        bestExit = fallbackExit;
      }
    }

    // Priority 2: nearest uncollected star outside current hub orbit (custom arenas / cleanup)
    if (!bestExit) {
      let nearestShard: Shard | null = null;
      let nearestDist = Infinity;
      for (const s of this.shards) {
        if (s.collected) continue;
        const d = dist(s.pos, hub.pos);
        if (d > tether.radius + 48 && d < nearestDist) {
          nearestDist = d;
          nearestShard = s;
        }
      }

      if (nearestShard) {
        // Check if it belongs to another hub orbit
        const otherHub = this.hubs.find(
          (h) => h.id !== hub.id && Math.abs(dist(nearestShard!.pos, h.pos) - (h.orbitRadius ?? 165)) <= 42
        );
        if (otherHub) {
          const nextR = otherHub.orbitRadius ?? 165;
          const tan =
            computeHubToHubTangent(hub.pos, tether.radius, tether.angularDir, otherHub.pos, nextR, 1) ??
            computeHubToHubTangent(hub.pos, tether.radius, tether.angularDir, otherHub.pos, nextR, -1) ??
            computeHubToPointTangent(hub.pos, tether.radius, tether.angularDir, nearestShard.pos);
          if (tan) {
            bestExit = {
              releasePoint: tan.releasePoint,
              releaseAngle: tan.releaseAngle,
              releaseDir: tan.releaseDir,
              targetPoint: tan.arrivalPoint,
              targetLabel: 'NEXT HUB',
            };
          }
        } else {
          // Check if it belongs to a rail
          const targetRail = this.magRails.find((rail) => {
            for (let i = 0; i < rail.points.length - 1; i++) {
              if (closestPointOnSegment(nearestShard!.pos, rail.points[i], rail.points[i + 1]).distSq <= 54 * 54) {
                return true;
              }
            }
            return false;
          });
          const aimPt = targetRail ? targetRail.points[0] : nearestShard.pos;
          const tan = computeHubToPointTangent(hub.pos, tether.radius, tether.angularDir, aimPt);
          if (tan) {
            bestExit = {
              releasePoint: tan.releasePoint,
              releaseAngle: tan.releaseAngle,
              releaseDir: tan.releaseDir,
              targetPoint: tan.arrivalPoint,
              targetLabel: targetRail ? 'MAG-RAIL' : 'STARS',
            };
          }
        }
      }
    }

    if (!bestExit) {
      this.releaseGuidance = null;
      this.prevReleaseInWindow = false;
      return;
    }

    const signedErr = wrapAngle(bestExit.releaseAngle - tether.angle);
    const forwardRad = wrapPositiveAngle((bestExit.releaseAngle - tether.angle) * tether.angularDir);
    const windowRad = ((15 + this.modifiers.releaseWindowBonusDeg) * Math.PI) / 180;
    const approachRad = ((75 + this.modifiers.releaseWindowBonusDeg) * Math.PI) / 180;
    const inWindow = Math.abs(signedErr) <= windowRad;
    const readiness = inWindow
      ? 1
      : forwardRad <= approachRad
      ? clamp(1 - (forwardRad - windowRad) / (approachRad - windowRad), 0, 0.95)
      : 0;

    this.releaseGuidance = {
      hubId: hub.id,
      releasePoint: bestExit.releasePoint,
      releaseAngle: bestExit.releaseAngle,
      releaseDir: bestExit.releaseDir,
      targetPoint: bestExit.targetPoint,
      targetLabel: bestExit.targetLabel,
      angleToReleaseRad: signedErr,
      inWindow,
      readiness,
      finishHubStarsFirst,
      remainingHubStars,
    };

    const activeCue = inWindow && !finishHubStarsFirst;
    if (activeCue && !this.prevReleaseInWindow) {
      this.callbacks.onReleaseWindowEnter?.();
    }
    this.prevReleaseInWindow = activeCue;
  }

  private castRay(origin: Vec2, dir: Vec2, maxDist: number): RayHit | null {
    let closest: RayHit | null = null;

    for (const w of this.walls) {
      const hit = raycastSegment(origin, dir, w.a, w.b, closest ? closest.t : maxDist, w.kind);
      if (hit && (!closest || hit.t < closest.t)) {
        closest = hit;
      }
    }

    for (const b of this.bumpers) {
      const hit = raycastCircle(origin, dir, b.pos, b.radius + this.drone.radius * 0.5, closest ? closest.t : maxDist);
      if (hit && (!closest || hit.t < closest.t)) {
        closest = hit;
      }
    }

    return closest;
  }

  private updateParticles(dt: number): void {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.particles.splice(i, 1);
        continue;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= 0.96;
      p.vy *= 0.96;
    }
  }

  private updateRings(dt: number): void {
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i];
      r.life -= dt;
      if (r.life <= 0) {
        this.rings.splice(i, 1);
        continue;
      }
      const progress = 1 - r.life / r.maxLife;
      r.radius = lerp(12, r.maxRadius, 1 - Math.pow(1 - progress, 3));
    }
  }

  private updateTexts(dt: number): void {
    for (let i = this.texts.length - 1; i >= 0; i--) {
      const t = this.texts[i];
      t.life -= dt;
      t.y -= 36 * dt;
      if (t.life <= 0) {
        this.texts.splice(i, 1);
      }
    }
  }

  private spawnBurst(pos: Vec2, count: number, color: string, maxSpeed: number): void {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 40 + Math.random() * maxSpeed;
      const life = 0.22 + Math.random() * 0.34;
      this.particles.push({
        x: pos.x,
        y: pos.y,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd,
        life,
        maxLife: life,
        size: 1.8 + Math.random() * 2.8,
        color,
      });
    }
  }

  private spawnRing(pos: Vec2, maxRadius: number, color: string, duration: number): void {
    this.rings.push({
      x: pos.x,
      y: pos.y,
      radius: 12,
      maxRadius,
      life: duration,
      maxLife: duration,
      color,
    });
  }

  private spawnText(pos: Vec2, text: string, color: string, scale = 1): void {
    this.texts.push({
      x: pos.x,
      y: pos.y,
      text,
      color,
      life: 0.9,
      maxLife: 0.9,
      scale,
    });
  }

  private getHubColor(type: Hub['type']): string {
    if (type === 'capacitor') return '#ffd166';
    if (type === 'elastic') return '#ff3cac';
    return '#38e8ff';
  }
}
