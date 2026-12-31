import type { GameSimulation } from '../core/simulation';
import type { Hub, MagRail, ThemeId, WallSegment } from '../core/types';
import { dist, len, normalize, sub, type Vec2 } from '../core/math';
import { DEFAULT_THEME_ID, getTheme, type VisualThemeSpec } from '../themes/themes';
import { AssetLoader, type BackdropKey, type SpriteKey } from './assetLoader';

interface StarDot {
  x: number;
  y: number;
  r: number;
  alpha: number;
  parallax: number;
}

interface RailSample {
  x: number;
  y: number;
  tx: number;
  ty: number;
  angle: number;
}

export class GameRenderer {
  private ctx: CanvasRenderingContext2D;
  private assets: AssetLoader;
  private stars: StarDot[] = [];
  private width = 1280;
  private height = 720;
  private themeOverride: ThemeId | null = null;

  constructor(private canvas: HTMLCanvasElement, assets?: AssetLoader) {
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Could not initialize 2D rendering context');
    }
    this.ctx = ctx;
    this.assets = assets ?? new AssetLoader();
    this.assets.preloadAll();
    this.initStars();
  }

  private initStars(): void {
    this.stars = [];
    for (let i = 0; i < 160; i++) {
      this.stars.push({
        x: (Math.random() - 0.5) * 4200,
        y: (Math.random() - 0.5) * 3200,
        r: 0.8 + Math.random() * 1.7,
        alpha: 0.16 + Math.random() * 0.45,
        parallax: 0.16 + Math.random() * 0.34,
      });
    }
  }

  public setThemeOverride(themeId: ThemeId | null): void {
    this.themeOverride = themeId;
  }

  private getActiveTheme(sim: GameSimulation): VisualThemeSpec {
    return getTheme(this.themeOverride ?? sim.arena.themeId ?? DEFAULT_THEME_ID);
  }

  public resize(): void {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.width = window.innerWidth;
    this.height = window.innerHeight;
    this.canvas.width = Math.floor(this.width * dpr);
    this.canvas.height = Math.floor(this.height * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  private getEffectiveZoom(sim: GameSimulation): number {
    const vpScale = Math.max(0.55, Math.min(1, this.width / 820));
    return sim.camera.zoom * vpScale;
  }

  public screenToWorld(sim: GameSimulation, sx: number, sy: number): { x: number; y: number } {
    const z = this.getEffectiveZoom(sim);
    return {
      x: (sx - this.width / 2) / z + sim.camera.x,
      y: (sy - this.height / 2) / z + sim.camera.y,
    };
  }

  public render(sim: GameSimulation): void {
    const ctx = this.ctx;
    const w = this.width;
    const h = this.height;
    const theme = this.getActiveTheme(sim);
    const isClay = theme.materialStyle === 'clay';

    // 1. Deep cosmic backdrop (velvet indigo for Clay Cosmos, obsidian for Neon Cyber)
    const bgGrad = ctx.createRadialGradient(w * 0.5, h * 0.45, 40, w * 0.5, h * 0.5, Math.max(w, h) * 0.85);
    if (isClay) {
      bgGrad.addColorStop(0, '#181c3f');
      bgGrad.addColorStop(0.6, '#0d1026');
      bgGrad.addColorStop(1, '#080a19');
    } else {
      bgGrad.addColorStop(0, '#0c1228');
      bgGrad.addColorStop(0.6, '#070a18');
      bgGrad.addColorStop(1, '#04060d');
    }
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, w, h);

    // 1b. Subtle parallax cosmic backdrop
    this.drawBackdrop(sim, theme);

    // 2. Parallax stars / clay star beads
    this.drawStars(sim, theme);

    // 3. World camera transform
    ctx.save();
    const shakeX = sim.camera.shake > 0 ? (Math.random() - 0.5) * sim.camera.shake * 2 : 0;
    const shakeY = sim.camera.shake > 0 ? (Math.random() - 0.5) * sim.camera.shake * 2 : 0;

    const effZoom = this.getEffectiveZoom(sim);
    ctx.translate(w / 2 + shakeX, h / 2 + shakeY);
    ctx.scale(effZoom, effZoom);
    ctx.translate(-sim.camera.x, -sim.camera.y);

    this.drawCyberGrid(sim, theme);
    this.drawFlowPath(sim, theme);
    this.drawMagRails(sim, theme);
    this.drawGuides(sim);
    this.drawWalls(sim, theme);
    this.drawBoostRings(sim, theme);
    this.drawBumpers(sim, theme);
    this.drawHubs(sim, theme);
    this.drawPrisms(sim, theme);
    this.drawMagnets(sim, theme);
    this.drawShards(sim, theme);
    this.drawSightline(sim);
    this.drawTether(sim, theme);
    this.drawReleaseHelper(sim);
    this.drawRings(sim);
    this.drawTrail(sim, theme);
    this.drawGhost(sim, theme);
    this.drawDrone(sim, theme);
    this.drawLastShardPointers(sim);
    this.drawRecoveryBeacon(sim, theme);
    this.drawParticles(sim, theme);
    this.drawTexts(sim);

    ctx.restore();

    // 4. Screen-space minimap
    this.drawMinimap(sim, theme);
  }

  private drawBackdrop(sim: GameSimulation, theme: VisualThemeSpec): void {
    const isClay = theme.materialStyle === 'clay';
    const backdropKey: BackdropKey = 'clay-diorama-1';
    const img = this.assets.getBackdrop(backdropKey);
    if (!img) return;

    const ctx = this.ctx;
    const w = this.width;
    const h = this.height;
    const overscan = 1.18;
    const coverScale = Math.max(w / img.naturalWidth, h / img.naturalHeight) * overscan;
    const drawW = img.naturalWidth * coverScale;
    const drawH = img.naturalHeight * coverScale;

    // Normalize camera position smoothly across grand arena bounds so parallax glides evenly
    const b = sim.arena.bounds;
    const halfSpanX = Math.max(600, (b.maxX - b.minX) * 0.5);
    const halfSpanY = Math.max(400, (b.maxY - b.minY) * 0.5);
    const centerX = (b.minX + b.maxX) * 0.5;
    const centerY = (b.minY + b.maxY) * 0.5;
    const normX = Math.max(-1, Math.min(1, (sim.camera.x - centerX) / halfSpanX));
    const normY = Math.max(-1, Math.min(1, (sim.camera.y - centerY) / halfSpanY));

    const maxShiftX = Math.max(0, (drawW - w) * 0.46);
    const maxShiftY = Math.max(0, (drawH - h) * 0.46);
    const shiftX = -normX * maxShiftX;
    const shiftY = -normY * maxShiftY;

    const dx = (w - drawW) * 0.5 + shiftX;
    const dy = (h - drawH) * 0.5 + shiftY;

    ctx.save();
    ctx.globalAlpha = isClay ? 0.54 : 0.35;
    ctx.drawImage(img, dx, dy, drawW, drawH);
    ctx.restore();
  }

  private drawStars(sim: GameSimulation, theme: VisualThemeSpec): void {
    const ctx = this.ctx;
    const w = this.width;
    const h = this.height;
    const isClay = theme.materialStyle === 'clay';
    for (const s of this.stars) {
      const sx = ((s.x - sim.camera.x * s.parallax) % w + w) % w;
      const sy = ((s.y - sim.camera.y * s.parallax) % h + h) % h;
      ctx.fillStyle = isClay
        ? `rgba(255, 240, 206, ${s.alpha})`
        : `rgba(195, 225, 255, ${s.alpha})`;
      ctx.beginPath();
      ctx.arc(sx, sy, isClay ? s.r * 1.25 : s.r, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  private drawCyberGrid(sim: GameSimulation, theme: VisualThemeSpec): void {
    const ctx = this.ctx;
    const step = 160;
    const effZoom = this.getEffectiveZoom(sim);
    const halfW = this.width / (2 * effZoom) + step * 2;
    const halfH = this.height / (2 * effZoom) + step * 2;

    const viewMinX = Math.max(sim.arena.bounds.minX - 320, sim.camera.x - halfW);
    const viewMaxX = Math.min(sim.arena.bounds.maxX + 320, sim.camera.x + halfW);
    const viewMinY = Math.max(sim.arena.bounds.minY - 320, sim.camera.y - halfH);
    const viewMaxY = Math.min(sim.arena.bounds.maxY + 320, sim.camera.y + halfH);

    const minX = Math.floor(viewMinX / step) * step;
    const maxX = Math.ceil(viewMaxX / step) * step;
    const minY = Math.floor(viewMinY / step) * step;
    const maxY = Math.ceil(viewMaxY / step) * step;

    ctx.strokeStyle = theme.materialStyle === 'clay' ? 'rgba(255, 224, 178, 0.05)' : 'rgba(56, 232, 255, 0.045)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = minX; x <= maxX; x += step) {
      ctx.moveTo(x, minY);
      ctx.lineTo(x, maxY);
    }
    for (let y = minY; y <= maxY; y += step) {
      ctx.moveTo(minX, y);
      ctx.lineTo(maxX, y);
    }
    ctx.stroke();
  }

  private drawFlowPath(sim: GameSimulation, theme: VisualThemeSpec): void {
    const pts = sim.arena.flowPath;
    if (!pts || pts.length < 2) return;

    const ctx = this.ctx;
    const isClay = theme.materialStyle === 'clay';

    // Cumulative arc lengths for gliding flow beads
    const cumLens: number[] = [0];
    let totalLen = 0;
    for (let i = 1; i < pts.length; i++) {
      totalLen += dist(pts[i - 1], pts[i]);
      cumLens.push(totalLen);
    }
    if (totalLen < 8) return;

    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.setLineDash([18, 18]);
    ctx.lineDashOffset = -sim.simTime * 38;
    ctx.strokeStyle = isClay ? 'rgba(255, 213, 79, 0.24)' : 'rgba(255, 209, 102, 0.2)';
    ctx.lineWidth = 3;
    this.tracePolyline(ctx, pts);
    ctx.stroke();
    ctx.setLineDash([]);

    // Gentle pulsing flow beads gliding along the golden trajectory
    const beadCount = 10;
    const spacing = totalLen / beadCount;
    const offset = (sim.simTime * 155) % spacing;
    for (let i = 0; i < beadCount; i++) {
      const d = (offset + i * spacing) % totalLen;
      const s = this.sampleRailAtDist(pts, cumLens, d);
      const pulse = 0.65 + 0.35 * Math.sin(sim.simTime * 4.5 + i * 0.9);
      ctx.fillStyle = isClay
        ? `rgba(255, 224, 130, ${0.34 + pulse * 0.32})`
        : `rgba(255, 209, 102, ${0.3 + pulse * 0.35})`;
      ctx.beginPath();
      ctx.arc(s.x, s.y, 3.6 + pulse * 1.8, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }

  private drawMagRails(sim: GameSimulation, theme: VisualThemeSpec): void {
    const ctx = this.ctx;
    const activeRide = sim.drone.railRide;
    const isClay = theme.materialStyle === 'clay';
    const p = theme.palette;

    for (const rail of sim.magRails) {
      if (rail.points.length < 2) continue;

      const isActive = activeRide?.railId === rail.id;
      const isOverclock = Boolean(isActive && activeRide?.overclocked);
      const baseColor = isClay
        ? isOverclock
          ? p.railOverclock
          : p.railStripe
        : isOverclock
        ? '#ffd166'
        : rail.color ?? '#38e8ff';
      const halfW = rail.width * 0.5;

      // Build cumulative arc-length table for smooth ribs and directional chevrons
      const cumLens: number[] = [0];
      let totalLen = 0;
      for (let i = 1; i < rail.points.length; i++) {
        totalLen += dist(rail.points[i - 1], rail.points[i]);
        cumLens.push(totalLen);
      }
      if (totalLen < 4) continue;

      ctx.save();
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';

      // 1. Wide outer halo
      this.tracePolyline(ctx, rail.points);
      ctx.strokeStyle = isClay
        ? isOverclock
          ? 'rgba(255, 90, 54, 0.34)'
          : 'rgba(201, 95, 54, 0.25)'
        : isOverclock
        ? 'rgba(255, 209, 102, 0.3)'
        : isActive
        ? 'rgba(56, 232, 255, 0.28)'
        : 'rgba(56, 232, 255, 0.14)';
      ctx.lineWidth = rail.width + (isOverclock ? 24 : isActive ? 20 : 14);
      ctx.stroke();

      // 2. Trackbed (terracotta clay in Clay Cosmos, obsidian in Neon Cyber)
      this.tracePolyline(ctx, rail.points);
      ctx.strokeStyle = isClay ? p.railBase : 'rgba(6, 12, 28, 0.88)';
      ctx.lineWidth = rail.width;
      ctx.stroke();

      // 3. Ribbed magnetic propulsion segments / cream clay stripes
      const ribSpacing = isClay ? 26 : 22;
      const ribHalf = halfW * 0.84;
      ctx.strokeStyle = isClay
        ? p.railStripe
        : isOverclock
        ? 'rgba(255, 209, 102, 0.62)'
        : isActive
        ? 'rgba(126, 242, 255, 0.52)'
        : 'rgba(56, 232, 255, 0.32)';
      ctx.lineWidth = isClay ? 7.5 : isOverclock ? 2.4 : 1.8;
      ctx.beginPath();
      for (let d = 10; d < totalLen - 6; d += ribSpacing) {
        const s = this.sampleRailAtDist(rail.points, cumLens, d);
        const nx = -s.ty;
        const ny = s.tx;
        ctx.moveTo(s.x - nx * ribHalf, s.y - ny * ribHalf);
        ctx.lineTo(s.x + nx * ribHalf, s.y + ny * ribHalf);
      }
      ctx.stroke();

      // 4. Twin glowing outer propulsion rails
      const leftPts: Vec2[] = [];
      const rightPts: Vec2[] = [];
      for (let i = 0; i < rail.points.length; i++) {
        const n = this.vertexNormal(rail.points, i);
        leftPts.push({ x: rail.points[i].x - n.x * halfW, y: rail.points[i].y - n.y * halfW });
        rightPts.push({ x: rail.points[i].x + n.x * halfW, y: rail.points[i].y + n.y * halfW });
      }

      ctx.strokeStyle = baseColor;
      ctx.lineWidth = isOverclock ? 3.6 : isActive ? 3.1 : 2.4;
      this.tracePolyline(ctx, leftPts);
      ctx.stroke();
      this.tracePolyline(ctx, rightPts);
      ctx.stroke();

      // Center induction spine
      this.tracePolyline(ctx, rail.points);
      ctx.strokeStyle = isOverclock ? 'rgba(255, 245, 204, 0.72)' : 'rgba(56, 232, 255, 0.34)';
      ctx.lineWidth = isOverclock ? 2.4 : 1.4;
      ctx.stroke();

      // 5. Animated directional plasma chevrons flowing points[0] -> points[last]
      const chevronSpacing = 54;
      const flowSpeed = isOverclock ? 280 : isActive ? 200 : 115;
      const flowOffset = (sim.simTime * flowSpeed) % chevronSpacing;
      const chevSize = Math.min(11, halfW * 0.56);

      for (let d = flowOffset; d < totalLen - 8; d += chevronSpacing) {
        const s = this.sampleRailAtDist(rail.points, cumLens, d);
        const progress = d / totalLen;
        const pulse = 0.55 + 0.45 * Math.sin(sim.simTime * 8 - d * 0.04);

        ctx.save();
        ctx.translate(s.x, s.y);
        ctx.rotate(s.angle);
        ctx.strokeStyle = isOverclock
          ? `rgba(255, 241, 184, ${0.75 + pulse * 0.25})`
          : progress > 0.82
          ? `rgba(255, 209, 102, ${0.65 + pulse * 0.35})`
          : `rgba(196, 248, 255, ${0.5 + pulse * 0.45})`;
        ctx.lineWidth = isOverclock ? 3.2 : 2.4;
        ctx.beginPath();
        ctx.moveTo(-chevSize * 0.75, -chevSize);
        ctx.lineTo(chevSize * 0.85, 0);
        ctx.lineTo(-chevSize * 0.75, chevSize);
        ctx.stroke();
        ctx.restore();
      }

      // 6. Entry intake beacon & Exit launch gate
      const startSample = this.sampleRailAtDist(rail.points, cumLens, 0);
      const endSample = this.sampleRailAtDist(rail.points, cumLens, totalLen);

      // Entry gate
      ctx.save();
      ctx.translate(startSample.x, startSample.y);
      ctx.rotate(startSample.angle);
      ctx.strokeStyle = '#38e8ff';
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(-6, -halfW - 6);
      ctx.lineTo(4, -halfW);
      ctx.moveTo(-6, halfW + 6);
      ctx.lineTo(4, halfW);
      ctx.stroke();
      ctx.restore();

      // Exit accelerator nozzle
      ctx.save();
      ctx.translate(endSample.x, endSample.y);
      ctx.rotate(endSample.angle);
      ctx.strokeStyle = '#ffd166';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(-4, -halfW - 5);
      ctx.lineTo(10, -halfW * 0.55);
      ctx.moveTo(-4, halfW + 5);
      ctx.lineTo(10, halfW * 0.55);
      ctx.stroke();
      ctx.restore();

      // 7. Blazing grind sparks around the drone while riding this rail
      if (isActive && sim.drone.alive) {
        this.drawRailGrindSparks(ctx, sim, rail, isOverclock);
      }

      ctx.restore();
    }
  }

  private drawRailGrindSparks(
    ctx: CanvasRenderingContext2D,
    sim: GameSimulation,
    rail: MagRail,
    overclocked: boolean
  ): void {
    const ride = sim.drone.railRide;
    if (!ride) return;
    const p0 = rail.points[ride.segIndex];
    const p1 = rail.points[ride.segIndex + 1];
    if (!p0 || !p1) return;

    const segAngle = Math.atan2(p1.y - p0.y, p1.x - p0.x);
    const sparkCount = overclocked ? 9 : 5;

    ctx.save();
    ctx.translate(sim.drone.pos.x, sim.drone.pos.y);
    ctx.rotate(segAngle);

    // Contact plasma flare along rail axis
    const flareLen = overclocked ? 48 : 30;
    const flareGrad = ctx.createLinearGradient(-flareLen, 0, 18, 0);
    flareGrad.addColorStop(0, 'rgba(255, 209, 102, 0)');
    flareGrad.addColorStop(0.6, overclocked ? 'rgba(255, 209, 102, 0.85)' : 'rgba(56, 232, 255, 0.72)');
    flareGrad.addColorStop(1, '#ffffff');
    ctx.strokeStyle = flareGrad;
    ctx.lineWidth = overclocked ? 7 : 4.5;
    ctx.beginPath();
    ctx.moveTo(-flareLen, 0);
    ctx.lineTo(16, 0);
    ctx.stroke();

    // Swept electric grind spark streaks
    for (let i = 0; i < sparkCount; i++) {
      const phase = (sim.simTime * (overclocked ? 22 : 16) + i * 1.73) % 1;
      const side = i % 2 === 0 ? 1 : -1;
      const spread = (8 + (i % 3) * 6 + phase * (overclocked ? 22 : 13)) * side;
      const back = -10 - phase * (overclocked ? 56 : 36);
      const streak = overclocked ? 18 : 11;

      ctx.strokeStyle =
        overclocked || i % 3 === 0
          ? `rgba(255, 209, 102, ${1 - phase})`
          : `rgba(126, 242, 255, ${1 - phase})`;
      ctx.lineWidth = overclocked ? 2.4 : 1.7;
      ctx.beginPath();
      ctx.moveTo(back, spread);
      ctx.lineTo(back - streak, spread + side * 4);
      ctx.stroke();
    }

    ctx.restore();
  }

  private tracePolyline(ctx: CanvasRenderingContext2D, pts: Vec2[]): void {
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) {
      ctx.lineTo(pts[i].x, pts[i].y);
    }
  }

  private vertexNormal(pts: Vec2[], index: number): Vec2 {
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

  private drawBoostRings(sim: GameSimulation, theme: VisualThemeSpec): void {
    const ctx = this.ctx;
    const isClay = theme.materialStyle === 'clay';
    const p = theme.palette;
    const sprite = isClay ? null : this.assets.getSprite('boost-ring');

    for (const ring of sim.boostRings) {
      const pulse = 0.5 + 0.5 * Math.sin(sim.simTime * 6 + ring.pos.x * 0.01);
      const flash = Math.max(0, Math.min(1, ring.cooldown / 0.35));

      ctx.save();
      ctx.translate(ring.pos.x, ring.pos.y);
      ctx.rotate(ring.angle);

      // Animated directional energy aura
      ctx.beginPath();
      ctx.ellipse(0, 0, ring.radius * 0.58 + flash * 10, ring.radius + 8 + pulse * 5, 0, 0, Math.PI * 2);
      ctx.fillStyle =
        flash > 0.05
          ? `rgba(255, 209, 102, ${0.18 + flash * 0.32})`
          : `rgba(56, 232, 255, ${0.09 + pulse * 0.08})`;
      ctx.fill();

      // Forward-drifting slipstream chevron cue
      const drift = ((sim.simTime * 42) % 24) - 8;
      ctx.strokeStyle = flash > 0.05 ? 'rgba(255, 255, 255, 0.85)' : isClay ? p.boostRingInner : `rgba(255, 209, 102, ${0.42 + pulse * 0.35})`;
      ctx.lineWidth = isClay ? 3.2 : 2.2;
      ctx.beginPath();
      ctx.moveTo(ring.radius * 0.55 + drift, -ring.radius * 0.36);
      ctx.lineTo(ring.radius * 0.92 + drift, 0);
      ctx.lineTo(ring.radius * 0.55 + drift, ring.radius * 0.36);
      ctx.stroke();

      if (sprite) {
        const pop = 1 + flash * 0.16;
        // Portal rim spans radius 35 in 96x96 viewBox -> 2.75 * ring.radius aligns gate cleanly
        const drawSize = ring.radius * 2.75 * pop;
        ctx.drawImage(sprite, -drawSize * 0.5, -drawSize * 0.5, drawSize, drawSize);
      } else {
        // Chunky clay hoop or fallback vector hyper-gate
        ctx.strokeStyle = flash > 0.05 ? '#ffffff' : isClay ? p.boostRingOuter : '#38e8ff';
        ctx.lineWidth = isClay ? 8.5 : 4;
        ctx.beginPath();
        ctx.ellipse(0, 0, ring.radius * 0.44, ring.radius, 0, 0, Math.PI * 2);
        ctx.stroke();

        ctx.strokeStyle = isClay ? p.boostRingInner : '#ffd166';
        ctx.lineWidth = isClay ? 4 : 3;
        ctx.beginPath();
        ctx.moveTo(-6, -ring.radius * 0.45);
        ctx.lineTo(ring.radius * 0.5, 0);
        ctx.lineTo(-6, ring.radius * 0.45);
        ctx.stroke();
      }

      if (flash > 0.05) {
        ctx.strokeStyle = `rgba(255, 245, 200, ${flash * 0.9})`;
        ctx.lineWidth = 3.5;
        ctx.beginPath();
        ctx.ellipse(0, 0, ring.radius * 0.55 + flash * 16, ring.radius + flash * 14, 0, 0, Math.PI * 2);
        ctx.stroke();
      }

      ctx.restore();
    }
  }

  private drawPrisms(sim: GameSimulation, theme: VisualThemeSpec): void {
    const ctx = this.ctx;
    const isClay = theme.materialStyle === 'clay';
    const pal = theme.palette;
    const sprite = isClay ? null : this.assets.getSprite('prism-target');

    for (let i = 0; i < sim.prisms.length; i++) {
      const p = sim.prisms[i];
      if (p.destroyed) continue;

      const pulse = 0.5 + 0.5 * Math.sin(sim.simTime * 4.5 + i * 1.1);
      const scale = 1 + p.hitFlash * 0.18;

      ctx.save();
      ctx.translate(p.pos.x, p.pos.y);

      // Subtle pulsing diamond aura
      const auraR = p.radius * (1.35 + pulse * 0.18);
      ctx.save();
      ctx.rotate(Math.PI / 4 + sim.simTime * 0.4);
      ctx.strokeStyle =
        p.hitFlash > 0.05
          ? `rgba(255, 209, 102, ${0.55 + p.hitFlash * 0.45})`
          : isClay
          ? pal.prismShell
          : `rgba(255, 60, 172, ${0.26 + pulse * 0.28})`;
      ctx.lineWidth = p.hitFlash > 0.05 ? 3 : isClay ? 3.4 : 1.8;
      ctx.strokeRect(-auraR * 0.72, -auraR * 0.72, auraR * 1.44, auraR * 1.44);
      ctx.restore();

      ctx.rotate(sim.simTime * 0.35);

      if (sprite) {
        // Hex shield brackets span radius ~31 in 80x80 viewBox -> ~2.65 * radius
        const drawSize = p.radius * 2.65 * scale;
        ctx.drawImage(sprite, -drawSize * 0.5, -drawSize * 0.5, drawSize, drawSize);
      } else {
        // Tactile clay geode or fallback faceted prism
        const r = p.radius * scale;
        ctx.beginPath();
        ctx.moveTo(0, -r);
        ctx.lineTo(r * 0.85, 0);
        ctx.lineTo(0, r);
        ctx.lineTo(-r * 0.85, 0);
        ctx.closePath();
        ctx.fillStyle = p.hitFlash > 0.1 ? '#ffd166' : isClay ? pal.prismCore : '#ff3cac';
        ctx.fill();
        ctx.strokeStyle = isClay ? pal.prismShell : '#38e8ff';
        ctx.lineWidth = isClay ? 4 : 2.4;
        ctx.stroke();
      }

      ctx.restore();
    }
  }

  private drawGuides(sim: GameSimulation): void {
    const ctx = this.ctx;
    for (let i = 0; i < sim.guides.length; i++) {
      const g = sim.guides[i];
      const pulse = 0.32 + 0.28 * Math.sin(sim.simTime * 5 - i * 0.45);
      ctx.save();
      ctx.translate(g.pos.x, g.pos.y);
      ctx.rotate(g.angle);
      ctx.strokeStyle = `rgba(255, 209, 102, ${pulse})`;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(-7, -7);
      ctx.lineTo(5, 0);
      ctx.lineTo(-7, 7);
      ctx.stroke();
      ctx.restore();
    }
  }

  private drawWalls(sim: GameSimulation, theme: VisualThemeSpec): void {
    const ctx = this.ctx;

    for (const wall of sim.walls) {
      if (wall.kind === 'safe') {
        this.drawSafeWall(ctx, wall, theme);
      } else {
        this.drawHazardWall(ctx, wall, theme);
      }
    }
  }

  private drawSafeWall(ctx: CanvasRenderingContext2D, w: WallSegment, theme: VisualThemeSpec): void {
    const isClay = theme.materialStyle === 'clay';
    const p = theme.palette;
    ctx.save();
    ctx.lineCap = 'round';
    if (isClay) {
      ctx.strokeStyle = p.safeWallBody;
      ctx.lineWidth = 15;
      ctx.beginPath();
      ctx.moveTo(w.a.x, w.a.y);
      ctx.lineTo(w.b.x, w.b.y);
      ctx.stroke();

      ctx.strokeStyle = p.safeWallTrim;
      ctx.lineWidth = 7;
      ctx.beginPath();
      ctx.moveTo(w.a.x, w.a.y);
      ctx.lineTo(w.b.x, w.b.y);
      ctx.stroke();

      // Knobby clay asteroid joints at endpoints
      ctx.fillStyle = p.safeWallJoint;
      for (const pt of [w.a, w.b]) {
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, 9, 0, Math.PI * 2);
        ctx.fill();
      }
    } else {
      ctx.strokeStyle = 'rgba(56, 232, 255, 0.22)';
      ctx.lineWidth = 10;
      ctx.beginPath();
      ctx.moveTo(w.a.x, w.a.y);
      ctx.lineTo(w.b.x, w.b.y);
      ctx.stroke();

      ctx.strokeStyle = '#4adfff';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(w.a.x, w.a.y);
      ctx.lineTo(w.b.x, w.b.y);
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawHazardWall(ctx: CanvasRenderingContext2D, w: WallSegment, theme: VisualThemeSpec): void {
    const isClay = theme.materialStyle === 'clay';
    const p = theme.palette;
    const dx = w.b.x - w.a.x;
    const dy = w.b.y - w.a.y;
    const segLen = Math.hypot(dx, dy);
    if (segLen < 1) return;

    const tx = dx / segLen;
    const ty = dy / segLen;
    const side = w.spikeSide ?? 1;
    const nx = -ty * side;
    const ny = tx * side;

    ctx.save();
    ctx.strokeStyle = isClay ? p.hazardWallBody : 'rgba(255, 59, 92, 0.3)';
    ctx.lineWidth = isClay ? 14 : 12;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(w.a.x, w.a.y);
    ctx.lineTo(w.b.x, w.b.y);
    ctx.stroke();

    const spacing = 22;
    const count = Math.max(2, Math.floor(segLen / spacing));
    const spikeSprite = isClay ? null : this.assets.getSprite('hazard-spike');

    if (spikeSprite) {
      // Sprite points upward (-Y) with emitter base anchored at (0.5, 0.94)
      const normalAngle = Math.atan2(ny, nx) + Math.PI / 2;
      const spikeW = Math.max(16, Math.min(24, (segLen / count) * 1.06));
      const spikeH = 18;

      for (let i = 0; i < count; i++) {
        const tm = (i + 0.5) / count;
        const bx = w.a.x + dx * tm;
        const by = w.a.y + dy * tm;
        ctx.save();
        ctx.translate(bx, by);
        ctx.rotate(normalAngle);
        ctx.drawImage(spikeSprite, -spikeW * 0.5, -spikeH * 0.94, spikeW, spikeH);
        ctx.restore();
      }
    } else {
      ctx.fillStyle = isClay ? p.hazardSpike : '#ff3b5c';
      ctx.beginPath();
      for (let i = 0; i < count; i++) {
        const t0 = i / count;
        const tm = (i + 0.5) / count;
        const t1 = (i + 1) / count;
        const x0 = w.a.x + dx * t0;
        const y0 = w.a.y + dy * t0;
        const xm = w.a.x + dx * tm + nx * (isClay ? 14 : 12);
        const ym = w.a.y + dy * tm + ny * (isClay ? 14 : 12);
        const x1 = w.a.x + dx * t1;
        const y1 = w.a.y + dy * t1;
        ctx.moveTo(x0, y0);
        ctx.lineTo(xm, ym);
        ctx.lineTo(x1, y1);
        ctx.closePath();
      }
      ctx.fill();
    }

    ctx.strokeStyle = isClay ? p.hazardSpike : '#ff6b85';
    ctx.lineWidth = isClay ? 3.2 : 2.6;
    ctx.beginPath();
    ctx.moveTo(w.a.x, w.a.y);
    ctx.lineTo(w.b.x, w.b.y);
    ctx.stroke();
    ctx.restore();
  }

  private drawBumpers(sim: GameSimulation, theme: VisualThemeSpec): void {
    const ctx = this.ctx;
    const isClay = theme.materialStyle === 'clay';
    const p = theme.palette;
    for (const b of sim.bumpers) {
      const scalePop = 1 + b.hitFlash * 0.24;
      const r = b.radius * scalePop;
      const isHit = b.hitFlash > 0.2;

      ctx.save();
      ctx.translate(b.pos.x, b.pos.y);

      ctx.beginPath();
      ctx.arc(0, 0, r + 6, 0, Math.PI * 2);
      ctx.fillStyle = isClay
        ? 'rgba(200, 90, 50, 0.26)'
        : b.hitFlash > 0
        ? 'rgba(255, 60, 172, 0.38)'
        : 'rgba(255, 60, 172, 0.14)';
      ctx.fill();

      const sprite = isClay ? null : this.assets.getSprite(isHit ? 'bumper-hit' : 'bumper-idle');
      if (sprite) {
        const drawSize = r * 2.67;
        ctx.drawImage(sprite, -drawSize * 0.5, -drawSize * 0.5, drawSize, drawSize);
      } else if (isClay) {
        ctx.beginPath();
        ctx.arc(0, 0, r, 0, Math.PI * 2);
        ctx.fillStyle = isHit ? '#ff8a5b' : p.bumperBody;
        ctx.fill();
        ctx.lineWidth = 4;
        ctx.strokeStyle = p.railStripe;
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(0, 0, r * 0.52, 0, Math.PI * 2);
        ctx.fillStyle = p.bumperCore;
        ctx.fill();
      } else {
        ctx.beginPath();
        ctx.arc(0, 0, r, 0, Math.PI * 2);
        ctx.fillStyle = isHit ? '#ff66c4' : '#26143d';
        ctx.fill();
        ctx.lineWidth = 3.5;
        ctx.strokeStyle = isHit ? '#ffffff' : '#ff3cac';
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(0, 0, r * 0.56, 0, Math.PI * 2);
        ctx.strokeStyle = '#ffd166';
        ctx.lineWidth = 2;
        ctx.stroke();
      }

      ctx.restore();
    }
  }

  private drawHubs(sim: GameSimulation, theme: VisualThemeSpec): void {
    const ctx = this.ctx;
    const isClay = theme.materialStyle === 'clay';

    for (const hub of sim.hubs) {
      const isAttached = sim.drone.tether?.hubId === hub.id;
      const isNearest = sim.nearestHubId === hub.id && !sim.drone.tether;
      const color = this.hubColor(hub, theme);
      const effectiveRange =
        Math.max(hub.latchRadius, sim.tuning.latchRange) + sim.modifiers.latchRangeBonus;

      ctx.save();
      ctx.translate(hub.pos.x, hub.pos.y);

      if (isNearest || isAttached) {
        ctx.beginPath();
        ctx.setLineDash([7, 9]);
        ctx.arc(0, 0, effectiveRange, 0, Math.PI * 2);
        ctx.strokeStyle = isAttached ? `${color}44` : `${color}30`;
        ctx.lineWidth = 1.6;
        ctx.stroke();
        ctx.setLineDash([]);
      }

      const haloRadius = hub.radius + 16 + hub.pulseAnim * 10;
      ctx.save();
      ctx.rotate(sim.simTime * (isAttached ? 2.4 : 0.8));
      ctx.setLineDash([4, 7]);
      ctx.beginPath();
      ctx.arc(0, 0, haloRadius, 0, Math.PI * 2);
      ctx.strokeStyle = isAttached ? '#ffffff' : isNearest ? color : `${color}66`;
      ctx.lineWidth = isNearest || isAttached ? 3 : 2;
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();

      if (hub.type === 'capacitor' && hub.charge > 0.01) {
        ctx.beginPath();
        ctx.arc(0, 0, hub.radius + 26, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * hub.charge);
        ctx.strokeStyle = theme.palette.hubCapacitor;
        ctx.lineWidth = 4;
        ctx.stroke();
      }

      const spriteKey: SpriteKey =
        hub.type === 'capacitor'
          ? 'hub-capacitor'
          : hub.type === 'elastic'
          ? 'hub-elastic'
          : 'hub-standard';
      const sprite = isClay ? null : this.assets.getSprite(spriteKey);

      ctx.rotate(-sim.simTime * 1.1);

      if (sprite) {
        const stretchBoost =
          isAttached && hub.type === 'elastic' && sim.drone.tether
            ? 1 + Math.min(0.14, Math.abs(sim.drone.tether.elasticStretch) * 0.002)
            : 1;
        const pulseScale = 1 + hub.pulseAnim * 0.14;
        const drawSize = hub.radius * 2.75 * stretchBoost * pulseScale;
        ctx.drawImage(sprite, -drawSize * 0.5, -drawSize * 0.5, drawSize, drawSize);
      } else {
        ctx.fillStyle = isClay ? color : `${color}28`;
        ctx.strokeStyle = isClay ? theme.palette.railStripe : color;
        ctx.lineWidth = isClay ? 3.5 : 3;

        const sides = hub.type === 'capacitor' ? 6 : hub.type === 'elastic' ? 4 : 3;
        ctx.beginPath();
        for (let i = 0; i < sides; i++) {
          const a = (i * Math.PI * 2) / sides;
          const px = Math.cos(a) * hub.radius;
          const py = Math.sin(a) * hub.radius;
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(0, 0, 5, 0, Math.PI * 2);
        ctx.fillStyle = '#ffffff';
        ctx.fill();
      }

      ctx.restore();
    }
  }

  private drawShards(sim: GameSimulation, _theme: VisualThemeSpec): void {
    const ctx = this.ctx;
    const starColor = '#ffd93d';
    for (let i = 0; i < sim.shards.length; i++) {
      const s = sim.shards[i];
      if (s.collected) continue;

      const isHoming = Boolean(s.magnetized);
      const bob = isHoming ? 0 : Math.sin(sim.simTime * 4 + i * 0.7) * 2.5;
      const scale = isHoming ? 1.15 : 1.0;
      const outerR = 20 * scale;
      const innerR = 9.5 * scale;
      ctx.save();
      ctx.translate(s.pos.x, s.pos.y + bob);
      ctx.rotate((isHoming ? sim.simTime * 8 : sim.simTime * 1.4) + i * 0.6);

      ctx.beginPath();
      ctx.arc(0, 0, outerR + 7, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255, 217, 61, 0.24)';
      ctx.fill();

      ctx.beginPath();
      for (let p = 0; p < 10; p++) {
        const r = p % 2 === 0 ? outerR : innerR;
        const a = (p * Math.PI) / 5 - Math.PI / 2;
        const px = Math.cos(a) * r;
        const py = Math.sin(a) * r;
        if (p === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fillStyle = starColor;
      ctx.fill();
      ctx.strokeStyle = '#fff7c2';
      ctx.lineWidth = 2.4;
      ctx.stroke();

      ctx.restore();
    }
  }

  private drawSightline(sim: GameSimulation): void {
    const sl = sim.sightline;
    if (!sl || !sim.drone.alive) return;

    const ctx = this.ctx;
    ctx.save();
    ctx.setLineDash([4, 9]);
    ctx.lineDashOffset = -sim.simTime * 65;

    const inReleaseCue = Boolean(
      sim.releaseGuidance?.inWindow && !sim.releaseGuidance.finishHubStarsFirst
    );
    const primaryColor = inReleaseCue
      ? '#7dffb3'
      : sl.apex
      ? '#ffd166'
      : sl.hitKind === 'hazard'
      ? 'rgba(255, 59, 92, 0.85)'
      : 'rgba(225, 244, 255, 0.72)';

    ctx.strokeStyle = primaryColor;
    ctx.lineWidth = inReleaseCue || sl.apex ? 2.8 : 2;
    ctx.beginPath();
    ctx.moveTo(sl.origin.x, sl.origin.y);
    ctx.lineTo(sl.end.x, sl.end.y);
    ctx.stroke();

    // First-bounce preview ray
    if (sl.bounceEnd) {
      ctx.strokeStyle = sl.apex ? 'rgba(255, 209, 102, 0.55)' : 'rgba(56, 232, 255, 0.48)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(sl.end.x, sl.end.y);
      ctx.lineTo(sl.bounceEnd.x, sl.bounceEnd.y);
      ctx.stroke();

      ctx.setLineDash([]);
      ctx.beginPath();
      ctx.arc(sl.end.x, sl.end.y, 4, 0, Math.PI * 2);
      ctx.fillStyle = sl.hitKind === 'bumper' ? '#ff3cac' : '#38e8ff';
      ctx.fill();
    } else if (sl.hitKind === 'hazard') {
      ctx.setLineDash([]);
      ctx.strokeStyle = '#ff3b5c';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(sl.end.x - 6, sl.end.y - 6);
      ctx.lineTo(sl.end.x + 6, sl.end.y + 6);
      ctx.moveTo(sl.end.x + 6, sl.end.y - 6);
      ctx.lineTo(sl.end.x - 6, sl.end.y + 6);
      ctx.stroke();
    }

    ctx.restore();
  }

  private drawReleaseHelper(sim: GameSimulation): void {
    const rg = sim.releaseGuidance;
    const tether = sim.drone.tether;
    if (!rg || !tether || !sim.drone.alive) return;

    const hub = sim.hubs.find((h) => h.id === rg.hubId);
    if (!hub) return;

    const ctx = this.ctx;
    const isNow = rg.inWindow && !rg.finishHubStarsFirst;
    const pulse = 0.5 + 0.5 * Math.sin(sim.simTime * (isNow ? 16 : 6.5));
    const accent = isNow ? '#7dffb3' : rg.finishHubStarsFirst ? '#ffd93d' : '#56f0b0';
    const halfWin = ((15 + sim.modifiers.releaseWindowBonusDeg) * Math.PI) / 180;

    ctx.save();

    // 1. Highlighted orbit arc spanning +-15 deg around releaseAngle
    ctx.beginPath();
    ctx.arc(hub.pos.x, hub.pos.y, tether.radius, rg.releaseAngle - halfWin, rg.releaseAngle + halfWin);
    ctx.strokeStyle = accent;
    ctx.globalAlpha = isNow ? 0.95 : rg.finishHubStarsFirst ? 0.48 : 0.78;
    ctx.lineWidth = isNow ? 7 : 5;
    ctx.lineCap = 'round';
    ctx.stroke();

    // 2. Dashed tangent exit ray from releasePoint -> targetPoint
    ctx.setLineDash([16, 12]);
    ctx.beginPath();
    ctx.moveTo(rg.releasePoint.x, rg.releasePoint.y);
    ctx.lineTo(rg.targetPoint.x, rg.targetPoint.y);
    ctx.lineWidth = isNow ? 3.2 : 2.2;
    ctx.globalAlpha = isNow ? 0.9 : rg.finishHubStarsFirst ? 0.32 : 0.58;
    ctx.stroke();
    ctx.setLineDash([]);

    // 3. Pulsing ring + directional gate chevron at releasePoint
    ctx.globalAlpha = 1;
    if (rg.readiness > 0.12 && !rg.finishHubStarsFirst) {
      const ringR = isNow ? 22 + pulse * 6 : 20 + (1 - rg.readiness) * 26;
      ctx.strokeStyle = accent;
      ctx.lineWidth = isNow ? 3 : 2;
      ctx.beginPath();
      ctx.arc(rg.releasePoint.x, rg.releasePoint.y, ringR, 0, Math.PI * 2);
      ctx.stroke();
    }

    ctx.save();
    ctx.translate(rg.releasePoint.x, rg.releasePoint.y);
    ctx.rotate(Math.atan2(rg.releaseDir.y, rg.releaseDir.x));
    const s = isNow ? 1.2 + pulse * 0.25 : 0.9 + rg.readiness * 0.16;
    ctx.scale(s, s);
    ctx.fillStyle = isNow ? '#ffffff' : accent;
    ctx.beginPath();
    ctx.moveTo(14, 0);
    ctx.lineTo(-8, -10);
    ctx.lineTo(-3, 0);
    ctx.lineTo(-8, 10);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    // 4. Compact pill badge
    const drawPill = (x: number, y: number, text: string, fg: string, bg: string) => {
      ctx.save();
      ctx.font = '800 11px Consolas, monospace';
      const tw = ctx.measureText(text).width;
      const pw = tw + 16;
      const ph = 20;
      ctx.fillStyle = bg;
      ctx.strokeStyle = fg;
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.roundRect(x - pw / 2, y - ph / 2, pw, ph, 10);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = fg;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, x, y + 0.5);
      ctx.restore();
    };

    if (isNow) {
      drawPill(rg.releasePoint.x, rg.releasePoint.y - 30, `RELEASE! → ${rg.targetLabel}`, '#0b2218', '#7dffb3');
    } else if (rg.finishHubStarsFirst) {
      drawPill(hub.pos.x, hub.pos.y - 38, `SWEEP ${rg.remainingHubStars}★`, '#ffd93d', 'rgba(28, 18, 26, 0.88)');
      drawPill(rg.releasePoint.x, rg.releasePoint.y - 26, `EXIT → ${rg.targetLabel}`, '#ffe082', 'rgba(28, 18, 26, 0.78)');
    } else if (rg.readiness > 0.15) {
      drawPill(rg.releasePoint.x, rg.releasePoint.y - 28, `READY → ${rg.targetLabel}`, '#7dffb3', 'rgba(14, 28, 24, 0.86)');
    }

    ctx.restore();
  }

  private drawTether(sim: GameSimulation, theme: VisualThemeSpec): void {
    const tether = sim.drone.tether;
    if (!tether) return;
    const hub = sim.hubs.find((h) => h.id === tether.hubId);
    if (!hub) return;

    const ctx = this.ctx;
    const isClay = theme.materialStyle === 'clay';
    const color = tether.apexReady
      ? theme.palette.tetherApex
      : isClay
      ? theme.palette.tetherBeam
      : this.hubColor(hub, theme);

    // Check if an intact PrismTarget is within tether-slice proximity
    let sliceIntensity = 0;
    for (const p of sim.prisms) {
      if (p.destroyed) continue;
      const dHub = dist(hub.pos, p.pos);
      if (dHub <= tether.radius + p.radius + 95) {
        const dSeg = this.pointToSegmentDist(p.pos, hub.pos, sim.drone.pos);
        const prox = Math.max(0, 1 - dSeg / (p.radius + 170));
        sliceIntensity = Math.max(sliceIntensity, 0.35 + prox * 0.65);
      }
    }

    ctx.save();

    // Fiery magenta/gold plasma cutter glow when slicing near Prism Targets
    if (sliceIntensity > 0.05) {
      ctx.strokeStyle = `rgba(255, 60, 172, ${0.28 + sliceIntensity * 0.4})`;
      ctx.lineWidth = 14 + sliceIntensity * 6;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(hub.pos.x, hub.pos.y);
      ctx.lineTo(sim.drone.pos.x, sim.drone.pos.y);
      ctx.stroke();

      ctx.strokeStyle = `rgba(255, 209, 102, ${0.45 + sliceIntensity * 0.45})`;
      ctx.lineWidth = 5.5;
      ctx.beginPath();
      ctx.moveTo(hub.pos.x, hub.pos.y);
      ctx.lineTo(sim.drone.pos.x, sim.drone.pos.y);
      ctx.stroke();
    }

    // Outer plasma glow
    ctx.strokeStyle = `${color}55`;
    ctx.lineWidth = tether.reeling ? 9 : 6;
    ctx.beginPath();
    ctx.moveTo(hub.pos.x, hub.pos.y);
    ctx.lineTo(sim.drone.pos.x, sim.drone.pos.y);
    ctx.stroke();

    // Inner energy beam
    ctx.strokeStyle = sliceIntensity > 0.5 || tether.reeling ? '#ffffff' : color;
    ctx.lineWidth = tether.reeling || sliceIntensity > 0.5 ? 3 : 2;
    ctx.beginPath();
    ctx.moveTo(hub.pos.x, hub.pos.y);
    ctx.lineTo(sim.drone.pos.x, sim.drone.pos.y);
    ctx.stroke();

    // Orbit arc progress indicator around hub when approaching Apex Release
    const apexRad = (sim.tuning.apexThresholdDeg * Math.PI) / 180;
    const ratio = Math.min(1, tether.orbitAccumRad / apexRad);
    ctx.beginPath();
    ctx.arc(
      hub.pos.x,
      hub.pos.y,
      tether.radius,
      tether.angle - ratio * apexRad * tether.angularDir,
      tether.angle,
      tether.angularDir < 0
    );
    ctx.strokeStyle = tether.apexReady ? 'rgba(255, 209, 102, 0.4)' : 'rgba(56, 232, 255, 0.22)';
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.restore();
  }

  private pointToSegmentDist(p: Vec2, a: Vec2, b: Vec2): number {
    const abx = b.x - a.x;
    const aby = b.y - a.y;
    const lenSq = abx * abx + aby * aby;
    if (lenSq < 1e-6) return dist(p, a);
    const t = Math.max(0, Math.min(1, ((p.x - a.x) * abx + (p.y - a.y) * aby) / lenSq));
    return Math.hypot(p.x - (a.x + abx * t), p.y - (a.y + aby * t));
  }

  private drawTrail(sim: GameSimulation, theme: VisualThemeSpec): void {
    const trail = sim.drone.trail;
    if (trail.length < 2) return;
    const ctx = this.ctx;
    const isClay = theme.materialStyle === 'clay';

    ctx.save();
    if (isClay) {
      for (let i = 0; i < trail.length; i += 2) {
        const pt = trail[i];
        const lifeRatio = Math.max(0, 1 - pt.age / 0.32);
        if (lifeRatio <= 0.04) continue;
        ctx.globalAlpha = lifeRatio * 0.85;
        ctx.fillStyle = pt.surge ? theme.palette.droneTrailSurge : theme.palette.droneTrail;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, lifeRatio * (pt.surge ? 11 : 8) + 1.5, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
      return;
    }

    ctx.lineCap = 'round';
    for (let i = 1; i < trail.length; i++) {
      const a = trail[i - 1];
      const b = trail[i];
      const lifeRatio = Math.max(0, 1 - b.age / 0.32);
      ctx.strokeStyle = b.surge
        ? `rgba(255, 209, 102, ${lifeRatio * 0.85})`
        : `rgba(56, 232, 255, ${lifeRatio * 0.65})`;
      ctx.lineWidth = lifeRatio * (b.surge ? 14 : 9);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawMagnets(sim: GameSimulation, theme: VisualThemeSpec): void {
    if (sim.magnets.length === 0) return;
    const ctx = this.ctx;
    const isClay = theme.materialStyle === 'clay';

    for (const m of sim.magnets) {
      if (m.collected) continue;
      const pulse = 0.5 + 0.5 * Math.sin(sim.simTime * 5.2);
      ctx.save();
      ctx.translate(m.pos.x, m.pos.y);

      ctx.beginPath();
      ctx.arc(0, 0, m.radius + 6 + pulse * 6, 0, Math.PI * 2);
      ctx.strokeStyle = isClay ? '#ff9f6b' : '#ff3cac';
      ctx.globalAlpha = 0.3 + pulse * 0.35;
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.globalAlpha = 1;

      // Horseshoe magnet glyph
      ctx.lineCap = 'butt';
      ctx.lineWidth = 7;
      ctx.strokeStyle = isClay ? '#ff5a5f' : '#ff3cac';
      ctx.beginPath();
      ctx.arc(0, -1, 10, Math.PI, 0, false);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(-10, -1);
      ctx.lineTo(-10, 9);
      ctx.moveTo(10, -1);
      ctx.lineTo(10, 9);
      ctx.stroke();

      ctx.fillStyle = '#e6fbff';
      ctx.fillRect(-13.5, 6, 7, 5);
      ctx.fillRect(6.5, 6, 7, 5);
      ctx.restore();
    }
  }

  private drawGhost(sim: GameSimulation, theme: VisualThemeSpec): void {
    const pose = sim.getGhostPose();
    if (!pose) return;

    const ctx = this.ctx;
    const isClay = theme.materialStyle === 'clay';
    const pulse = 0.5 + 0.5 * Math.sin(sim.simTime * 5.2);
    const stroke = pose.surge
      ? '#ffd166'
      : isClay
        ? '#ffe5a3'
        : '#38e8ff';

    ctx.save();
    ctx.translate(pose.x, pose.y);
    ctx.globalAlpha = 0.48 + pulse * 0.14;

    // Subtle halo ring
    ctx.beginPath();
    ctx.arc(0, 0, 18 + pulse * 3, 0, Math.PI * 2);
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 1.4;
    ctx.setLineDash([4, 4]);
    ctx.stroke();
    ctx.setLineDash([]);

    // Translucent chevron silhouette
    ctx.save();
    ctx.rotate(pose.angle);
    ctx.beginPath();
    ctx.moveTo(15, 0);
    ctx.lineTo(-10, -10);
    ctx.lineTo(-5, 0);
    ctx.lineTo(-10, 10);
    ctx.closePath();
    ctx.fillStyle = pose.surge ? 'rgba(255, 209, 102, 0.25)' : 'rgba(56, 232, 255, 0.2)';
    ctx.fill();
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 1.8;
    ctx.stroke();
    ctx.restore();

    // Compact "BEST" tag above ghost
    ctx.font = '700 9px "Inter", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = stroke;
    ctx.fillText('BEST', 0, -22);
    ctx.restore();
  }

  private drawDrone(sim: GameSimulation, theme: VisualThemeSpec): void {
    const d = sim.drone;
    if (!d.alive) return;

    const ctx = this.ctx;
    const isClay = theme.materialStyle === 'clay';
    const p = theme.palette;
    const speed = len(d.vel);
    const angle = speed > 10 ? Math.atan2(d.vel.y, d.vel.x) : sim.launchAimAngle;
    const isOverclocking = Boolean(d.railRide?.overclocked);
    const isSurging = d.surgeTimer > 0 || isOverclocking;
    const flicker = d.invulnTimer > 0 && Math.floor(sim.simTime * 24) % 2 === 0;
    if (flicker) return;

    ctx.save();
    ctx.translate(d.pos.x, d.pos.y);
    if (d.magnetTimer > 0) {
      const mRange = sim.getEffectiveMagnetRange();
      const pulse = 0.5 + 0.5 * Math.sin(sim.simTime * 7.5);
      ctx.save();
      ctx.beginPath();
      ctx.arc(0, 0, mRange, 0, Math.PI * 2);
      ctx.strokeStyle = isClay ? '#ff9f6b' : '#ff3cac';
      ctx.globalAlpha = 0.34 + pulse * 0.2;
      ctx.lineWidth = 2.4;
      ctx.setLineDash([12, 10]);
      ctx.stroke();
      ctx.restore();
    }

    // Outer kinetic aura
    ctx.beginPath();
    ctx.arc(0, 0, d.radius + (isOverclocking ? 18 : isSurging ? 13 : 6), 0, Math.PI * 2);
    ctx.fillStyle = isClay
      ? isSurging
        ? 'rgba(255, 92, 56, 0.34)'
        : 'rgba(255, 174, 25, 0.24)'
      : isOverclocking
      ? 'rgba(255, 209, 102, 0.36)'
      : isSurging
      ? 'rgba(255, 209, 102, 0.28)'
      : 'rgba(56, 232, 255, 0.22)';
    ctx.fill();

    // Directional spacecraft (+X forward)
    ctx.rotate(angle);

    const sprite = isClay ? null : this.assets.getSprite(isSurging ? 'drone-surge' : 'drone-base');
    if (sprite) {
      const size = d.radius * (isOverclocking ? 4.1 : isSurging ? 3.9 : 3.55);
      ctx.drawImage(sprite, -size * 0.5, -size * 0.5, size, size);
    } else if (isClay) {
      // Chunky Platypus-style tangerine clay spacecraft
      ctx.fillStyle = isSurging ? p.droneSurge : p.droneBody;
      ctx.strokeStyle = p.droneAccent;
      ctx.lineWidth = 2.8;
      ctx.beginPath();
      ctx.moveTo(d.radius + 7, 0);
      ctx.quadraticCurveTo(d.radius * 0.4, -d.radius * 0.9, -d.radius * 0.95, -d.radius * 1.1);
      ctx.lineTo(-d.radius * 0.65, 0);
      ctx.lineTo(-d.radius * 0.95, d.radius * 1.1);
      ctx.quadraticCurveTo(d.radius * 0.4, d.radius * 0.9, d.radius + 7, 0);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(3, 0, 4.4, 0, Math.PI * 2);
      ctx.fillStyle = p.droneCockpit;
      ctx.fill();
      ctx.strokeStyle = p.railStripe;
      ctx.lineWidth = 1.6;
      ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.moveTo(d.radius + 5, 0);
      ctx.lineTo(-d.radius * 0.8, -d.radius * 0.85);
      ctx.lineTo(-d.radius * 0.45, 0);
      ctx.lineTo(-d.radius * 0.8, d.radius * 0.85);
      ctx.closePath();
      ctx.fillStyle = isSurging ? '#ffd166' : '#ffffff';
      ctx.fill();
      ctx.strokeStyle = isSurging ? '#ff3cac' : '#38e8ff';
      ctx.lineWidth = 2.4;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(0, 0, 3.6, 0, Math.PI * 2);
      ctx.fillStyle = isSurging ? '#ff3cac' : '#38e8ff';
      ctx.fill();
    }

    ctx.restore();
  }

  private drawLastShardPointers(sim: GameSimulation): void {
    const remaining = sim.remainingShards();
    if (remaining === 0 || remaining > 3 || !sim.drone.alive) return;

    const ctx = this.ctx;
    for (const s of sim.shards) {
      if (s.collected) continue;
      const d = dist(sim.drone.pos, s.pos);
      if (d < 130) continue;
      const dir = normalize(sub(s.pos, sim.drone.pos));
      const px = sim.drone.pos.x + dir.x * 42;
      const py = sim.drone.pos.y + dir.y * 42;
      const a = Math.atan2(dir.y, dir.x);

      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(a);
      ctx.fillStyle = '#7dffb3';
      ctx.beginPath();
      ctx.moveTo(8, 0);
      ctx.lineTo(-5, -5);
      ctx.lineTo(-5, 5);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
  }

  private drawRecoveryBeacon(sim: GameSimulation, theme: VisualThemeSpec): void {
    const target = sim.recoveryTarget;
    if (!target || target.urgency <= 0.05 || !sim.drone.alive) return;

    const ctx = this.ctx;
    const urgency = Math.min(1, target.urgency);
    const pulse = 0.5 + 0.5 * Math.sin(sim.simTime * 7.5);
    const isRail = target.kind === 'rail';
    const primaryColor = isRail ? '#7dffb3' : theme.materialStyle === 'clay' ? '#ffe082' : '#ffd166';
    const accentColor = isRail ? '#ffd166' : '#7dffb3';

    // 1. Pulsing world-space target beacon ring at recoveryTarget.pos
    ctx.save();
    ctx.translate(target.pos.x, target.pos.y);
    ctx.globalAlpha = urgency * (0.48 + pulse * 0.42);
    ctx.strokeStyle = primaryColor;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(0, 0, 22 + pulse * 14, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = accentColor;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 0, 12 + (1 - pulse) * 8, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    // 2. Orbiting directional golden-emerald chevron + optional compact pill around drone
    const dx = target.pos.x - sim.drone.pos.x;
    const dy = target.pos.y - sim.drone.pos.y;
    const dLen = Math.hypot(dx, dy);
    if (dLen < 80) return;

    const ux = dx / dLen;
    const uy = dy / dLen;
    const angle = Math.atan2(uy, ux);
    const orbitR = 52 / Math.max(0.55, this.getEffectiveZoom(sim));
    const px = sim.drone.pos.x + ux * orbitR;
    const py = sim.drone.pos.y + uy * orbitR;

    ctx.save();
    ctx.globalAlpha = Math.min(1, 0.35 + urgency * 0.65);
    ctx.translate(px, py);
    ctx.rotate(angle);

    // Chevron arrow
    const s = 1 + pulse * 0.14;
    ctx.scale(s, s);
    ctx.fillStyle = primaryColor;
    ctx.strokeStyle = 'rgba(8, 14, 28, 0.9)';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(12, 0);
    ctx.lineTo(-6, -8);
    ctx.lineTo(-2.5, 0);
    ctx.lineTo(-6, 8);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    // Compact pill label (TRACK / RAIL) when urgency > 0.45
    if (urgency > 0.45) {
      const labelDist = orbitR + 22 / Math.max(0.55, this.getEffectiveZoom(sim));
      const lx = sim.drone.pos.x + ux * labelDist;
      const ly = sim.drone.pos.y + uy * labelDist;
      const text = target.label || (isRail ? 'RAIL' : 'TRACK');

      ctx.save();
      ctx.globalAlpha = Math.min(1, (urgency - 0.45) / 0.35);
      ctx.font = '700 10px Consolas, monospace';
      const tw = ctx.measureText(text).width;
      const pw = tw + 12;
      const ph = 16;

      ctx.fillStyle = 'rgba(10, 14, 28, 0.88)';
      ctx.strokeStyle = primaryColor;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.roundRect(lx - pw / 2, ly - ph / 2, pw, ph, 8);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = primaryColor;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, lx, ly + 0.5);
      ctx.restore();
    }
  }

  private drawRings(sim: GameSimulation): void {
    const ctx = this.ctx;
    for (const r of sim.rings) {
      const alpha = Math.max(0, r.life / r.maxLife);
      ctx.save();
      ctx.beginPath();
      ctx.arc(r.x, r.y, r.radius, 0, Math.PI * 2);
      ctx.strokeStyle = r.color;
      ctx.globalAlpha = alpha * 0.8;
      ctx.lineWidth = 3 * alpha + 1;
      ctx.stroke();
      ctx.restore();
    }
  }

  private drawParticles(sim: GameSimulation, theme: VisualThemeSpec): void {
    const ctx = this.ctx;
    const isClay = theme.materialStyle === 'clay';
    for (const p of sim.particles) {
      const alpha = Math.max(0, p.life / p.maxLife);
      ctx.fillStyle = isClay && p.color === '#ff3cac' ? theme.palette.explosionAccent : p.color;
      ctx.globalAlpha = alpha;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size * (isClay ? 1.4 : 1) * alpha + 0.8, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  private drawTexts(sim: GameSimulation): void {
    const ctx = this.ctx;
    ctx.save();
    ctx.textAlign = 'center';
    for (const t of sim.texts) {
      const alpha = Math.max(0, t.life / t.maxLife);
      ctx.globalAlpha = alpha;
      ctx.font = `700 ${Math.round(15 * t.scale)}px Consolas, monospace`;
      ctx.fillStyle = t.color;
      ctx.fillText(t.text, t.x, t.y);
    }
    ctx.restore();
  }

  private drawMinimap(sim: GameSimulation, theme: VisualThemeSpec): void {
    const ctx = this.ctx;
    const p = theme.palette;
    const isClay = theme.materialStyle === 'clay';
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

    // Mag-Rails on minimap
    for (const rail of sim.magRails) {
      if (rail.points.length < 2) continue;
      const isRiding = sim.drone.railRide?.railId === rail.id;
      ctx.strokeStyle = isRiding ? p.railOverclock : isClay ? p.railBase : 'rgba(56, 232, 255, 0.78)';
      ctx.lineWidth = isRiding ? 2.8 : 2.1;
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
      ctx.strokeStyle = w.kind === 'hazard' ? p.hazardSpike : isClay ? p.safeWallTrim : 'rgba(74, 223, 255, 0.5)';
      ctx.lineWidth = w.kind === 'hazard' ? 2 : isClay ? 1.5 : 1.1;
      ctx.beginPath();
      ctx.moveTo(ox + w.a.x * scale, oy + w.a.y * scale);
      ctx.lineTo(ox + w.b.x * scale, oy + w.b.y * scale);
      ctx.stroke();
    }

    // Hyper-Rings (Boost Gates) on minimap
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
      ctx.fillStyle = this.hubColor(hub, theme);
      ctx.beginPath();
      ctx.arc(ox + hub.pos.x * scale, oy + hub.pos.y * scale, 2.6, 0, Math.PI * 2);
      ctx.fill();
    }

    // Intact Prism Targets on minimap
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

    // Remaining stars
    ctx.fillStyle = '#ffd93d';
    for (const s of sim.shards) {
      if (s.collected) continue;
      ctx.fillRect(ox + s.pos.x * scale - 1.5, oy + s.pos.y * scale - 1.5, 3.0, 3.0);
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
      ctx.arc(ox + sim.drone.pos.x * scale, oy + sim.drone.pos.y * scale, 3.6, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }

  private hubColor(hub: Hub, theme: VisualThemeSpec): string {
    if (hub.type === 'capacitor') return theme.palette.hubCapacitor;
    if (hub.type === 'elastic') return theme.palette.hubElastic;
    return theme.palette.hubStandard;
  }
}
