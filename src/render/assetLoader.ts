export type SpriteKey =
  | 'drone-base'
  | 'drone-surge'
  | 'hub-standard'
  | 'hub-capacitor'
  | 'hub-elastic'
  | 'bumper-idle'
  | 'bumper-hit'
  | 'shard-cyan'
  | 'shard-gold'
  | 'shard-magenta'
  | 'shard-emerald'
  | 'shard-violet'
  | 'hazard-spike'
  | 'prism-target'
  | 'boost-ring';

export type BackdropKey = 'arena-nebula-1' | 'arena-nebula-2' | 'clay-diorama-1';

export type AssetKey = SpriteKey | BackdropKey;

const SPRITE_URLS: Record<SpriteKey, string> = {
  'drone-base': './assets/sprites/drone-base.svg',
  'drone-surge': './assets/sprites/drone-surge.svg',
  'hub-standard': './assets/sprites/hub-standard.svg',
  'hub-capacitor': './assets/sprites/hub-capacitor.svg',
  'hub-elastic': './assets/sprites/hub-elastic.svg',
  'bumper-idle': './assets/sprites/bumper-idle.svg',
  'bumper-hit': './assets/sprites/bumper-hit.svg',
  'shard-cyan': './assets/sprites/shard-cyan.svg',
  'shard-gold': './assets/sprites/shard-gold.svg',
  'shard-magenta': './assets/sprites/shard-magenta.svg',
  'shard-emerald': './assets/sprites/shard-emerald.svg',
  'shard-violet': './assets/sprites/shard-violet.svg',
  'hazard-spike': './assets/sprites/hazard-spike.svg',
  'prism-target': './assets/sprites/prism-target.svg',
  'boost-ring': './assets/sprites/boost-ring.svg',
};

const BACKDROP_URLS: Record<BackdropKey, string> = {
  'arena-nebula-1': './assets/backgrounds/arena-nebula-1.png',
  'arena-nebula-2': './assets/backgrounds/arena-nebula-2.png',
  'clay-diorama-1': './assets/backgrounds/clay-diorama-1.png',
};

const SHARD_COLOR_TO_KEY: Record<string, SpriteKey> = {
  '#38e8ff': 'shard-cyan',
  '#ffd166': 'shard-gold',
  '#ff3cac': 'shard-magenta',
  '#7dffb3': 'shard-emerald',
  '#a78bfa': 'shard-violet',
};

interface AssetEntry {
  img: HTMLImageElement;
  status: 'loading' | 'loaded' | 'error';
}

export class AssetLoader {
  private entries = new Map<AssetKey, AssetEntry>();
  private loadPromise: Promise<void> | null = null;

  public preloadAll(): Promise<void> {
    if (this.loadPromise) {
      return this.loadPromise;
    }

    const tasks: Promise<void>[] = [];

    for (const [key, url] of Object.entries(SPRITE_URLS) as [SpriteKey, string][]) {
      tasks.push(this.loadImage(key, url));
    }

    for (const [key, url] of Object.entries(BACKDROP_URLS) as [BackdropKey, string][]) {
      tasks.push(this.loadImage(key, url));
    }

    this.loadPromise = Promise.all(tasks).then(() => undefined);
    return this.loadPromise;
  }

  private loadImage(key: AssetKey, url: string): Promise<void> {
    return new Promise((resolve) => {
      const img = new Image();
      img.decoding = 'async';

      const entry: AssetEntry = { img, status: 'loading' };
      this.entries.set(key, entry);

      const finishLoaded = () => {
        if (img.naturalWidth > 0 && img.naturalHeight > 0) {
          entry.status = 'loaded';
        } else {
          entry.status = 'error';
        }
        resolve();
      };

      img.onload = () => {
        if (typeof img.decode === 'function') {
          img.decode().then(finishLoaded, finishLoaded);
        } else {
          finishLoaded();
        }
      };

      img.onerror = () => {
        entry.status = 'error';
        resolve();
      };

      img.src = url;
    });
  }

  public getSprite(key: SpriteKey): HTMLImageElement | null {
    return this.getReadyImage(key);
  }

  public getBackdrop(key: BackdropKey): HTMLImageElement | null {
    return this.getReadyImage(key);
  }

  public getShardSpriteForColor(hexColor: string): HTMLImageElement | null {
    const key = SHARD_COLOR_TO_KEY[hexColor.toLowerCase()] ?? 'shard-cyan';
    return this.getReadyImage(key);
  }

  public getLoadedCount(): { loaded: number; total: number } {
    let loaded = 0;
    for (const entry of this.entries.values()) {
      if (entry.status === 'loaded') loaded++;
    }
    return { loaded, total: this.entries.size };
  }

  private getReadyImage(key: AssetKey): HTMLImageElement | null {
    const entry = this.entries.get(key);
    if (!entry || entry.status !== 'loaded') {
      return null;
    }
    if (!entry.img.complete || entry.img.naturalWidth === 0) {
      return null;
    }
    return entry.img;
  }
}
