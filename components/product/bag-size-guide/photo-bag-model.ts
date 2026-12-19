import {
  BufferGeometry,
  CanvasTexture,
  Color,
  Float32BufferAttribute,
  Group,
  Mesh,
  MeshStandardMaterial,
  SRGBColorSpace,
  type Texture,
} from "three";
import type { BagMaterial } from "@/lib/bag-size/spec";
import { createBagMaterials, type BagMaterials, type BagModel } from "./bag-models";
import { surfaceTextures } from "./textures";

/**
 * A bag model made from the bag's own product photo: its real front silhouette, extruded to its
 * real depth with soft, sewn-looking edges and gently padded front and back panels, wearing the
 * photo itself. Like every model it keeps the contract that its body is exactly W × H × D.
 *
 * The outline is normalised (x 0..1 left->right, y 0..1 bottom->top, counter-clockwise); the bag's
 * local frame is the usual one (x centred, body top at y = 0, z centred, front towards +z).
 */

type Pt = [number, number];

/** A centre from which every outline point can be seen (the panels are built as rings around it). */
function starCentre(pts: Pt[]): Pt | null {
  const n = pts.length;
  const visibleFrom = (c: Pt) => {
    for (let i = 0; i < n; i++) {
      const p = pts[i];
      for (let j = 0; j < n; j++) {
        const a = pts[j];
        const b = pts[(j + 1) % n];
        if (j === i || (j + 1) % n === i) continue;
        // Proper intersection of segment c-p with edge a-b?
        const d1 = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
        const d2 = (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
        const d3 = (p[0] - c[0]) * (a[1] - c[1]) - (p[1] - c[1]) * (a[0] - c[0]);
        const d4 = (p[0] - c[0]) * (b[1] - c[1]) - (p[1] - c[1]) * (b[0] - c[0]);
        if (d1 * d2 < 0 && d3 * d4 < 0) return false;
      }
    }
    return true;
  };
  let ax = 0;
  let ay = 0;
  let area = 0;
  for (let i = 0; i < n; i++) {
    const [x0, y0] = pts[i];
    const [x1, y1] = pts[(i + 1) % n];
    const k = x0 * y1 - x1 * y0;
    area += k;
    ax += (x0 + x1) * k;
    ay += (y0 + y1) * k;
  }
  const minX = Math.min(...pts.map((p) => p[0]));
  const maxX = Math.max(...pts.map((p) => p[0]));
  const minY = Math.min(...pts.map((p) => p[1]));
  const maxY = Math.max(...pts.map((p) => p[1]));
  const candidates: Pt[] = [];
  if (Math.abs(area) > 1e-9) candidates.push([ax / (3 * area), ay / (3 * area)]);
  candidates.push([(minX + maxX) / 2, (minY + maxY) / 2]);
  for (const fy of [0.45, 0.35, 0.55, 0.25, 0.65]) for (const fx of [0.5, 0.4, 0.6, 0.3, 0.7]) candidates.push([lerp(minX, maxX, fx), lerp(minY, maxY, fy)]);
  for (const c of candidates) if (pointInPolygon(c, pts) && visibleFrom(c)) return c;
  return null;
}

function lerp(a: number, b: number, t: number) {
  return a + (b - a) * t;
}

function pointInPolygon([x, y]: Pt, pts: Pt[]) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i];
    const [xj, yj] = pts[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** Fewer, evenly spaced points (the panels get one quad column per point). */
function resample(pts: Pt[], count: number): Pt[] {
  const n = pts.length;
  const len: number[] = [0];
  for (let i = 0; i < n; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % n];
    len.push(len[i] + Math.hypot(b[0] - a[0], b[1] - a[1]));
  }
  const total = len[n];
  const out: Pt[] = [];
  let j = 0;
  for (let k = 0; k < count; k++) {
    const d = (k / count) * total;
    while (j < n - 1 && len[j + 1] < d) j++;
    const t = (d - len[j]) / (len[j + 1] - len[j] || 1);
    const a = pts[j];
    const b = pts[(j + 1) % n];
    out.push([lerp(a[0], b[0], t), lerp(a[1], b[1], t)]);
  }
  return out;
}

/**
 * The body: for each outline point a profile runs from the side wall's middle (z = 0) straight up
 * the wall, round a soft edge onto the panel and across the gently padded panel to the centre.
 * Front and back are separate halves (the back shows the photo the right way round from behind).
 */
export function photoBodyGeometry(outline: Pt[], W: number, H: number, D: number, opts: { puff?: number } = {}): BufferGeometry {
  let pts: Pt[] = resample(outline, Math.min(160, Math.max(48, outline.length)));
  // Exact extents: stretch the (resampled) outline onto the full W × H.
  const minX = Math.min(...pts.map((p) => p[0]));
  const maxX = Math.max(...pts.map((p) => p[0]));
  const minY = Math.min(...pts.map((p) => p[1]));
  const maxY = Math.max(...pts.map((p) => p[1]));
  pts = pts.map(([x, y]) => [((x - minX) / (maxX - minX) - 0.5) * W, ((y - minY) / (maxY - minY) - 1) * H]);

  const centre = starCentre(pts) ?? [0, -H / 2];
  const n = pts.length;
  const rb = Math.max(0.15, Math.min(1.2, D * 0.3, W * 0.06, H * 0.06)); // edge radius
  const puffAmp = Math.max(0, Math.min(D * (opts.puff ?? 0.1), D / 2 - rb));
  const zWall = D / 2 - rb - puffAmp;
  const zPanel = D / 2 - puffAmp;

  // Profile: list of (inset distance in cm along the ray to the centre, or a fraction of the way
  // to the centre for the panel, z).
  type Step = { inset: number; frac: number; z: number };
  const profile: Step[] = [{ inset: 0, frac: 0, z: 0 }];
  if (zWall > 0.02) profile.push({ inset: 0, frac: 0, z: zWall });
  for (let k = 1; k <= 5; k++) {
    const th = (k / 5) * (Math.PI / 2);
    profile.push({ inset: rb * (1 - Math.cos(th)), frac: 0, z: zWall + rb * Math.sin(th) });
  }
  const PANEL = 9;
  for (let k = 1; k <= PANEL; k++) {
    const s = k / PANEL; // 0 at the panel's edge, 1 at the centre
    profile.push({ inset: rb, frac: s, z: zPanel + puffAmp * (1 - (1 - s) * (1 - s)) });
  }

  const positions: number[] = [];
  const uvs: number[] = [];
  const uv1: number[] = [];
  const indices: number[] = [];
  // The side walls (the gusset, depth D) get the bag's plain colour: the photo only shows the front,
  // and stretching its edge pixels round the sides would streak.
  const wallIndices: number[] = [];
  const wallRows = zWall > 0.02 ? 1 : 0;
  const rows = profile.length;
  for (const side of [1, -1]) {
    const base = positions.length / 3;
    for (let r = 0; r < rows; r++) {
      const st = profile[r];
      for (let i = 0; i < n; i++) {
        const [px, py] = pts[i];
        const dx = centre[0] - px;
        const dy = centre[1] - py;
        const dist = Math.hypot(dx, dy) || 1;
        const edge = Math.min(st.inset / dist, 0.9);
        const t = edge + (1 - edge) * st.frac * 0.999;
        const x = px + dx * t;
        const y = py + dy * t;
        positions.push(x, y, side * st.z);
        const u = (x + W / 2) / W;
        uvs.push(side === 1 ? u : 1 - u, (y + H) / H);
        uv1.push(x + side * st.z * 0.5, y + st.z * 0.5);
      }
    }
    // Centre point closes the panel.
    const c = positions.length / 3;
    positions.push(centre[0], centre[1], side * (D / 2));
    const cu = (centre[0] + W / 2) / W;
    uvs.push(side === 1 ? cu : 1 - cu, (centre[1] + H) / H);
    uv1.push(centre[0], centre[1]);
    for (let r = 0; r < rows - 1; r++) {
      for (let i = 0; i < n; i++) {
        const a = base + r * n + i;
        const b = base + r * n + ((i + 1) % n);
        const d = base + (r + 1) * n + i;
        const e = base + (r + 1) * n + ((i + 1) % n);
        // Outline is counter-clockwise seen from the front: wind so normals point outwards.
        const into = r < wallRows ? wallIndices : indices;
        if (side === 1) into.push(a, b, e, a, e, d);
        else into.push(a, e, b, a, d, e);
      }
    }
    const last = base + (rows - 1) * n;
    for (let i = 0; i < n; i++) {
      const a = last + i;
      const b = last + ((i + 1) % n);
      if (side === 1) indices.push(a, b, c);
      else indices.push(a, c, b);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new Float32BufferAttribute(positions, 3));
  g.setAttribute("uv", new Float32BufferAttribute(uvs, 2));
  g.setAttribute("uv1", new Float32BufferAttribute(uv1, 2));
  g.setIndex([...indices, ...wallIndices]);
  g.addGroup(0, indices.length, 0);
  if (wallIndices.length) g.addGroup(indices.length, wallIndices.length, 1);
  g.computeVertexNormals();
  g.computeBoundingBox();
  return g;
}

/** Highest point of the outline at local x (cm): where a strap or handle meets the top edge. */
function topAtFn(outline: Pt[], W: number, H: number): (x: number) => number {
  const pts = outline.map(([x, y]) => [(x - 0.5) * W, (y - 1) * H] as Pt);
  return (x: number) => {
    let best = -Infinity;
    for (let i = 0; i < pts.length; i++) {
      const [x0, y0] = pts[i];
      const [x1, y1] = pts[(i + 1) % pts.length];
      if ((x0 <= x && x <= x1) || (x1 <= x && x <= x0)) {
        const t = x1 === x0 ? 0 : (x - x0) / (x1 - x0);
        best = Math.max(best, y0 + (y1 - y0) * t);
      }
    }
    return Number.isFinite(best) ? best : 0;
  };
}

export type PhotoBagInput = {
  outline: Pt[];
  texture: HTMLCanvasElement | null;
  /** sRGB 0..255 */
  bodyColor: [number, number, number];
  strapColor: [number, number, number] | null;
};

const srgb = (c: [number, number, number]) => new Color().setRGB(c[0] / 255, c[1] / 255, c[2] / 255, SRGBColorSpace);

export function createPhotoBagModel(input: PhotoBagInput, W: number, H: number, D: number, opts: { material?: BagMaterial; chain?: "gold" | "silver" } = {}): BagModel {
  const kind = opts.material ?? "leather";
  const base = createBagMaterials(kind);
  const grain = surfaceTextures(kind);

  let map: Texture | null = null;
  if (input.texture) {
    map = new CanvasTexture(input.texture);
    map.colorSpace = SRGBColorSpace;
    map.anisotropy = 4;
  }
  const bodyMat = new MeshStandardMaterial({ color: map ? "#ffffff" : srgb(input.bodyColor), map, roughness: kind === "fabric" ? 0.92 : 0.6, metalness: 0 });
  let bump: Texture | null = null;
  if (grain) {
    // The grain runs in cm on its own UV channel; the photo spans the body once on the first.
    bump = grain.bump.clone();
    bump.channel = 1;
    bump.needsUpdate = true;
    bodyMat.bumpMap = bump;
    bodyMat.bumpScale = kind === "fabric" ? 0.5 : 0.25;
  }

  // Straps and handles in the colour the photo shows them in (or a deeper shade of the bag).
  const strapRgb = input.strapColor ?? (input.bodyColor.map((v) => v * 0.7) as [number, number, number]);
  base.body.color.copy(srgb(strapRgb));
  base.trim.color.copy(srgb(strapRgb));
  if (opts.chain === "silver") base.metal.color.set("#c9ccd1");
  const materials: BagMaterials = base;
  const wallMat = new MeshStandardMaterial({ color: srgb(input.bodyColor), roughness: bodyMat.roughness, metalness: 0 });
  if (grain) {
    wallMat.bumpMap = bump;
    wallMat.bumpScale = bodyMat.bumpScale;
    wallMat.roughnessMap = null;
  }

  const group = new Group();
  group.name = "bag";
  const mesh = new Mesh(photoBodyGeometry(input.outline, W, H, D, { puff: kind === "fabric" ? 0.14 : 0.08 }), [bodyMat, wallMat]);
  mesh.name = "bag-body";
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  group.add(mesh);

  return {
    group,
    bodyMeshes: [mesh],
    topY: 0,
    topAt: topAtFn(input.outline, W, H),
    materials,
    dispose() {
      mesh.geometry.dispose();
      bodyMat.dispose();
      wallMat.dispose();
      map?.dispose();
      bump?.dispose();
      for (const m of Object.values(materials)) m.dispose();
    },
  };
}
