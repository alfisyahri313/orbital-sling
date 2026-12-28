import * as THREE from 'three';

/**
 * Generates a deterministic, seamlessly tiling 256×256 plasticine bump texture
 * with soft thumbprint dimples, concentric ridges, and fine clay micro-grain.
 */
export function createClayBumpTexture(): THREE.CanvasTexture {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;

  // Base mid-gray neutral clay height
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, size, size);

  // Deterministic pseudo-random generator for organic thumbprint dimples & clay grain
  let seed = 42713;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 0xffffffff;
  };

  // Soft thumbprint depressions (tiled across edges for seamless wrapping)
  for (let i = 0; i < 42; i++) {
    const cx = rand() * size;
    const cy = rand() * size;
    const r = 14 + rand() * 24;
    const depth = rand() > 0.45 ? -26 : 20;
    const centerLum = Math.max(20, Math.min(235, 128 + depth));

    for (const ox of [-size, 0, size]) {
      for (const oy of [-size, 0, size]) {
        const px = cx + ox;
        const py = cy + oy;
        if (px + r < 0 || px - r > size || py + r < 0 || py - r > size) continue;
        const grad = ctx.createRadialGradient(px, py, r * 0.1, px, py, r);
        grad.addColorStop(0, `rgba(${centerLum},${centerLum},${centerLum},0.42)`);
        grad.addColorStop(0.7, `rgba(${centerLum},${centerLum},${centerLum},0.16)`);
        grad.addColorStop(1, 'rgba(128,128,128,0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(px, py, r, 0, Math.PI * 2);
        ctx.fill();

        // Subtle thumbprint concentric ridges inside some dimples
        if (i % 3 === 0) {
          ctx.strokeStyle = 'rgba(162, 162, 162, 0.16)';
          ctx.lineWidth = 1.1;
          for (let k = 1; k <= 3; k++) {
            ctx.beginPath();
            ctx.ellipse(px, py, r * (0.22 * k), r * (0.16 * k), rand() * Math.PI, 0, Math.PI * 2);
            ctx.stroke();
          }
        }
      }
    }
  }

  // Fine plasticine micro-grain
  const img = ctx.getImageData(0, 0, size, size);
  const data = img.data;
  for (let i = 0; i < data.length; i += 4) {
    const n = (rand() - 0.5) * 18;
    const v = Math.max(0, Math.min(255, data[i] + n));
    data[i] = v;
    data[i + 1] = v;
    data[i + 2] = v;
  }
  ctx.putImageData(img, 0, 0);

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 2);
  return tex;
}

/**
 * Generates a soft radial glow dot texture for particles and starfields.
 */
export function createSoftDotTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
  grad.addColorStop(0, 'rgba(255, 255, 255, 1)');
  grad.addColorStop(0.32, 'rgba(235, 245, 255, 0.82)');
  grad.addColorStop(0.7, 'rgba(170, 215, 255, 0.24)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Builds a flat chevron arrow geometry pointing along +X.
 */
export function createChevronGeometry(
  lenX: number,
  halfSpanY: number,
  thick: number
): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(-lenX * 0.55, -halfSpanY);
  shape.lineTo(lenX * 0.65, 0);
  shape.lineTo(-lenX * 0.55, halfSpanY);
  shape.lineTo(-lenX * 0.55 - thick, halfSpanY - thick * 0.7);
  shape.lineTo(lenX * 0.65 - thick * 1.35, 0);
  shape.lineTo(-lenX * 0.55 - thick, -halfSpanY + thick * 0.7);
  shape.closePath();
  return new THREE.ShapeGeometry(shape);
}

/**
 * Builds a chunky beveled extruded clay chevron geometry pointing along +X.
 */
export function createClayChevronGeometry(
  lenX: number,
  halfSpanY: number,
  thick: number
): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(-lenX * 0.5, -halfSpanY);
  shape.lineTo(lenX * 0.68, 0);
  shape.lineTo(-lenX * 0.5, halfSpanY);
  shape.lineTo(-lenX * 0.5 - thick, halfSpanY - thick * 0.65);
  shape.lineTo(lenX * 0.68 - thick * 1.35, 0);
  shape.lineTo(-lenX * 0.5 - thick, -halfSpanY + thick * 0.65);
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 3.2,
    bevelEnabled: true,
    bevelThickness: 1.2,
    bevelSize: 1.0,
    bevelSegments: 2,
  });
  geo.translate(0, 0, -1.6);
  return geo;
}

/**
 * Builds a chunky beveled 5-pointed sculpted clay star geometry facing the camera (+Z).
 */
export function createClayStarGeometry(
  outerRadius = 24,
  innerRadius = 11.2,
  depth = 7.5
): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  const points = 5;
  for (let i = 0; i < points * 2; i++) {
    const r = i % 2 === 0 ? outerRadius : innerRadius;
    const angle = (i * Math.PI) / points + Math.PI / 2;
    const x = Math.cos(angle) * r;
    const y = Math.sin(angle) * r;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: 3.4,
    bevelSize: 2.6,
    bevelSegments: 3,
  });
  geo.translate(0, 0, -depth * 0.5);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Deterministically displaces mesh vertices to give clay asteroids and bodies
 * an organic hand-sculpted silhouette.
 */
export function sculptLumpyGeometry(
  geo: THREE.BufferGeometry,
  amp: number,
  seed: number
): THREE.BufferGeometry {
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const d = v.length();
    if (d < 1e-4) continue;
    const nx = v.x / d;
    const ny = v.y / d;
    const nz = v.z / d;
    const lump =
      Math.sin(nx * 3.1 + seed) * Math.cos(ny * 2.7 - seed * 0.6) * 0.55 +
      Math.sin(nz * 4.3 + nx * 2.1 + seed * 1.4) * 0.45;
    const scale = 1 + lump * amp;
    pos.setXYZ(i, v.x * scale, v.y * scale, v.z * scale);
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

/**
 * Recursively disposes non-shared geometries and materials in a Three.js subtree.
 */
export function disposeObjectTree(
  root: THREE.Object3D,
  sharedGeos: Set<THREE.BufferGeometry>,
  sharedMats: Set<THREE.Material>
): void {
  const disposedGeos = new Set<THREE.BufferGeometry>();
  const disposedMats = new Set<THREE.Material>();

  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh || obj instanceof THREE.Line || obj instanceof THREE.Points) {
      if (obj.geometry && !sharedGeos.has(obj.geometry) && !disposedGeos.has(obj.geometry)) {
        disposedGeos.add(obj.geometry);
        obj.geometry.dispose();
      }
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const m of mats) {
        if (m && !sharedMats.has(m) && !disposedMats.has(m)) {
          disposedMats.add(m);
          m.dispose();
        }
      }
    }
  });
}
