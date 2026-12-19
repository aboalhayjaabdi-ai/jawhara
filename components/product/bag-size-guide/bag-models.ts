import { Box3, ExtrudeGeometry, Group, Mesh, MeshStandardMaterial, Shape, Vector3, type BufferGeometry } from "three";
import type { BagShape } from "@/lib/bag-size/spec";

/**
 * Reusable, generic bag models -- one parametric builder per shape, sized straight from a product's
 * real measurements. Units are centimetres.
 *
 * The contract every builder keeps: the bag BODY (everything except handles/straps, which bag
 * measurements exclude) has an axis-aligned bounding box of exactly widthCm × heightCm × depthCm.
 * scripts/bag-size/verify.ts checks this for every shape.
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
  dispose(): void;
};

type Pt = [number, number];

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

/** Inset a convex polygon's points towards its centre by `d` horizontally/vertically (for bevel compensation). */
function insetPts(pts: Pt[], d: number): Pt[] {
  const cx = pts.reduce((s, p) => s + p[0], 0) / pts.length;
  const cy = pts.reduce((s, p) => s + p[1], 0) / pts.length;
  return pts.map(([x, y]) => [x + (x < cx ? d : x > cx ? -d : 0), y + (y < cy ? d : y > cy ? -d : 0)]);
}

/**
 * Extrude a front silhouette into a soft, bevelled solid and then snap it to an exact box: the
 * bevel makes edges look sewn rather than machined, and the final affine fit guarantees the
 * bounding box is exactly (x0..x1, y0..y1, z0..z1) regardless of bevel/curve rounding.
 */
function softSolid(pts: Pt[], radii: number[], box: { x0: number; x1: number; y0: number; y1: number; z0: number; z1: number }): BufferGeometry {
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
    curveSegments: 10,
  });
  g.computeBoundingBox();
  const bb = g.boundingBox!;
  const sx = w / (bb.max.x - bb.min.x);
  const sy = h / (bb.max.y - bb.min.y);
  const sz = depth / (bb.max.z - bb.min.z);
  g.translate(-bb.min.x, -bb.min.y, -bb.min.z);
  // BufferGeometry.scale() transforms normals with the inverse-transpose, so the extruder's smooth
  // bevel normals survive this non-uniform fit (recomputing them would facet the soft edges).
  g.scale(sx, sy, sz);
  g.translate(box.x0, box.y0, box.z0);
  g.computeBoundingBox();
  return g;
}

export function createBagModel(shape: BagShape, W: number, H: number, D: number, materials?: { body?: MeshStandardMaterial; trim?: MeshStandardMaterial; metal?: MeshStandardMaterial }): BagModel {
  const body = materials?.body ?? new MeshStandardMaterial({ color: "#1f1c1a", roughness: 0.55, metalness: 0.05 });
  const trim = materials?.trim ?? new MeshStandardMaterial({ color: "#2b2724", roughness: 0.48, metalness: 0.05 });
  const metal = materials?.metal ?? new MeshStandardMaterial({ color: "#c2a46c", roughness: 0.3, metalness: 0.85 });

  const group = new Group();
  group.name = "bag";
  const bodyMeshes: Mesh[] = [];
  const addMesh = (g: BufferGeometry, m: MeshStandardMaterial, name: string) => {
    const mesh = new Mesh(g, m);
    mesh.name = name;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
    bodyMeshes.push(mesh);
    return mesh;
  };

  const hasFlap = shape === "shoulder" || shape === "crossbody" || shape === "clutch";
  const hasClasp = shape !== "tote";
  // Front details (flap, clasp) live INSIDE the measured depth: the main body gives up `reserve`
  // of its depth at the front, so body + details still measure exactly D.
  const reserve = hasFlap || hasClasp ? Math.min(0.5, D * 0.2) : 0;
  const zBack = -D / 2;
  const zBodyFront = D / 2 - reserve;
  const corner = (k: number) => Math.min(k, W * 0.2, H * 0.2);

  // Front silhouettes, counter-clockwise from bottom-left. The widest row is always exactly W.
  let pts: Pt[];
  let radii: number[];
  switch (shape) {
    case "tote": {
      const bw = W * 0.84;
      pts = [[-bw / 2, -H], [bw / 2, -H], [W / 2, 0], [-W / 2, 0]];
      radii = [corner(2), corner(2), corner(0.8), corner(0.8)];
      break;
    }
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
    case "clutch":
      pts = [[-W / 2, -H], [W / 2, -H], [W / 2, 0], [-W / 2, 0]];
      radii = [corner(0.9), corner(0.9), corner(0.9), corner(0.9)];
      break;
  }
  addMesh(softSolid(pts, radii, { x0: -W / 2, x1: W / 2, y0: -H, y1: 0, z0: zBack, z1: zBodyFront }), body, "bag-body");

  // Flap over the top of the front: a thin panel inside the reserved depth.
  let claspY = -H * 0.35;
  if (hasFlap) {
    const flapT = reserve / 2;
    const inset = Math.min(0.15, W * 0.01);
    if (shape === "clutch") {
      // Envelope flap: triangle from the top corners down to a point at ~55 % of the height.
      const tipY = -H * 0.55;
      const fp: Pt[] = [[0, tipY], [W / 2 - inset, -0.01], [-W / 2 + inset, -0.01]];
      addMesh(softSolid(fp, [Math.min(1.2, H * 0.1), 0.3, 0.3], { x0: -W / 2 + inset, x1: W / 2 - inset, y0: tipY, y1: -0.01, z0: zBodyFront, z1: zBodyFront + flapT }), trim, "bag-flap");
      claspY = tipY + Math.min(1.2, H * 0.08);
    } else {
      const flapH = H * (shape === "shoulder" ? 0.62 : 0.5);
      const fp: Pt[] = [[-W / 2 + inset, -flapH], [W / 2 - inset, -flapH], [W / 2 - inset, -0.01], [-W / 2 + inset, -0.01]];
      addMesh(
        softSolid(fp, [corner(2.4), corner(2.4), corner(1.2), corner(1.2)], { x0: -W / 2 + inset, x1: W / 2 - inset, y0: -flapH, y1: -0.01, z0: zBodyFront, z1: zBodyFront + flapT }),
        trim,
        "bag-flap"
      );
      claspY = -flapH + Math.min(1.6, flapH * 0.18);
    }
  }

  if (hasClasp) {
    // A small metal clasp; its front face is the bag's frontmost point (exactly D / 2).
    const cw = Math.min(3, W * 0.14);
    const ch = Math.min(1.8, H * 0.1);
    const z0 = hasFlap ? zBodyFront + reserve / 2 : zBodyFront;
    const cy = shape === "handbag" ? -Math.min(2.2, H * 0.14) : claspY;
    addMesh(
      softSolid([[-cw / 2, cy - ch / 2], [cw / 2, cy - ch / 2], [cw / 2, cy + ch / 2], [-cw / 2, cy + ch / 2]], [0.4, 0.4, 0.4, 0.4], {
        x0: -cw / 2,
        x1: cw / 2,
        y0: cy - ch / 2,
        y1: cy + ch / 2,
        z0,
        z1: D / 2,
      }),
      metal,
      "bag-clasp"
    );
  }

  return {
    group,
    bodyMeshes,
    topY: 0,
    dispose() {
      for (const m of bodyMeshes) m.geometry.dispose();
      if (!materials?.body) body.dispose();
      if (!materials?.trim) trim.dispose();
      if (!materials?.metal) metal.dispose();
    },
  };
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
