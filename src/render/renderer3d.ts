import * as THREE from 'three';
import type { GameSimulation } from '../core/simulation';
import type { Hub, MagRail, ThemeId, WallSegment } from '../core/types';
import { dist, len, type Vec2 } from '../core/math';
import { DEFAULT_THEME_ID, getTheme, type VisualThemeSpec } from '../themes/themes';
import { TOY_ARENAS } from '../levels/arenas';
import type { AssetLoader } from './assetLoader';
import {
  createChevronGeometry as buildChevronGeometry,
  createClayBumpTexture as buildClayBumpTexture,
  createClayChevronGeometry as buildClayChevronGeometry,
  createSoftDotTexture as buildSoftDotTexture,
  disposeObjectTree as disposeThreeSubtree,
  sculptLumpyGeometry as sculptLumpyMeshGeometry,
} from './renderer3dHelpers';

interface HubVisual {
  id: string;
  hub: Hub;
  group: THREE.Group;
  core: THREE.Object3D;
  halo: THREE.Object3D;
  haloMat: THREE.MeshBasicMaterial | THREE.MeshStandardMaterial;
  latchRing: THREE.LineLoop;
  latchMat: THREE.LineDashedMaterial;
  chargeArc?: THREE.Mesh;
  chargeMat?: THREE.MeshBasicMaterial;
  chargeBeads?: THREE.Mesh[];
  lastChargeQuant: number;
  baseColor: THREE.Color;
}

interface BumperVisual {
  id: string;
  group: THREE.Group;
  capGroup: THREE.Group;
  drumMat: THREE.MeshStandardMaterial;
  ringMat: THREE.MeshBasicMaterial | THREE.MeshStandardMaterial;
  innerMat: THREE.MeshBasicMaterial | THREE.MeshStandardMaterial;
  baseRadius: number;
  isClay: boolean;
}

interface RailSample {
  x: number;
  y: number;
  tx: number;
  ty: number;
  angle: number;
}

interface RailVisual {
  id: string;
  rail: MagRail;
  cumLens: number[];
  totalLen: number;
  sideRailMat: THREE.MeshStandardMaterial;
  ribMat: THREE.MeshBasicMaterial | THREE.MeshStandardMaterial;
  chevronMat: THREE.MeshBasicMaterial | THREE.MeshStandardMaterial;
  chevrons: THREE.Mesh[];
  baseColor: THREE.Color;
  overclockColor: THREE.Color;
  defaultChevronColor: THREE.Color;
  isClay: boolean;
}

interface BoostRingVisual {
  id: string;
  group: THREE.Group;
  torusMat: THREE.MeshStandardMaterial;
  innerRing: THREE.Mesh;
  portalMat: THREE.MeshBasicMaterial;
  chevrons: THREE.Mesh[];
  baseRadius: number;
  isClay: boolean;
}

interface PrismVisual {
  id: string;
  group: THREE.Group;
  crystal: THREE.Mesh;
  crystalMat: THREE.MeshStandardMaterial;
  cage: THREE.Object3D;
  cageMat: THREE.LineBasicMaterial | THREE.MeshStandardMaterial;
  baseRadius: number;
  isClay: boolean;
}

interface ShardVisual {
  id: string;
  mesh: THREE.Mesh;
  halo: THREE.Mesh;
  baseX: number;
  baseY: number;
  phase: number;
}

interface MagnetVisual {
  id: string;
  group: THREE.Group;
  body: THREE.Group;
  ring: THREE.Mesh;
  ringMat: THREE.MeshBasicMaterial;
  phase: number;
}

interface GuideVisual {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  phase: number;
}

interface DioramaBody {
  obj: THREE.Object3D;
  baseZ: number;
  rotSpeedX: number;
  rotSpeedY: number;
  rotSpeedZ: number;
  bobAmp: number;
  phase: number;
}

const MAX_TRAIL_VERTS = 160;
const MAX_CLAY_TRAIL_PUFFS = 36;
const MAX_PARTICLES = 600;
const MAX_CLAY_SPLATS = 240;
const MAX_RINGS = 48;
const FOV_DEG = 48;
const CAMERA_TILT_RATIO = 0.23; // Subtle ~13 deg 2.5D perspective angle

export class GameRenderer3D {
  private webgl: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private overlayCtx: CanvasRenderingContext2D;

  private width = 1280;
  private height = 720;

  // Theme state
  private themeOverride: ThemeId | null = null;
  private currentThemeId: ThemeId | null = null;
  private activeTheme: VisualThemeSpec = getTheme(DEFAULT_THEME_ID);

  // Lights
  private ambientLight: THREE.AmbientLight;
  private hemiLight: THREE.HemisphereLight;
  private keyLight: THREE.DirectionalLight;
  private rimLight: THREE.DirectionalLight;
  private droneLight: THREE.PointLight;

  // Math / raycast scratch objects
  private raycaster = new THREE.Raycaster();
  private planeZ0 = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
  private tmpVec3 = new THREE.Vector3();
  private tmpVec3B = new THREE.Vector3();
  private tmpNdc = new THREE.Vector2();
  private tmpColor = new THREE.Color();
  private tmpDummy = new THREE.Object3D();
  private readonly upY = new THREE.Vector3(0, 1, 0);
  private readonly goldColor = new THREE.Color(0xffd166);

  // Smooth camera & drone banking state
  private smoothRoll = 0;
  private droneBank = 0;
  private prevDroneAngle = 0;
  private prevSimTime = 0;

  // Procedural textures & backdrop planes
  private texLoader = new THREE.TextureLoader();
  private backdropTextures: Record<'arena-nebula-1' | 'arena-nebula-2' | 'clay-diorama-1', THREE.Texture>;
  private backdropMesh: THREE.Mesh;
  private backdropMat: THREE.MeshBasicMaterial;
  private starfield: THREE.Points;
  private softDotTex: THREE.CanvasTexture;
  private clayBumpTex: THREE.CanvasTexture;

  // Arena-specific scene container
  private currentArenaRef: GameSimulation['arena'] | null = null;
  private arenaGroup = new THREE.Group();
  private hubVisuals: HubVisual[] = [];
  private bumperVisuals: BumperVisual[] = [];
  private railVisuals: RailVisual[] = [];
  private boostRingVisuals: BoostRingVisual[] = [];
  private prismVisuals: PrismVisual[] = [];
  private magnetVisuals: MagnetVisual[] = [];
  private shardVisuals: ShardVisual[] = [];
  private guideVisuals: GuideVisual[] = [];
  private dioramaBodies: DioramaBody[] = [];
  private flowPathPoints: Vec2[] = [];
  private flowPathCumLens: number[] = [];
  private flowPathTotalLen = 0;
  private flowBeads: THREE.Mesh[] = [];
  private flowBeadMat: THREE.MeshBasicMaterial | null = null;

  // Shared reusable geometries & materials (disposed only in dispose())
  private sharedShardGeo: THREE.OctahedronGeometry;
  private sharedClayShardGeo: THREE.BufferGeometry;
  private sharedShardHaloGeo: THREE.RingGeometry;
  private sharedShardMats = new Map<string, THREE.MeshStandardMaterial>();
  private sharedChevronGeo: THREE.BufferGeometry;
  private sharedClayChevronGeo: THREE.BufferGeometry;
  private sharedGuideGeo: THREE.BufferGeometry;

  // Dynamic drone assembly (dual theme variants: neon & clay)
  private droneGroup = new THREE.Group();
  private droneShip = new THREE.Group();
  private droneShipNeon = new THREE.Group();
  private droneShipClay = new THREE.Group();
  private droneHullMat: THREE.MeshStandardMaterial;
  private droneWingMat: THREE.MeshStandardMaterial;
  private droneCoreMat: THREE.MeshBasicMaterial;
  private droneClayBodyMat: THREE.MeshStandardMaterial;
  private droneClayAccentMat: THREE.MeshStandardMaterial;
  private droneClayFlameMat: THREE.MeshBasicMaterial;
  private droneAuraMat: THREE.MeshBasicMaterial;
  private droneAuraMesh: THREE.Mesh;
  private droneGroundRing: THREE.Mesh;
  private droneGroundRingMat: THREE.MeshBasicMaterial;
  private droneMagnetRing: THREE.Mesh;
  private droneMagnetRingMat: THREE.MeshBasicMaterial;
  private railFlareGroup = new THREE.Group();
  private railFlareMesh: THREE.Mesh;
  private railFlareMat: THREE.MeshBasicMaterial;

  // Dynamic tether beam & orbit arc
  private tetherGroup = new THREE.Group();
  private tetherOuterBeam: THREE.Mesh;
  private tetherOuterMat: THREE.MeshBasicMaterial;
  private tetherInnerBeam: THREE.Mesh;
  private tetherInnerMat: THREE.MeshBasicMaterial;
  private tetherSliceBeam: THREE.Mesh;
  private tetherSliceMat: THREE.MeshBasicMaterial;
  private tetherOrbitGeo: THREE.BufferGeometry;
  private tetherOrbitMat: THREE.LineBasicMaterial;

  // Dynamic sightline
  private sightlineGroup = new THREE.Group();
  private sightMainLine: THREE.Line;
  private sightMainGeo: THREE.BufferGeometry;
  private sightMainMat: THREE.LineDashedMaterial;
  private sightBounceLine: THREE.Line;
  private sightBounceGeo: THREE.BufferGeometry;
  private sightBounceMat: THREE.LineDashedMaterial;
  private sightHitMarker: THREE.Mesh;
  private sightHitMarkerMat: THREE.MeshBasicMaterial;
  private sightHazardCross: THREE.LineSegments;

  // Dynamic 3D velocity ribbon trail (neon) & puffy clay cloud trail (clay)
  private trailMesh: THREE.Mesh;
  private trailGeo: THREE.BufferGeometry;
  private trailPositions: Float32Array;
  private trailColors: Float32Array;
  private clayTrailInst: THREE.InstancedMesh;
  private clayTrailMat: THREE.MeshStandardMaterial;

  // Dynamic 3D shockwave ring pool
  private ringPool: { mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial }[] = [];

  // Dynamic 3D Off-Track Recovery Beacon (at sim.recoveryTarget.pos)
  private recoveryBeaconGroup = new THREE.Group();
  private recoveryOuterRing: THREE.Mesh;
  private recoveryOuterMat: THREE.MeshBasicMaterial;
  private recoveryInnerRing: THREE.Mesh;
  private recoveryInnerMat: THREE.MeshBasicMaterial;

  // Dynamic 3D Personal-Best Ghost Drone
  private ghostGroup = new THREE.Group();
  private ghostMesh: THREE.Mesh;
  private ghostMat: THREE.MeshBasicMaterial;
  private ghostRing: THREE.Mesh;
  private ghostRingMat: THREE.MeshBasicMaterial;

  // Dynamic 3D spark particles (neon) & blobby clay splats (clay)
  private particlePoints: THREE.Points;
  private particleGeo: THREE.BufferGeometry;
  private particlePositions: Float32Array;
  private particleColors: Float32Array;
  private claySplatInst: THREE.InstancedMesh;
  private claySplatMat: THREE.MeshStandardMaterial;

  constructor(
    private canvas3d: HTMLCanvasElement,
    private overlayCanvas: HTMLCanvasElement,
    _assets?: AssetLoader
  ) {
    const ctx2d = overlayCanvas.getContext('2d');
    if (!ctx2d) {
      throw new Error('Could not initialize 2D overlay context');
    }
    this.overlayCtx = ctx2d;

    this.webgl = new THREE.WebGLRenderer({
      canvas: this.canvas3d,
      antialias: true,
      alpha: false,
      powerPreference: 'high-performance',
    });
    this.webgl.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.webgl.toneMapping = THREE.ACESFilmicToneMapping;
    this.webgl.toneMappingExposure = 1.18;
    this.webgl.outputColorSpace = THREE.SRGBColorSpace;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x0d1026);
    this.scene.fog = new THREE.FogExp2(0x111533, 0.00014);

    this.camera = new THREE.PerspectiveCamera(FOV_DEG, 16 / 9, 10, 7500);
    this.camera.position.set(0, -240, 1050);
    this.camera.lookAt(0, 0, 0);

    // Lighting rig (dynamically re-tuned per VisualThemeSpec)
    this.ambientLight = new THREE.AmbientLight(0xfff1d6, 0.36);
    this.scene.add(this.ambientLight);

    this.hemiLight = new THREE.HemisphereLight(0x4558a8, 0x1d1730, 1.15);
    this.scene.add(this.hemiLight);

    this.keyLight = new THREE.DirectionalLight(0xfff1d6, 2.05);
    this.keyLight.position.set(520, 680, 1240);
    this.scene.add(this.keyLight);

    this.rimLight = new THREE.DirectionalLight(0xffbe76, 0.92);
    this.rimLight.position.set(-680, -580, 640);
    this.scene.add(this.rimLight);

    // Calibrated for pixel-scale world units (decay=1 so 50..580px illuminates nearby walls/bumpers/rails)
    this.droneLight = new THREE.PointLight(0xffe3a8, 360, 680, 1.0);
    this.droneLight.position.set(0, 0, 42);
    this.scene.add(this.droneLight);

    // Procedural textures
    this.softDotTex = this.createSoftDotTexture();
    this.clayBumpTex = this.createClayBumpTexture();

    // Shared reusable geometries
    this.sharedShardGeo = new THREE.OctahedronGeometry(9.5, 0);
    this.sharedClayShardGeo = this.sculptLumpyGeometry(new THREE.IcosahedronGeometry(9.2, 1), 0.14, 17);
    this.sharedShardHaloGeo = new THREE.RingGeometry(8, 12.5, 16);
    this.sharedChevronGeo = this.createChevronGeometry(10, 12, 3.2);
    this.sharedClayChevronGeo = this.createClayChevronGeometry(9.5, 11.5, 3.8);
    this.sharedGuideGeo = this.createChevronGeometry(7, 8, 2.2);

    // Deep space backdrops at Z = -480
    this.backdropTextures = {
      'arena-nebula-1': this.loadBackdropTexture('./assets/backgrounds/arena-nebula-1.png'),
      'arena-nebula-2': this.loadBackdropTexture('./assets/backgrounds/arena-nebula-2.png'),
      'clay-diorama-1': this.loadBackdropTexture('./assets/backgrounds/clay-diorama-1.png'),
    };
    this.backdropMat = new THREE.MeshBasicMaterial({
      map: this.backdropTextures['clay-diorama-1'],
      transparent: true,
      opacity: 0.8,
      depthWrite: false,
      fog: false,
    });
    this.backdropMesh = new THREE.Mesh(new THREE.PlaneGeometry(7800, 4900), this.backdropMat);
    this.backdropMesh.position.set(0, 0, -480);
    this.scene.add(this.backdropMesh);

    // Deep 3D floating starfield / cosmic beads across Z = -420 .. -45
    this.starfield = this.createStarfield();
    this.scene.add(this.starfield);

    // Arena container
    this.scene.add(this.arenaGroup);

    // Build dynamic actors & FX
    const droneParts = this.createDroneAssembly();
    this.droneHullMat = droneParts.hullMat;
    this.droneWingMat = droneParts.wingMat;
    this.droneCoreMat = droneParts.coreMat;
    this.droneClayBodyMat = droneParts.clayBodyMat;
    this.droneClayAccentMat = droneParts.clayAccentMat;
    this.droneClayFlameMat = droneParts.clayFlameMat;
    this.droneAuraMat = droneParts.auraMat;
    this.droneAuraMesh = droneParts.auraMesh;
    this.droneGroundRing = droneParts.groundRing;
    this.droneGroundRingMat = droneParts.groundRingMat;
    this.droneMagnetRing = droneParts.magnetRing;
    this.droneMagnetRingMat = droneParts.magnetRingMat;
    this.railFlareMesh = droneParts.railFlareMesh;
    this.railFlareMat = droneParts.railFlareMat;
    this.scene.add(this.droneGroup);

    const tetherParts = this.createTetherVisuals();
    this.tetherOuterBeam = tetherParts.outerBeam;
    this.tetherOuterMat = tetherParts.outerMat;
    this.tetherInnerBeam = tetherParts.innerBeam;
    this.tetherInnerMat = tetherParts.innerMat;
    this.tetherSliceBeam = tetherParts.sliceBeam;
    this.tetherSliceMat = tetherParts.sliceMat;
    this.tetherOrbitGeo = tetherParts.orbitGeo;
    this.tetherOrbitMat = tetherParts.orbitMat;
    this.scene.add(this.tetherGroup);

    const sightParts = this.createSightlineVisuals();
    this.sightMainLine = sightParts.mainLine;
    this.sightMainGeo = sightParts.mainGeo;
    this.sightMainMat = sightParts.mainMat;
    this.sightBounceLine = sightParts.bounceLine;
    this.sightBounceGeo = sightParts.bounceGeo;
    this.sightBounceMat = sightParts.bounceMat;
    this.sightHitMarker = sightParts.hitMarker;
    this.sightHitMarkerMat = sightParts.hitMarkerMat;
    this.sightHazardCross = sightParts.hazardCross;
    this.scene.add(this.sightlineGroup);

    const trailParts = this.createTrailVisuals();
    this.trailMesh = trailParts.mesh;
    this.trailGeo = trailParts.geo;
    this.trailPositions = trailParts.positions;
    this.trailColors = trailParts.colors;
    this.scene.add(this.trailMesh);

    const clayTrailParts = this.createClayTrailVisuals();
    this.clayTrailInst = clayTrailParts.inst;
    this.clayTrailMat = clayTrailParts.mat;
    this.scene.add(this.clayTrailInst);

    this.initRingPool();

    const recoveryParts = this.createRecoveryBeaconVisuals();
    this.recoveryOuterRing = recoveryParts.outerRing;
    this.recoveryOuterMat = recoveryParts.outerMat;
    this.recoveryInnerRing = recoveryParts.innerRing;
    this.recoveryInnerMat = recoveryParts.innerMat;
    this.scene.add(this.recoveryBeaconGroup);

    const ghostParts = this.createGhostVisuals();
    this.ghostMesh = ghostParts.mesh;
    this.ghostMat = ghostParts.mat;
    this.ghostRing = ghostParts.ring;
    this.ghostRingMat = ghostParts.ringMat;
    this.scene.add(this.ghostGroup);

    const particleParts = this.createParticleSystem();
    this.particlePoints = particleParts.points;
    this.particleGeo = particleParts.geo;
    this.particlePositions = particleParts.positions;
    this.particleColors = particleParts.colors;
    this.scene.add(this.particlePoints);

    const claySplatParts = this.createClaySplatSystem();
    this.claySplatInst = claySplatParts.inst;
    this.claySplatMat = claySplatParts.mat;
    this.scene.add(this.claySplatInst);
  }

  public setThemeOverride(themeId: ThemeId | null): void {
    this.themeOverride = themeId;
  }

  public getActiveThemeId(sim?: GameSimulation): ThemeId {
    return this.themeOverride ?? sim?.arena.themeId ?? DEFAULT_THEME_ID;
  }

  public resize(): void {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.width = window.innerWidth;
    this.height = window.innerHeight;

    this.camera.aspect = this.width / Math.max(1, this.height);
    this.camera.updateProjectionMatrix();

    this.webgl.setPixelRatio(dpr);
    this.webgl.setSize(this.width, this.height, false);

    this.overlayCanvas.width = Math.floor(this.width * dpr);
    this.overlayCanvas.height = Math.floor(this.height * dpr);
    this.overlayCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  public screenToWorld(sim: GameSimulation, sx: number, sy: number): { x: number; y: number } {
    this.syncCameraForRaycast(sim);
    this.tmpNdc.set((sx / Math.max(1, this.width)) * 2 - 1, -(sy / Math.max(1, this.height)) * 2 + 1);
    this.raycaster.setFromCamera(this.tmpNdc, this.camera);
    const hit = this.raycaster.ray.intersectPlane(this.planeZ0, this.tmpVec3);
    if (!hit) {
      return { x: sim.camera.x, y: sim.camera.y };
    }
    return { x: hit.x, y: -hit.y };
  }

  public render(sim: GameSimulation): void {
    const targetThemeId = this.getActiveThemeId(sim);
    if (this.currentArenaRef !== sim.arena || this.currentThemeId !== targetThemeId) {
      this.activeTheme = getTheme(targetThemeId);
      this.currentThemeId = targetThemeId;
      this.currentArenaRef = sim.arena;
      this.applyThemeLighting(this.activeTheme);
      this.rebuildArenaGeometry(sim, this.activeTheme);
    }

    const dt = Math.max(0.001, Math.min(0.05, sim.simTime - this.prevSimTime || 1 / 60));
    this.prevSimTime = sim.simTime;

    // Subtle 14fps stepped stop-motion cadence ONLY for decorative idle motion in Clay Cosmos
    const stopFps = this.activeTheme.surface.stopMotionFps;
    const decorTime = stopFps ? Math.floor(sim.simTime * stopFps) / stopFps : sim.simTime;

    this.updateCamera(sim, dt);
    this.updateDiorama(decorTime);
    this.updateHubs(sim, decorTime);
    this.updateBumpers(sim);
    this.updateMagRails(sim);
    this.updateBoostRings(sim, decorTime);
    this.updatePrisms(sim, decorTime);
    this.updateMagnets(sim, decorTime);
    this.updateShards(sim, decorTime);
    this.updateGuides(decorTime);
    this.updateFlowPath(sim);
    this.updateRecoveryBeacon(sim);
    this.updateGhost(sim);
    this.updateDrone(sim, dt);
    this.updateTether(sim);
    this.updateSightline(sim);
    this.updateTrail(sim);
    this.updateRings(sim);
    this.updateParticles(sim);

    this.starfield.rotation.z = decorTime * 0.0022;

    this.webgl.render(this.scene, this.camera);
    this.renderOverlay2D(sim);
  }

  public dispose(): void {
    this.clearArenaGroup();
    this.softDotTex.dispose();
    this.clayBumpTex.dispose();
    this.backdropTextures['arena-nebula-1'].dispose();
    this.backdropTextures['arena-nebula-2'].dispose();
    this.backdropTextures['clay-diorama-1'].dispose();
    this.backdropMesh.geometry.dispose();
    this.backdropMat.dispose();

    this.starfield.geometry.dispose();
    (this.starfield.material as THREE.Material).dispose();

    this.sharedShardGeo.dispose();
    this.sharedClayShardGeo.dispose();
    this.sharedShardHaloGeo.dispose();
    for (const m of this.sharedShardMats.values()) m.dispose();
    this.sharedShardMats.clear();
    this.sharedChevronGeo.dispose();
    this.sharedClayChevronGeo.dispose();
    this.sharedGuideGeo.dispose();

    this.disposeObjectTree(this.droneGroup);
    this.disposeObjectTree(this.tetherGroup);
    this.disposeObjectTree(this.sightlineGroup);
    this.disposeObjectTree(this.recoveryBeaconGroup);
    this.disposeObjectTree(this.ghostGroup);

    this.trailGeo.dispose();
    (this.trailMesh.material as THREE.Material).dispose();
    this.clayTrailInst.geometry.dispose();
    this.clayTrailMat.dispose();

    for (const r of this.ringPool) {
      r.mesh.geometry.dispose();
      r.mat.dispose();
    }
    this.ringPool = [];

    this.particleGeo.dispose();
    (this.particlePoints.material as THREE.Material).dispose();
    this.claySplatInst.geometry.dispose();
    this.claySplatMat.dispose();

    this.webgl.dispose();
  }

  // =========================================================================
  // Theme Lighting & Procedural Clay Material Factory
  // =========================================================================

  private isClayTheme(): boolean {
    return this.activeTheme.materialStyle === 'clay';
  }

  private applyThemeLighting(theme: VisualThemeSpec): void {
    const isClay = theme.materialStyle === 'clay';
    const l = theme.lighting;

    this.scene.background = new THREE.Color(l.skyBg);
    this.scene.fog = new THREE.FogExp2(l.fogColor, isClay ? 0.00013 : 0.00018);

    this.ambientLight.color.set(l.ambientColor);
    this.ambientLight.intensity = isClay ? 0.42 : 0.14;

    this.hemiLight.color.set(l.hemiSkyColor);
    this.hemiLight.groundColor.set(l.hemiGroundColor);
    this.hemiLight.intensity = isClay ? 1.15 : 1.05;

    this.keyLight.color.set(l.keyLightColor);
    this.keyLight.intensity = isClay ? 2.15 : 1.45;

    this.rimLight.color.set(l.rimLightColor);
    this.rimLight.intensity = isClay ? 0.98 : 0.78;

    this.webgl.toneMappingExposure = isClay ? 1.16 : 1.22;

    // Toggle drone & FX visual modes cleanly
    this.droneShipNeon.visible = !isClay;
    this.droneShipClay.visible = isClay;
    this.trailMesh.visible = !isClay;
    this.clayTrailInst.visible = isClay;
    this.particlePoints.visible = !isClay;
    this.claySplatInst.visible = isClay;
    this.droneGroundRingMat.color.set(isClay ? theme.palette.droneBody : '#38e8ff');
    this.droneGroundRingMat.opacity = isClay ? 0.36 : 0.42;
  }

  private createClayMaterial(
    color: string | number,
    opts?: {
      roughness?: number;
      metalness?: number;
      emissive?: string | number;
      emissiveIntensity?: number;
      bumpScale?: number;
      flatShading?: boolean;
      transparent?: boolean;
      opacity?: number;
      side?: THREE.Side;
    }
  ): THREE.MeshStandardMaterial {
    const base = new THREE.Color(color);
    const emissiveCol = opts?.emissive !== undefined ? new THREE.Color(opts.emissive) : base;
    return new THREE.MeshStandardMaterial({
      color: base,
      emissive: emissiveCol,
      emissiveIntensity: opts?.emissiveIntensity ?? 0.14,
      roughness: opts?.roughness ?? this.activeTheme.surface.roughness,
      metalness: opts?.metalness ?? this.activeTheme.surface.metalness,
      bumpMap: this.clayBumpTex,
      bumpScale: opts?.bumpScale ?? this.activeTheme.surface.bumpScale,
      flatShading: opts?.flatShading ?? false,
      transparent: opts?.transparent ?? false,
      opacity: opts?.opacity ?? 1,
      side: opts?.side ?? THREE.FrontSide,
    });
  }

  private createClayBumpTexture(): THREE.CanvasTexture {
    return buildClayBumpTexture();
  }

  private sculptLumpyGeometry(geo: THREE.BufferGeometry, amp: number, seed: number): THREE.BufferGeometry {
    return sculptLumpyMeshGeometry(geo, amp, seed);
  }

  // =========================================================================
  // Camera & Coordinate Projection
  // =========================================================================

  private computeCameraDistance(zoom: number): number {
    const tanHalfFov = Math.tan(THREE.MathUtils.degToRad(FOV_DEG * 0.5));
    const aspect = this.width / Math.max(1, this.height);
    const aspectComp = Math.max(0.46, Math.min(1, aspect / 1.15));
    const safeZoom = Math.max(0.35, zoom);
    const d = this.height / (2 * tanHalfFov * safeZoom * aspectComp);
    return Math.max(460, Math.min(3400, d));
  }

  private syncCameraForRaycast(sim: GameSimulation): void {
    const camZ = this.computeCameraDistance(sim.camera.zoom);
    const targetX = sim.camera.x;
    const targetY = -sim.camera.y;

    this.camera.position.set(targetX, targetY - camZ * CAMERA_TILT_RATIO, camZ);
    this.camera.up.set(Math.sin(this.smoothRoll), Math.cos(this.smoothRoll), 0);
    this.camera.lookAt(targetX, targetY, 0);
    this.camera.updateMatrixWorld();
  }

  private updateCamera(sim: GameSimulation, dt: number): void {
    const camZ = this.computeCameraDistance(sim.camera.zoom);

    const targetRoll = sim.drone.tether
      ? 0
      : THREE.MathUtils.clamp(-sim.drone.vel.x / 28000, -0.032, 0.032);
    this.smoothRoll += (targetRoll - this.smoothRoll) * Math.min(1, dt * 6);

    const shakeMag = sim.camera.shake;
    const shakeX = shakeMag > 0 ? (Math.random() - 0.5) * shakeMag * 2.2 : 0;
    const shakeY = shakeMag > 0 ? (Math.random() - 0.5) * shakeMag * 2.2 : 0;

    const targetX = sim.camera.x + shakeX;
    const targetY = -sim.camera.y + shakeY;

    this.camera.position.set(targetX, targetY - camZ * CAMERA_TILT_RATIO, camZ);
    this.camera.up.set(Math.sin(this.smoothRoll), Math.cos(this.smoothRoll), 0);
    this.camera.lookAt(targetX - shakeX * 0.5, targetY - shakeY * 0.5, 0);
    this.camera.updateMatrixWorld();
  }

  private projectWorldToScreen(wx: number, wy: number, wz: number): { x: number; y: number; visible: boolean } {
    this.tmpVec3.set(wx, -wy, wz).project(this.camera);
    const visible = this.tmpVec3.z >= -1 && this.tmpVec3.z <= 1;
    return {
      x: (this.tmpVec3.x * 0.5 + 0.5) * this.width,
      y: (-this.tmpVec3.y * 0.5 + 0.5) * this.height,
      visible,
    };
  }

  // =========================================================================
  // Procedural Texture & Geometry Builders
  // =========================================================================

  private loadBackdropTexture(url: string): THREE.Texture {
    const tex = this.texLoader.load(url);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    return tex;
  }

  private createSoftDotTexture(): THREE.CanvasTexture {
    return buildSoftDotTexture();
  }

  private createChevronGeometry(lenX: number, halfSpanY: number, thick: number): THREE.BufferGeometry {
    return buildChevronGeometry(lenX, halfSpanY, thick);
  }

  private createClayChevronGeometry(lenX: number, halfSpanY: number, thick: number): THREE.BufferGeometry {
    return buildClayChevronGeometry(lenX, halfSpanY, thick);
  }

  private createStarfield(): THREE.Points {
    const count = 880;
    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    const palette = [
      new THREE.Color(0xfff4dc),
      new THREE.Color(0x7be8ff),
      new THREE.Color(0xc5a3ff),
      new THREE.Color(0xffd56b),
      new THREE.Color(0xff8ec4),
    ];

    for (let i = 0; i < count; i++) {
      positions[i * 3] = (Math.random() - 0.5) * 6800;
      positions[i * 3 + 1] = (Math.random() - 0.5) * 5200;
      positions[i * 3 + 2] = -420 + Math.random() * 375;

      const col = palette[Math.floor(Math.random() * palette.length)];
      const brightness = 0.45 + Math.random() * 0.55;
      colors[i * 3] = col.r * brightness;
      colors[i * 3 + 1] = col.g * brightness;
      colors[i * 3 + 2] = col.b * brightness;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

    const mat = new THREE.PointsMaterial({
      size: 11,
      map: this.softDotTex,
      vertexColors: true,
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      sizeAttenuation: true,
    });

    return new THREE.Points(geo, mat);
  }

  // =========================================================================
  // Arena Scene Construction (Rebuilt when sim.arena or ThemeId changes)
  // =========================================================================

  private clearArenaGroup(): void {
    this.disposeObjectTree(this.arenaGroup);
    this.arenaGroup.clear();
    this.hubVisuals = [];
    this.bumperVisuals = [];
    this.railVisuals = [];
    this.boostRingVisuals = [];
    this.prismVisuals = [];
    this.magnetVisuals = [];
    this.shardVisuals = [];
    this.guideVisuals = [];
    this.dioramaBodies = [];
    this.flowPathPoints = [];
    this.flowPathCumLens = [];
    this.flowPathTotalLen = 0;
    this.flowBeads = [];
    this.flowBeadMat = null;
  }

  private disposeObjectTree(root: THREE.Object3D): void {
    const sharedGeos = new Set<THREE.BufferGeometry>([
      this.sharedShardGeo,
      this.sharedClayShardGeo,
      this.sharedShardHaloGeo,
      this.sharedChevronGeo,
      this.sharedClayChevronGeo,
      this.sharedGuideGeo,
    ]);
    const sharedMats = new Set<THREE.Material>(this.sharedShardMats.values());
    disposeThreeSubtree(root, sharedGeos, sharedMats);
  }

  private rebuildArenaGeometry(sim: GameSimulation, theme: VisualThemeSpec): void {
    this.clearArenaGroup();
    const isClay = theme.materialStyle === 'clay';

    // Update backdrop plane texture & center on arena bounds
    const b = sim.arena.bounds;
    const centerX = (b.minX + b.maxX) * 0.5;
    const centerY = -(b.minY + b.maxY) * 0.5;
    const usePrimary = sim.arena.id === TOY_ARENAS[0]?.id;
    const desiredKey = usePrimary ? theme.backdropKey : theme.altBackdropKey;
    const texKey: 'arena-nebula-1' | 'arena-nebula-2' | 'clay-diorama-1' =
      desiredKey === 'clay-diorama-1' || desiredKey === 'arena-nebula-1' || desiredKey === 'arena-nebula-2'
        ? desiredKey
        : 'clay-diorama-1';
    this.backdropMat.map = this.backdropTextures[texKey];
    this.backdropMat.opacity = isClay ? 0.82 : 0.62;
    this.backdropMat.needsUpdate = true;
    this.backdropMesh.position.set(centerX, centerY, -480);

    // 1. Deep space abyss layer: dual cyber grids (neon) OR sculpted 3D Clay Cosmos diorama (clay)
    if (isClay) {
      this.buildClaySpaceDiorama(sim, theme);
    } else {
      this.buildCyberGrids(sim);
    }

    // 1b. Master Golden Flow Path gently beneath gameplay plane (Z = -18)
    this.buildFlowPath3D(sim.arena.flowPath, theme);

    // 2. Extruded 3D Walls & Spikes
    this.buildWalls3D(sim.walls, theme);

    // 3. Elevated 3D Mag-Rails
    this.buildMagRails3D(sim.magRails, theme);

    // 4. Multi-part 3D Anchor Hubs
    this.buildHubs3D(sim.hubs, theme);

    // 5. Tiered 3D Pinball Bumpers
    this.buildBumpers3D(sim.bumpers, theme);

    // 6. Upright 3D Hyper-Rings (Boost Gates)
    this.buildBoostRings3D(sim.boostRings, theme);

    // 7. Caged / Geode 3D Prism Targets
    this.buildPrisms3D(sim.prisms, theme);

    // 7b. Floating 3D Horseshoe Magnet Pickups
    this.buildMagnets3D(sim, theme);

    // 8. Spinning 3D Crystal Shards / Clay Star-Marbles
    this.buildShards3D(sim, theme);

    // 9. 3D Guide Chevrons
    this.buildGuides3D(sim, theme);
  }

  private buildCyberGrids(sim: GameSimulation): void {
    const b = sim.arena.bounds;
    const makeGrid = (z: number, step: number, margin: number, color: number, opacity: number) => {
      const minX = Math.floor((b.minX - margin) / step) * step;
      const maxX = Math.ceil((b.maxX + margin) / step) * step;
      const minY = Math.floor((-b.maxY - margin) / step) * step;
      const maxY = Math.ceil((-b.minY + margin) / step) * step;

      const verts: number[] = [];
      for (let x = minX; x <= maxX; x += step) {
        verts.push(x, minY, z, x, maxY, z);
      }
      for (let y = minY; y <= maxY; y += step) {
        verts.push(minX, y, z, maxX, y, z);
      }

      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
      const mat = new THREE.LineBasicMaterial({
        color,
        transparent: true,
        opacity,
        depthWrite: false,
      });
      this.arenaGroup.add(new THREE.LineSegments(geo, mat));
    };

    makeGrid(-55, 160, 560, 0x38e8ff, 0.13);
    makeGrid(-180, 320, 1280, 0x7c5cff, 0.11);
  }

  private buildFlowPath3D(flowPath: Vec2[] | undefined, theme: VisualThemeSpec): void {
    if (!flowPath || flowPath.length < 2) return;

    const cumLens: number[] = [0];
    let totalLen = 0;
    for (let i = 1; i < flowPath.length; i++) {
      totalLen += dist(flowPath[i - 1], flowPath[i]);
      cumLens.push(totalLen);
    }
    if (totalLen < 8) return;

    this.flowPathPoints = flowPath;
    this.flowPathCumLens = cumLens;
    this.flowPathTotalLen = totalLen;

    const isClay = theme.materialStyle === 'clay';
    const pathColor = isClay ? 0xffd54f : 0xffd166;
    const linePts = flowPath.map((pt) => new THREE.Vector3(pt.x, -pt.y, -18));
    const lineGeo = new THREE.BufferGeometry().setFromPoints(linePts);
    const lineMat = new THREE.LineDashedMaterial({
      color: pathColor,
      dashSize: 24,
      gapSize: 22,
      transparent: true,
      opacity: isClay ? 0.3 : 0.24,
      depthWrite: false,
    });
    const flowLine = new THREE.Line(lineGeo, lineMat);
    flowLine.computeLineDistances();
    this.arenaGroup.add(flowLine);

    // Gentle pulsing golden flow beads gliding continuously along the trajectory at Z = -16.5
    const beadCount = 12;
    const beadGeo = new THREE.SphereGeometry(isClay ? 5.2 : 4.2, 8, 6);
    this.flowBeadMat = new THREE.MeshBasicMaterial({
      color: isClay ? 0xffe082 : 0xffd166,
      transparent: true,
      opacity: isClay ? 0.58 : 0.52,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    for (let i = 0; i < beadCount; i++) {
      const bead = new THREE.Mesh(beadGeo, this.flowBeadMat);
      bead.position.z = -16.5;
      this.arenaGroup.add(bead);
      this.flowBeads.push(bead);
    }
  }

  private buildClaySpaceDiorama(sim: GameSimulation, theme: VisualThemeSpec): void {
    // Deep velvet cosmic diorama: sculpted 3D matte clay asteroids, clay moons, ringed clay planet,
    // soft matte lavender/peach clay nebula puffs, and hand-pressed clay star beads — NO hills or trees!
    const b = sim.arena.bounds;
    const cx = (b.minX + b.maxX) * 0.5;
    const cy = -(b.minY + b.maxY) * 0.5;
    const spanX = Math.max(2400, b.maxX - b.minX);
    const spanY = Math.max(1600, b.maxY - b.minY);
    const p = theme.palette;

    // Subtle warm craft-thread reference grid far below at Z = -62
    const step = 220;
    const minX = Math.floor((b.minX - 440) / step) * step;
    const maxX = Math.ceil((b.maxX + 440) / step) * step;
    const minY = Math.floor((-b.maxY - 440) / step) * step;
    const maxY = Math.ceil((-b.minY + 440) / step) * step;
    const gridVerts: number[] = [];
    for (let x = minX; x <= maxX; x += step) gridVerts.push(x, minY, -62, x, maxY, -62);
    for (let y = minY; y <= maxY; y += step) gridVerts.push(minX, y, -62, maxX, y, -62);
    const gridGeo = new THREE.BufferGeometry();
    gridGeo.setAttribute('position', new THREE.Float32BufferAttribute(gridVerts, 3));
    this.arenaGroup.add(
      new THREE.LineSegments(
        gridGeo,
        new THREE.LineBasicMaterial({ color: 0xffe0b2, transparent: true, opacity: 0.055, depthWrite: false })
      )
    );

    // Deterministic RNG seeded by arena id
    let seed = 1337;
    for (let i = 0; i < sim.arena.id.length; i++) {
      seed = (seed * 31 + sim.arena.id.charCodeAt(i)) >>> 0;
    }
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 0xffffffff;
    };

    const asteroidMats = [
      this.createClayMaterial(p.dioramaTrunk, { emissiveIntensity: 0.12 }),
      this.createClayMaterial(p.safeWallBody, { emissiveIntensity: 0.12 }),
      this.createClayMaterial(p.safeWallJoint, { emissiveIntensity: 0.14 }),
    ];
    const craterRimMat = this.createClayMaterial(p.dioramaHill, { emissiveIntensity: 0.1 });

    // 1. Floating lumpy 3D sculpted clay asteroids across Z = -320 .. -125
    const asteroidCount = 26;
    for (let i = 0; i < asteroidCount; i++) {
      const r = 34 + rand() * 58;
      const geo = this.sculptLumpyGeometry(new THREE.IcosahedronGeometry(r, 1), 0.22, i * 3.7 + 1.1);
      const group = new THREE.Group();
      const mat = asteroidMats[i % asteroidMats.length];
      group.add(new THREE.Mesh(geo, mat));

      // Add 2 hand-pressed crater rings on larger asteroids
      if (r > 52) {
        for (let c = 0; c < 2; c++) {
          const crater = new THREE.Mesh(
            new THREE.TorusGeometry(r * (0.2 + c * 0.08), r * 0.06, 7, 14),
            craterRimMat
          );
          const phi = rand() * Math.PI * 0.7;
          const theta = rand() * Math.PI * 2;
          crater.position.set(
            Math.sin(phi) * Math.cos(theta) * r * 0.86,
            Math.sin(phi) * Math.sin(theta) * r * 0.86,
            Math.cos(phi) * r * 0.86
          );
          crater.lookAt(crater.position.clone().multiplyScalar(2));
          group.add(crater);
        }
      }

      const px = cx + (rand() - 0.5) * spanX * 1.38;
      const py = cy + (rand() - 0.5) * spanY * 1.38;
      const pz = -135 - rand() * 190;
      group.position.set(px, py, pz);
      group.rotation.set(rand() * 6, rand() * 6, rand() * 6);
      this.arenaGroup.add(group);
      this.dioramaBodies.push({
        obj: group,
        baseZ: pz,
        rotSpeedX: (rand() - 0.5) * 0.22,
        rotSpeedY: (rand() - 0.5) * 0.26,
        rotSpeedZ: (rand() - 0.5) * 0.18,
        bobAmp: 6 + rand() * 8,
        phase: rand() * Math.PI * 2,
      });
    }

    // 2. Sculpted cratered clay moons in the deep periphery (Z = -290 .. -230)
    const moonMat = this.createClayMaterial(p.dioramaHill, { emissiveIntensity: 0.16 });
    const moonSpecs = [
      { ox: -0.44, oy: 0.36, z: -265, r: 108 },
      { ox: 0.46, oy: -0.34, z: -285, r: 92 },
    ];
    for (let m = 0; m < moonSpecs.length; m++) {
      const spec = moonSpecs[m];
      const moonGroup = new THREE.Group();
      const moonGeo = this.sculptLumpyGeometry(new THREE.SphereGeometry(spec.r, 18, 14), 0.06, 90 + m * 17);
      moonGroup.add(new THREE.Mesh(moonGeo, moonMat));
      for (let c = 0; c < 4; c++) {
        const cr = spec.r * (0.14 + (c % 2) * 0.08);
        const rim = new THREE.Mesh(new THREE.TorusGeometry(cr, cr * 0.22, 8, 16), asteroidMats[2]);
        const a = c * 1.45 + m;
        rim.position.set(Math.cos(a) * spec.r * 0.52, Math.sin(a) * spec.r * 0.48, spec.r * 0.72);
        rim.lookAt(rim.position.clone().multiplyScalar(2));
        moonGroup.add(rim);
      }
      moonGroup.position.set(cx + spec.ox * spanX, cy + spec.oy * spanY, spec.z);
      this.arenaGroup.add(moonGroup);
      this.dioramaBodies.push({
        obj: moonGroup,
        baseZ: spec.z,
        rotSpeedX: 0.04,
        rotSpeedY: 0.07,
        rotSpeedZ: 0.03,
        bobAmp: 5,
        phase: m * 2.1,
      });
    }

    // 3. Miniature Ringed Plasticine Planet (terracotta-coral orb + cream/gold rolled clay ring)
    const planetGroup = new THREE.Group();
    const planetGeo = this.sculptLumpyGeometry(new THREE.SphereGeometry(118, 20, 16), 0.04, 303);
    const planetMat = this.createClayMaterial(p.dioramaFoliage, { emissiveIntensity: 0.18 });
    planetGroup.add(new THREE.Mesh(planetGeo, planetMat));

    const ringOuter = new THREE.Mesh(
      new THREE.TorusGeometry(188, 15, 10, 36),
      this.createClayMaterial(p.railStripe, { emissiveIntensity: 0.16 })
    );
    ringOuter.scale.set(1, 1, 0.34);
    ringOuter.rotation.set(1.08, 0.32, 0.18);
    planetGroup.add(ringOuter);

    const ringInner = new THREE.Mesh(
      new THREE.TorusGeometry(156, 8.5, 8, 32),
      this.createClayMaterial(p.railChevron, { emissiveIntensity: 0.18 })
    );
    ringInner.scale.set(1, 1, 0.34);
    ringInner.rotation.set(1.08, 0.32, 0.18);
    planetGroup.add(ringInner);

    planetGroup.position.set(cx + spanX * 0.38, cy + spanY * 0.34, -310);
    this.arenaGroup.add(planetGroup);
    this.dioramaBodies.push({
      obj: planetGroup,
      baseZ: -310,
      rotSpeedX: 0.02,
      rotSpeedY: 0.06,
      rotSpeedZ: 0.04,
      bobAmp: 7,
      phase: 1.2,
    });

    // 4. Soft translucent matte clay nebula puffs (lavender/peach) deep at Z = -360 .. -300
    const nebulaPuffMat = this.createClayMaterial(p.dioramaCloud, {
      emissiveIntensity: 0.22,
      transparent: true,
      opacity: 0.24,
    });
    const puffGeo = this.sculptLumpyGeometry(new THREE.IcosahedronGeometry(1, 1), 0.18, 512);
    const puffClusters = 10;
    for (let i = 0; i < puffClusters; i++) {
      const gx = cx + (rand() - 0.5) * spanX * 1.4;
      const gy = cy + (rand() - 0.5) * spanY * 1.4;
      const gz = -355 + rand() * 55;
      const cluster = new THREE.Group();
      cluster.position.set(gx, gy, gz);
      for (let j = 0; j < 3; j++) {
        const puff = new THREE.Mesh(puffGeo, nebulaPuffMat);
        const s = 55 + rand() * 65;
        puff.scale.set(s * 1.25, s, s * 0.6);
        puff.position.set((rand() - 0.5) * 90, (rand() - 0.5) * 70, (rand() - 0.5) * 20);
        cluster.add(puff);
      }
      this.arenaGroup.add(cluster);
    }

    // 5. Hand-pressed matte clay star beads floating in Z = -340 .. -90
    const beadCount = 90;
    const beadGeo = new THREE.SphereGeometry(4.2, 8, 6);
    const beadMat = this.createClayMaterial(0xfff5dc, { emissiveIntensity: 0.55, roughness: 0.72 });
    const beadInst = new THREE.InstancedMesh(beadGeo, beadMat, beadCount);
    const beadColors = [0xfff5dc, 0xffd56b, 0xffb3c6, 0x8be0ff];
    const tmpCol = new THREE.Color();
    for (let i = 0; i < beadCount; i++) {
      this.tmpDummy.position.set(
        cx + (rand() - 0.5) * spanX * 1.55,
        cy + (rand() - 0.5) * spanY * 1.55,
        -95 - rand() * 255
      );
      const s = 0.65 + rand() * 1.35;
      this.tmpDummy.scale.set(s, s, s);
      this.tmpDummy.rotation.set(0, 0, 0);
      this.tmpDummy.updateMatrix();
      beadInst.setMatrixAt(i, this.tmpDummy.matrix);
      tmpCol.setHex(beadColors[i % beadColors.length]);
      beadInst.setColorAt(i, tmpCol);
    }
    beadInst.instanceMatrix.needsUpdate = true;
    if (beadInst.instanceColor) beadInst.instanceColor.needsUpdate = true;
    this.arenaGroup.add(beadInst);
  }

  private buildWalls3D(walls: WallSegment[], theme: VisualThemeSpec): void {
    const isClay = theme.materialStyle === 'clay';
    const p = theme.palette;

    if (isClay) {
      this.buildClayWalls3D(walls, theme);
      return;
    }

    const safeWallMat = new THREE.MeshStandardMaterial({
      color: 0x101835,
      emissive: 0x091638,
      emissiveIntensity: 0.55,
      roughness: 0.34,
      metalness: 0.72,
    });
    const safeBevelMat = new THREE.MeshStandardMaterial({
      color: 0x1d2e5e,
      emissive: 0x123266,
      emissiveIntensity: 0.65,
      roughness: 0.28,
      metalness: 0.78,
    });
    const safeTrimMat = new THREE.MeshBasicMaterial({ color: p.safeWallTrim });
    const safeStrutMat = new THREE.MeshStandardMaterial({
      color: 0x26447a,
      emissive: 0x1e9bd6,
      emissiveIntensity: 0.6,
      roughness: 0.3,
      metalness: 0.7,
    });

    const hazardWallMat = new THREE.MeshStandardMaterial({
      color: 0x2a0915,
      emissive: 0x4a081b,
      emissiveIntensity: 0.75,
      roughness: 0.38,
      metalness: 0.62,
    });
    const hazardTrimMat = new THREE.MeshBasicMaterial({ color: p.hazardSpike });
    const spikeMat = new THREE.MeshStandardMaterial({
      color: 0xff2955,
      emissive: 0xd9113a,
      emissiveIntensity: 0.9,
      roughness: 0.24,
      metalness: 0.45,
    });

    const spikeMatrices: THREE.Matrix4[] = [];
    const dummy = new THREE.Object3D();

    for (const w of walls) {
      const ax = w.a.x;
      const ay = -w.a.y;
      const bx = w.b.x;
      const by = -w.b.y;
      const dx = bx - ax;
      const dy = by - ay;
      const segLen = Math.hypot(dx, dy);
      if (segLen < 1) continue;

      const angle = Math.atan2(dy, dx);
      const midX = (ax + bx) * 0.5;
      const midY = (ay + by) * 0.5;

      const wallGroup = new THREE.Group();
      wallGroup.position.set(midX, midY, 0);
      wallGroup.rotation.z = angle;

      if (w.kind === 'safe') {
        const body = new THREE.Mesh(new THREE.BoxGeometry(segLen + 14, 16, 72), safeWallMat);
        body.position.z = -14;
        wallGroup.add(body);

        const bevel = new THREE.Mesh(new THREE.BoxGeometry(segLen + 10, 11, 5), safeBevelMat);
        bevel.position.z = 21.5;
        wallGroup.add(bevel);

        const topTrim = new THREE.Mesh(new THREE.BoxGeometry(segLen + 12, 4.2, 3.2), safeTrimMat);
        topTrim.position.z = 24;
        wallGroup.add(topTrim);

        const midSeam = new THREE.Mesh(new THREE.BoxGeometry(segLen + 15, 17, 2.2), safeTrimMat);
        midSeam.position.z = 4;
        wallGroup.add(midSeam);

        const strutCount = Math.max(2, Math.round(segLen / 240) + 1);
        const strutGeo = new THREE.BoxGeometry(6, 20, 74);
        for (let i = 0; i < strutCount; i++) {
          const t = i / (strutCount - 1) - 0.5;
          const strut = new THREE.Mesh(strutGeo, safeStrutMat);
          strut.position.set(t * segLen, 0, -14);
          wallGroup.add(strut);
        }
      } else {
        const body = new THREE.Mesh(new THREE.BoxGeometry(segLen + 12, 16, 70), hazardWallMat);
        body.position.z = -15;
        wallGroup.add(body);

        const topTrim = new THREE.Mesh(new THREE.BoxGeometry(segLen + 12, 4.8, 3.6), hazardTrimMat);
        topTrim.position.z = 21.5;
        wallGroup.add(topTrim);

        const simDx = w.b.x - w.a.x;
        const simDy = w.b.y - w.a.y;
        const simLen = Math.hypot(simDx, simDy) || 1;
        const simTx = simDx / simLen;
        const simTy = simDy / simLen;
        const side = w.spikeSide ?? 1;
        const nx3 = -simTy * side;
        const ny3 = -(simTx * side);
        const normalAngle = Math.atan2(ny3, nx3);

        const spacing = 26;
        const count = Math.max(2, Math.floor(segLen / spacing));
        for (let i = 0; i < count; i++) {
          const tm = (i + 0.5) / count;
          const sx = ax + dx * tm + nx3 * 13;
          const sy = ay + dy * tm + ny3 * 13;
          dummy.position.set(sx, sy, 5);
          dummy.rotation.set(0, 0, normalAngle - Math.PI / 2);
          dummy.scale.set(1, 1, 1);
          dummy.updateMatrix();
          spikeMatrices.push(dummy.matrix.clone());
        }
      }

      this.arenaGroup.add(wallGroup);
    }

    if (spikeMatrices.length > 0) {
      const spikeGeo = new THREE.ConeGeometry(9.5, 22, 4);
      const instanced = new THREE.InstancedMesh(spikeGeo, spikeMat, spikeMatrices.length);
      for (let i = 0; i < spikeMatrices.length; i++) {
        instanced.setMatrixAt(i, spikeMatrices[i]);
      }
      instanced.instanceMatrix.needsUpdate = true;
      this.arenaGroup.add(instanced);
    }
  }

  private buildClayWalls3D(walls: WallSegment[], theme: VisualThemeSpec): void {
    // Sculpted cratered clay-asteroid ridges for safe walls + dark volcanic clay with crimson-coral thorns for hazards
    const p = theme.palette;
    const safeBodyMat = this.createClayMaterial(p.safeWallBody, { emissiveIntensity: 0.14 });
    const safeTrimMat = this.createClayMaterial(p.safeWallTrim, { emissiveIntensity: 0.18 });
    const safeJointMat = this.createClayMaterial(p.safeWallJoint, { emissiveIntensity: 0.16 });

    const hazardBodyMat = this.createClayMaterial(p.hazardWallBody, { emissiveIntensity: 0.2 });
    const hazardSpikeMat = this.createClayMaterial(p.hazardSpike, { emissiveIntensity: 0.28, roughness: 0.72 });

    const jointMatrices: THREE.Matrix4[] = [];
    const spikeMatrices: THREE.Matrix4[] = [];
    const dummy = new THREE.Object3D();

    for (let wi = 0; wi < walls.length; wi++) {
      const w = walls[wi];
      const ax = w.a.x;
      const ay = -w.a.y;
      const bx = w.b.x;
      const by = -w.b.y;
      const dx = bx - ax;
      const dy = by - ay;
      const segLen = Math.hypot(dx, dy);
      if (segLen < 1) continue;

      const angle = Math.atan2(dy, dx);
      const midX = (ax + bx) * 0.5;
      const midY = (ay + by) * 0.5;

      const wallGroup = new THREE.Group();
      wallGroup.position.set(midX, midY, 0);
      wallGroup.rotation.z = angle;

      if (w.kind === 'safe') {
        // Chunky sculpted clay-asteroid base wall rising Z = -46 .. +18
        const base = new THREE.Mesh(new THREE.BoxGeometry(segLen + 14, 19, 64), safeBodyMat);
        base.position.z = -14;
        wallGroup.add(base);

        // Hand-rolled rounded terracotta clay top ridge tube
        const ridgeGeo = new THREE.CylinderGeometry(8.5, 9.8, segLen + 10, 10);
        ridgeGeo.rotateZ(Math.PI / 2);
        const ridge = new THREE.Mesh(ridgeGeo, safeTrimMat);
        ridge.position.z = 18;
        wallGroup.add(ridge);

        // Knobby hand-pinched clay asteroid joint boulders at corners & along span
        const knobCount = Math.max(2, Math.round(segLen / 170) + 1);
        for (let i = 0; i < knobCount; i++) {
          const t = i / (knobCount - 1);
          const kx = ax + dx * t;
          const ky = ay + dy * t;
          const isCorner = i === 0 || i === knobCount - 1;
          dummy.position.set(kx, ky, isCorner ? 14 : 11);
          dummy.rotation.set(i * 1.1 + wi, i * 0.7, angle);
          const s = isCorner ? 1.28 : 0.96 + ((i + wi) % 3) * 0.1;
          dummy.scale.set(s * 1.08, s, s * 1.15);
          dummy.updateMatrix();
          jointMatrices.push(dummy.matrix.clone());
        }
      } else {
        // Dark volcanic clay ridge
        const base = new THREE.Mesh(new THREE.BoxGeometry(segLen + 12, 18, 62), hazardBodyMat);
        base.position.z = -14;
        wallGroup.add(base);

        const topRollGeo = new THREE.CylinderGeometry(7.2, 8.2, segLen + 8, 9);
        topRollGeo.rotateZ(Math.PI / 2);
        const topRoll = new THREE.Mesh(topRollGeo, hazardBodyMat);
        topRoll.position.z = 17;
        wallGroup.add(topRoll);

        // Plump sculpted crimson-coral clay thorns pointing inward along spikeSide
        const simDx = w.b.x - w.a.x;
        const simDy = w.b.y - w.a.y;
        const simLen = Math.hypot(simDx, simDy) || 1;
        const simTx = simDx / simLen;
        const simTy = simDy / simLen;
        const side = w.spikeSide ?? 1;
        const nx3 = -simTy * side;
        const ny3 = -(simTx * side);
        const normalAngle = Math.atan2(ny3, nx3);

        const spacing = 28;
        const count = Math.max(2, Math.floor(segLen / spacing));
        for (let i = 0; i < count; i++) {
          const tm = (i + 0.5) / count;
          const sx = ax + dx * tm + nx3 * 13;
          const sy = ay + dy * tm + ny3 * 13;
          dummy.position.set(sx, sy, 8);
          dummy.rotation.set(0, 0, normalAngle - Math.PI / 2);
          const s = 0.94 + ((i + wi) % 3) * 0.08;
          dummy.scale.set(s, s, s);
          dummy.updateMatrix();
          spikeMatrices.push(dummy.matrix.clone());
        }
      }

      this.arenaGroup.add(wallGroup);
    }

    if (jointMatrices.length > 0) {
      const boulderGeo = this.sculptLumpyGeometry(new THREE.IcosahedronGeometry(14, 1), 0.18, 77);
      const inst = new THREE.InstancedMesh(boulderGeo, safeJointMat, jointMatrices.length);
      for (let i = 0; i < jointMatrices.length; i++) inst.setMatrixAt(i, jointMatrices[i]);
      inst.instanceMatrix.needsUpdate = true;
      this.arenaGroup.add(inst);
    }

    if (spikeMatrices.length > 0) {
      // Plump 7-sided clay thorn cones
      const thornGeo = new THREE.ConeGeometry(10.5, 24, 7);
      const inst = new THREE.InstancedMesh(thornGeo, hazardSpikeMat, spikeMatrices.length);
      for (let i = 0; i < spikeMatrices.length; i++) inst.setMatrixAt(i, spikeMatrices[i]);
      inst.instanceMatrix.needsUpdate = true;
      this.arenaGroup.add(inst);
    }
  }

  private buildMagRails3D(rails: MagRail[], theme: VisualThemeSpec): void {
    const isClay = theme.materialStyle === 'clay';
    const p = theme.palette;

    const deckMat = isClay
      ? this.createClayMaterial(p.railBase, { emissiveIntensity: 0.14, side: THREE.DoubleSide })
      : new THREE.MeshStandardMaterial({
          color: 0x0a132b,
          emissive: 0x061026,
          emissiveIntensity: 0.5,
          roughness: 0.42,
          metalness: 0.72,
          side: THREE.DoubleSide,
        });

    const pylonMat = isClay
      ? this.createClayMaterial(p.hubPost, { emissiveIntensity: 0.1 })
      : new THREE.MeshStandardMaterial({
          color: 0x121d3d,
          emissive: 0x0b2247,
          emissiveIntensity: 0.45,
          roughness: 0.45,
          metalness: 0.7,
        });

    for (const rail of rails) {
      if (rail.points.length < 2) continue;

      const cumLens: number[] = [0];
      let totalLen = 0;
      for (let i = 1; i < rail.points.length; i++) {
        totalLen += dist(rail.points[i - 1], rail.points[i]);
        cumLens.push(totalLen);
      }
      if (totalLen < 4) continue;

      const baseColor = new THREE.Color(isClay ? p.railBase : rail.color ?? '#38e8ff');
      const overclockColor = new THREE.Color(isClay ? p.railOverclock : '#ffd166');
      const defaultChevronColor = new THREE.Color(isClay ? p.railChevron : '#c8f8ff');
      const halfW = rail.width * 0.5;
      const railGroup = new THREE.Group();

      // 1. 3D extruded ribbon deck (Z = -10 .. +2)
      const leftPts: THREE.Vector3[] = [];
      const rightPts: THREE.Vector3[] = [];
      for (let i = 0; i < rail.points.length; i++) {
        const n = this.vertexNormal2D(rail.points, i);
        const px = rail.points[i].x;
        const py = -rail.points[i].y;
        const nx = n.x;
        const ny = -n.y;
        leftPts.push(new THREE.Vector3(px - nx * halfW, py - ny * halfW, 2));
        rightPts.push(new THREE.Vector3(px + nx * halfW, py + ny * halfW, 2));
      }

      const deckPositions: number[] = [];
      const deckNormals: number[] = [];
      const pushQuad = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3, norm: THREE.Vector3) => {
        deckPositions.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
        deckPositions.push(a.x, a.y, a.z, c.x, c.y, c.z, d.x, d.y, d.z);
        for (let k = 0; k < 6; k++) deckNormals.push(norm.x, norm.y, norm.z);
      };

      const upNorm = new THREE.Vector3(0, 0, 1);
      for (let i = 0; i < rail.points.length - 1; i++) {
        const l0 = leftPts[i];
        const l1 = leftPts[i + 1];
        const r0 = rightPts[i];
        const r1 = rightPts[i + 1];
        pushQuad(l0, r0, r1, l1, upNorm);

        const l0b = new THREE.Vector3(l0.x, l0.y, -10);
        const l1b = new THREE.Vector3(l1.x, l1.y, -10);
        const r0b = new THREE.Vector3(r0.x, r0.y, -10);
        const r1b = new THREE.Vector3(r1.x, r1.y, -10);
        const segDir = new THREE.Vector3().subVectors(l1, l0).normalize();
        const leftOut = new THREE.Vector3(-segDir.y, segDir.x, 0);
        const rightOut = leftOut.clone().negate();
        pushQuad(l0, l1, l1b, l0b, leftOut);
        pushQuad(r1, r0, r0b, r1b, rightOut);
      }

      const deckGeo = new THREE.BufferGeometry();
      deckGeo.setAttribute('position', new THREE.Float32BufferAttribute(deckPositions, 3));
      deckGeo.setAttribute('normal', new THREE.Float32BufferAttribute(deckNormals, 3));
      railGroup.add(new THREE.Mesh(deckGeo, deckMat));

      // 2. Twin rolled side rails at Z = +7
      const sideRailMat = isClay
        ? this.createClayMaterial(p.railStripe, { emissiveIntensity: 0.22 })
        : new THREE.MeshStandardMaterial({
            color: baseColor,
            emissive: baseColor,
            emissiveIntensity: 1.15,
            roughness: 0.2,
            metalness: 0.5,
          });

      const leftCurve = new THREE.CatmullRomCurve3(leftPts.map((pt) => new THREE.Vector3(pt.x, pt.y, 7)));
      const rightCurve = new THREE.CatmullRomCurve3(rightPts.map((pt) => new THREE.Vector3(pt.x, pt.y, 7)));
      const segs = Math.max(12, rail.points.length * 3);
      const tubeRadius = isClay ? 4.2 : 2.8;
      railGroup.add(new THREE.Mesh(new THREE.TubeGeometry(leftCurve, segs, tubeRadius, 8, false), sideRailMat));
      railGroup.add(new THREE.Mesh(new THREE.TubeGeometry(rightCurve, segs, tubeRadius, 8, false), sideRailMat));

      // 3. Striped cream clay sleepers (clay) OR glowing induction ribs (neon)
      const ribMat = isClay
        ? this.createClayMaterial(p.railStripe, { emissiveIntensity: 0.16 })
        : new THREE.MeshBasicMaterial({ color: baseColor, transparent: true, opacity: 0.48 });
      const ribSpacing = isClay ? 30 : 28;
      const ribCount = Math.max(1, Math.floor((totalLen - 16) / ribSpacing));
      const ribGeo = isClay
        ? new THREE.BoxGeometry(10.5, rail.width * 0.92, 4.2)
        : new THREE.BoxGeometry(3.2, rail.width * 0.88, 2.4);
      const ribInst = new THREE.InstancedMesh(ribGeo, ribMat, ribCount);
      const dummy = new THREE.Object3D();
      for (let i = 0; i < ribCount; i++) {
        const d = 12 + i * ribSpacing;
        const s = this.sampleRailAtDist(rail.points, cumLens, d);
        dummy.position.set(s.x, -s.y, isClay ? 4.2 : 3.6);
        dummy.rotation.set(0, 0, -s.angle);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        ribInst.setMatrixAt(i, dummy.matrix);
      }
      ribInst.instanceMatrix.needsUpdate = true;
      railGroup.add(ribInst);

      // 4. Support stanchions descending to Z = -74
      const pylonSpacing = 175;
      const pylonCount = Math.max(2, Math.floor(totalLen / pylonSpacing) + 1);
      const pylonGeo = isClay
        ? (() => {
            const g = new THREE.CylinderGeometry(8, 11, 64, 9);
            g.rotateX(Math.PI / 2);
            return g;
          })()
        : new THREE.BoxGeometry(10, rail.width * 0.7, 64);
      for (let i = 0; i < pylonCount; i++) {
        const d = (i / (pylonCount - 1)) * totalLen;
        const s = this.sampleRailAtDist(rail.points, cumLens, d);
        const pylon = new THREE.Mesh(pylonGeo, pylonMat);
        pylon.position.set(s.x, -s.y, -42);
        pylon.rotation.z = -s.angle;
        railGroup.add(pylon);
      }

      // 5. Entry intake & Exit launch arches
      const startSample = this.sampleRailAtDist(rail.points, cumLens, 0);
      const endSample = this.sampleRailAtDist(rail.points, cumLens, totalLen);
      const makeGateArch = (sample: RailSample, color: string | number) => {
        const g = new THREE.Group();
        g.position.set(sample.x, -sample.y, 6);
        g.rotation.z = -sample.angle;
        const archMat = isClay
          ? this.createClayMaterial(color, { emissiveIntensity: 0.25 })
          : new THREE.MeshBasicMaterial({ color });
        const pillarGeo = isClay
          ? (() => {
              const c = new THREE.CylinderGeometry(3.8, 4.4, 22, 8);
              c.rotateX(Math.PI / 2);
              return c;
            })()
          : new THREE.BoxGeometry(4.5, 4.5, 20);
        const pL = new THREE.Mesh(pillarGeo, archMat);
        pL.position.set(0, -halfW - 3, 4);
        const pR = new THREE.Mesh(pillarGeo, archMat);
        pR.position.set(0, halfW + 3, 4);
        const bar = new THREE.Mesh(new THREE.BoxGeometry(isClay ? 6 : 4, rail.width + 12, isClay ? 5 : 3.5), archMat);
        bar.position.set(0, 0, 14);
        g.add(pL, pR, bar);
        return g;
      };
      railGroup.add(makeGateArch(startSample, isClay ? p.hubStandard : 0x38e8ff));
      railGroup.add(makeGateArch(endSample, isClay ? p.railChevron : 0xffd166));

      // 6. Animated glowing directional 3D chevrons
      const chevronMat = isClay
        ? this.createClayMaterial(defaultChevronColor.getHex(), { emissiveIntensity: 0.36 })
        : new THREE.MeshBasicMaterial({
            color: 0xc8f8ff,
            side: THREE.DoubleSide,
            transparent: true,
            opacity: 0.9,
          });
      const chevronCount = Math.max(3, Math.floor(totalLen / 64));
      const chevrons: THREE.Mesh[] = [];
      const chevGeo = isClay ? this.sharedClayChevronGeo : this.sharedChevronGeo;
      for (let i = 0; i < chevronCount; i++) {
        const mesh = new THREE.Mesh(chevGeo, chevronMat);
        const scaleF = Math.min(1.05, (halfW * 0.62) / 10);
        mesh.scale.set(scaleF, scaleF, 1);
        mesh.position.z = isClay ? 9.2 : 8.2;
        railGroup.add(mesh);
        chevrons.push(mesh);
      }

      this.arenaGroup.add(railGroup);
      this.railVisuals.push({
        id: rail.id,
        rail,
        cumLens,
        totalLen,
        sideRailMat,
        ribMat,
        chevronMat,
        chevrons,
        baseColor: isClay ? new THREE.Color(p.railStripe) : baseColor,
        overclockColor,
        defaultChevronColor,
        isClay,
      });
    }
  }

  private buildHubs3D(hubs: Hub[], theme: VisualThemeSpec): void {
    const isClay = theme.materialStyle === 'clay';
    const p = theme.palette;

    const pylonMat = isClay
      ? this.createClayMaterial(p.hubPost, { emissiveIntensity: 0.1 })
      : new THREE.MeshStandardMaterial({
          color: 0x101836,
          emissive: 0x0a1433,
          emissiveIntensity: 0.55,
          roughness: 0.36,
          metalness: 0.78,
        });

    for (const hub of hubs) {
      const hexColor = this.hubColorHex(hub, theme);
      const baseColor = new THREE.Color(hexColor);
      const group = new THREE.Group();
      group.position.set(hub.pos.x, -hub.pos.y, 0);

      // Vertical depth pylon Z = -90 .. +18
      const pylonGeo = new THREE.CylinderGeometry(
        hub.radius * (isClay ? 0.52 : 0.46),
        hub.radius * (isClay ? 0.76 : 0.74),
        108,
        isClay ? 10 : 8
      );
      pylonGeo.rotateX(Math.PI / 2);
      const pylon = new THREE.Mesh(pylonGeo, pylonMat);
      pylon.position.z = -36;
      group.add(pylon);

      // Depth collars down pylon
      const collarMat = isClay
        ? this.createClayMaterial(hexColor, { emissiveIntensity: 0.16 })
        : new THREE.MeshBasicMaterial({ color: hexColor, transparent: true, opacity: 0.58 });
      for (const cz of [-10, -40, -72]) {
        const collar = new THREE.Mesh(
          new THREE.TorusGeometry(hub.radius * 0.64, isClay ? 3.2 : 1.8, 8, 20),
          collarMat
        );
        collar.position.z = cz;
        group.add(collar);
      }

      // Spinning 3D geometric core
      const coreGroup = new THREE.Group();
      coreGroup.position.z = 12;

      const coreMat = isClay
        ? this.createClayMaterial(hexColor, { emissiveIntensity: 0.24 })
        : new THREE.MeshStandardMaterial({
            color: baseColor,
            emissive: baseColor,
            emissiveIntensity: 0.72,
            roughness: 0.22,
            metalness: 0.62,
          });

      if (isClay) {
        this.buildClayHubCore(coreGroup, hub, coreMat, theme);
      } else if (hub.type === 'standard') {
        const prismGeo = new THREE.CylinderGeometry(hub.radius * 0.94, hub.radius * 0.94, 20, 3);
        prismGeo.rotateX(Math.PI / 2);
        coreGroup.add(new THREE.Mesh(prismGeo, coreMat));

        const accentRing = new THREE.Mesh(
          new THREE.TorusGeometry(hub.radius * 0.78, 2.2, 8, 24),
          new THREE.MeshBasicMaterial({ color: 0xa78bfa })
        );
        accentRing.position.z = 10;
        coreGroup.add(accentRing);
      } else if (hub.type === 'capacitor') {
        const hexGeo = new THREE.CylinderGeometry(hub.radius * 0.96, hub.radius * 0.96, 22, 6);
        hexGeo.rotateX(Math.PI / 2);
        coreGroup.add(new THREE.Mesh(hexGeo, coreMat));

        const topRim = new THREE.Mesh(
          new THREE.TorusGeometry(hub.radius * 0.68, 2.4, 8, 6),
          new THREE.MeshBasicMaterial({ color: 0xfff0b3 })
        );
        topRim.position.z = 11.5;
        coreGroup.add(topRim);
      } else {
        const octGeo = new THREE.OctahedronGeometry(hub.radius * 0.98, 0);
        coreGroup.add(new THREE.Mesh(octGeo, coreMat));
        const wire = new THREE.LineSegments(
          new THREE.EdgesGeometry(new THREE.OctahedronGeometry(hub.radius * 1.12, 0)),
          new THREE.LineBasicMaterial({ color: 0xffa6de, transparent: true, opacity: 0.75 })
        );
        coreGroup.add(wire);
      }

      // Bright center button / core orb
      const centerOrb = new THREE.Mesh(
        new THREE.SphereGeometry(isClay ? 7.2 : 5.5, 12, 12),
        isClay
          ? this.createClayMaterial(0xfff5dc, { emissiveIntensity: 0.25 })
          : new THREE.MeshBasicMaterial({ color: 0xffffff })
      );
      centerOrb.position.z = isClay ? 11.5 : 12;
      if (isClay) centerOrb.scale.set(1, 1, 0.58);
      coreGroup.add(centerOrb);
      group.add(coreGroup);

      // Activation halo: ring of plump clay beads (clay) OR neon arc segments (neon)
      const haloGroup = new THREE.Group();
      haloGroup.position.z = 12;
      const segs = 12;
      const haloR = hub.radius + 16;
      const haloMat = isClay
        ? this.createClayMaterial(hexColor, { emissiveIntensity: 0.25 })
        : new THREE.MeshBasicMaterial({ color: hexColor, transparent: true, opacity: 0.78 });

      if (isClay) {
        const beadGeo = new THREE.SphereGeometry(3.5, 8, 6);
        for (let i = 0; i < segs; i++) {
          const a = (i * Math.PI * 2) / segs;
          const bead = new THREE.Mesh(beadGeo, haloMat);
          bead.position.set(Math.cos(a) * haloR, Math.sin(a) * haloR, 0);
          haloGroup.add(bead);
        }
      } else {
        const arcSegGeo = new THREE.TorusGeometry(haloR, 1.9, 6, 6, (Math.PI * 2) / (segs * 1.65));
        for (let i = 0; i < segs; i++) {
          const seg = new THREE.Mesh(arcSegGeo, haloMat);
          seg.rotation.z = (i * Math.PI * 2) / segs;
          haloGroup.add(seg);
        }
      }
      group.add(haloGroup);

      // Dashed latch range boundary
      const latchPts: THREE.Vector3[] = [];
      const latchSegs = 64;
      for (let i = 0; i < latchSegs; i++) {
        const a = (i / latchSegs) * Math.PI * 2;
        latchPts.push(new THREE.Vector3(Math.cos(a), Math.sin(a), 2));
      }
      const latchGeo = new THREE.BufferGeometry().setFromPoints(latchPts);
      const latchMat = new THREE.LineDashedMaterial({
        color: hexColor,
        dashSize: 0.045,
        gapSize: 0.045,
        transparent: true,
        opacity: 0.35,
      });
      const latchRing = new THREE.LineLoop(latchGeo, latchMat);
      latchRing.scale.set(hub.latchRadius, hub.latchRadius, 1);
      latchRing.computeLineDistances();
      latchRing.visible = false;
      group.add(latchRing);

      // Subtle sweet-spot orbit track ring when hub defines a consistent orbitRadius
      if (hub.orbitRadius !== undefined && Number.isFinite(hub.orbitRadius)) {
        const orbitTrackGeo = new THREE.RingGeometry(hub.orbitRadius - 2, hub.orbitRadius + 2, 56);
        const orbitTrackMat = new THREE.MeshBasicMaterial({
          color: hexColor,
          transparent: true,
          opacity: isClay ? 0.24 : 0.2,
          side: THREE.DoubleSide,
          depthWrite: false,
        });
        const orbitTrack = new THREE.Mesh(orbitTrackGeo, orbitTrackMat);
        orbitTrack.position.z = 1.5;
        group.add(orbitTrack);
      }

      const visual: HubVisual = {
        id: hub.id,
        hub,
        group,
        core: coreGroup,
        halo: haloGroup,
        haloMat,
        latchRing,
        latchMat,
        lastChargeQuant: -1,
        baseColor,
      };

      // Capacitor charge indicator: clay charge beads (clay) OR 3D torus arc (neon)
      if (hub.type === 'capacitor') {
        if (isClay) {
          const beadCount = 12;
          const chargeBeads: THREE.Mesh[] = [];
          const chargeBeadGeo = new THREE.SphereGeometry(4.6, 10, 8);
          const chargeBeadMat = this.createClayMaterial(p.hubCapacitor, { emissiveIntensity: 0.42 });
          for (let i = 0; i < beadCount; i++) {
            const a = Math.PI / 2 - (i / beadCount) * Math.PI * 2;
            const b = new THREE.Mesh(chargeBeadGeo, chargeBeadMat);
            b.position.set(Math.cos(a) * (hub.radius + 27), Math.sin(a) * (hub.radius + 27), 15);
            b.visible = false;
            group.add(b);
            chargeBeads.push(b);
          }
          visual.chargeBeads = chargeBeads;
        } else {
          const chargeMat = new THREE.MeshBasicMaterial({ color: 0xffd166 });
          const chargeArc = new THREE.Mesh(new THREE.TorusGeometry(hub.radius + 26, 3.2, 8, 36, 0.01), chargeMat);
          chargeArc.position.z = 14;
          chargeArc.rotation.z = Math.PI / 2;
          chargeArc.visible = false;
          group.add(chargeArc);
          visual.chargeArc = chargeArc;
          visual.chargeMat = chargeMat;
        }
      }

      this.arenaGroup.add(group);
      this.hubVisuals.push(visual);
    }
  }

  private buildClayHubCore(
    coreGroup: THREE.Group,
    hub: Hub,
    coreMat: THREE.MeshStandardMaterial,
    theme: VisualThemeSpec
  ): void {
    const r = hub.radius;
    if (hub.type === 'standard') {
      // Sky-blue chunky clay pinwheel / 5-petal star peg
      const discGeo = new THREE.CylinderGeometry(r * 0.72, r * 0.78, 16, 14);
      discGeo.rotateX(Math.PI / 2);
      coreGroup.add(new THREE.Mesh(discGeo, coreMat));

      const bladeGeo = new THREE.SphereGeometry(r * 0.44, 10, 8);
      for (let i = 0; i < 5; i++) {
        const a = (i * Math.PI * 2) / 5;
        const blade = new THREE.Mesh(bladeGeo, coreMat);
        blade.scale.set(1.25, 0.62, 0.72);
        blade.position.set(Math.cos(a) * r * 0.64, Math.sin(a) * r * 0.64, 2);
        blade.rotation.z = a + 0.35;
        coreGroup.add(blade);
      }
    } else if (hub.type === 'capacitor') {
      // Sunflower-gold clay sun-button with scalloped warm petals
      const buttonGeo = new THREE.SphereGeometry(r * 0.84, 16, 12);
      const button = new THREE.Mesh(buttonGeo, coreMat);
      button.scale.set(1, 1, 0.56);
      coreGroup.add(button);

      const petalMat = this.createClayMaterial(theme.palette.droneBody, { emissiveIntensity: 0.25 });
      const petalGeo = new THREE.SphereGeometry(r * 0.32, 8, 8);
      for (let i = 0; i < 8; i++) {
        const a = (i * Math.PI * 2) / 8;
        const petal = new THREE.Mesh(petalGeo, petalMat);
        petal.scale.set(1.1, 0.75, 0.6);
        petal.position.set(Math.cos(a) * r * 0.85, Math.sin(a) * r * 0.85, 0);
        petal.rotation.z = a;
        coreGroup.add(petal);
      }
    } else {
      // Bubblegum-pink chunky clay bungee spool with cream wound cord
      const flangeGeo = new THREE.CylinderGeometry(r * 0.96, r * 0.96, 5.5, 16);
      flangeGeo.rotateX(Math.PI / 2);
      const topFlange = new THREE.Mesh(flangeGeo, coreMat);
      topFlange.position.z = 7;
      const botFlange = new THREE.Mesh(flangeGeo, coreMat);
      botFlange.position.z = -7;
      coreGroup.add(topFlange, botFlange);

      const cordMat = this.createClayMaterial(theme.palette.railStripe, { emissiveIntensity: 0.18 });
      const coil = new THREE.Mesh(new THREE.TorusGeometry(r * 0.64, 5.2, 8, 20), cordMat);
      coreGroup.add(coil);
    }
  }

  private buildBumpers3D(bumpers: GameSimulation['bumpers'], theme: VisualThemeSpec): void {
    const isClay = theme.materialStyle === 'clay';
    const p = theme.palette;

    const baseMat = isClay
      ? this.createClayMaterial(p.hubPost, { emissiveIntensity: 0.1 })
      : new THREE.MeshStandardMaterial({
          color: 0x1a0b30,
          emissive: 0x16062c,
          emissiveIntensity: 0.5,
          roughness: 0.38,
          metalness: 0.78,
        });

    for (const b of bumpers) {
      const group = new THREE.Group();
      group.position.set(b.pos.x, -b.pos.y, 0);

      const pedGeo = new THREE.CylinderGeometry(b.radius * 0.86, b.radius * 1.04, 40, 20);
      pedGeo.rotateX(Math.PI / 2);
      const ped = new THREE.Mesh(pedGeo, baseMat);
      ped.position.z = -15;
      group.add(ped);

      const capGroup = new THREE.Group();

      if (isClay) {
        // Plump terracotta/plum clay mushroom cushion with sunny yellow button center
        const drumMat = this.createClayMaterial(p.bumperBody, { emissiveIntensity: 0.2 });
        const cushionGeo = this.sculptLumpyGeometry(new THREE.SphereGeometry(b.radius * 1.04, 18, 12), 0.05, 41);
        const cushion = new THREE.Mesh(cushionGeo, drumMat);
        cushion.scale.set(1, 1, 0.58);
        cushion.position.z = 11;
        capGroup.add(cushion);

        const ringMat = this.createClayMaterial(p.railStripe, { emissiveIntensity: 0.18 });
        const collar = new THREE.Mesh(new THREE.TorusGeometry(b.radius * 0.94, 4.0, 10, 24), ringMat);
        collar.position.z = 8;
        capGroup.add(collar);

        const innerMat = this.createClayMaterial(p.bumperCore, { emissiveIntensity: 0.28 });
        const button = new THREE.Mesh(new THREE.SphereGeometry(b.radius * 0.52, 14, 10), innerMat);
        button.scale.set(1, 1, 0.45);
        button.position.z = 21;
        capGroup.add(button);

        group.add(capGroup);
        this.arenaGroup.add(group);
        this.bumperVisuals.push({
          id: b.id,
          group,
          capGroup,
          drumMat,
          ringMat,
          innerMat,
          baseRadius: b.radius,
          isClay: true,
        });
      } else {
        const drumMat = new THREE.MeshStandardMaterial({
          color: 0x3b1566,
          emissive: 0xa11a76,
          emissiveIntensity: 0.72,
          roughness: 0.24,
          metalness: 0.72,
        });
        const drumGeo = new THREE.CylinderGeometry(b.radius, b.radius * 0.96, 18, 24);
        drumGeo.rotateX(Math.PI / 2);
        const drum = new THREE.Mesh(drumGeo, drumMat);
        drum.position.z = 12;
        capGroup.add(drum);

        const ringMat = new THREE.MeshBasicMaterial({ color: 0xff3cac });
        const outerRing = new THREE.Mesh(new THREE.TorusGeometry(b.radius * 1.01, 3.2, 10, 28), ringMat);
        outerRing.position.z = 19;
        capGroup.add(outerRing);

        const innerMat = new THREE.MeshBasicMaterial({ color: 0xffd166 });
        const innerRing = new THREE.Mesh(new THREE.TorusGeometry(b.radius * 0.58, 2.6, 10, 24), innerMat);
        innerRing.position.z = 22.5;
        capGroup.add(innerRing);

        const domeGeo = new THREE.CylinderGeometry(b.radius * 0.36, b.radius * 0.48, 4, 18);
        domeGeo.rotateX(Math.PI / 2);
        const dome = new THREE.Mesh(domeGeo, baseMat);
        dome.position.z = 22;
        capGroup.add(dome);

        group.add(capGroup);
        this.arenaGroup.add(group);
        this.bumperVisuals.push({
          id: b.id,
          group,
          capGroup,
          drumMat,
          ringMat,
          innerMat,
          baseRadius: b.radius,
          isClay: false,
        });
      }
    }
  }

  private buildBoostRings3D(rings: GameSimulation['boostRings'], theme: VisualThemeSpec): void {
    const isClay = theme.materialStyle === 'clay';
    const p = theme.palette;

    for (const ring of rings) {
      const group = new THREE.Group();
      group.position.set(ring.pos.x, -ring.pos.y, 8);
      group.rotation.z = -ring.angle;

      // Upright 3D portal hoop: hand-rolled chunky clay doughnut (clay) OR luminous neon torus (neon)
      const torusMat = isClay
        ? this.createClayMaterial(p.boostRingOuter, { emissiveIntensity: 0.24 })
        : new THREE.MeshStandardMaterial({
            color: 0x38e8ff,
            emissive: 0x22c8ff,
            emissiveIntensity: 1.05,
            roughness: 0.2,
            metalness: 0.6,
          });
      const mainTorus = new THREE.Mesh(
        new THREE.TorusGeometry(ring.radius, isClay ? 8.2 : 5.2, isClay ? 12 : 12, 32),
        torusMat
      );
      mainTorus.rotation.y = Math.PI / 2;
      group.add(mainTorus);

      const innerRing = new THREE.Mesh(
        new THREE.TorusGeometry(ring.radius * 0.78, isClay ? 4.4 : 2.2, 8, 24),
        isClay
          ? this.createClayMaterial(p.boostRingInner, { emissiveIntensity: 0.28 })
          : new THREE.MeshBasicMaterial({ color: 0xffd166 })
      );
      innerRing.rotation.y = Math.PI / 2;
      group.add(innerRing);

      const portalMat = new THREE.MeshBasicMaterial({
        color: isClay ? p.boostRingInner : 0x38e8ff,
        transparent: true,
        opacity: isClay ? 0.1 : 0.14,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const portalDisc = new THREE.Mesh(new THREE.CircleGeometry(ring.radius * 0.88, 28), portalMat);
      portalDisc.rotation.y = Math.PI / 2;
      group.add(portalDisc);

      // Base mounting struts
      const strutMat = isClay
        ? this.createClayMaterial(p.hubPost, { emissiveIntensity: 0.12 })
        : new THREE.MeshStandardMaterial({
            color: 0x162447,
            emissive: 0x195e8a,
            emissiveIntensity: 0.55,
            roughness: 0.35,
            metalness: 0.75,
          });
      const strutGeo = new THREE.BoxGeometry(10, 9, 28);
      const strutL = new THREE.Mesh(strutGeo, strutMat);
      strutL.position.set(0, -ring.radius, -14);
      const strutR = new THREE.Mesh(strutGeo, strutMat);
      strutR.position.set(0, ring.radius, -14);
      group.add(strutL, strutR);

      // Floating energy chevrons drifting through gate along local +X
      const chevMat = isClay
        ? this.createClayMaterial(p.boostRingInner, { emissiveIntensity: 0.38 })
        : new THREE.MeshBasicMaterial({
            color: 0xffd166,
            side: THREE.DoubleSide,
            transparent: true,
            opacity: 0.85,
          });
      const chevGeo = isClay ? this.sharedClayChevronGeo : this.sharedChevronGeo;
      const chevrons: THREE.Mesh[] = [];
      for (let i = 0; i < 2; i++) {
        const c = new THREE.Mesh(chevGeo, chevMat);
        c.scale.set(1.15, 1.15, 1);
        c.position.set(i * 20, 0, 0);
        group.add(c);
        chevrons.push(c);
      }

      this.arenaGroup.add(group);
      this.boostRingVisuals.push({
        id: ring.id,
        group,
        torusMat,
        innerRing,
        portalMat,
        chevrons,
        baseRadius: ring.radius,
        isClay,
      });
    }
  }

  private buildPrisms3D(prisms: GameSimulation['prisms'], theme: VisualThemeSpec): void {
    const isClay = theme.materialStyle === 'clay';
    const p = theme.palette;

    for (const prism of prisms) {
      const group = new THREE.Group();
      group.position.set(prism.pos.x, -prism.pos.y, 12);

      if (isClay) {
        // Chunky coral-and-teal clay geode shell cradling a bright teal clay crystal core
        const crystalMat = this.createClayMaterial(p.prismCore, { emissiveIntensity: 0.34, flatShading: true });
        const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(prism.radius * 0.78, 0), crystalMat);
        group.add(crystal);

        const cageGroup = new THREE.Group();
        const cageMat = this.createClayMaterial(p.prismShell, { emissiveIntensity: 0.22 });
        // Two crossed hand-rolled coral clay geode bands + sculpted nubs
        const bandA = new THREE.Mesh(new THREE.TorusGeometry(prism.radius * 1.18, 5.2, 8, 16), cageMat);
        const bandB = new THREE.Mesh(new THREE.TorusGeometry(prism.radius * 1.18, 5.2, 8, 16), cageMat);
        bandB.rotation.x = Math.PI / 2;
        const bandC = new THREE.Mesh(new THREE.TorusGeometry(prism.radius * 1.18, 4.6, 8, 16), cageMat);
        bandC.rotation.y = Math.PI / 2;
        cageGroup.add(bandA, bandB, bandC);
        group.add(cageGroup);

        const plinth = new THREE.Mesh(
          new THREE.RingGeometry(prism.radius * 0.75, prism.radius * 0.98, 12),
          new THREE.MeshBasicMaterial({ color: p.prismShell, transparent: true, opacity: 0.32, side: THREE.DoubleSide })
        );
        plinth.position.z = -11;
        group.add(plinth);

        this.arenaGroup.add(group);
        this.prismVisuals.push({
          id: prism.id,
          group,
          crystal,
          crystalMat,
          cage: cageGroup,
          cageMat,
          baseRadius: prism.radius,
          isClay: true,
        });
      } else {
        const crystalMat = new THREE.MeshStandardMaterial({
          color: 0xff3cac,
          emissive: 0xd81b8a,
          emissiveIntensity: 0.95,
          roughness: 0.16,
          metalness: 0.45,
          flatShading: true,
        });
        const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(prism.radius * 0.86, 0), crystalMat);
        group.add(crystal);

        const cageGroup = new THREE.Group();
        const cageMat = new THREE.LineBasicMaterial({
          color: 0x38e8ff,
          transparent: true,
          opacity: 0.92,
        });
        const icoGeo = new THREE.IcosahedronGeometry(prism.radius * 1.32, 0);
        const wireCage = new THREE.LineSegments(new THREE.EdgesGeometry(icoGeo), cageMat);
        icoGeo.dispose();
        cageGroup.add(wireCage);

        const shieldShell = new THREE.Mesh(
          new THREE.IcosahedronGeometry(prism.radius * 1.28, 0),
          new THREE.MeshBasicMaterial({
            color: 0x38e8ff,
            transparent: true,
            opacity: 0.1,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
          })
        );
        cageGroup.add(shieldShell);
        group.add(cageGroup);

        const plinth = new THREE.Mesh(
          new THREE.RingGeometry(prism.radius * 0.75, prism.radius * 0.95, 6),
          new THREE.MeshBasicMaterial({ color: 0xff3cac, transparent: true, opacity: 0.35, side: THREE.DoubleSide })
        );
        plinth.position.z = -11;
        group.add(plinth);

        this.arenaGroup.add(group);
        this.prismVisuals.push({
          id: prism.id,
          group,
          crystal,
          crystalMat,
          cage: cageGroup,
          cageMat,
          baseRadius: prism.radius,
          isClay: false,
        });
      }
    }
  }

  private buildMagnets3D(sim: GameSimulation, theme: VisualThemeSpec): void {
    const isClay = theme.materialStyle === 'clay';
    const archGeo = new THREE.TorusGeometry(11, 4.2, 10, 18, Math.PI);
    const legGeo = new THREE.CylinderGeometry(4.2, 4.2, 9, 10);
    const tipGeo = new THREE.CylinderGeometry(4.4, 4.4, 4.5, 10);
    const ringGeo = new THREE.RingGeometry(24, 29, 36);

    const archMat = isClay
      ? this.createClayMaterial(0xff5a5f, { emissive: 0xd9383a, emissiveIntensity: 0.25 })
      : new THREE.MeshStandardMaterial({
          color: 0xff3cac,
          emissive: 0xff3cac,
          emissiveIntensity: 0.75,
          roughness: 0.25,
          metalness: 0.45,
        });
    const tipMat = isClay
      ? this.createClayMaterial(0xeef4ff, { emissive: 0x38e8ff, emissiveIntensity: 0.22 })
      : new THREE.MeshStandardMaterial({
          color: 0xe6fbff,
          emissive: 0x38e8ff,
          emissiveIntensity: 0.9,
          roughness: 0.2,
          metalness: 0.65,
        });

    sim.magnets.forEach((m, idx) => {
      const group = new THREE.Group();
      group.position.set(m.pos.x, -m.pos.y, 14);

      const body = new THREE.Group();
      const arch = new THREE.Mesh(archGeo, archMat);
      body.add(arch);

      const leftLeg = new THREE.Mesh(legGeo, archMat);
      leftLeg.position.set(-11, -4.5, 0);
      const rightLeg = new THREE.Mesh(legGeo, archMat);
      rightLeg.position.set(11, -4.5, 0);
      body.add(leftLeg, rightLeg);

      const leftTip = new THREE.Mesh(tipGeo, tipMat);
      leftTip.position.set(-11, -10.5, 0);
      const rightTip = new THREE.Mesh(tipGeo, tipMat);
      rightTip.position.set(11, -10.5, 0);
      body.add(leftTip, rightTip);

      body.scale.setScalar(1.05);
      group.add(body);

      const ringMat = new THREE.MeshBasicMaterial({
        color: isClay ? 0xff9f6b : 0xff3cac,
        transparent: true,
        opacity: 0.48,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const ring = new THREE.Mesh(ringGeo, ringMat);
      ring.position.z = -4;
      group.add(ring);

      this.arenaGroup.add(group);
      this.magnetVisuals.push({
        id: m.id,
        group,
        body,
        ring,
        ringMat,
        phase: idx * 1.4,
      });
    });
  }

  private buildShards3D(sim: GameSimulation, theme: VisualThemeSpec): void {
    const isClay = theme.materialStyle === 'clay';
    const clayPalette = theme.palette.shardPalette;

    for (let i = 0; i < sim.shards.length; i++) {
      const s = sim.shards[i];
      const shardColor = isClay ? clayPalette[i % clayPalette.length] : s.color;
      const matKey = `${theme.materialStyle}:${shardColor.toLowerCase()}`;
      let mat = this.sharedShardMats.get(matKey);
      if (!mat) {
        if (isClay) {
          mat = this.createClayMaterial(shardColor, {
            emissiveIntensity: 0.28,
            roughness: 0.76,
            metalness: 0.04,
          });
        } else {
          const col = new THREE.Color(shardColor);
          mat = new THREE.MeshStandardMaterial({
            color: col,
            emissive: col,
            emissiveIntensity: 0.9,
            roughness: 0.15,
            metalness: 0.35,
            flatShading: true,
          });
        }
        this.sharedShardMats.set(matKey, mat);
      }

      const mesh = new THREE.Mesh(isClay ? this.sharedClayShardGeo : this.sharedShardGeo, mat);
      if (isClay) {
        mesh.scale.set(1.05, 1.05, 1.05);
      } else {
        mesh.scale.set(0.86, 0.86, 1.38);
      }
      mesh.position.set(s.pos.x, -s.pos.y, 10);
      this.arenaGroup.add(mesh);

      const haloMat = new THREE.MeshBasicMaterial({
        color: shardColor,
        transparent: true,
        opacity: isClay ? 0.28 : 0.32,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const halo = new THREE.Mesh(this.sharedShardHaloGeo, haloMat);
      halo.position.set(s.pos.x, -s.pos.y, 0.8);
      this.arenaGroup.add(halo);

      this.shardVisuals.push({
        id: s.id,
        mesh,
        halo,
        baseX: s.pos.x,
        baseY: -s.pos.y,
        phase: i * 0.7,
      });
    }
  }

  private buildGuides3D(sim: GameSimulation, theme: VisualThemeSpec): void {
    const color = theme.materialStyle === 'clay' ? theme.palette.railChevron : '#ffd166';
    for (let i = 0; i < sim.guides.length; i++) {
      const g = sim.guides[i];
      const mat = new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity: 0.45,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(this.sharedGuideGeo, mat);
      mesh.position.set(g.pos.x, -g.pos.y, 1.6);
      mesh.rotation.z = -g.angle;
      this.arenaGroup.add(mesh);
      this.guideVisuals.push({ mesh, mat, phase: i * 0.45 });
    }
  }

  // =========================================================================
  // Dynamic Actors & FX Builders (Dual Neon + Clay Drone, Trails, Splats)
  // =========================================================================

  private createDroneAssembly() {
    // --- Variant A: Neon Cyber angular vector ship ---
    const hullMat = new THREE.MeshStandardMaterial({
      color: 0xf0f9ff,
      emissive: 0x38e8ff,
      emissiveIntensity: 0.45,
      roughness: 0.2,
      metalness: 0.72,
      flatShading: true,
    });
    const wingMat = new THREE.MeshStandardMaterial({
      color: 0x162b54,
      emissive: 0x22c8ff,
      emissiveIntensity: 0.65,
      roughness: 0.25,
      metalness: 0.78,
      flatShading: true,
    });
    const coreMat = new THREE.MeshBasicMaterial({ color: 0x7ef2ff });

    const noseGeo = new THREE.ConeGeometry(7.2, 24, 4);
    noseGeo.rotateZ(-Math.PI / 2);
    const nose = new THREE.Mesh(noseGeo, hullMat);
    nose.position.set(6, 0, 0);
    this.droneShipNeon.add(nose);

    const tailGeo = new THREE.ConeGeometry(6.4, 13, 4);
    tailGeo.rotateZ(Math.PI / 2);
    const tail = new THREE.Mesh(tailGeo, wingMat);
    tail.position.set(-8, 0, 0);
    this.droneShipNeon.add(tail);

    const wingShape = new THREE.Shape();
    wingShape.moveTo(6, 2);
    wingShape.lineTo(-12, 16);
    wingShape.lineTo(-15, 13);
    wingShape.lineTo(-7, 2);
    wingShape.closePath();
    const leftWingGeo = new THREE.ExtrudeGeometry(wingShape, { depth: 2.8, bevelEnabled: false });
    leftWingGeo.translate(0, 0, -1.4);
    this.droneShipNeon.add(new THREE.Mesh(leftWingGeo, wingMat));
    const rightWing = new THREE.Mesh(leftWingGeo.clone(), wingMat);
    rightWing.scale.y = -1;
    this.droneShipNeon.add(rightWing);

    const fin = new THREE.Mesh(new THREE.BoxGeometry(14, 2.2, 6), hullMat);
    fin.position.set(-3, 0, 4.2);
    this.droneShipNeon.add(fin);

    const cockpit = new THREE.Mesh(new THREE.OctahedronGeometry(4.4, 0), coreMat);
    cockpit.scale.set(1.3, 0.85, 0.85);
    cockpit.position.set(1.5, 0, 3.2);
    this.droneShipNeon.add(cockpit);

    const thruster = new THREE.Mesh(new THREE.ConeGeometry(4.6, 13, 8), coreMat);
    thruster.rotation.z = Math.PI / 2;
    thruster.position.set(-15, 0, 0);
    this.droneShipNeon.add(thruster);

    // --- Variant B: Platypus-inspired Chunky Tangerine-Yellow Clay Spaceship ---
    const clayBodyMat = this.createClayMaterial('#ffae19', { emissiveIntensity: 0.24, roughness: 0.82 });
    const clayAccentMat = this.createClayMaterial('#e05a2b', { emissiveIntensity: 0.2, roughness: 0.84 });
    const clayCockpitMat = this.createClayMaterial('#2a2220', { emissiveIntensity: 0.06, roughness: 0.35, metalness: 0.12 });
    const clayCreamMat = this.createClayMaterial('#fff3d6', { emissiveIntensity: 0.2, roughness: 0.82 });
    const clayFlameMat = new THREE.MeshBasicMaterial({ color: 0xffe082 });

    // Plump hand-sculpted rounded fuselage (ovoid nose to tail)
    const clayHullGeo = this.sculptLumpyGeometry(new THREE.SphereGeometry(10.5, 16, 12), 0.05, 88);
    const clayHull = new THREE.Mesh(clayHullGeo, clayBodyMat);
    clayHull.scale.set(1.62, 0.86, 0.78);
    clayHull.position.set(1, 0, 0);
    this.droneShipClay.add(clayHull);

    // Rounded stout triangular clay wings (beveled so edges feel hand-molded)
    const clayWingShape = new THREE.Shape();
    clayWingShape.moveTo(7, 4);
    clayWingShape.lineTo(-9, 17);
    clayWingShape.quadraticCurveTo(-13, 17.5, -13.5, 13);
    clayWingShape.lineTo(-9.5, 4);
    clayWingShape.closePath();
    const clayWingGeo = new THREE.ExtrudeGeometry(clayWingShape, {
      depth: 3.4,
      bevelEnabled: true,
      bevelThickness: 1.8,
      bevelSize: 1.5,
      bevelSegments: 3,
    });
    clayWingGeo.translate(0, 0, -1.7);
    this.droneShipClay.add(new THREE.Mesh(clayWingGeo, clayBodyMat));
    const clayWingR = new THREE.Mesh(clayWingGeo.clone(), clayBodyMat);
    clayWingR.scale.y = -1;
    this.droneShipClay.add(clayWingR);

    // Terracotta clay wingtip stripes & dorsal tail fin
    const tipGeo = new THREE.SphereGeometry(3.4, 10, 8);
    const tipL = new THREE.Mesh(tipGeo, clayAccentMat);
    tipL.scale.set(1.5, 0.75, 0.8);
    tipL.position.set(-10.5, 14.5, 0);
    const tipR = new THREE.Mesh(tipGeo, clayAccentMat);
    tipR.scale.set(1.5, 0.75, 0.8);
    tipR.position.set(-10.5, -14.5, 0);
    this.droneShipClay.add(tipL, tipR);

    const clayFin = new THREE.Mesh(new THREE.SphereGeometry(5.5, 10, 8), clayAccentMat);
    clayFin.scale.set(1.4, 0.42, 1.15);
    clayFin.position.set(-7.5, 0, 6.2);
    this.droneShipClay.add(clayFin);

    // Dark glossy button cockpit dome with cream clay collar ring
    const canopyRim = new THREE.Mesh(new THREE.TorusGeometry(5.1, 1.3, 8, 16), clayCreamMat);
    canopyRim.position.set(4.2, 0, 5.8);
    this.droneShipClay.add(canopyRim);
    const canopyDome = new THREE.Mesh(new THREE.SphereGeometry(4.8, 12, 10), clayCockpitMat);
    canopyDome.scale.set(1.15, 0.92, 0.72);
    canopyDome.position.set(4.2, 0, 6.6);
    this.droneShipClay.add(canopyDome);

    // Cute hand-pressed clay rivet dots on the nose
    const rivetGeo = new THREE.SphereGeometry(1.15, 6, 6);
    for (const ry of [-3.5, 3.5]) {
      const riv = new THREE.Mesh(rivetGeo, clayAccentMat);
      riv.position.set(12.2, ry, 3.8);
      this.droneShipClay.add(riv);
    }

    // Terracotta clay engine nozzle + glowing flame bulb
    const nozzleGeo = new THREE.CylinderGeometry(5.2, 6.2, 6.5, 12);
    nozzleGeo.rotateZ(Math.PI / 2);
    const nozzle = new THREE.Mesh(nozzleGeo, clayAccentMat);
    nozzle.position.set(-15.5, 0, 0);
    this.droneShipClay.add(nozzle);

    const flameBulb = new THREE.Mesh(new THREE.SphereGeometry(4.4, 10, 8), clayFlameMat);
    flameBulb.scale.set(1.55, 0.85, 0.85);
    flameBulb.position.set(-20, 0, 0);
    this.droneShipClay.add(flameBulb);

    this.droneShip.add(this.droneShipNeon, this.droneShipClay);
    this.droneShip.rotation.order = 'ZYX';
    this.droneGroup.add(this.droneShip);

    // Additive kinetic aura
    const auraMat = new THREE.MeshBasicMaterial({
      color: 0x38e8ff,
      transparent: true,
      opacity: 0.25,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const auraMesh = new THREE.Mesh(new THREE.CircleGeometry(21, 24), auraMat);
    auraMesh.position.z = -1;
    this.droneGroup.add(auraMesh);

    // Crisp ground footprint ring on Z = 0.6
    const groundRingMat = new THREE.MeshBasicMaterial({
      color: 0x38e8ff,
      transparent: true,
      opacity: 0.42,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const groundRing = new THREE.Mesh(new THREE.RingGeometry(10.5, 12.6, 24), groundRingMat);
    groundRing.position.z = -9.4;
    this.droneGroup.add(groundRing);

    // Dynamic magnetic attraction field ring (subtle passive aura; bright pulsing magenta/gold when boosted)
    const magnetRingMat = new THREE.MeshBasicMaterial({
      color: 0x38e8ff,
      transparent: true,
      opacity: 0.1,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const magnetRing = new THREE.Mesh(new THREE.RingGeometry(0.96, 1.0, 48), magnetRingMat);
    magnetRing.position.z = -7.5;
    this.droneGroup.add(magnetRing);

    // Rail-grind contact flare
    const railFlareMat = new THREE.MeshBasicMaterial({
      color: 0xffd166,
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const railFlareMesh = new THREE.Mesh(new THREE.ConeGeometry(7.5, 48, 8), railFlareMat);
    railFlareMesh.rotation.z = Math.PI / 2;
    railFlareMesh.position.set(-28, 0, -2);
    this.railFlareGroup.add(railFlareMesh);
    this.railFlareGroup.visible = false;
    this.droneGroup.add(this.railFlareGroup);

    return {
      hullMat,
      wingMat,
      coreMat,
      clayBodyMat,
      clayAccentMat,
      clayFlameMat,
      auraMat,
      auraMesh,
      groundRing,
      groundRingMat,
      magnetRing,
      magnetRingMat,
      railFlareMesh,
      railFlareMat,
    };
  }

  private createTetherVisuals() {
    const unitCyl = new THREE.CylinderGeometry(1, 1, 1, 8, 1, true);
    const outerMat = new THREE.MeshBasicMaterial({
      color: 0x38e8ff,
      transparent: true,
      opacity: 0.42,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const innerMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const sliceMat = new THREE.MeshBasicMaterial({
      color: 0xff3cac,
      transparent: true,
      opacity: 0.55,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });

    const outerBeam = new THREE.Mesh(unitCyl, outerMat);
    const innerBeam = new THREE.Mesh(unitCyl.clone(), innerMat);
    const sliceBeam = new THREE.Mesh(unitCyl.clone(), sliceMat);
    this.tetherGroup.add(outerBeam, innerBeam, sliceBeam);

    const orbitGeo = new THREE.BufferGeometry();
    orbitGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(48 * 3), 3));
    const orbitMat = new THREE.LineBasicMaterial({
      color: 0x38e8ff,
      transparent: true,
      opacity: 0.45,
    });
    const orbitLine = new THREE.Line(orbitGeo, orbitMat);
    this.tetherGroup.add(orbitLine);

    this.tetherGroup.visible = false;
    return { outerBeam, outerMat, innerBeam, innerMat, sliceBeam, sliceMat, orbitGeo, orbitMat };
  }

  private createSightlineVisuals() {
    const mainGeo = new THREE.BufferGeometry();
    mainGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(6), 3));
    const mainMat = new THREE.LineDashedMaterial({
      color: 0xe1f4ff,
      dashSize: 9,
      gapSize: 9,
      transparent: true,
      opacity: 0.78,
    });
    const mainLine = new THREE.Line(mainGeo, mainMat);

    const bounceGeo = new THREE.BufferGeometry();
    bounceGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(6), 3));
    const bounceMat = new THREE.LineDashedMaterial({
      color: 0x38e8ff,
      dashSize: 8,
      gapSize: 8,
      transparent: true,
      opacity: 0.55,
    });
    const bounceLine = new THREE.Line(bounceGeo, bounceMat);

    const hitMarkerMat = new THREE.MeshBasicMaterial({ color: 0x38e8ff });
    const hitMarker = new THREE.Mesh(new THREE.SphereGeometry(5, 10, 10), hitMarkerMat);

    const crossVerts = new Float32Array([
      -8, -8, 0, 8, 8, 0,
      8, -8, 0, -8, 8, 0,
    ]);
    const crossGeo = new THREE.BufferGeometry();
    crossGeo.setAttribute('position', new THREE.BufferAttribute(crossVerts, 3));
    const hazardCross = new THREE.LineSegments(crossGeo, new THREE.LineBasicMaterial({ color: 0xff3b5c }));

    this.sightlineGroup.add(mainLine, bounceLine, hitMarker, hazardCross);
    this.sightlineGroup.visible = false;

    return { mainLine, mainGeo, mainMat, bounceLine, bounceGeo, bounceMat, hitMarker, hitMarkerMat, hazardCross };
  }

  private createTrailVisuals() {
    const positions = new Float32Array(MAX_TRAIL_VERTS * 2 * 3);
    const colors = new Float32Array(MAX_TRAIL_VERTS * 2 * 3);
    const indices: number[] = [];
    for (let i = 0; i < MAX_TRAIL_VERTS - 1; i++) {
      const a = i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      indices.push(a, b, c, b, d, c);
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.setIndex(indices);
    geo.setDrawRange(0, 0);

    const mat = new THREE.MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.88,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });

    const mesh = new THREE.Mesh(geo, mat);
    mesh.frustumCulled = false;
    return { mesh, geo, positions, colors };
  }

  private createClayTrailVisuals() {
    // Puffy rounded cream/peach matte clay thruster cloud spheres!
    const geo = this.sculptLumpyGeometry(new THREE.IcosahedronGeometry(1, 1), 0.14, 19);
    const mat = this.createClayMaterial(0xffffff, { emissive: 0xfff1d6, emissiveIntensity: 0.22, roughness: 0.85 });
    const inst = new THREE.InstancedMesh(geo, mat, MAX_CLAY_TRAIL_PUFFS);
    inst.frustumCulled = false;
    inst.setColorAt(0, new THREE.Color(0xfff1d6));
    inst.count = 0;
    return { inst, mat };
  }

  private initRingPool(): void {
    for (let i = 0; i < MAX_RINGS; i++) {
      const geo = new THREE.RingGeometry(0.88, 1.0, 36);
      const mat = new THREE.MeshBasicMaterial({
        color: 0x38e8ff,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.visible = false;
      mesh.position.z = 7;
      this.scene.add(mesh);
      this.ringPool.push({ mesh, mat });
    }
  }

  private createRecoveryBeaconVisuals() {
    const outerMat = new THREE.MeshBasicMaterial({
      color: 0x7dffb3,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const outerRing = new THREE.Mesh(new THREE.RingGeometry(24, 30, 36), outerMat);
    outerRing.position.z = 11;

    const innerMat = new THREE.MeshBasicMaterial({
      color: 0xffd54f,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const innerRing = new THREE.Mesh(new THREE.RingGeometry(13, 18, 36), innerMat);
    innerRing.position.z = 13;

    this.recoveryBeaconGroup.add(outerRing, innerRing);
    this.recoveryBeaconGroup.visible = false;
    return { outerRing, outerMat, innerRing, innerMat };
  }

  private createGhostVisuals() {
    const mat = new THREE.MeshBasicMaterial({
      color: 0x38e8ff,
      transparent: true,
      opacity: 0.42,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(this.createChevronGeometry(24, 12, 6), mat);
    mesh.position.z = 16;

    const ringMat = new THREE.MeshBasicMaterial({
      color: 0x38e8ff,
      transparent: true,
      opacity: 0.34,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const ring = new THREE.Mesh(new THREE.RingGeometry(17, 21, 28), ringMat);
    ring.position.z = 14;

    this.ghostGroup.add(mesh, ring);
    this.ghostGroup.visible = false;
    return { mesh, mat, ring, ringMat };
  }

  private createParticleSystem() {
    const positions = new Float32Array(MAX_PARTICLES * 3);
    const colors = new Float32Array(MAX_PARTICLES * 3);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.setDrawRange(0, 0);

    const mat = new THREE.PointsMaterial({
      size: 16,
      map: this.softDotTex,
      vertexColors: true,
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      sizeAttenuation: true,
    });

    const points = new THREE.Points(geo, mat);
    points.frustumCulled = false;
    return { points, geo, positions, colors };
  }

  private createClaySplatSystem() {
    // Blobby 3D matte clay splat-chunks for iconic Platypus explosions!
    const geo = this.sculptLumpyGeometry(new THREE.IcosahedronGeometry(1, 1), 0.24, 61);
    const mat = this.createClayMaterial(0xffffff, { emissive: 0xff6b3d, emissiveIntensity: 0.22, roughness: 0.8 });
    const inst = new THREE.InstancedMesh(geo, mat, MAX_CLAY_SPLATS);
    inst.frustumCulled = false;
    inst.setColorAt(0, new THREE.Color(0xff6b3d));
    inst.count = 0;
    return { inst, mat };
  }

  // =========================================================================
  // Per-Frame 3D Updates
  // =========================================================================

  private updateDiorama(decorTime: number): void {
    for (const d of this.dioramaBodies) {
      d.obj.rotation.x = d.phase + decorTime * d.rotSpeedX;
      d.obj.rotation.y = d.phase * 1.3 + decorTime * d.rotSpeedY;
      d.obj.rotation.z = decorTime * d.rotSpeedZ + d.phase;
      d.obj.position.z = d.baseZ + Math.sin(decorTime * 0.7 + d.phase) * d.bobAmp;
    }
  }

  private updateHubs(sim: GameSimulation, decorTime: number): void {
    const simHubMap = new Map(sim.hubs.map((h) => [h.id, h]));

    for (const hv of this.hubVisuals) {
      const hub = simHubMap.get(hv.id);
      if (!hub) continue;

      const isAttached = sim.drone.tether?.hubId === hub.id;
      const isNearest = sim.nearestHubId === hub.id && !sim.drone.tether;
      const effectiveRange = Math.max(hub.latchRadius, sim.tuning.latchRange);

      // Decorative idle spin uses stop-motion decorTime in Clay Cosmos; attached spin stays smooth!
      const spinTime = isAttached ? sim.simTime : decorTime;
      hv.core.rotation.z = -spinTime * 1.15;
      if (hub.type === 'elastic' && !this.isClayTheme()) {
        hv.core.rotation.x = Math.sin(spinTime * 1.8) * 0.35;
        hv.core.rotation.y = Math.cos(spinTime * 1.5) * 0.35;
      }

      const stretchBoost =
        isAttached && hub.type === 'elastic' && sim.drone.tether
          ? 1 + Math.min(0.18, Math.abs(sim.drone.tether.elasticStretch) * 0.0025)
          : 1;
      const pulseScale = 1 + hub.pulseAnim * 0.16;
      const s = stretchBoost * pulseScale;
      hv.core.scale.set(s, s, s);

      hv.halo.rotation.z = spinTime * (isAttached ? 2.5 : 0.85);
      const haloScale = (hub.radius + 16 + hub.pulseAnim * 10) / (hub.radius + 16);
      hv.halo.scale.set(haloScale, haloScale, 1);

      if (isAttached) {
        hv.haloMat.color.setHex(0xffffff);
        if ('opacity' in hv.haloMat) hv.haloMat.opacity = 0.98;
      } else if (isNearest) {
        hv.haloMat.color.copy(hv.baseColor);
        if ('opacity' in hv.haloMat) hv.haloMat.opacity = 0.92;
      } else {
        hv.haloMat.color.copy(hv.baseColor);
        if ('opacity' in hv.haloMat) hv.haloMat.opacity = this.isClayTheme() ? 1.0 : 0.48;
      }

      hv.latchRing.visible = isNearest || isAttached;
      if (hv.latchRing.visible) {
        hv.latchRing.scale.set(effectiveRange, effectiveRange, 1);
        hv.latchMat.opacity = isAttached ? 0.38 : 0.25;
      }

      // Capacitor charge display
      if (hv.chargeBeads) {
        const litCount = Math.round(hub.charge * hv.chargeBeads.length);
        for (let i = 0; i < hv.chargeBeads.length; i++) {
          const lit = hub.charge > 0.01 && i < litCount;
          hv.chargeBeads[i].visible = lit;
          if (lit) {
            const pop = 1 + Math.sin(sim.simTime * 10 + i) * 0.12;
            hv.chargeBeads[i].scale.setScalar(pop);
          }
        }
      } else if (hv.chargeArc && hv.chargeMat) {
        if (hub.charge > 0.01) {
          hv.chargeArc.visible = true;
          const quant = Math.max(1, Math.round(hub.charge * 36));
          if (quant !== hv.lastChargeQuant) {
            hv.lastChargeQuant = quant;
            hv.chargeArc.geometry.dispose();
            hv.chargeArc.geometry = new THREE.TorusGeometry(
              hub.radius + 26,
              3.4,
              8,
              Math.max(4, quant),
              (quant / 36) * Math.PI * 2
            );
          }
        } else {
          hv.chargeArc.visible = false;
        }
      }
    }
  }

  private updateBumpers(sim: GameSimulation): void {
    const simBumperMap = new Map(sim.bumpers.map((b) => [b.id, b]));
    for (const bv of this.bumperVisuals) {
      const b = simBumperMap.get(bv.id);
      if (!b) continue;

      const flash = b.hitFlash;
      if (bv.isClay) {
        // Tactile clay squash-and-stretch bounce on impact!
        const squashXY = 1 + flash * 0.32;
        const stretchZ = flash > 0.5 ? 1 - (flash - 0.5) * 0.45 : 1 + flash * 0.4;
        bv.capGroup.scale.set(squashXY, squashXY, Math.max(0.68, stretchZ));
        bv.capGroup.position.z = flash * 12;

        if (flash > 0.15) {
          bv.drumMat.emissive.setHex(0xffe082);
          bv.drumMat.emissiveIntensity = 0.45 + flash * 0.55;
        } else {
          bv.drumMat.emissive.set(this.activeTheme.palette.bumperBody);
          bv.drumMat.emissiveIntensity = 0.2;
        }
      } else {
        const popScale = 1 + flash * 0.24;
        bv.capGroup.scale.set(popScale, popScale, 1 + flash * 0.15);
        bv.capGroup.position.z = flash * 14;

        if (flash > 0.15) {
          bv.drumMat.emissive.setHex(0xffffff);
          bv.drumMat.emissiveIntensity = 0.9 + flash * 0.8;
          bv.ringMat.color.setHex(0xffffff);
          bv.innerMat.color.setHex(0xffffff);
        } else {
          bv.drumMat.emissive.setHex(0xa11a76);
          bv.drumMat.emissiveIntensity = 0.72;
          bv.ringMat.color.setHex(0xff3cac);
          bv.innerMat.color.setHex(0xffd166);
        }
      }
    }
  }

  private updateMagRails(sim: GameSimulation): void {
    const activeRide = sim.drone.railRide;

    for (const rv of this.railVisuals) {
      const isActive = activeRide?.railId === rv.id;
      const isOverclock = Boolean(isActive && activeRide?.overclocked);

      if (rv.isClay) {
        if (isOverclock) {
          rv.sideRailMat.color.copy(rv.overclockColor);
          rv.sideRailMat.emissive.copy(rv.overclockColor);
          rv.sideRailMat.emissiveIntensity = 0.55;
          rv.chevronMat.color.setHex(0xfff5cc);
        } else if (isActive) {
          rv.sideRailMat.color.setHex(0xffe6a3);
          rv.sideRailMat.emissive.setHex(0xffd147);
          rv.sideRailMat.emissiveIntensity = 0.35;
          rv.chevronMat.color.setHex(0xfff3b0);
        } else {
          rv.sideRailMat.color.copy(rv.baseColor);
          rv.sideRailMat.emissive.copy(rv.baseColor);
          rv.sideRailMat.emissiveIntensity = 0.22;
          rv.chevronMat.color.copy(rv.defaultChevronColor);
        }
      } else {
        if (isOverclock) {
          rv.sideRailMat.color.copy(this.goldColor);
          rv.sideRailMat.emissive.copy(this.goldColor);
          rv.sideRailMat.emissiveIntensity = 1.9;
          rv.ribMat.color.copy(this.goldColor);
          if ('opacity' in rv.ribMat) rv.ribMat.opacity = 0.85;
          rv.chevronMat.color.setHex(0xfff4c2);
        } else if (isActive) {
          rv.sideRailMat.color.copy(rv.baseColor);
          rv.sideRailMat.emissive.copy(rv.baseColor);
          rv.sideRailMat.emissiveIntensity = 1.55;
          rv.ribMat.color.setHex(0x88f4ff);
          if ('opacity' in rv.ribMat) rv.ribMat.opacity = 0.68;
          rv.chevronMat.color.setHex(0xe8fdff);
        } else {
          rv.sideRailMat.color.copy(rv.baseColor);
          rv.sideRailMat.emissive.copy(rv.baseColor);
          rv.sideRailMat.emissiveIntensity = 1.05;
          rv.ribMat.color.copy(rv.baseColor);
          if ('opacity' in rv.ribMat) rv.ribMat.opacity = 0.42;
          rv.chevronMat.color.setHex(0xc8f8ff);
        }
      }

      const count = rv.chevrons.length;
      const spacing = rv.totalLen / count;
      const flowSpeed = isOverclock ? 310 : isActive ? 215 : 120;
      const offset = (sim.simTime * flowSpeed) % spacing;

      for (let i = 0; i < count; i++) {
        const d = (offset + i * spacing) % rv.totalLen;
        const s = this.sampleRailAtDist(rv.rail.points, rv.cumLens, d);
        const c = rv.chevrons[i];
        c.position.set(s.x, -s.y, isOverclock ? 10.2 : rv.isClay ? 9.2 : 8.2);
        c.rotation.z = -s.angle;
      }
    }
  }

  private updateBoostRings(sim: GameSimulation, decorTime: number): void {
    const map = new Map(sim.boostRings.map((r) => [r.id, r]));
    for (const br of this.boostRingVisuals) {
      const ring = map.get(br.id);
      if (!ring) continue;

      const flash = Math.max(0, Math.min(1, ring.cooldown / 0.35));
      const pulse = 0.5 + 0.5 * Math.sin(decorTime * 5.5 + ring.pos.x * 0.01);
      const pop = 1 + flash * 0.2 + pulse * 0.025;
      br.group.scale.set(pop, pop, pop);

      br.innerRing.rotation.x = decorTime * 2.1;
      if (br.isClay) {
        br.torusMat.emissive.set(flash > 0.08 ? this.activeTheme.palette.boostRingInner : this.activeTheme.palette.boostRingOuter);
        br.torusMat.emissiveIntensity = 0.24 + flash * 0.6;
        br.portalMat.opacity = 0.08 + pulse * 0.04 + flash * 0.24;
      } else {
        br.torusMat.emissive.setHex(flash > 0.08 ? 0xffd166 : 0x22c8ff);
        br.torusMat.emissiveIntensity = 1.0 + flash * 1.4;
        br.portalMat.opacity = 0.12 + pulse * 0.06 + flash * 0.28;
        br.portalMat.color.setHex(flash > 0.08 ? 0xffd166 : 0x38e8ff);
      }

      for (let i = 0; i < br.chevrons.length; i++) {
        const phase = ((sim.simTime * 1.8 + i * 0.5) % 1) - 0.35;
        br.chevrons[i].position.x = phase * 42;
      }
    }
  }

  private updatePrisms(sim: GameSimulation, decorTime: number): void {
    const map = new Map(sim.prisms.map((p) => [p.id, p]));
    for (let i = 0; i < this.prismVisuals.length; i++) {
      const pv = this.prismVisuals[i];
      const p = map.get(pv.id);
      if (!p || p.destroyed) {
        pv.group.visible = false;
        continue;
      }

      pv.group.visible = true;
      const bob = Math.sin(decorTime * 3.2 + i * 1.1) * 4;
      pv.group.position.z = 12 + bob;

      pv.crystal.rotation.z = decorTime * 1.4 + i;
      pv.crystal.rotation.x = decorTime * 0.9;
      pv.cage.rotation.z = -decorTime * 0.75;
      pv.cage.rotation.y = decorTime * 0.55;

      const scalePop = 1 + p.hitFlash * 0.24;
      pv.group.scale.set(scalePop, scalePop, scalePop);
      if (pv.isClay) {
        pv.crystalMat.emissive.set(p.hitFlash > 0.08 ? '#ffd54f' : this.activeTheme.palette.prismCore);
        pv.crystalMat.emissiveIntensity = 0.32 + p.hitFlash * 0.5;
      } else {
        pv.crystalMat.emissive.setHex(p.hitFlash > 0.08 ? 0xffd166 : 0xd81b8a);
        pv.cageMat.color.setHex(p.hitFlash > 0.08 ? 0xffd166 : 0x38e8ff);
      }
    }
  }

  private updateMagnets(sim: GameSimulation, decorTime: number): void {
    for (let i = 0; i < this.magnetVisuals.length; i++) {
      const mv = this.magnetVisuals[i];
      const magnet = sim.magnets[i];
      if (!magnet || magnet.collected) {
        mv.group.visible = false;
        continue;
      }
      mv.group.visible = true;
      const bob = Math.sin(decorTime * 3.1 + mv.phase) * 4;
      mv.body.position.z = bob;
      mv.body.rotation.y = decorTime * 1.6 + mv.phase;
      mv.body.rotation.z = Math.sin(decorTime * 2.2 + mv.phase) * 0.22;

      const pulse = 0.5 + 0.5 * Math.sin(sim.simTime * 5.2 + mv.phase);
      mv.ring.scale.setScalar(0.92 + pulse * 0.34);
      mv.ringMat.opacity = 0.28 + pulse * 0.28;
    }
  }

  private updateShards(sim: GameSimulation, decorTime: number): void {
    const map = new Map(sim.shards.map((s) => [s.id, s]));
    for (const sv of this.shardVisuals) {
      const s = map.get(sv.id);
      if (!s || s.collected) {
        sv.mesh.visible = false;
        sv.halo.visible = false;
        continue;
      }
      sv.mesh.visible = true;
      sv.halo.visible = true;

      const bob = Math.sin(decorTime * 4.2 + sv.phase) * 4.5;
      sv.mesh.position.set(sv.baseX, sv.baseY, 10 + bob);
      sv.mesh.rotation.z = decorTime * 2.1 + sv.phase;
      sv.mesh.rotation.x = Math.sin(decorTime * 1.6 + sv.phase) * 0.35;

      const haloPulse = 0.92 + 0.16 * Math.sin(decorTime * 4.2 + sv.phase);
      sv.halo.scale.set(haloPulse, haloPulse, 1);
    }
  }

  private updateGuides(decorTime: number): void {
    for (const gv of this.guideVisuals) {
      gv.mat.opacity = 0.26 + 0.34 * (0.5 + 0.5 * Math.sin(decorTime * 5 - gv.phase));
    }
  }

  private updateFlowPath(sim: GameSimulation): void {
    if (this.flowBeads.length === 0 || this.flowPathTotalLen < 8) return;
    const count = this.flowBeads.length;
    const spacing = this.flowPathTotalLen / count;
    const offset = (sim.simTime * 165) % spacing;

    for (let i = 0; i < count; i++) {
      const d = (offset + i * spacing) % this.flowPathTotalLen;
      const s = this.sampleRailAtDist(this.flowPathPoints, this.flowPathCumLens, d);
      const pulse = 0.85 + 0.35 * Math.sin(sim.simTime * 4.5 + i * 0.9);
      const bead = this.flowBeads[i];
      bead.position.set(s.x, -s.y, -16.5);
      bead.scale.setScalar(pulse);
    }
    if (this.flowBeadMat) {
      this.flowBeadMat.opacity = 0.42 + 0.16 * Math.sin(sim.simTime * 3.2);
    }
  }

  private updateRecoveryBeacon(sim: GameSimulation): void {
    const target = sim.recoveryTarget;
    if (!target || target.urgency <= 0.05 || !sim.drone.alive) {
      this.recoveryBeaconGroup.visible = false;
      return;
    }

    const urgency = Math.min(1, target.urgency);
    const pulse = 0.5 + 0.5 * Math.sin(sim.simTime * 7.5);
    const isRail = target.kind === 'rail';

    this.recoveryBeaconGroup.visible = true;
    this.recoveryBeaconGroup.position.set(target.pos.x, -target.pos.y, 0);

    const outerScale = 0.9 + pulse * 0.55;
    this.recoveryOuterRing.scale.setScalar(outerScale);
    this.recoveryOuterMat.color.setHex(isRail ? 0x7dffb3 : 0xffd54f);
    this.recoveryOuterMat.opacity = urgency * (0.45 + pulse * 0.45);

    const innerScale = 0.85 + (1 - pulse) * 0.4;
    this.recoveryInnerRing.scale.setScalar(innerScale);
    this.recoveryInnerMat.color.setHex(isRail ? 0xffd54f : 0x7dffb3);
    this.recoveryInnerMat.opacity = urgency * (0.55 + (1 - pulse) * 0.35);
  }

  private updateGhost(sim: GameSimulation): void {
    const pose = sim.getGhostPose();
    if (!pose) {
      this.ghostGroup.visible = false;
      return;
    }

    const pulse = 0.5 + 0.5 * Math.sin(sim.simTime * 5.2);
    const isClay = this.isClayTheme();
    const hex = pose.surge ? 0xffd166 : isClay ? 0xffe5a3 : 0x38e8ff;

    this.ghostGroup.visible = true;
    this.ghostGroup.position.set(pose.x, -pose.y, 0);
    this.ghostMesh.rotation.z = -pose.angle;
    this.ghostMat.color.setHex(hex);
    this.ghostMat.opacity = 0.34 + pulse * 0.14;
    this.ghostRingMat.color.setHex(hex);
    this.ghostRingMat.opacity = 0.24 + pulse * 0.12;
    this.ghostRing.scale.setScalar(0.95 + pulse * 0.16);
  }

  private updateDrone(sim: GameSimulation, dt: number): void {
    const d = sim.drone;
    if (!d.alive) {
      this.droneGroup.visible = false;
      this.droneLight.intensity = 0;
      return;
    }

    const flicker = d.invulnTimer > 0 && Math.floor(sim.simTime * 24) % 2 === 0;
    this.droneGroup.visible = !flicker;

    const speed = len(d.vel);
    const angle = speed > 10 ? Math.atan2(d.vel.y, d.vel.x) : sim.launchAimAngle;
    const isOverclocking = Boolean(d.railRide?.overclocked);
    const isSurging = d.surgeTimer > 0 || isOverclocking;

    // Silky smooth 60/120fps banking around ship's own nose axis ('ZYX')
    let deltaAngle = angle - this.prevDroneAngle;
    while (deltaAngle > Math.PI) deltaAngle -= Math.PI * 2;
    while (deltaAngle < -Math.PI) deltaAngle += Math.PI * 2;
    this.prevDroneAngle = angle;

    const turnRate = deltaAngle / Math.max(0.008, dt);
    const targetBank = THREE.MathUtils.clamp(-turnRate * 0.18, -0.72, 0.72);
    this.droneBank += (targetBank - this.droneBank) * Math.min(1, dt * 11);

    const hoverZ = 10 + Math.sin(sim.simTime * 6) * 1.2 + (isOverclocking ? 2.5 : 0);
    this.droneGroup.position.set(d.pos.x, -d.pos.y, hoverZ);
    this.droneShip.rotation.set(this.droneBank, 0, -angle);

    const shipScale = isOverclocking ? 1.18 : isSurging ? 1.12 : 1.0;
    this.droneShip.scale.set(shipScale, shipScale, shipScale);

    if (this.isClayTheme()) {
      const p = this.activeTheme.palette;
      if (isSurging) {
        this.droneClayBodyMat.color.set(p.droneSurge);
        this.droneClayBodyMat.emissive.set(p.droneSurge);
        this.droneClayBodyMat.emissiveIntensity = isOverclocking ? 0.55 : 0.42;
        this.droneClayAccentMat.color.set('#ffd54f');
        this.droneClayFlameMat.color.setHex(0xffffff);
        this.droneAuraMat.color.set(p.droneSurge);
        this.droneAuraMat.opacity = isOverclocking ? 0.34 : 0.24;
        this.droneAuraMesh.scale.setScalar(isOverclocking ? 1.42 : 1.25);
        this.droneLight.color.set(p.droneSurge);
        this.droneLight.intensity = isOverclocking ? 500 : 420;
      } else {
        this.droneClayBodyMat.color.set(p.droneBody);
        this.droneClayBodyMat.emissive.set(p.droneBody);
        this.droneClayBodyMat.emissiveIntensity = 0.24;
        this.droneClayAccentMat.color.set(p.droneAccent);
        this.droneClayFlameMat.color.setHex(0xffe082);
        this.droneAuraMat.color.set(p.droneBody);
        this.droneAuraMat.opacity = 0.18;
        this.droneAuraMesh.scale.setScalar(1.0);
        this.droneLight.color.setHex(0xffe3a8);
        this.droneLight.intensity = 350;
      }
    } else if (isSurging) {
      this.droneHullMat.color.setHex(0xfff4cc);
      this.droneHullMat.emissive.setHex(0xffd166);
      this.droneHullMat.emissiveIntensity = isOverclocking ? 1.25 : 0.95;
      this.droneWingMat.emissive.setHex(0xff3cac);
      this.droneWingMat.emissiveIntensity = 1.05;
      this.droneCoreMat.color.setHex(0xffd166);
      this.droneAuraMat.color.setHex(0xffd166);
      this.droneAuraMat.opacity = isOverclocking ? 0.42 : 0.32;
      this.droneAuraMesh.scale.setScalar(isOverclocking ? 1.45 : 1.28);
      this.droneLight.color.setHex(0xffd166);
      this.droneLight.intensity = isOverclocking ? 520 : 440;
    } else {
      this.droneHullMat.color.setHex(0xf0f9ff);
      this.droneHullMat.emissive.setHex(0x38e8ff);
      this.droneHullMat.emissiveIntensity = 0.45;
      this.droneWingMat.emissive.setHex(0x22c8ff);
      this.droneWingMat.emissiveIntensity = 0.65;
      this.droneCoreMat.color.setHex(0x7ef2ff);
      this.droneAuraMat.color.setHex(0x38e8ff);
      this.droneAuraMat.opacity = 0.24;
      this.droneAuraMesh.scale.setScalar(1.0);
      this.droneLight.color.setHex(0x38e8ff);
      this.droneLight.intensity = 340;
    }

    this.droneGroundRing.position.z = -hoverZ + 0.6;
    const magnetRange = sim.getEffectiveMagnetRange();
    const magnetActive = d.magnetTimer > 0;
    const magnetPulse = 0.5 + 0.5 * Math.sin(sim.simTime * (magnetActive ? 7.5 : 2.8));
    this.droneMagnetRing.position.z = -hoverZ + 0.9;
    this.droneMagnetRing.scale.setScalar(magnetRange);
    this.droneMagnetRingMat.color.setHex(
      magnetActive ? 0xff3cac : this.isClayTheme() ? 0xffe5a3 : 0x38e8ff
    );
    this.droneMagnetRingMat.opacity = magnetActive
      ? 0.34 + magnetPulse * 0.2
      : 0.08 + magnetPulse * 0.03;
    this.droneLight.position.set(d.pos.x, -d.pos.y, 42);

    if (d.railRide) {
      this.railFlareGroup.visible = true;
      this.railFlareGroup.rotation.z = -angle;
      const pulse = 0.85 + 0.3 * Math.sin(sim.simTime * 36);
      this.railFlareMesh.scale.set(isOverclocking ? 1.4 * pulse : 0.95 * pulse, isOverclocking ? 1.35 : 0.95, 1);
      this.railFlareMat.color.set(
        this.isClayTheme()
          ? isOverclocking
            ? this.activeTheme.palette.railOverclock
            : this.activeTheme.palette.railChevron
          : isOverclocking
          ? '#ffd166'
          : '#38e8ff'
      );
    } else {
      this.railFlareGroup.visible = false;
    }
  }

  private updateTether(sim: GameSimulation): void {
    const tether = sim.drone.tether;
    if (!tether || !sim.drone.alive) {
      this.tetherGroup.visible = false;
      return;
    }

    const hub = sim.hubs.find((h) => h.id === tether.hubId);
    if (!hub) {
      this.tetherGroup.visible = false;
      return;
    }

    const isClay = this.isClayTheme();
    const p = this.activeTheme.palette;
    this.tetherGroup.visible = true;

    const ax = hub.pos.x;
    const ay = -hub.pos.y;
    const az = 12;
    const bx = sim.drone.pos.x;
    const by = -sim.drone.pos.y;
    const bz = 10;

    const dx = bx - ax;
    const dy = by - ay;
    const dz = bz - az;
    const beamLen = Math.hypot(dx, dy, dz) || 1;

    let sliceIntensity = 0;
    for (const prism of sim.prisms) {
      if (prism.destroyed) continue;
      if (dist(hub.pos, prism.pos) <= tether.radius + prism.radius + 95) {
        const dSeg = this.pointToSegmentDist(prism.pos, hub.pos, sim.drone.pos);
        const prox = Math.max(0, 1 - dSeg / (prism.radius + 170));
        sliceIntensity = Math.max(sliceIntensity, 0.35 + prox * 0.65);
      }
    }

    const colorHex = tether.apexReady
      ? new THREE.Color(p.tetherApex).getHex()
      : isClay
      ? new THREE.Color(p.tetherBeam).getHex()
      : this.hubColorHex(hub, this.activeTheme);

    this.tmpVec3.set((ax + bx) * 0.5, (ay + by) * 0.5, (az + bz) * 0.5);
    this.tmpVec3B.set(dx / beamLen, dy / beamLen, dz / beamLen);

    const orientBeam = (mesh: THREE.Mesh, radius: number) => {
      mesh.position.copy(this.tmpVec3);
      mesh.quaternion.setFromUnitVectors(this.upY, this.tmpVec3B);
      mesh.scale.set(radius, beamLen, radius);
    };

    this.tetherOuterMat.color.setHex(colorHex);
    orientBeam(this.tetherOuterBeam, (tether.reeling ? 5.2 : 3.8) * (isClay ? 1.2 : 1));

    this.tetherInnerMat.color.setHex(tether.reeling || sliceIntensity > 0.5 ? 0xffffff : colorHex);
    orientBeam(this.tetherInnerBeam, (tether.reeling || sliceIntensity > 0.5 ? 2.2 : 1.5) * (isClay ? 1.3 : 1));

    if (sliceIntensity > 0.05) {
      this.tetherSliceBeam.visible = true;
      this.tetherSliceMat.color.set(isClay ? p.explosionAccent : '#ff3cac');
      this.tetherSliceMat.opacity = 0.28 + sliceIntensity * 0.42;
      orientBeam(this.tetherSliceBeam, 7.5 + sliceIntensity * 3.5);
    } else {
      this.tetherSliceBeam.visible = false;
    }

    const apexRad = (sim.tuning.apexThresholdDeg * Math.PI) / 180;
    const ratio = Math.min(1, tether.orbitAccumRad / apexRad);
    const arcSpan = ratio * apexRad * tether.angularDir;
    const startA = tether.angle - arcSpan;
    const segments = 47;
    const posAttr = this.tetherOrbitGeo.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i <= segments; i++) {
      const a = startA + (arcSpan * i) / segments;
      posAttr.setXYZ(i, hub.pos.x + Math.cos(a) * tether.radius, -(hub.pos.y + Math.sin(a) * tether.radius), 4);
    }
    posAttr.needsUpdate = true;
    this.tetherOrbitMat.color.set(tether.apexReady ? p.tetherApex : p.tetherBeam);
    this.tetherOrbitMat.opacity = tether.apexReady ? 0.65 : 0.35;
  }

  private updateSightline(sim: GameSimulation): void {
    const sl = sim.sightline;
    if (!sl || !sim.drone.alive) {
      this.sightlineGroup.visible = false;
      return;
    }

    const p = this.activeTheme.palette;
    this.sightlineGroup.visible = true;
    const mainPos = this.sightMainGeo.getAttribute('position') as THREE.BufferAttribute;
    mainPos.setXYZ(0, sl.origin.x, -sl.origin.y, 6);
    mainPos.setXYZ(1, sl.end.x, -sl.end.y, 6);
    mainPos.needsUpdate = true;
    this.sightMainLine.computeLineDistances();

    this.sightMainMat.color.set(
      sl.apex
        ? p.tetherApex
        : sl.hitKind === 'hazard'
        ? p.hazardSpike
        : this.isClayTheme()
        ? '#fff1d6'
        : '#e1f4ff'
    );

    if (sl.bounceEnd) {
      this.sightBounceLine.visible = true;
      const bouncePos = this.sightBounceGeo.getAttribute('position') as THREE.BufferAttribute;
      bouncePos.setXYZ(0, sl.end.x, -sl.end.y, 6);
      bouncePos.setXYZ(1, sl.bounceEnd.x, -sl.bounceEnd.y, 6);
      bouncePos.needsUpdate = true;
      this.sightBounceLine.computeLineDistances();
      this.sightBounceMat.color.set(sl.apex ? p.tetherApex : p.hubStandard);

      this.sightHitMarker.visible = true;
      this.sightHitMarker.position.set(sl.end.x, -sl.end.y, 6);
      this.sightHitMarkerMat.color.set(sl.hitKind === 'bumper' ? p.bumperBody : p.hubStandard);
      this.sightHazardCross.visible = false;
    } else if (sl.hitKind === 'hazard') {
      this.sightBounceLine.visible = false;
      this.sightHitMarker.visible = false;
      this.sightHazardCross.visible = true;
      this.sightHazardCross.position.set(sl.end.x, -sl.end.y, 7);
    } else {
      this.sightBounceLine.visible = false;
      this.sightHitMarker.visible = false;
      this.sightHazardCross.visible = false;
    }
  }

  private updateTrail(sim: GameSimulation): void {
    const trail = sim.drone.trail;

    if (this.isClayTheme()) {
      // Puffy rounded cream/peach clay cloud-balls trailing the yellow clay spacecraft!
      const p = this.activeTheme.palette;
      const total = trail.length;
      if (total < 2) {
        this.clayTrailInst.count = 0;
        return;
      }

      const step = Math.max(1, Math.floor(total / MAX_CLAY_TRAIL_PUFFS));
      let count = 0;
      for (let i = 0; i < total && count < MAX_CLAY_TRAIL_PUFFS; i += step) {
        const pt = trail[i];
        const lifeRatio = Math.max(0, 1 - pt.age / 0.32);
        if (lifeRatio <= 0.04) continue;
        const r = (pt.surge ? 10.5 : 7.8) * lifeRatio + 1.5;
        this.tmpDummy.position.set(pt.x, -pt.y, 7 + lifeRatio * 3);
        this.tmpDummy.rotation.set(i * 0.7, i * 0.9, sim.simTime * 0.5 + i);
        this.tmpDummy.scale.set(r, r, r * 0.85);
        this.tmpDummy.updateMatrix();
        this.clayTrailInst.setMatrixAt(count, this.tmpDummy.matrix);
        this.tmpColor.set(pt.surge ? p.droneTrailSurge : p.droneTrail);
        this.clayTrailInst.setColorAt(count, this.tmpColor);
        count++;
      }

      this.clayTrailInst.count = count;
      this.clayTrailInst.instanceMatrix.needsUpdate = true;
      if (this.clayTrailInst.instanceColor) this.clayTrailInst.instanceColor.needsUpdate = true;
      return;
    }

    const count = Math.min(trail.length, MAX_TRAIL_VERTS);
    if (count < 2) {
      this.trailGeo.setDrawRange(0, 0);
      return;
    }

    const startIdx = trail.length - count;
    for (let i = 0; i < count; i++) {
      const pt = trail[startIdx + i];
      const prev = trail[startIdx + Math.max(0, i - 1)];
      const next = trail[startIdx + Math.min(count - 1, i + 1)];

      const tx = next.x - prev.x;
      const ty = -(next.y - prev.y);
      const tLen = Math.hypot(tx, ty) || 1;
      const nx = -ty / tLen;
      const ny = tx / tLen;

      const lifeRatio = Math.max(0, 1 - pt.age / 0.32);
      const halfW = lifeRatio * (pt.surge ? 9.5 : 6.0);
      const z = 7.5 + lifeRatio * 2.5;

      const v0 = i * 2;
      const v1 = v0 + 1;
      this.trailPositions[v0 * 3] = pt.x - nx * halfW;
      this.trailPositions[v0 * 3 + 1] = -pt.y - ny * halfW;
      this.trailPositions[v0 * 3 + 2] = z;

      this.trailPositions[v1 * 3] = pt.x + nx * halfW;
      this.trailPositions[v1 * 3 + 1] = -pt.y + ny * halfW;
      this.trailPositions[v1 * 3 + 2] = z;

      const r = pt.surge ? 1.0 * lifeRatio : 0.22 * lifeRatio;
      const g = pt.surge ? 0.82 * lifeRatio : 0.91 * lifeRatio;
      const b = pt.surge ? 0.38 * lifeRatio : 1.0 * lifeRatio;

      this.trailColors[v0 * 3] = r;
      this.trailColors[v0 * 3 + 1] = g;
      this.trailColors[v0 * 3 + 2] = b;
      this.trailColors[v1 * 3] = r;
      this.trailColors[v1 * 3 + 1] = g;
      this.trailColors[v1 * 3 + 2] = b;
    }

    (this.trailGeo.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    (this.trailGeo.getAttribute('color') as THREE.BufferAttribute).needsUpdate = true;
    this.trailGeo.setDrawRange(0, (count - 1) * 6);
  }

  private updateRings(sim: GameSimulation): void {
    const active = Math.min(sim.rings.length, MAX_RINGS);
    const isClay = this.isClayTheme();
    for (let i = 0; i < MAX_RINGS; i++) {
      const slot = this.ringPool[i];
      if (i < active) {
        const r = sim.rings[i];
        const alpha = Math.max(0, r.life / r.maxLife);
        slot.mesh.visible = true;
        slot.mesh.position.set(r.x, -r.y, 7 + (1 - alpha) * 10);
        const radius = Math.max(1, r.radius);
        slot.mesh.scale.set(radius, radius, 1);
        slot.mat.color.set(isClay && r.color === '#ff3cac' ? this.activeTheme.palette.explosionAccent : r.color);
        slot.mat.opacity = alpha * (isClay ? 0.68 : 0.85);
      } else {
        slot.mesh.visible = false;
      }
    }
  }

  private updateParticles(sim: GameSimulation): void {
    if (this.isClayTheme()) {
      // Blobby coral-orange & warm plasticine clay splat-chunks bursting in 3D!
      const count = Math.min(sim.particles.length, MAX_CLAY_SPLATS);
      const explosionCol = new THREE.Color(this.activeTheme.palette.explosionAccent);

      for (let i = 0; i < count; i++) {
        const pt = sim.particles[i];
        const alpha = Math.max(0, pt.life / pt.maxLife);
        const liftZ = 9 + Math.sin((1 - alpha) * Math.PI) * 26;
        const blobR = (pt.size * 1.45 + 1.8) * Math.sqrt(alpha);

        this.tmpDummy.position.set(pt.x, -pt.y, liftZ);
        this.tmpDummy.rotation.set(i * 1.3 + sim.simTime * 4, i * 0.9, i * 0.5);
        this.tmpDummy.scale.set(blobR * 1.15, blobR * 0.92, blobR * 0.88);
        this.tmpDummy.updateMatrix();
        this.claySplatInst.setMatrixAt(i, this.tmpDummy.matrix);

        // Warm clay tint toward iconic Platypus coral-orange explosions
        this.tmpColor.set(pt.color).lerp(explosionCol, 0.38);
        this.claySplatInst.setColorAt(i, this.tmpColor);
      }

      this.claySplatInst.count = count;
      this.claySplatInst.instanceMatrix.needsUpdate = true;
      if (this.claySplatInst.instanceColor) this.claySplatInst.instanceColor.needsUpdate = true;
      return;
    }

    const count = Math.min(sim.particles.length, MAX_PARTICLES);
    for (let i = 0; i < count; i++) {
      const pt = sim.particles[i];
      const alpha = Math.max(0, pt.life / pt.maxLife);
      const liftZ = 8 + Math.sin((1 - alpha) * Math.PI) * 22;

      this.particlePositions[i * 3] = pt.x;
      this.particlePositions[i * 3 + 1] = -pt.y;
      this.particlePositions[i * 3 + 2] = liftZ;

      this.tmpColor.set(pt.color);
      this.particleColors[i * 3] = this.tmpColor.r * alpha;
      this.particleColors[i * 3 + 1] = this.tmpColor.g * alpha;
      this.particleColors[i * 3 + 2] = this.tmpColor.b * alpha;
    }

    (this.particleGeo.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    (this.particleGeo.getAttribute('color') as THREE.BufferAttribute).needsUpdate = true;
    this.particleGeo.setDrawRange(0, count);
  }

  // =========================================================================
  // Crisp 2D Overlay Pass (Floating Popups, Last-3-Shard Pointers, Minimap)
  // =========================================================================

  private renderOverlay2D(sim: GameSimulation): void {
    const ctx = this.overlayCtx;
    ctx.clearRect(0, 0, this.width, this.height);

    this.drawFloatingTexts2D(sim);
    this.drawLastShardPointers2D(sim);
    this.drawRecoveryPointer2D(sim);
    this.drawMinimap2D(sim);
  }

  private drawFloatingTexts2D(sim: GameSimulation): void {
    if (sim.texts.length === 0) return;
    const ctx = this.overlayCtx;
    const isClay = this.isClayTheme();
    const p = this.activeTheme.palette;

    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    for (const t of sim.texts) {
      const proj = this.projectWorldToScreen(t.x, t.y, 28);
      if (!proj.visible) continue;
      const alpha = Math.max(0, t.life / t.maxLife);
      ctx.globalAlpha = alpha;
      ctx.font = `700 ${Math.round(15 * t.scale)}px Consolas, monospace`;
      if (isClay) {
        ctx.lineWidth = 3.5;
        ctx.strokeStyle = 'rgba(26, 16, 22, 0.9)';
        ctx.strokeText(t.text, proj.x, proj.y);
        ctx.fillStyle = t.color === '#38e8ff' ? p.popupPrimary : t.color === '#ff3cac' ? p.popupAccent : t.color;
        ctx.fillText(t.text, proj.x, proj.y);
      } else {
        ctx.fillStyle = 'rgba(4, 6, 14, 0.72)';
        ctx.fillText(t.text, proj.x + 1.5, proj.y + 1.5);
        ctx.fillStyle = t.color;
        ctx.fillText(t.text, proj.x, proj.y);
      }
    }

    ctx.restore();
  }

  private drawLastShardPointers2D(sim: GameSimulation): void {
    const remaining = sim.remainingShards();
    if (remaining === 0 || remaining > 3 || !sim.drone.alive) return;

    const droneProj = this.projectWorldToScreen(sim.drone.pos.x, sim.drone.pos.y, 12);
    if (!droneProj.visible) return;

    const pointerColor = this.isClayTheme() ? this.activeTheme.palette.popupPrimary : '#7dffb3';
    const ctx = this.overlayCtx;
    for (const s of sim.shards) {
      if (s.collected) continue;
      if (dist(sim.drone.pos, s.pos) < 130) continue;

      const shardProj = this.projectWorldToScreen(s.pos.x, s.pos.y, 10);
      const dx = shardProj.x - droneProj.x;
      const dy = shardProj.y - droneProj.y;
      const dLen = Math.hypot(dx, dy);
      if (dLen < 12) continue;

      const ux = dx / dLen;
      const uy = dy / dLen;
      const px = droneProj.x + ux * 46;
      const py = droneProj.y + uy * 46;
      const angle = Math.atan2(uy, ux);

      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(angle);
      ctx.fillStyle = pointerColor;
      ctx.shadowColor = pointerColor;
      ctx.shadowBlur = 8;
      ctx.beginPath();
      ctx.moveTo(9, 0);
      ctx.lineTo(-5, -5.5);
      ctx.lineTo(-5, 5.5);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
  }

  private drawRecoveryPointer2D(sim: GameSimulation): void {
    const target = sim.recoveryTarget;
    if (!target || target.urgency <= 0.05 || !sim.drone.alive) return;

    const droneProj = this.projectWorldToScreen(sim.drone.pos.x, sim.drone.pos.y, 12);
    if (!droneProj.visible) return;
    const wdx = target.pos.x - sim.drone.pos.x;
    const wdy = target.pos.y - sim.drone.pos.y;
    const wDist = Math.hypot(wdx, wdy);
    if (wDist < 65) return;
    const sampleDist = Math.min(wDist, 260);
    const targetProj = this.projectWorldToScreen(
      sim.drone.pos.x + (wdx / wDist) * sampleDist,
      sim.drone.pos.y + (wdy / wDist) * sampleDist,
      12
    );

    const dx = targetProj.x - droneProj.x;
    const dy = targetProj.y - droneProj.y;
    const dLen = Math.hypot(dx, dy);
    if (dLen < 24) return;

    const ux = dx / dLen;
    const uy = dy / dLen;
    const angle = Math.atan2(uy, ux);
    const urgency = Math.min(1, target.urgency);
    const pulse = 0.5 + 0.5 * Math.sin(sim.simTime * 7.5);
    const isRail = target.kind === 'rail';
    const primaryColor = isRail ? '#7dffb3' : this.isClayTheme() ? '#ffe082' : '#ffd166';

    const orbitR = 52;
    const px = droneProj.x + ux * orbitR;
    const py = droneProj.y + uy * orbitR;

    const ctx = this.overlayCtx;
    ctx.save();
    ctx.globalAlpha = Math.min(1, 0.35 + urgency * 0.65);
    ctx.translate(px, py);
    ctx.rotate(angle);
    const s = 1 + pulse * 0.14;
    ctx.scale(s, s);
    ctx.fillStyle = primaryColor;
    ctx.strokeStyle = 'rgba(8, 14, 28, 0.92)';
    ctx.lineWidth = 2.2;
    ctx.shadowColor = primaryColor;
    ctx.shadowBlur = 10;
    ctx.beginPath();
    ctx.moveTo(11, 0);
    ctx.lineTo(-6, -7.5);
    ctx.lineTo(-2.5, 0);
    ctx.lineTo(-6, 7.5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    // Compact pill badge (TRACK / RAIL) when urgency > 0.45
    if (urgency > 0.45) {
      const labelDist = orbitR + 24;
      const lx = droneProj.x + ux * labelDist;
      const ly = droneProj.y + uy * labelDist;
      const text = target.label || (isRail ? 'RAIL' : 'TRACK');

      ctx.save();
      ctx.globalAlpha = Math.min(1, (urgency - 0.45) / 0.35);
      ctx.font = '700 9.5px Consolas, monospace';
      const tw = ctx.measureText(text).width;
      const pw = tw + 11;
      const ph = 15;

      ctx.fillStyle = this.isClayTheme() ? 'rgba(32, 20, 26, 0.9)' : 'rgba(8, 14, 28, 0.88)';
      ctx.strokeStyle = primaryColor;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.roundRect(lx - pw / 2, ly - ph / 2, pw, ph, 7.5);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = primaryColor;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, lx, ly + 0.5);
      ctx.restore();
    }
  }

  private drawMinimap2D(sim: GameSimulation): void {
    const ctx = this.overlayCtx;
    const p = this.activeTheme.palette;
    const isClay = this.isClayTheme();
    const isCompact = this.width < 640;
    const size = isCompact ? 104 : 168;
    const pad = isCompact ? 10 : 16;
    const x0 = pad;
    const y0 = this.height - size - pad;

    const b = sim.arena.bounds;
    const bw = Math.max(1, b.maxX - b.minX);
    const bh = Math.max(1, b.maxY - b.minY);
    const scale = (size - (isCompact ? 14 : 22)) / Math.max(bw, bh);
    const ox = x0 + size / 2 - ((b.minX + b.maxX) / 2) * scale;
    const oy = y0 + size / 2 - ((b.minY + b.maxY) / 2) * scale;

    ctx.save();
    ctx.fillStyle = p.minimapBg;
    ctx.strokeStyle = p.minimapBorder;
    ctx.lineWidth = isClay ? 2.0 : 1.2;
    ctx.beginPath();
    ctx.roundRect(x0, y0, size, size, isClay ? 14 : 10);
    ctx.fill();
    ctx.stroke();

    // Master Golden Flow Path trajectory on minimap
    if (sim.arena.flowPath && sim.arena.flowPath.length >= 2) {
      const fp = sim.arena.flowPath;
      ctx.save();
      ctx.setLineDash([4, 4]);
      ctx.strokeStyle = isClay ? 'rgba(255, 213, 79, 0.55)' : 'rgba(255, 209, 102, 0.5)';
      ctx.lineWidth = 1.5;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(ox + fp[0].x * scale, oy + fp[0].y * scale);
      for (let i = 1; i < fp.length; i++) {
        ctx.lineTo(ox + fp[i].x * scale, oy + fp[i].y * scale);
      }
      ctx.stroke();
      ctx.restore();
    }

    // Mag-Rails
    for (const rail of sim.magRails) {
      if (rail.points.length < 2) continue;
      const isRiding = sim.drone.railRide?.railId === rail.id;
      ctx.strokeStyle = isRiding
        ? p.railOverclock
        : isClay
        ? p.railBase
        : 'rgba(56, 232, 255, 0.78)';
      ctx.lineWidth = isRiding ? 2.8 : 2.2;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(ox + rail.points[0].x * scale, oy + rail.points[0].y * scale);
      for (let i = 1; i < rail.points.length; i++) {
        ctx.lineTo(ox + rail.points[i].x * scale, oy + rail.points[i].y * scale);
      }
      ctx.stroke();
    }

    // Walls
    for (const w of sim.walls) {
      ctx.strokeStyle =
        w.kind === 'hazard'
          ? p.hazardSpike
          : isClay
          ? p.safeWallTrim
          : 'rgba(74, 223, 255, 0.52)';
      ctx.lineWidth = w.kind === 'hazard' ? 2 : isClay ? 1.5 : 1.1;
      ctx.beginPath();
      ctx.moveTo(ox + w.a.x * scale, oy + w.a.y * scale);
      ctx.lineTo(ox + w.b.x * scale, oy + w.b.y * scale);
      ctx.stroke();
    }

    // Boost Rings
    for (const ring of sim.boostRings) {
      const rx = ox + ring.pos.x * scale;
      const ry = oy + ring.pos.y * scale;
      ctx.save();
      ctx.translate(rx, ry);
      ctx.rotate(ring.angle);
      ctx.strokeStyle = p.boostRingInner;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(-2, -3);
      ctx.lineTo(2.5, 0);
      ctx.lineTo(-2, 3);
      ctx.stroke();
      ctx.restore();
    }

    // Hubs
    for (const hub of sim.hubs) {
      ctx.fillStyle = this.hubColorString(hub, this.activeTheme);
      ctx.beginPath();
      ctx.arc(ox + hub.pos.x * scale, oy + hub.pos.y * scale, 2.7, 0, Math.PI * 2);
      ctx.fill();
    }

    // Intact Prisms
    ctx.fillStyle = p.prismShell;
    for (const prism of sim.prisms) {
      if (prism.destroyed) continue;
      const px = ox + prism.pos.x * scale;
      const py = oy + prism.pos.y * scale;
      ctx.beginPath();
      ctx.moveTo(px, py - 3);
      ctx.lineTo(px + 2.8, py);
      ctx.lineTo(px, py + 3);
      ctx.lineTo(px - 2.8, py);
      ctx.closePath();
      ctx.fill();
    }

    // Shards
    ctx.fillStyle = isClay ? p.popupPrimary : '#7dffb3';
    for (const s of sim.shards) {
      if (s.collected) continue;
      ctx.fillRect(ox + s.pos.x * scale - 1.1, oy + s.pos.y * scale - 1.1, 2.2, 2.2);
    }

    // Off-Track Recovery Beacon dot on minimap
    if (sim.recoveryTarget && sim.recoveryTarget.urgency > 0.05) {
      const rt = sim.recoveryTarget;
      const rx = ox + rt.pos.x * scale;
      const ry = oy + rt.pos.y * scale;
      const pulse = 0.5 + 0.5 * Math.sin(sim.simTime * 8);
      const beaconCol = rt.kind === 'rail' ? '#7dffb3' : '#ffd54f';
      ctx.save();
      ctx.globalAlpha = Math.min(1, rt.urgency);
      ctx.strokeStyle = beaconCol;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(rx, ry, 4.2 + pulse * 3.5, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = beaconCol;
      ctx.beginPath();
      ctx.arc(rx, ry, 2.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Drone marker
    if (sim.drone.alive) {
      ctx.fillStyle = isClay ? p.droneBody : '#ffffff';
      ctx.beginPath();
      ctx.arc(ox + sim.drone.pos.x * scale, oy + sim.drone.pos.y * scale, 3.8, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }

  // =========================================================================
  // Math & Color Helpers
  // =========================================================================

  private vertexNormal2D(pts: Vec2[], index: number): Vec2 {
    const prev = pts[Math.max(0, index - 1)];
    const next = pts[Math.min(pts.length - 1, index + 1)];
    const tx = next.x - prev.x;
    const ty = next.y - prev.y;
    const l = Math.hypot(tx, ty) || 1;
    return { x: -ty / l, y: tx / l };
  }

  private sampleRailAtDist(pts: Vec2[], cumLens: number[], targetDist: number): RailSample {
    const clamped = Math.max(0, Math.min(cumLens[cumLens.length - 1], targetDist));
    let segIdx = 0;
    for (let i = 1; i < cumLens.length; i++) {
      if (clamped <= cumLens[i] || i === cumLens.length - 1) {
        segIdx = i - 1;
        break;
      }
    }
    const a = pts[segIdx];
    const b = pts[segIdx + 1];
    const segLen = Math.max(0.0001, cumLens[segIdx + 1] - cumLens[segIdx]);
    const localT = (clamped - cumLens[segIdx]) / segLen;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const dLen = Math.hypot(dx, dy) || 1;
    const tx = dx / dLen;
    const ty = dy / dLen;
    return {
      x: a.x + dx * localT,
      y: a.y + dy * localT,
      tx,
      ty,
      angle: Math.atan2(ty, tx),
    };
  }

  private pointToSegmentDist(p: Vec2, a: Vec2, b: Vec2): number {
    const abx = b.x - a.x;
    const aby = b.y - a.y;
    const lenSq = abx * abx + aby * aby;
    if (lenSq < 1e-6) return dist(p, a);
    const t = Math.max(0, Math.min(1, ((p.x - a.x) * abx + (p.y - a.y) * aby) / lenSq));
    return Math.hypot(p.x - (a.x + abx * t), p.y - (a.y + aby * t));
  }

  private hubColorString(hub: Hub, theme: VisualThemeSpec): string {
    if (hub.type === 'capacitor') return theme.palette.hubCapacitor;
    if (hub.type === 'elastic') return theme.palette.hubElastic;
    return theme.palette.hubStandard;
  }

  private hubColorHex(hub: Hub, theme: VisualThemeSpec): number {
    return new THREE.Color(this.hubColorString(hub, theme)).getHex();
  }
}
