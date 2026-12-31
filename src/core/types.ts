import type { Vec2 } from './math';

export type HubType = 'standard' | 'capacitor' | 'elastic';
export type WallKind = 'safe' | 'hazard';
export type ThemeId = 'clay-world';

export interface TuningConfig {
  minSpeed: number;
  maxSpeed: number;
  surgeSpeed: number;
  launchSpeed: number;
  latchRange: number;
  minOrbitRadius: number;
  maxAngularSpeed: number;
  reelRate: number;
  reelAccel: number;
  apexThresholdDeg: number;
  apexBoostMult: number;
  bumperKick: number;
  cameraLookAhead: number;
}

export const DEFAULT_TUNING: TuningConfig = {
  minSpeed: 360,
  maxSpeed: 1040,
  surgeSpeed: 1450,
  launchSpeed: 640,
  latchRange: 340,
  minOrbitRadius: 86,
  maxAngularSpeed: 5.2,
  reelRate: 195,
  reelAccel: 440,
  apexThresholdDeg: 115,
  apexBoostMult: 1.32,
  bumperKick: 185,
  cameraLookAhead: 0.34,
};

export interface Hub {
  id: string;
  pos: Vec2;
  radius: number;
  latchRadius: number;
  orbitRadius?: number;
  type: HubType;
  charge: number; // 0..1 for capacitor hubs
  pulseAnim: number;
}

export interface WallSegment {
  a: Vec2;
  b: Vec2;
  kind: WallKind;
  spikeSide?: 1 | -1; // Direction spikes point on hazard walls
}

export interface Bumper {
  id: string;
  pos: Vec2;
  radius: number;
  hitFlash: number;
}

export interface MagRail {
  id: string;
  points: Vec2[];
  boostSpeed: number;
  width: number;
  color?: string;
}

export interface BoostRing {
  id: string;
  pos: Vec2;
  angle: number;
  radius: number;
  boostSpeed: number;
  cooldown: number;
}

export interface PrismTarget {
  id: string;
  pos: Vec2;
  radius: number;
  destroyed: boolean;
  hitFlash: number;
}

export interface Shard {
  id: string;
  pos: Vec2;
  color: string;
  collected: boolean;
  collectAnim: number;
  value: number;
  magnetized?: boolean;
  magnetSpeed?: number;
}

export interface GuideChevron {
  pos: Vec2;
  angle: number;
}

export interface TrailPoint {
  x: number;
  y: number;
  age: number;
  surge: boolean;
}

export interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  color: string;
}

export interface PulseRing {
  x: number;
  y: number;
  radius: number;
  maxRadius: number;
  life: number;
  maxLife: number;
  color: string;
}

export interface FloatingText {
  x: number;
  y: number;
  text: string;
  color: string;
  life: number;
  maxLife: number;
  scale: number;
}

export interface TetherState {
  hubId: string;
  angle: number;
  radius: number;
  targetRadius: number;
  angularDir: 1 | -1;
  orbitAccumRad: number;
  apexReady: boolean;
  reeling: boolean;
  elasticStretch: number;
  storedSpeed: number;
}

export interface RecoveryTarget {
  pos: Vec2;
  kind: 'rail' | 'hub' | 'shard';
  label: string;
  urgency: number;
}

export interface RailRideState {
  railId: string;
  segIndex: number;
  t: number;
  speed: number;
  overclocked: boolean;
}

export interface MagnetPickup {
  id: string;
  pos: Vec2;
  radius: number;
  durationSec: number;
  collected: boolean;
}

export interface DroneState {
  pos: Vec2;
  vel: Vec2;
  radius: number;
  shield: number;
  maxShield: number;
  invulnTimer: number;
  surgeTimer: number;
  magnetTimer: number;
  magnetMaxDuration: number;
  pulseCooldown: number;
  pulseMaxCooldown: number;
  tether: TetherState | null;
  railRide: RailRideState | null;
  railCooldown: number;
  trail: TrailPoint[];
  alive: boolean;
}

export interface SightlinePreview {
  origin: Vec2;
  end: Vec2;
  bounceEnd: Vec2 | null;
  hitKind: 'none' | 'safe' | 'hazard' | 'bumper';
  apex: boolean;
}

export type DesiredPathStage =
  | {
      kind: 'hub';
      hubId: string;
      dir: 1 | -1;
      entryAngle: number;
      exitAngle: number;
      label?: string;
      fullOrbit?: boolean;
    }
  | {
      kind: 'rail';
      railId: string;
      label?: string;
    };

export interface ReleaseGuidance {
  hubId: string;
  releasePoint: Vec2;
  releaseAngle: number;
  releaseDir: Vec2;
  targetPoint: Vec2;
  targetLabel: string;
  angleToReleaseRad: number;
  inWindow: boolean;
  readiness: number;
  finishHubStarsFirst: boolean;
  remainingHubStars: number;
}

export interface ArenaDefinition {
  id: string;
  name: string;
  subtitle: string;
  themeId?: ThemeId;
  bounds: { minX: number; minY: number; maxX: number; maxY: number };
  spawn: Vec2;
  spawnAngle: number;
  parTimeSec: number;
  hubs: Omit<Hub, 'charge' | 'pulseAnim'>[];
  walls: WallSegment[];
  bumpers: Omit<Bumper, 'hitFlash'>[];
  magRails: MagRail[];
  boostRings: Omit<BoostRing, 'cooldown'>[];
  prisms: Omit<PrismTarget, 'destroyed' | 'hitFlash'>[];
  magnets?: Omit<MagnetPickup, 'collected'>[];
  shards: Omit<Shard, 'collected' | 'collectAnim' | 'magnetized' | 'magnetSpeed'>[];
  guides: GuideChevron[];
  flowPath?: Vec2[];
  flowStages?: DesiredPathStage[];
}

export interface InputState {
  primaryHeld: boolean;
  secondaryHeld: boolean;
  secondaryJustPressed: boolean;
  mouseWorld: Vec2;
  hasMouseMoved: boolean;
}

export type PhaseStatus = 'ready' | 'playing' | 'cleared' | 'respawning' | 'gameover';

export interface RunModifiers {
  maxShieldBonus: number;
  latchRangeBonus: number;
  releaseWindowBonusDeg: number;
  apexBoostBonus: number;
  surgeSpeedBonus: number;
  cruiseSpeedMult: number;
  comboTimerBonusSec: number;
  scoreMult: number;
  pulseCooldownMult: number;
  pulseRadiusBonus: number;
  magnetDurationBonusSec: number;
  magnetRangeBonus: number;
  startSectorMagnetSec: number;
  capacitorChargeMult: number;
  capacitorShieldBonus: number;
  capacitorScoreBonus: number;
  railSpeedMult: number;
  railPassiveVacuumRadius: number;
  railSurgeBonusSec: number;
  starSiphonInterval: number;
  prismSurgeSec: number;
  prismShieldBonus: number;
  prismScoreBonus: number;
  aegisChargesPerSector: number;
  sectorClearHealBonus: number;
}

export const DEFAULT_RUN_MODIFIERS: RunModifiers = {
  maxShieldBonus: 0,
  latchRangeBonus: 0,
  releaseWindowBonusDeg: 0,
  apexBoostBonus: 0,
  surgeSpeedBonus: 0,
  cruiseSpeedMult: 1,
  comboTimerBonusSec: 0,
  scoreMult: 1,
  pulseCooldownMult: 1,
  pulseRadiusBonus: 0,
  magnetDurationBonusSec: 0,
  magnetRangeBonus: 0,
  startSectorMagnetSec: 0,
  capacitorChargeMult: 1,
  capacitorShieldBonus: 0,
  capacitorScoreBonus: 0,
  railSpeedMult: 1,
  railPassiveVacuumRadius: 0,
  railSurgeBonusSec: 0,
  starSiphonInterval: 0,
  prismSurgeSec: 0,
  prismShieldBonus: 0,
  prismScoreBonus: 0,
  aegisChargesPerSector: 0,
  sectorClearHealBonus: 0,
};

export interface SimulationCallbacks {
  onLatch?: (hubType: HubType) => void;
  onRelease?: (apex: boolean, speed: number) => void;
  onReleaseWindowEnter?: () => void;
  onShard?: (combo: number) => void;
  onMagnetPickup?: () => void;
  onBumper?: (speed: number) => void;
  onWallBounce?: (hazard: boolean) => void;
  onPulse?: () => void;
  onCapacitorBurst?: () => void;
  onRailStart?: () => void;
  onRailLaunch?: (overclocked: boolean) => void;
  onBoostRing?: () => void;
  onPrismShatter?: (sliced: boolean) => void;
  onAegisSave?: () => void;
  onDeath?: () => void;
  onClear?: () => void;
}
