/**
 * Physical Liquid Glass maps using a rounded-rectangle Signed Distance Field
 * (SDF) and Snell's law refraction along a C2-continuous squircle bezel
 * (inspired by kube.io's Liquid Glass optical model).
 */

export interface LiquidGlassMaps {
  width: number;
  height: number;
  /** Maximum pixel shift encoded in the displacement map (SVG `scale`). */
  scale: number;
  /** PNG data URL with R = dx, G = dy (128 = neutral). */
  displacementUrl: string;
  /** PNG data URL with directional specular rim highlight. */
  specularUrl: string;
}

/** Refractive index of glass (air = 1.0). */
const IOR = 1.5;

const CACHE_LIMIT = 48;
const cache = new Map<string, LiquidGlassMaps>();

/**
 * Convex squircle height profile h(t) = (1 - (1 - t)^4)^(1/4) for t in [0, 1].
 * Smoothly rises from 0 at the outer rim (t = 0) and flattens to slope 0 at
 * the inner edge of the bezel (t = 1) with no visible crease.
 */
function squircleShift(
  t: number,
  bezelWidth: number,
  thickness: number,
): number {
  if (t <= 0 || t >= 1) return 0;
  const u = 1 - t;
  const u4 = u * u * u * u;
  const h = Math.pow(1 - u4, 0.25);
  // dh/dt = (1 - t)^3 / (1 - (1 - t)^4)^(3/4)
  const dhdt = (u * u * u) / Math.pow(1 - u4, 0.75);
  const slope = (thickness / bezelWidth) * dhdt;
  const theta1 = Math.atan(slope);
  const sin2 = Math.sin(theta1) / IOR;
  const theta2 = Math.asin(Math.min(1, Math.max(-1, sin2)));
  return thickness * h * Math.tan(theta1 - theta2);
}

/**
 * Build displacement and specular maps matching the element's exact CSS pixel
 * dimensions and border radius. Returns `undefined` when canvas is unavailable
 * (e.g. in tests).
 */
export function buildLiquidGlassMaps(
  width: number,
  height: number,
  radius: number,
  dark: boolean,
): LiquidGlassMaps | undefined {
  const w = Math.max(1, Math.round(width));
  const h = Math.max(1, Math.round(height));
  if (typeof document === 'undefined') return undefined;

  const r = Math.min(radius, w / 2, h / 2);
  const key = `${w}x${h}:${Math.round(r)}:${dark ? 1 : 0}`;
  const cached = cache.get(key);
  if (cached) {
    cache.delete(key);
    cache.set(key, cached);
    return cached;
  }

  const dispCanvas = document.createElement('canvas');
  dispCanvas.width = w;
  dispCanvas.height = h;
  const dispCtx = dispCanvas.getContext('2d');
  if (!dispCtx) return undefined;

  const specCanvas = document.createElement('canvas');
  specCanvas.width = w;
  specCanvas.height = h;
  const specCtx = specCanvas.getContext('2d');
  if (!specCtx) return undefined;
  // Bezel width and optical glass thickness tuned for compact floating cards.
  const bezel = Math.min(20, r * 0.85, Math.min(w, h) * 0.34);
  const thickness = bezel * 0.9;

  // Precompute 1D radial shift profile and its peak for 8-bit normalization.
  const LUT = 128;
  const shifts = new Float32Array(LUT + 1);
  let maxShift = 0;
  for (let i = 0; i <= LUT; i++) {
    const s = squircleShift(i / LUT, bezel, thickness);
    shifts[i] = s;
    if (s > maxShift) maxShift = s;
  }
  const scale = Math.max(1, Math.min(16, maxShift));

  const dispImg = dispCtx.createImageData(w, h);
  const specImg = specCtx.createImageData(w, h);
  const dData = dispImg.data;
  const sData = specImg.data;

  const halfW = w / 2;
  const halfH = h / 2;
  const bx = halfW - r;
  const by = halfH - r;
  // Primary top-left directional light + subtle bottom-right bounce.
  const lx = -Math.SQRT1_2;
  const ly = -Math.SQRT1_2;
  const specBoost = dark ? 0.55 : 0.92;

  for (let y = 0; y < h; y++) {
    const cy = y + 0.5 - halfH;
    const ay = Math.abs(cy);
    const qy = ay - by;
    const sy = cy < 0 ? -1 : 1;
    for (let x = 0; x < w; x++) {
      const cx = x + 0.5 - halfW;
      const ax = Math.abs(cx);
      const qx = ax - bx;
      const sx = cx < 0 ? -1 : 1;

      const ox = Math.max(qx, 0);
      const oy = Math.max(qy, 0);
      const outDist = Math.hypot(ox, oy);
      const inDist = Math.min(Math.max(qx, qy), 0);
      const sdf = outDist + inDist - r; // negative inside, 0 on border
      const distIn = -sdf;
      const idx = (y * w + x) * 4;

      if (distIn <= 0) {
        dData[idx] = 128;
        dData[idx + 1] = 128;
        dData[idx + 2] = 128;
        dData[idx + 3] = 255;
        continue;
      }

      // Outward unit normal of the rounded-rectangle SDF.
      let nx = 0;
      let ny = 0;
      if (outDist > 1e-6) {
        nx = (sx * ox) / outDist;
        ny = (sy * oy) / outDist;
      } else if (qx > qy) {
        nx = sx;
      } else {
        ny = sy;
      }

      // Displacement along inward normal (-nx, -ny) inside the bezel.
      if (distIn < bezel && maxShift > 1e-6) {
        const f = (distIn / bezel) * LUT;
        const i0 = Math.floor(f);
        const frac = f - i0;
        const shift =
          shifts[i0]! * (1 - frac) + shifts[Math.min(LUT, i0 + 1)]! * frac;
        const mag = (shift / maxShift) * (scale / maxShift) * 127;
        // Clamp to [-127, 127] around neutral 128.
        const dx = Math.max(-127, Math.min(127, -nx * mag));
        const dy = Math.max(-127, Math.min(127, -ny * mag));
        dData[idx] = Math.round(128 + dx);
        dData[idx + 1] = Math.round(128 + dy);
        dData[idx + 2] = 128;
        dData[idx + 3] = 255;
      } else {
        dData[idx] = 128;
        dData[idx + 1] = 128;
        dData[idx + 2] = 128;
        dData[idx + 3] = 255;
      }

      // Crisp Fresnel-like specular highlight right along the curved rim.
      if (distIn < 3.5) {
        const rim = Math.exp(-Math.pow((distIn - 0.8) / 1.15, 2));
        const dot = nx * lx + ny * ly;
        const mainLight = Math.pow(Math.max(0, dot), 2.2);
        const bounceLight = Math.pow(Math.max(0, -dot), 3.0) * 0.45;
        const alpha = Math.min(1, rim * (mainLight + bounceLight) * specBoost);
        sData[idx] = 255;
        sData[idx + 1] = 255;
        sData[idx + 2] = 255;
        sData[idx + 3] = Math.round(alpha * 255);
      }
    }
  }

  dispCtx.putImageData(dispImg, 0, 0);
  specCtx.putImageData(specImg, 0, 0);
  const result: LiquidGlassMaps = {
    width: w,
    height: h,
    scale,
    displacementUrl: dispCanvas.toDataURL('image/png'),
    specularUrl: specCanvas.toDataURL('image/png'),
  };
  if (cache.size >= CACHE_LIMIT) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  cache.set(key, result);
  return result;
}
