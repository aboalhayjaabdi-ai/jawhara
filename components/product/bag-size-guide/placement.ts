import { Vector3 } from "three";
import {
  SHOULDER,
  armJoints,
  bodyBackZAt,
  bodyFrontZAt,
  bodyHalfWidthAt,
  armClearsBox,
  lerp,
  solveArm,
  torsoAt,
  type ArmJoints,
  type ArmPose,
  type BoxCm,
  type V3,
} from "@/lib/bag-size/anthropometry";
import type { BagShape, CarryMode } from "@/lib/bag-size/spec";

/**
 * Where the bag hangs and how the body holds it, for one carry mode and one stature.
 *
 * All outputs are in world centimetres. The bag's size is never touched here -- only its position
 * follows the body: the hand, the shoulder or the hip move with the chosen height, the bag doesn't
 * grow or shrink. Strap/handle lengths are not product data (bag measurements exclude them), so
 * typical drops are used purely to position the bag naturally.
 */

export type Placement = {
  leftArm: ArmPose; // bag side (+x)
  rightArm: ArmPose;
  /** World position of the bag's local origin (top centre of the body). */
  bagPosition: Vector3;
  /** Rotation about y: π/2 when the bag hangs at the side with its front facing outwards. */
  bagRotationY: number;
  /** Polylines (world cm) for handles/straps, drawn as tubes. */
  straps: { points: Vector3[]; radius: number }[];
};

export const BAG_SIDE = 1 as const;

const STRAP_RADIUS = 0.45;
const HANDLE_RADIUS = 0.6;

/** Typical drops (cm) from the hand / shoulder top to the bag's top edge. */
const HAND_DROP: Record<BagShape, number> = { tote: 15, handbag: 9, shoulder: 9, crossbody: 9, clutch: 0 };
const SHOULDER_DROP: Record<BagShape, number> = { tote: 30, handbag: 27, shoulder: 25, crossbody: 27, clutch: 28 };

const cm = (p: V3, H: number) => new Vector3(p[0] * H, p[1] * H, p[2] * H);

function maxBodyHalfWidthCm(yTopCm: number, yBottomCm: number, H: number): number {
  let m = 0;
  for (let i = 0; i <= 16; i++) m = Math.max(m, bodyHalfWidthAt(lerp(yBottomCm, yTopCm, i / 16) / H) * H);
  return m;
}

function maxBodyFrontZCm(x0: number, x1: number, y0: number, y1: number, H: number): number {
  let m = -Infinity;
  for (let i = 0; i <= 12; i++) {
    for (let k = 0; k <= 12; k++) {
      const x = lerp(x0, x1, i / 12);
      const y = lerp(y0, y1, k / 12);
      m = Math.max(m, bodyFrontZAt(x / H, y / H) * H);
    }
  }
  return Number.isFinite(m) ? m : 0;
}

// --- strap routing -------------------------------------------------------------------------------

type Collider = { kind: "sphere"; c: Vector3; r: number } | { kind: "capsule"; a: Vector3; b: Vector3; r: number };

/** Push a point out of the torso (elliptical cross-sections) and the given colliders. */
function pushOut(p: Vector3, H: number, colliders: Collider[], clearance: number) {
  const t = torsoAt(p.y / H);
  if (t) {
    const hw = t.hw * H + clearance;
    const dz = (p.z >= 0 ? t.front : t.back) * H + clearance;
    const k = (p.x / hw) ** 2 + (p.z / dz) ** 2;
    if (k < 1) {
      const s = 1 / Math.sqrt(Math.max(k, 1e-6));
      p.x *= s;
      p.z *= s;
    }
  }
  for (const c of colliders) {
    if (c.kind === "sphere") {
      const d = p.clone().sub(c.c);
      const len = d.length();
      if (len < c.r + clearance) p.copy(c.c).addScaledVector(d.normalize(), c.r + clearance);
    } else {
      const ab = c.b.clone().sub(c.a);
      const u = Math.max(0, Math.min(1, p.clone().sub(c.a).dot(ab) / ab.lengthSq()));
      const q = c.a.clone().addScaledVector(ab, u);
      const d = p.clone().sub(q);
      const len = d.length();
      if (len < c.r + clearance && len > 1e-6) p.copy(q).addScaledVector(d.normalize(), c.r + clearance);
    }
  }
}

/** Resample a polyline, keep it off the body, and smooth it. Endpoints stay fixed. */
function routeStrap(control: Vector3[], H: number, colliders: Collider[], clearance = 0.6): Vector3[] {
  const pts: Vector3[] = [];
  for (let i = 0; i < control.length - 1; i++) {
    const a = control[i];
    const b = control[i + 1];
    const n = Math.max(2, Math.ceil(a.distanceTo(b) / 2.5));
    for (let k = 0; k < n; k++) pts.push(a.clone().lerp(b, k / n));
  }
  pts.push(control[control.length - 1].clone());
  for (let pass = 0; pass < 4; pass++) {
    for (let i = 1; i < pts.length - 1; i++) pushOut(pts[i], H, colliders, clearance);
    if (pass < 3) {
      const copy = pts.map((p) => p.clone());
      for (let i = 1; i < pts.length - 1; i++) pts[i] = copy[i - 1].clone().add(copy[i]).add(copy[i]).add(copy[i + 1]).multiplyScalar(0.25);
    }
  }
  return pts;
}

function shoulderColliders(H: number): Collider[] {
  return ([1, -1] as const).map((s) => ({ kind: "sphere" as const, c: new Vector3(s * SHOULDER.x * H, SHOULDER.y * H, SHOULDER.z * H), r: SHOULDER.r * H }));
}

function armColliders(j: ArmJoints, H: number): Collider[] {
  return [
    { kind: "capsule", a: cm(j.shoulder, H), b: cm(j.elbow, H), r: 0.03 * H },
    { kind: "capsule", a: cm(j.elbow, H), b: cm(j.wrist, H), r: 0.024 * H },
  ];
}

// --- placement -----------------------------------------------------------------------------------

/** The bag body's world box (it is only ever rotated by 0 or 90° about y, so the box is exact). */
function bagBox(x: number, top: number, z: number, W: number, Hb: number, D: number, sideways: boolean): BoxCm {
  const hx = sideways ? D / 2 : W / 2;
  const hz = sideways ? W / 2 : D / 2;
  return { min: [x - hx, top - Hb, z - hz], max: [x + hx, top, z + hz] };
}

const cache = new Map<string, Placement>();

/** Memoised: the height slider revisits the same few dozen values. */
export function computePlacement(shape: BagShape, mode: CarryMode, W: number, Hb: number, D: number, H: number): Placement {
  const key = `${shape}|${mode}|${W}|${Hb}|${D}|${H}`;
  let p = cache.get(key);
  if (!p) {
    if (cache.size > 400) cache.clear();
    p = computePlacementUncached(shape, mode, W, Hb, D, H);
    cache.set(key, p);
  }
  return { ...p, bagPosition: p.bagPosition.clone(), straps: p.straps.map((st) => ({ radius: st.radius, points: st.points.map((q) => q.clone()) })) };
}

function computePlacementUncached(shape: BagShape, mode: CarryMode, W: number, Hb: number, D: number, H: number): Placement {
  const s = BAG_SIDE;
  const relaxed = solveArm(-1, H, { elbowFlexDeg: 4 });

  if (mode === "hand") {
    const isClutch = shape === "clutch";
    const place = (j: ArmJoints) => {
      const g = cm(j.grip, H);
      if (isClutch) {
        // Held in the palm (which faces the body): bag between hand and thigh, centred on the grip
        // but never reaching above the wrist.
        const palm = 0.009 * H;
        const top = Math.min(g.y + Hb / 2, j.wrist[1] * H - 0.02 * H);
        return { x: g.x - s * (palm + D / 2), top, z: g.z };
      }
      // Hanging from its handles: never let the bottom touch the floor.
      const drop = Math.max(2, Math.min(HAND_DROP[shape], g.y - Hb - 3));
      return { x: g.x, top: g.y - drop, z: g.z };
    };
    const left = solveArm(s, H, {
      elbowFlexDeg: 2,
      extra: (j, samples) => {
        const b = place(j);
        const inner = Math.abs(b.x) - D / 2;
        // The hand closes around the handles/clutch; everything above the knuckles must stay clear.
        return inner >= maxBodyHalfWidthCm(b.top, b.top - Hb, H) + 0.8 && armClearsBox(samples, H, bagBox(b.x, b.top, b.z, W, Hb, D, true), 0.3, isClutch ? 2.05 : 2.3);
      },
    });
    const j = armJoints(s, left);
    const bag = place(j);
    const g = cm(j.grip, H);
    const straps: Placement["straps"] = [];
    if (!isClutch) {
      // Handles: rotated bag (width along z), so attachment points are at z = ±k·W around the bag.
      const faces = shape === "tote" ? [-D * 0.32, D * 0.32] : [0];
      const k = shape === "tote" ? 0.2 : 0.24;
      for (const fx of faces) {
        const a = new Vector3(bag.x + fx, bag.top, bag.z - W * k);
        const b = new Vector3(bag.x + fx, bag.top, bag.z + W * k);
        const rise = g.y - bag.top;
        straps.push({
          radius: HANDLE_RADIUS,
          points: [a, new Vector3(a.x, bag.top + rise * 0.65, a.z * 0.6 + g.z * 0.4), new Vector3(g.x + fx * 0.3, g.y + 0.6, g.z), new Vector3(b.x, bag.top + rise * 0.65, b.z * 0.6 + g.z * 0.4), b],
        });
      }
    }
    return { leftArm: left, rightArm: relaxed, bagPosition: new Vector3(bag.x, bag.top, bag.z), bagRotationY: Math.PI / 2, straps };
  }

  if (mode === "shoulder") {
    const P = new Vector3(s * SHOULDER.x * H, (SHOULDER.y + SHOULDER.r) * H + 0.5, SHOULDER.z * H);
    const top = P.y - SHOULDER_DROP[shape];
    const x = s * (maxBodyHalfWidthCm(top, top - Hb, H) + D / 2 + 0.5);
    // The arm rests over the bag: upper arm out just enough, forearm hanging down outside it. A
    // deep bag (a big tote) can't sit under a relaxed arm, so -- like in real life -- it slides
    // back along the hip until the arm hangs naturally in front of it.
    // The arm rests over the bag: upper arm out just enough, forearm hanging down outside it. A
    // deep bag (a big tote) can't sit under a relaxed arm, so -- like in real life -- it is pushed
    // a little back along the hip while the arm swings slightly forward in front of it. Of all
    // combinations that keep the arm relaxed (≤ 36° out), the least contrived one wins.
    const MAX_NATURAL_ABDUCTION = 36;
    const solveFor = (z: number, shoulderFlexDeg: number, maxAbductionDeg?: number) => {
      const box = bagBox(x, top, z, W, Hb, D, true);
      return solveArm(s, H, { elbowFlexDeg: 6, shoulderFlexDeg, allowElbowBend: true, maxAbductionDeg, extra: (_j, samples) => armClearsBox(samples, H, box, 0.6) });
    };
    let best: { pose: ArmPose; z: number; cost: number } | null = null;
    for (const flex of [0, 14, 26]) {
      for (let shift = 0; shift <= W / 2 + 10; shift += 2) {
        const cost = shift + flex * 0.35;
        if (best && cost >= best.cost) break;
        const pose = solveFor(-shift, flex, MAX_NATURAL_ABDUCTION);
        if (pose.abductionDeg <= MAX_NATURAL_ABDUCTION) {
          best = { pose, z: -shift, cost: cost + pose.abductionDeg * 0.15 };
          break;
        }
      }
    }
    const z = best?.z ?? 0;
    const left = best?.pose ?? solveFor(0, 0);
    const j = armJoints(s, left);
    const colliders = [...shoulderColliders(H), ...armColliders(j, H)];
    const straps: Placement["straps"] = [];
    if (shape === "tote") {
      for (const fx of [-D * 0.3, D * 0.3]) {
        const a = new Vector3(x + fx, top, z - W * 0.2);
        const b = new Vector3(x + fx, top, z + W * 0.2);
        straps.push({ radius: HANDLE_RADIUS, points: routeStrap([a, P.clone().add(new Vector3(0, 0, -0.8)), b], H, colliders) });
      }
    } else {
      const a = new Vector3(x, top, z - W / 2 + 1.2);
      const b = new Vector3(x, top, z + W / 2 - 1.2);
      straps.push({ radius: STRAP_RADIUS, points: routeStrap([a, P, b], H, colliders) });
    }
    return { leftArm: left, rightArm: relaxed, bagPosition: new Vector3(x, top, z), bagRotationY: Math.PI / 2, straps };
  }

  // Crossbody: strap over the opposite shoulder, bag resting on the front of the hip.
  const top = 0.6 * H - Math.max(0, Hb - 0.2 * H) * 0.5;
  // Bag on the hip of the carrying side, strap over the OPPOSITE shoulder: the classic diagonal.
  const cx = s * Math.min(0.085 * H, Math.max(0.03 * H, 0.16 * H - W / 2));
  const back = maxBodyFrontZCm(cx - W / 2, cx + W / 2, top - Hb, top, H) + 0.5;
  const bz = back + D / 2;
  const box = bagBox(cx, top, bz, W, Hb, D, false);
  const left = solveArm(s, H, { elbowFlexDeg: 4, marginCm: 2.0, extra: (_j, samples) => armClearsBox(samples, H, box, 0.6) });
  const right = solveArm(-1, H, { elbowFlexDeg: 4, extra: (_j, samples) => armClearsBox(samples, H, box, 0.6) });
  // The strap rests on top of the shoulder between neck and shoulder tip (not on the deltoid cap).
  const Q = new Vector3(-s * 0.07 * H, 0.842 * H, SHOULDER.z * H);
  const aIn = new Vector3(cx - s * (W / 2 - 1), top, bz);
  const aOut = new Vector3(cx + s * (W / 2 - 1), top, bz);
  const front: Vector3[] = [aIn];
  for (let k = 1; k < 8; k++) {
    const t = k / 8;
    const x = lerp(aIn.x, Q.x, t);
    const y = lerp(aIn.y, Q.y, t);
    const surface = bodyFrontZAt(x / H, y / H) * H;
    front.push(new Vector3(x, y, Math.max(Number.isFinite(surface) ? surface + 0.6 : 0, lerp(bz, 0, Math.min(1, t * 3)))));
  }
  front.push(Q);
  const hipY = top + 1.5;
  const sideX = s * (bodyHalfWidthAt(hipY / H) * H + 0.6);
  const backPts: Vector3[] = [];
  const backEnd = new Vector3(s * 0.08 * H, hipY + 3, 0);
  for (let k = 1; k < 8; k++) {
    const t = k / 8;
    const x = lerp(Q.x, backEnd.x, t);
    const y = lerp(Q.y, backEnd.y, t);
    const surface = bodyBackZAt(x / H, y / H) * H;
    backPts.push(new Vector3(x, y, -(Number.isFinite(surface) ? surface + 0.6 : 0)));
  }
  const sideBackZ = bodyBackZAt((sideX / H) * 0.9, hipY / H) * H;
  const sideBack = new Vector3(sideX * 0.97, hipY, -(Number.isFinite(sideBackZ) ? sideBackZ : 6) * 0.45);
  const sideFront = new Vector3(sideX, hipY, Math.max(1, bz * 0.45));
  const points = routeStrap([...front, ...backPts, sideBack, sideFront, aOut], H, shoulderColliders(H));
  return { leftArm: left, rightArm: right, bagPosition: new Vector3(cx, top, bz), bagRotationY: 0, straps: [{ radius: STRAP_RADIUS, points }] };
}
