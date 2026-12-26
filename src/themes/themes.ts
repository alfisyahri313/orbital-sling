import type { ThemeId } from '../core/types';

export type { ThemeId };

export interface VisualThemeSurface {
  roughness: number;
  metalness: number;
  bumpScale: number;
  /** Decorative idle cadence (e.g. 14 fps stop-motion charm for clay); null for continuous motion. */
  stopMotionFps: number | null;
}

export interface VisualThemeLighting {
  skyBg: string;
  fogColor: string;
  ambientColor: string;
  keyLightColor: string;
  hemiSkyColor: string;
  hemiGroundColor: string;
  rimLightColor: string;
}

export interface VisualThemePalette {
  bgDeep: string;
  bgGrid: string;
  safeWallBody: string;
  safeWallTrim: string;
  safeWallJoint: string;
  hazardWallBody: string;
  hazardSpike: string;
  droneBody: string;
  droneAccent: string;
  droneCockpit: string;
  droneSurge: string;
  droneTrail: string;
  droneTrailSurge: string;
  hubStandard: string;
  hubCapacitor: string;
  hubElastic: string;
  hubPost: string;
  bumperBody: string;
  bumperCore: string;
  railBase: string;
  railStripe: string;
  railChevron: string;
  railOverclock: string;
  boostRingOuter: string;
  boostRingInner: string;
  prismCore: string;
  prismShell: string;
  tetherBeam: string;
  tetherApex: string;
  shardPalette: readonly string[];
  explosionAccent: string;
  minimapBg: string;
  minimapBorder: string;
  popupPrimary: string;
  popupAccent: string;
  editorAccent: string;
  dioramaHill: string;
  dioramaFoliage: string;
  dioramaTrunk: string;
  dioramaCloud: string;
}

export interface VisualThemeSpec {
  id: ThemeId;
  name: string;
  shortLabel: string;
  description: string;
  hudClass: string;
  backdropKey: string;
  altBackdropKey: string;
  keyArtPath: string;
  materialStyle: 'clay' | 'neon';
  surface: VisualThemeSurface;
  lighting: VisualThemeLighting;
  palette: VisualThemePalette;
}

export const DEFAULT_THEME_ID: ThemeId = 'clay-world';

export const THEMES: Record<ThemeId, VisualThemeSpec> = {
  'clay-world': {
    id: 'clay-world',
    name: 'Clay Cosmos',
    shortLabel: 'Clay',
    description:
      'Hand-sculpted 2.5D plasticine outer space inspired by Platypus — deep velvet indigo cosmos, cratered clay asteroids, striped clay rails, and warm studio light.',
    hudClass: 'theme-clay',
    backdropKey: 'clay-diorama-1',
    altBackdropKey: 'clay-diorama-1',
    keyArtPath: './assets/ui/clay-keyart.png',
    materialStyle: 'clay',
    surface: {
      roughness: 0.86,
      metalness: 0.02,
      bumpScale: 1.6,
      stopMotionFps: 14,
    },
    lighting: {
      skyBg: '#0d1026',
      fogColor: '#111533',
      ambientColor: '#fff1d6',
      keyLightColor: '#fff1d6',
      hemiSkyColor: '#4558a8',
      hemiGroundColor: '#1d1730',
      rimLightColor: '#ffbe76',
    },
    palette: {
      bgDeep: '#0d1026',
      bgGrid: 'rgba(255, 224, 178, 0.11)',
      safeWallBody: '#5b4b63',
      safeWallTrim: '#c8754b',
      safeWallJoint: '#9c7364',
      hazardWallBody: '#3d1c22',
      hazardSpike: '#e8483c',
      droneBody: '#ffae19',
      droneAccent: '#e05a2b',
      droneCockpit: '#2a2220',
      droneSurge: '#ff5c38',
      droneTrail: '#fff1d6',
      droneTrailSurge: '#ff7f50',
      hubStandard: '#4db8ff',
      hubCapacitor: '#ffca28',
      hubElastic: '#ff6b9d',
      hubPost: '#8d5524',
      bumperBody: '#c85a32',
      bumperCore: '#ffd54f',
      railBase: '#c95f36',
      railStripe: '#fff3d6',
      railChevron: '#ffd147',
      railOverclock: '#ff5a36',
      boostRingOuter: '#4cb8ff',
      boostRingInner: '#ffd54f',
      prismCore: '#2ec4b6',
      prismShell: '#ff6b4a',
      tetherBeam: '#fff1c1',
      tetherApex: '#ff6b35',
      shardPalette: ['#ffd54f', '#ff6b57', '#6be09a', '#56c2ff', '#c58bff'],
      explosionAccent: '#ff6b3d',
      minimapBg: 'rgba(24, 18, 34, 0.86)',
      minimapBorder: '#f5d08a',
      popupPrimary: '#ffe082',
      popupAccent: '#ff7043',
      editorAccent: '#f5a623',
      dioramaHill: '#7a6378',
      dioramaFoliage: '#c97b5d',
      dioramaTrunk: '#52445c',
      dioramaCloud: '#d9a7c7',
    },
  },
  'neon-cyber': {
    id: 'neon-cyber',
    name: 'Neon Cyber',
    shortLabel: 'Neon',
    description:
      'High-contrast obsidian deep-space vector arena with luminous cyan, gold, and magenta plasma geometry.',
    hudClass: 'theme-neon',
    backdropKey: 'arena-nebula-1',
    altBackdropKey: 'arena-nebula-2',
    keyArtPath: './assets/ui/title-keyart.png',
    materialStyle: 'neon',
    surface: {
      roughness: 0.32,
      metalness: 0.62,
      bumpScale: 0,
      stopMotionFps: null,
    },
    lighting: {
      skyBg: '#070b1a',
      fogColor: '#080d22',
      ambientColor: '#90b4ff',
      keyLightColor: '#d8f3ff',
      hemiSkyColor: '#38e8ff',
      hemiGroundColor: '#120a2a',
      rimLightColor: '#ff3cac',
    },
    palette: {
      bgDeep: '#070b1a',
      bgGrid: 'rgba(56, 232, 255, 0.12)',
      safeWallBody: '#162247',
      safeWallTrim: '#38e8ff',
      safeWallJoint: '#38e8ff',
      hazardWallBody: '#3a0e1e',
      hazardSpike: '#ff3b5c',
      droneBody: '#38e8ff',
      droneAccent: '#a78bfa',
      droneCockpit: '#e8fbff',
      droneSurge: '#ffd166',
      droneTrail: '#38e8ff',
      droneTrailSurge: '#ffd166',
      hubStandard: '#38e8ff',
      hubCapacitor: '#ffd166',
      hubElastic: '#ff3cac',
      hubPost: '#1a274f',
      bumperBody: '#7c2ae8',
      bumperCore: '#ff3cac',
      railBase: '#101935',
      railStripe: '#38e8ff',
      railChevron: '#38e8ff',
      railOverclock: '#ffd166',
      boostRingOuter: '#38e8ff',
      boostRingInner: '#ffd166',
      prismCore: '#ff3cac',
      prismShell: '#38e8ff',
      tetherBeam: '#38e8ff',
      tetherApex: '#ffd166',
      shardPalette: ['#38e8ff', '#7dffb3', '#ffd166', '#ff3cac', '#a78bfa'],
      explosionAccent: '#ff3cac',
      minimapBg: 'rgba(8, 13, 30, 0.82)',
      minimapBorder: 'rgba(56, 232, 255, 0.45)',
      popupPrimary: '#38e8ff',
      popupAccent: '#ff3cac',
      editorAccent: '#38e8ff',
      dioramaHill: '#111b3a',
      dioramaFoliage: '#1a2c5a',
      dioramaTrunk: '#101935',
      dioramaCloud: '#38e8ff',
    },
  },
};

export const THEME_LIST: VisualThemeSpec[] = [THEMES['clay-world'], THEMES['neon-cyber']];

export function isValidThemeId(value: unknown): value is ThemeId {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(THEMES, value);
}

export function getTheme(id?: ThemeId): VisualThemeSpec {
  if (id && isValidThemeId(id)) {
    return THEMES[id];
  }
  return THEMES[DEFAULT_THEME_ID];
}

export function getNextThemeId(current?: ThemeId): ThemeId {
  const active = current && isValidThemeId(current) ? current : DEFAULT_THEME_ID;
  const idx = THEME_LIST.findIndex((t) => t.id === active);
  return THEME_LIST[(idx + 1) % THEME_LIST.length].id;
}
