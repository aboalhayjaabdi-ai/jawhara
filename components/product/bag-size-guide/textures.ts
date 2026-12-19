import { CanvasTexture, LinearSRGBColorSpace, RepeatWrapping, type Texture } from "three";

/**
 * Procedural surface textures for the generic bag models -- drawn into a canvas at runtime, so the
 * guide still ships no image or model files. Each is seamlessly tileable and used as a bump map
 * (plus a matching roughness map), so the bag's colour stays a plain material colour.
 *
 * UV units on the bag meshes are centimetres; `CM_PER_TILE` says how many cm one tile covers.
 */

export const CM_PER_TILE = { leather: 8, fabric: 4 } as const;

const SIZE = 256;
const cache = new Map<string, { bump: Texture; rough: Texture }>();

function hash(x: number, y: number, seed: number) {
  let h = (x * 374761393 + y * 668265263 + seed * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

/** Tileable cellular noise (distance to nearest / second-nearest feature point), 0..1. */
function cellular(cells: number, seed: number): Float32Array {
  const out = new Float32Array(SIZE * SIZE);
  const px = SIZE / cells;
  // Feature points per cell, precomputed (with wrap-around) so the per-pixel loop is plain maths.
  const fx = new Float32Array(cells * cells);
  const fy = new Float32Array(cells * cells);
  for (let j = 0; j < cells; j++) {
    for (let i = 0; i < cells; i++) {
      fx[j * cells + i] = (0.15 + 0.7 * hash(i, j, seed)) * px;
      fy[j * cells + i] = (0.15 + 0.7 * hash(i, j, seed + 1)) * px;
    }
  }
  const norm = 1 / (px * 0.55);
  for (let y = 0; y < SIZE; y++) {
    const cy = Math.floor(y / px);
    for (let x = 0; x < SIZE; x++) {
      const cx = Math.floor(x / px);
      let d1 = Infinity;
      let d2 = Infinity;
      for (let j = -1; j <= 1; j++) {
        const gy = cy + j;
        const wy = gy < 0 ? gy + cells : gy >= cells ? gy - cells : gy;
        for (let i = -1; i <= 1; i++) {
          const gx = cx + i;
          const wx = gx < 0 ? gx + cells : gx >= cells ? gx - cells : gx;
          const k = wy * cells + wx;
          const dx = gx * px + fx[k] - x;
          const dy = gy * px + fy[k] - y;
          const d = dx * dx + dy * dy;
          if (d < d1) {
            d2 = d1;
            d1 = d;
          } else if (d < d2) d2 = d;
        }
      }
      out[y * SIZE + x] = Math.min(1, (Math.sqrt(d2) - Math.sqrt(d1)) * norm);
    }
  }
  return out;
}

/** Leather grain: rounded pebbles separated by fine creases, with a softer second scale on top. */
function leather(): Float32Array {
  const a = cellular(44, 11); // ~1.8 mm pebbles: fine enough to read as grain, coarse enough not to shimmer
  const b = cellular(13, 29);
  const out = new Float32Array(SIZE * SIZE);
  for (let i = 0; i < out.length; i++) out[i] = Math.pow(a[i], 0.45) * 0.8 + Math.pow(b[i], 0.6) * 0.2;
  return out;
}

/** Canvas/twill: interlaced warp and weft threads with a little irregularity per thread. */
function fabric(): Float32Array {
  const threads = 36; // per tile: 4 cm / 36 = ~1.1 mm threads, a sturdy canvas
  const px = SIZE / threads;
  const out = new Float32Array(SIZE * SIZE);
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const ix = Math.floor(x / px);
      const iy = Math.floor(y / px);
      const u = (x % px) / px;
      const v = (y % px) / px;
      // 2/1 twill: which thread is on top shifts by one every row.
      const warpOnTop = (ix + iy) % 3 !== 0;
      const warp = Math.sin(Math.PI * u) * (0.85 + 0.15 * hash(ix, 0, 3)) * Math.sin(Math.PI * (v * 0.9 + 0.05));
      const weft = Math.sin(Math.PI * v) * (0.85 + 0.15 * hash(0, iy, 5)) * Math.sin(Math.PI * (u * 0.9 + 0.05));
      const top = warpOnTop ? warp : weft;
      out[y * SIZE + x] = 0.15 + 0.85 * top + (hash(x, y, 7) - 0.5) * 0.06;
    }
  }
  return out;
}

function toTexture(values: Float32Array, map: (v: number) => number): Texture {
  const canvas = document.createElement("canvas");
  canvas.width = SIZE;
  canvas.height = SIZE;
  const ctx = canvas.getContext("2d")!;
  const img = ctx.createImageData(SIZE, SIZE);
  for (let i = 0; i < values.length; i++) {
    const g = Math.max(0, Math.min(255, Math.round(map(values[i]) * 255)));
    img.data[i * 4] = g;
    img.data[i * 4 + 1] = g;
    img.data[i * 4 + 2] = g;
    img.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  const tex = new CanvasTexture(canvas);
  tex.wrapS = RepeatWrapping;
  tex.wrapT = RepeatWrapping;
  tex.colorSpace = LinearSRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/**
 * Bump + roughness maps for a surface kind, shared by every bag in the page (generated once, on
 * first use). Returns null outside the browser (the verification script builds bags in Node).
 */
export function surfaceTextures(kind: "leather" | "fabric"): { bump: Texture; rough: Texture } | null {
  if (typeof document === "undefined") return null;
  let t = cache.get(kind);
  if (!t) {
    const v = kind === "leather" ? leather() : fabric();
    t = kind === "leather"
      ? { bump: toTexture(v, (x) => x), rough: toTexture(v, (x) => 0.62 - x * 0.22) } // creases matte, pebble tops a touch shinier
      : { bump: toTexture(v, (x) => x), rough: toTexture(v, (x) => 0.97 - x * 0.12) };
    const r = 1 / CM_PER_TILE[kind];
    t.bump.repeat.set(r, r);
    t.rough.repeat.set(r, r);
    cache.set(kind, t);
  }
  return t;
}
