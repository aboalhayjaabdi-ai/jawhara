import {
  Box3,
  BoxGeometry,
  BufferGeometry,
  CatmullRomCurve3,
  ExtrudeGeometry,
  Float32BufferAttribute,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  Quaternion,
  Shape,
  TubeGeometry,
  Vector2,
  Vector3,
} from "three";
import type { BagMaterial, BagShape } from "@/lib/bag-size/spec";
import { surfaceTextures } from "./textures";

/**
 * Reusable, generic bag models -- one parametric builder per shape, sized straight from a product's
 * real measurements. Units are centimetres.
 *
 * The contract every builder keeps: the bag BODY (everything except handles/straps, which bag
 * measurements exclude) has an axis-aligned bounding box of exactly widthCm × heightCm × depthCm.
 * scripts/bag-size/verify.ts checks this for every shape. Details that make it read as a real bag
 * -- the soft, slightly filled panels, edge piping, top stitching, a lined open tote -- all stay
 * inside that box.
 *
 * Local frame: x = width (centred), y = height with the body's TOP at y = 0 (body spans -H..0),
 * z = depth (centred), front face towards +z.
 */

export type BagModel = {
  group: Group;
  /** Meshes that make up the measured body (for bounding-box checks). */
  bodyMeshes: Mesh[];
  /** Where handles/straps attach on the top edge, in local coordinates. */
  topY: number;
  /** For a shaped (photo) body: the top edge's height at local x, when it isn't flat at topY. */
  topAt?: (x: number) => number;
  /** The bag's own materials (straps and handles are made of the same leather/fabric). */
  materials: BagMaterials;
  dispose(): void;
};

export type BagMaterials = { body: MeshStandardMaterial; trim: MeshStandardMaterial; lining: MeshStandardMaterial; thread: MeshStandardMaterial; metal: MeshStandardMaterial };

type Pt = [number, number];

/** Wall thickness of the open tote (cm). Placement attaches the handles on the outside of it. */
export function toteWall(D: number) {
  return Math.min(0.45, D * 0.06);
}

/** The bag's materials: a grained leather or a woven fabric, with matching piping, lining and thread. */
export function createBagMaterials(kind: BagMaterial = "leather"): BagMaterials {
  const surface = (color: string, roughness: number, bumpScale: number, texKind: BagMaterial = kind) => {
    const tex = surfaceTextures(texKind);
    const m = new MeshStandardMaterial({ color, roughness, metalness: 0 });
    if (tex) {
      m.bumpMap = tex.bump;
      m.bumpScale = bumpScale;
      m.roughnessMap = tex.rough;
    }
    return m;
  };
  const metal = new MeshStandardMaterial({ color: "#c4a56b", roughness: 0.28, metalness: 0.9 });
  // A warm, dark neutral rather than flat black, so shape, grain and stitching read; fabric bags get
  // smooth leather trim (handles, binding, base), as canvas bags usually have.
  return kind === "fabric"
    ? {
        body: surface("#4a4239", 1, 1.4),
        trim: surface("#3b2a20", 1, 0.5, "leather"),
        lining: surface("#7a6b5e", 1, 1.0),
        thread: new MeshStandardMaterial({ color: "#cbbfae", roughness: 0.9 }),
        metal,
      }
    : {
        body: surface("#3a2b23", 1, 0.55),
        trim: surface("#2c1f18", 1, 0.4),
        lining: surface("#7b6553", 1, 0.5),
        thread: new MeshStandardMaterial({ color: "#c9b9a4", roughness: 0.85 }),
        metal,
      };
}

/** Closed shape through `pts` (counter-clockwise) with a rounded corner of radius r[i] at each point. */
function roundedPolygon(pts: Pt[], radii: number[]): Shape {
  const s = new Shape();
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const p = pts[i];
    const prev = pts[(i - 1 + n) % n];
    const next = pts[(i + 1) % n];
    const toPrev = [prev[0] - p[0], prev[1] - p[1]];
    const toNext = [next[0] - p[0], next[1] - p[1]];
    const lp = Math.hypot(toPrev[0], toPrev[1]);
    const ln = Math.hypot(toNext[0], toNext[1]);
    const r = Math.max(0, Math.min(radii[i] ?? 0, lp * 0.49, ln * 0.49));
    const a: Pt = [p[0] + (toPrev[0] / lp) * r, p[1] + (toPrev[1] / lp) * r];
    const b: Pt = [p[0] + (toNext[0] / ln) * r, p[1] + (toNext[1] / ln) * r];
    if (i === 0) s.moveTo(a[0], a[1]);
    else s.lineTo(a[0], a[1]);
    s.quadraticCurveTo(p[0], p[1], b[0], b[1]);
  }
  s.closePath();
  return s;
}

/** Inset a convex polygon's points towards its centre by `d` horizontally/vertically. */
function insetPts(pts: Pt[], d: number): Pt[] {
  const cx = pts.reduce((s, p) => s + p[0], 0) / pts.length;
  const cy = pts.reduce((s, p) => s + p[1], 0) / pts.length;
  return pts.map(([x, y]) => [x + (x < cx ? d : x > cx ? -d : 0), y + (y < cy ? d : y > cy ? -d : 0)]);
}

/** Soft "filled" profile: 1 in the middle of a panel, 0 at its edges. */
const fill = (u: number, v: number) => Math.max(0, 1 - u * u) * Math.max(0, 1 - v * v);

/**
 * Extrude a front silhouette into a soft, bevelled solid and then snap it to an exact box: the
 * bevel makes edges look sewn rather than machined, `puff` (a fraction of the depth) lets the front
 * and back panels swell a little in the middle like a filled bag, and the final affine fit
 * guarantees the bounding box is exactly (x0..x1, y0..y1, z0..z1).
 */
function softSolid(pts: Pt[], radii: number[], box: { x0: number; x1: number; y0: number; y1: number; z0: number; z1: number }, puff = 0): BufferGeometry {
  const depth = box.z1 - box.z0;
  const w = box.x1 - box.x0;
  const h = box.y1 - box.y0;
  const bevel = Math.max(0.05, Math.min(1.1, depth * 0.3, w * 0.08, h * 0.08));
  const shape = roundedPolygon(insetPts(pts, bevel), radii.map((r) => Math.max(0, r - bevel * 0.5)));
  const g = new ExtrudeGeometry(shape, {
    depth: Math.max(0.01, depth - 2 * bevel),
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 4,
    curveSegments: 12,
  });
  if (puff > 0) {
    // Displace along z with a smooth profile and tilt the normals by its slope (recomputing them
    // would facet the bevels): fronts bulge forward, backs backward, the side walls stay put.
    g.computeBoundingBox();
    const b0 = g.boundingBox!;
    const cx = (b0.min.x + b0.max.x) / 2;
    const cy = (b0.min.y + b0.max.y) / 2;
    const cz = (b0.min.z + b0.max.z) / 2;
    const hx = (b0.max.x - b0.min.x) / 2;
    const hy = (b0.max.y - b0.min.y) / 2;
    const amp = puff * (b0.max.z - b0.min.z);
    const pos = g.getAttribute("position");
    const nor = g.getAttribute("normal");
    for (let i = 0; i < pos.count; i++) {
      const u = (pos.getX(i) - cx) / hx;
      const v = (pos.getY(i) - cy) / hy;
      const side = Math.sign(pos.getZ(i) - cz) || 1;
      const k = Math.min(1, Math.abs(pos.getZ(i) - cz) / ((b0.max.z - b0.min.z) / 2)); // 0 mid-wall, 1 on the panel
      pos.setZ(i, pos.getZ(i) + side * amp * fill(u, v) * k);
      const gx = side * amp * k * (-2 * u / hx) * Math.max(0, 1 - v * v);
      const gy = side * amp * k * (-2 * v / hy) * Math.max(0, 1 - u * u);
      const nz = Math.abs(nor.getZ(i));
      const n = new Vector3(nor.getX(i) - gx * nz * side, nor.getY(i) - gy * nz * side, nor.getZ(i)).normalize();
      nor.setXYZ(i, n.x, n.y, n.z);
    }
  }
  g.computeBoundingBox();
  const bb = g.boundingBox!;
  const sx = w / (bb.max.x - bb.min.x);
  const sy = h / (bb.max.y - bb.min.y);
  const sz = depth / (bb.max.z - bb.min.z);
  g.translate(-bb.min.x, -bb.min.y, -bb.min.z);
  // BufferGeometry.scale() transforms normals with the inverse-transpose, so the smooth bevel
  // normals survive this non-uniform fit.
  g.scale(sx, sy, sz);
  g.translate(box.x0, box.y0, box.z0);
  g.computeBoundingBox();
  return g;
}

/** Evenly spaced thread stitches along a closed or open path (an instanced mesh of tiny bars). */
function stitches(path: Vector3[], closed: boolean, material: MeshStandardMaterial, pitch = 0.62): InstancedMesh | null {
  const curve = new CatmullRomCurve3(path, closed, "centripetal");
  const n = Math.floor(curve.getLength() / pitch);
  if (n < 2) return null;
  const bar = new BoxGeometry(pitch * 0.62, 0.075, 0.075);
  const mesh = new InstancedMesh(bar, material, n);
  const m = new Matrix4();
  const q = new Quaternion();
  const x = new Vector3(1, 0, 0);
  for (let i = 0; i < n; i++) {
    const t = (i + 0.5) / n;
    q.setFromUnitVectors(x, curve.getTangentAt(t).normalize());
    m.compose(curve.getPointAt(t), q, new Vector3(1, 1, 1));
    mesh.setMatrixAt(i, m);
  }
  mesh.name = "bag-stitches";
  return mesh;
}

/** Points along a rounded polygon outline (inset by `inset`) at depth z(x, y). */
function outline(pts: Pt[], radii: number[], inset: number, z: (x: number, y: number) => number, n = 120): Vector3[] {
  const s = roundedPolygon(insetPts(pts, inset), radii.map((r) => Math.max(0, r - inset)));
  return s.getSpacedPoints(n).slice(0, n).map((p: Vector2) => new Vector3(p.x, p.y, z(p.x, p.y)));
}

/** Rounded-rectangle ring (half extents a × b, corner radius r) in the x–z plane, closed (first point repeated). */
function rectRing(a: number, b: number, r: number, perArc = 7, perSide = 6): [number, number][] {
  const out: [number, number][] = [];
  r = Math.max(0.05, Math.min(r, a * 0.95, b * 0.95));
  const corners: [number, number, number][] = [
    [a - r, b - r, 0],
    [-(a - r), b - r, Math.PI / 2],
    [-(a - r), -(b - r), Math.PI],
    [a - r, -(b - r), (3 * Math.PI) / 2],
  ];
  for (let c = 0; c < 4; c++) {
    const [cx, cz, a0] = corners[c];
    for (let i = 0; i < perArc; i++) {
      const t = a0 + (i / perArc) * (Math.PI / 2);
      out.push([cx + r * Math.cos(t), cz + r * Math.sin(t)]);
    }
    const [nx, nz, na] = corners[(c + 1) % 4];
    const end: [number, number] = [nx + r * Math.cos(na), nz + r * Math.sin(na)];
    const start: [number, number] = [cx + r * Math.cos(a0 + Math.PI / 2), cz + r * Math.sin(a0 + Math.PI / 2)];
    for (let i = 0; i < perSide; i++) out.push([start[0] + ((end[0] - start[0]) * i) / perSide, start[1] + ((end[1] - start[1]) * i) / perSide]);
  }
  out.push(out[0]);
  return out;
}

/**
 * The open tote: lofted walls (narrower at the base), a rolled rim with a gentle sag in the middle
 * of the long sides, a lined inside and a flat base. The shell carries two material groups: 0 for
 * the walls, 1 for the trim -- a binding round the rim and a reinforced base band, as on most
 * shoppers. Also returns paths for the top stitching along both trims.
 */
function toteShell(W: number, H: number, D: number): { shell: BufferGeometry; lining: BufferGeometry; seams: Vector3[][] } {
  const t = toteWall(D);
  const rc = Math.min(2.6, D * 0.3, W * 0.15);
  const bw = W * 0.84;
  const sagMax = Math.min(1.4, H * 0.045);
  const sagAt = (x: number) => sagMax * Math.max(0, 1 - (x / Math.max(0.1, W / 2 - rc)) ** 2);
  const binding = Math.min(1.8, H * 0.06);
  const baseBand = Math.min(5, H * 0.15);

  type Buf = { pos: number[]; uv: number[]; idx: number[]; trim: number[] };
  const outer: Buf = { pos: [], uv: [], idx: [], trim: [] };
  const inner: Buf = { pos: [], uv: [], idx: [], trim: [] };
  /** One ring of vertices; returns its first index. */
  const ring = (buf: Buf, pts: [number, number][], y: (x: number) => number) => {
    const first = buf.pos.length / 3;
    let s = 0;
    pts.forEach(([x, z], i) => {
      if (i > 0) s += Math.hypot(x - pts[i - 1][0], z - pts[i - 1][1]);
      const yy = y(x);
      buf.pos.push(x, yy, z);
      buf.uv.push(s, yy);
    });
    return first;
  };
  /** Quads between two rings, wound so their normals point along `dir(p)`. */
  const strip = (buf: Buf, r0: number, r1: number, count: number, dir: (p: Vector3) => Vector3, trim = false) => {
    const out = trim ? buf.trim : buf.idx;
    const P = (i: number) => new Vector3(buf.pos[i * 3], buf.pos[i * 3 + 1], buf.pos[i * 3 + 2]);
    for (let i = 0; i < count - 1; i++) {
      const a = r0 + i;
      const b = r0 + i + 1;
      const c = r1 + i;
      const d = r1 + i + 1;
      const n = P(b).sub(P(a)).cross(P(c).sub(P(a)));
      const mid = P(a).add(P(d)).multiplyScalar(0.5);
      if (n.dot(dir(mid)) >= 0) out.push(a, b, c, b, d, c);
      else out.push(a, c, b, b, c, d);
    }
  };
  const fan = (buf: Buf, r: number, count: number, y: number, up: boolean, trim = false) => {
    const out = trim ? buf.trim : buf.idx;
    const c = buf.pos.length / 3;
    buf.pos.push(0, y, 0);
    buf.uv.push(0, 0);
    for (let i = 0; i < count - 1; i++) {
      const a = r + i;
      const b = r + i + 1;
      const ny = buf.pos[a * 3] * buf.pos[b * 3 + 2] - buf.pos[a * 3 + 2] * buf.pos[b * 3];
      if ((ny < 0) === up) out.push(c, a, b);
      else out.push(c, b, a);
    }
  };

  const outward = (p: Vector3) => new Vector3(p.x, 0, p.z);
  const inward = (p: Vector3) => new Vector3(-p.x, 0, -p.z);
  /** Half width of the wall at height fraction f (0 = base, 1 = rim). */
  const halfW = (f: number) => bw / 2 + (W / 2 - bw / 2) * f;
  const ringAt = (f: number, shrink: number) => rectRing(halfW(f) - shrink, D / 2 - shrink, rc - shrink);
  const span = H - t * 0.5;
  const fBase = baseBand / span;
  const fBind = 1 - binding / span;
  const fs = [0, fBase];
  for (let k = 1; k <= 4; k++) fs.push(fBase + ((fBind - fBase) * k) / 5);
  fs.push(fBind, 1);
  // Outer wall, base band -> walls -> binding.
  const outerRows: number[] = [];
  let count = 0;
  for (const f of fs) {
    const pts = ringAt(f, 0);
    count = pts.length;
    outerRows.push(ring(outer, pts, (x) => -H + (span - sagAt(x) * f) * f));
  }
  for (let k = 0; k < fs.length - 1; k++) strip(outer, outerRows[k], outerRows[k + 1], count, outward, k === 0 || k === fs.length - 2);
  // Rolled rim: outer top -> crest -> inner top, all binding.
  const crest = ring(outer, ringAt(1, t / 2), (x) => -sagAt(x));
  const innerTop = ring(outer, ringAt(1, t), (x) => -t * 0.5 - sagAt(x));
  const innerBind = ring(outer, ringAt(fBind, t), (x) => -binding - t * 0.5 - sagAt(x) * fBind);
  strip(outer, outerRows[fs.length - 1], crest, count, (p) => new Vector3(p.x * 0.2, 1, p.z * 0.2), true);
  strip(outer, crest, innerTop, count, (p) => new Vector3(-p.x * 0.2, 1, -p.z * 0.2), true);
  strip(outer, innerTop, innerBind, count, inward, true); // the binding folds over to the inside
  // Outer base (trim).
  const base = ring(outer, ringAt(0, 0), () => -H);
  fan(outer, base, count, -H, false, true);

  // Lining: inner wall from under the binding down to the inner base.
  const liningRows: number[] = [];
  for (const f of [...fs].reverse().filter((f) => f <= fBind)) {
    liningRows.push(ring(inner, ringAt(f, t), (x) => -H + t + (span - binding - t - sagAt(x) * f) * (f / fBind)));
  }
  for (let k = 0; k < liningRows.length - 1; k++) strip(inner, liningRows[k], liningRows[k + 1], count, inward);
  const innerBase = ring(inner, ringAt(0, t), () => -H + t);
  fan(inner, innerBase, count, -H + t, true);

  const build = (buf: Buf, groups: boolean) => {
    const g = new BufferGeometry();
    g.setAttribute("position", new Float32BufferAttribute(buf.pos, 3));
    g.setAttribute("uv", new Float32BufferAttribute(buf.uv, 2));
    g.setIndex([...buf.idx, ...buf.trim]);
    if (groups) {
      g.addGroup(0, buf.idx.length, 0);
      g.addGroup(buf.idx.length, buf.trim.length, 1);
    }
    g.computeVertexNormals();
    g.computeBoundingBox();
    return g;
  };
  // Top stitching just inside each trim edge, a hair outside the wall.
  const seamAt = (f: number, dy: number) =>
    ringAt(f, -0.04)
      .slice(0, -1)
      .map(([x, z]) => new Vector3(x, -H + (span - sagAt(x) * f) * f + dy, z));
  return { shell: build(outer, true), lining: build(inner, false), seams: [seamAt(fBind, 0.4), seamAt(fBase, -0.4)] };
}

export function createBagModel(shape: BagShape, W: number, H: number, D: number, opts?: { material?: BagMaterial; materials?: BagMaterials }): BagModel {
  const kind = opts?.material ?? "leather";
  const mats = opts?.materials ?? createBagMaterials(kind);

  const group = new Group();
  group.name = "bag";
  const bodyMeshes: Mesh[] = [];
  const extras: (Mesh | InstancedMesh)[] = [];
  const addMesh = (g: BufferGeometry, m: MeshStandardMaterial, name: string, body = true) => {
    const mesh = new Mesh(g, m);
    mesh.name = name;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
    (body ? bodyMeshes : extras).push(mesh);
    return mesh;
  };
  const addExtra = (mesh: InstancedMesh | null) => {
    if (!mesh) return;
    mesh.castShadow = false;
    group.add(mesh);
    extras.push(mesh);
  };

  if (shape === "tote") {
    // An open tote: walls, rolled rim, lining and base; stitched hem a little below the rim.
    const { shell, lining, seams } = toteShell(W, H, D);
    const shellMesh = new Mesh(shell, [mats.body, mats.trim]);
    shellMesh.name = "bag-body";
    shellMesh.castShadow = true;
    shellMesh.receiveShadow = true;
    group.add(shellMesh);
    bodyMeshes.push(shellMesh);
    addMesh(lining, mats.lining, "bag-lining");
    for (const seam of seams) addExtra(stitches(seam, true, mats.thread));
    // Leather tabs where the handles are sewn on (both long walls, at the handles' spacing).
    const tabW = 3.2;
    const tabH = Math.min(4.2, H * 0.16);
    const topY = -Math.min(1.8, H * 0.06);
    for (const zs of [1, -1]) {
      for (const xs of [1, -1]) {
        const tab = new BoxGeometry(tabW, tabH, 0.12);
        tab.translate(xs * W * 0.2, topY - tabH / 2 + 0.2, zs * (D / 2 + 0.06));
        addMesh(tab, mats.trim, "bag-tab", false);
      }
    }
    return finish();
  }

  const hasFlap = shape === "shoulder" || shape === "crossbody" || shape === "clutch";
  const hasClasp = true;
  // Front details (flap, clasp) live INSIDE the measured depth: the main body gives up `reserve`
  // of its depth at the front, so body + details still measure exactly D.
  const reserve = Math.min(0.5, D * 0.2);
  const zBack = -D / 2;
  const zBodyFront = D / 2 - reserve;
  const corner = (k: number) => Math.min(k, W * 0.2, H * 0.2);
  const puff = shape === "clutch" ? 0.06 : shape === "handbag" ? 0.1 : 0.08;

  // Front silhouettes, counter-clockwise from bottom-left. The widest row is always exactly W.
  let pts: Pt[];
  let radii: number[];
  switch (shape) {
    case "handbag": {
      const tw = W * 0.8;
      pts = [[-W / 2, -H], [W / 2, -H], [tw / 2, 0], [-tw / 2, 0]];
      radii = [corner(3.2), corner(3.2), corner(2.2), corner(2.2)];
      break;
    }
    case "shoulder":
      pts = [[-W / 2, -H], [W / 2, -H], [W / 2, 0], [-W / 2, 0]];
      radii = [corner(3), corner(3), corner(1.4), corner(1.4)];
      break;
    case "crossbody":
      pts = [[-W / 2, -H], [W / 2, -H], [W / 2, 0], [-W / 2, 0]];
      radii = [corner(2.2), corner(2.2), corner(2.2), corner(2.2)];
      break;
    default:
      pts = [[-W / 2, -H], [W / 2, -H], [W / 2, 0], [-W / 2, 0]];
      radii = [corner(0.9), corner(0.9), corner(0.9), corner(0.9)];
      break;
  }
  addMesh(softSolid(pts, radii, { x0: -W / 2, x1: W / 2, y0: -H, y1: 0, z0: zBack, z1: zBodyFront }, puff), mats.body, "bag-body");

  // Where the (filled) front panel's surface is, relative to its fullest point -- details on the
  // front follow it instead of floating in front of the recessed edges.
  const half = (zBodyFront - zBack) / 2;
  const recess = (x: number, y: number) => half * ((2 * puff) / (1 + 2 * puff)) * (fill(x / (W / 2), (y + H / 2) / (H / 2)) - 1);
  const followFront = (g: BufferGeometry) => {
    const pos = g.getAttribute("position");
    for (let i = 0; i < pos.count; i++) pos.setZ(i, pos.getZ(i) + recess(pos.getX(i), pos.getY(i)));
    g.computeBoundingBox();
    return g;
  };

  // Piping: a slim welt along the seams where the front and back panels meet the gusset.
  const bevel = Math.max(0.05, Math.min(1.1, (zBodyFront - zBack) * 0.3, W * 0.08, H * 0.08));
  const pipeR = Math.min(0.24, D * 0.05);
  const edgeHalf = half / (1 + 2 * puff) - bevel * 0.55;
  if (edgeHalf > pipeR) {
    const zc = (zBodyFront + zBack) / 2;
    for (const side of [1, -1]) {
      const path = outline(pts, radii, pipeR + 0.02, () => zc + side * edgeHalf);
      const tube = new TubeGeometry(new CatmullRomCurve3(path, true, "centripetal"), 160, pipeR, 6, true);
      addMesh(tube, mats.trim, "bag-piping", false);
    }
  }

  // Flap over the top of the front: a thin panel inside the reserved depth, following the front.
  let claspY = -H * 0.35;
  if (hasFlap) {
    const flapT = reserve / 2;
    const inset = Math.min(0.15, W * 0.01);
    let fp: Pt[];
    let fr: number[];
    if (shape === "clutch") {
      // Envelope flap: triangle from the top corners down to a point at ~55 % of the height.
      const tipY = -H * 0.55;
      fp = [[0, tipY], [W / 2 - inset, -0.01], [-W / 2 + inset, -0.01]];
      fr = [Math.min(1.2, H * 0.1), 0.3, 0.3];
      claspY = tipY + Math.min(1.2, H * 0.08);
    } else {
      const flapH = H * (shape === "shoulder" ? 0.62 : 0.5);
      fp = [[-W / 2 + inset, -flapH], [W / 2 - inset, -flapH], [W / 2 - inset, -0.01], [-W / 2 + inset, -0.01]];
      fr = [corner(2.4), corner(2.4), corner(1.2), corner(1.2)];
      claspY = -flapH + Math.min(1.6, flapH * 0.18);
    }
    const ys = fp.map((p) => p[1]);
    const flap = softSolid(fp, fr, { x0: -W / 2 + inset, x1: W / 2 - inset, y0: Math.min(...ys), y1: Math.max(...ys), z0: zBodyFront, z1: zBodyFront + flapT });
    addMesh(followFront(flap), mats.body, "bag-flap");
    // Top stitching round the flap's edge.
    const st = outline(fp, fr, Math.min(0.55, H * 0.05), (x, y) => zBodyFront + flapT + recess(x, y) + 0.02, 140);
    addExtra(stitches(st, true, mats.thread));
  } else {
    // No flap: stitch round the front panel, just inside the piping.
    const st = outline(pts, radii, bevel + 0.5, (x, y) => zBodyFront + recess(x, y) + 0.02, 160);
    addExtra(stitches(st, true, mats.thread));
  }

  if (hasClasp) {
    // A small metal clasp; its front face is the bag's frontmost point (exactly D / 2).
    const cw = Math.min(3, W * 0.14);
    const ch = Math.min(1.8, H * 0.1);
    const z0 = hasFlap ? zBodyFront + reserve / 2 : zBodyFront;
    const cy = shape === "handbag" ? -Math.min(2.2, H * 0.14) : claspY;
    const clasp = softSolid([[-cw / 2, cy - ch / 2], [cw / 2, cy - ch / 2], [cw / 2, cy + ch / 2], [-cw / 2, cy + ch / 2]], [0.4, 0.4, 0.4, 0.4], {
      x0: -cw / 2,
      x1: cw / 2,
      y0: cy - ch / 2,
      y1: cy + ch / 2,
      z0: z0 - 0.15,
      z1: D / 2,
    });
    // The clasp sits on the curved front, but its face stays the frontmost point of the bag.
    const pos = clasp.getAttribute("position");
    const r0 = recess(0, cy);
    for (let i = 0; i < pos.count; i++) if (pos.getZ(i) < D / 2 - 0.2) pos.setZ(i, pos.getZ(i) + r0);
    clasp.computeBoundingBox();
    addMesh(clasp, mats.metal, "bag-clasp");
  }

  return finish();

  function finish(): BagModel {
    return {
      group,
      bodyMeshes,
      topY: 0,
      materials: mats,
      dispose() {
        for (const m of [...bodyMeshes, ...extras]) m.geometry.dispose();
        if (!opts?.materials) for (const m of Object.values(mats)) m.dispose();
      },
    };
  }
}

/** Bounding box of the bag body in the bag's own (unrotated) frame, in cm. */
export function bagLocalSize(model: BagModel): Vector3 {
  const box = new Box3();
  for (const m of model.bodyMeshes) {
    m.geometry.computeBoundingBox();
    box.union(m.geometry.boundingBox!.clone().translate(m.position));
  }
  return box.getSize(new Vector3());
}

