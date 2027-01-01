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
  trunkAt,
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
  /** Polylines (world cm) for handles/straps: flat straps (with a width direction hint) or round tubes. */
  straps: Strap[];
};

export type Strap = {
  points: Vector3[];
  /** Round tube radius; for a flat strap, half its thickness (used for clearances). */
  radius: number;
  /** A flat strap: width/thickness in cm and the direction its width runs at the first point. */
  flat?: { width: number; thickness: number; hint: Vector3 };
  /** Metal rings where the strap meets the bag. */
  rings?: boolean;
};

export const BAG_SIDE = 1 as const;

const X_AXIS = new Vector3(1, 0, 0);
/** Flat straps (cm): a shoulder strap, a crossbody strap and a tote's webbing handles. */
const FLAT_STRAP = { width: 2.0, thickness: 0.3 };
const FLAT_CROSSBODY = { width: 1.7, thickness: 0.28 };
const FLAT_HANDLE = { width: 2.3, thickness: 0.34 };
/** Tote handles are sewn onto the outside of the walls, this far down from the rim. */
const HANDLE_SEWN = 2.6;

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

/** Push a point out of the trunk (the torso, or the dress over it; elliptical cross-sections). */
function pushOut(p: Vector3, H: number, clearance: number) {
  const t = trunkAt(p.y / H);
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
}

/**
 * A strap hanging over the top of the shoulder, the way a loaded strap really lies: two straight,
 * taut legs from the bag's attachment points up to where they meet the shoulder, and in between an
 * arc that follows the shoulder's rounded top (the cross-section of the shoulder cap at `xOnTop`).
 * Nothing is "pushed" around afterwards, so the strap can't kink, loop or lift off the shoulder.
 */
function drapeOverShoulder(front: Vector3, back: Vector3, xOnTop: number, H: number, radius: number): Vector3[] {
  const cz = SHOULDER.z * H;
  const cy = SHOULDER.y * H;
  const dx = Math.abs(xOnTop) - SHOULDER.x * H;
  const R = Math.sqrt(Math.max(0, (SHOULDER.r * H) ** 2 - dx * dx)) + radius + 0.15;
  const tangentAngle = (p: Vector3, towardsTop: 1 | -1) => {
    const d = Math.max(R + 1e-3, Math.hypot(p.z - cz, p.y - cy));
    return Math.atan2(p.y - cy, p.z - cz) + towardsTop * Math.acos(R / d);
  };
  const a0 = tangentAngle(front, 1); // leaves the front leg on the front-upper side of the circle
  let a1 = tangentAngle(back, -1); // ...and comes down the back
  while (a1 < a0) a1 += Math.PI * 2;
  const onArc = (a: number) => new Vector3(xOnTop, cy + Math.sin(a) * R, cz + Math.cos(a) * R);
  const leg = (from: Vector3, to: Vector3) => {
    const n = Math.max(2, Math.ceil(from.distanceTo(to) / 2.5));
    return Array.from({ length: n }, (_, k) => from.clone().lerp(to, k / n));
  };
  const steps = Math.max(2, Math.ceil((a1 - a0) / 0.18));
  const arc = Array.from({ length: steps + 1 }, (_, k) => onArc(a0 + ((a1 - a0) * k) / steps));
  const pts = [...leg(front, arc[0]), ...arc, ...leg(arc[arc.length - 1], back).slice(1), back.clone()];
  // Keep the legs on the outside of the chest/back where they run past the armpit.
  for (const p of pts) pushOut(p, H, radius + 0.45);
  return pts;
}

/**
 * A taut strap between two points across a curved surface (chest or back): it follows the straight
 * (x, y) line between them, and its z is the tight hull over the surface profile along that line,
 * so it bridges hollows (between the breasts, the small of the back) instead of dipping into them.
 * `side` = 1 for a surface in front (z grows outwards), -1 for the back (z = -surface).
 */
function tautOver(from: Vector3, to: Vector3, surface: (x: number, y: number) => number, side: 1 | -1, n = 32): Vector3[] {
  const prof: [number, number][] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const x = lerp(from.x, to.x, t);
    const y = lerp(from.y, to.y, t);
    const surf = surface(x, y);
    const end = i === 0 ? from.z * side : i === n ? to.z * side : -Infinity;
    prof.push([t, i === 0 || i === n ? end : Number.isFinite(surf) ? surf : -Infinity]);
  }
  // Upper convex hull of the profile (monotone chain), ignoring points with no surface.
  const pts = prof.filter((p) => Number.isFinite(p[1]));
  const hull: [number, number][] = [];
  for (const p of pts) {
    while (hull.length >= 2) {
      const [a, b] = [hull[hull.length - 2], hull[hull.length - 1]];
      if ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]) >= 0) hull.pop();
      else break;
    }
    hull.push(p);
  }
  const zAt = (t: number) => {
    for (let i = 0; i < hull.length - 1; i++) {
      if (t <= hull[i + 1][0]) return lerp(hull[i][1], hull[i + 1][1], (t - hull[i][0]) / (hull[i + 1][0] - hull[i][0] || 1));
    }
    return hull[hull.length - 1][1];
  };
  return prof.map(([t]) => new Vector3(lerp(from.x, to.x, t), lerp(from.y, to.y, t), zAt(t) * side));
}

/** Shortest distance (cm) from a point to the polyline. */
function distanceToPolyline(p: Vector3, line: Vector3[]): number {
  let best = Infinity;
  const ab = new Vector3();
  const ap = new Vector3();
  for (let i = 0; i < line.length - 1; i++) {
    ab.subVectors(line[i + 1], line[i]);
    ap.subVectors(p, line[i]);
    const u = Math.max(0, Math.min(1, ap.dot(ab) / (ab.lengthSq() || 1)));
    best = Math.min(best, ap.addScaledVector(ab, -u).length());
  }
  return best;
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
  return {
    ...p,
    bagPosition: p.bagPosition.clone(),
    straps: p.straps.map((st) => ({ ...st, points: st.points.map((q) => q.clone()), flat: st.flat && { ...st.flat, hint: st.flat.hint.clone() } })),
  };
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
      // A tote's two flat webbing handles are sewn onto the outside of its long walls; a handbag
      // has one rolled leather handle from the middle of its top.
      const tote = shape === "tote";
      const faces = tote ? [-(D / 2 + FLAT_HANDLE.thickness / 2), D / 2 + FLAT_HANDLE.thickness / 2] : [0];
      const k = tote ? 0.2 : 0.24;
      for (const fx of faces) {
        const a = new Vector3(bag.x + fx, bag.top, bag.z - W * k);
        const b = new Vector3(bag.x + fx, bag.top, bag.z + W * k);
        const rise = g.y - bag.top;
        const loop = [a, new Vector3(a.x, bag.top + rise * 0.65, a.z * 0.6 + g.z * 0.4), new Vector3(g.x + fx * 0.3, g.y + 0.6, g.z), new Vector3(b.x, bag.top + rise * 0.65, b.z * 0.6 + g.z * 0.4), b];
        straps.push(
          tote
            ? { radius: FLAT_HANDLE.thickness / 2, points: [a.clone().setY(bag.top - HANDLE_SEWN), ...loop, b.clone().setY(bag.top - HANDLE_SEWN)], flat: { ...FLAT_HANDLE, hint: X_AXIS.clone() } }
            : { radius: HANDLE_RADIUS, points: loop }
        );
      }
    }
    return { leftArm: left, rightArm: relaxed, bagPosition: new Vector3(bag.x, bag.top, bag.z), bagRotationY: Math.PI / 2, straps };
  }

  if (mode === "shoulder") {
    const shoulderTop = (SHOULDER.y + SHOULDER.r) * H + 0.5;
    const top = shoulderTop - SHOULDER_DROP[shape];
    // A tote's handle is sewn onto the outside of the wall that faces the body: leave room for it.
    const gap = shape === "tote" ? 0.5 + FLAT_HANDLE.thickness + 0.3 : 0.5;
    const x = s * (maxBodyHalfWidthCm(top - HANDLE_SEWN - 1, top - Hb, H) + D / 2 + gap);
    // The strap rests on top of the shoulder, a little in from the tip (towards the neck).
    const xOnTop = s * 0.088 * H;
    const strapsFor = (z: number): Placement["straps"] => {
      if (shape === "tote") {
        // Two handles, one from each long side of the bag, lying side by side on the shoulder.
        return [-1, 1].map((k) => {
          const fx = k * (D / 2 + FLAT_HANDLE.thickness / 2);
          const front = new Vector3(x + fx, top, z + W * 0.2);
          const back = new Vector3(x + fx, top, z - W * 0.2);
          const r = FLAT_HANDLE.thickness / 2;
          const points = [front.clone().setY(top - HANDLE_SEWN), ...drapeOverShoulder(front, back, xOnTop + k * s * 1.3, H, r), back.clone().setY(top - HANDLE_SEWN)];
          return { radius: r, points, flat: { ...FLAT_HANDLE, hint: X_AXIS.clone() } };
        });
      }
      const front = new Vector3(x, top, z + W / 2 - 1.2);
      const back = new Vector3(x, top, z - W / 2 + 1.2);
      return [{ radius: STRAP_RADIUS, points: drapeOverShoulder(front, back, xOnTop, H, STRAP_RADIUS), flat: { ...FLAT_STRAP, hint: X_AXIS.clone() }, rings: true }];
    };
    // The arm hangs outside the strap and rests against the bag: upper arm out just enough,
    // forearm hanging down outside it. Under the armpit the bag pushes the arm out a little; a deep
    // bag (a big tote) can also slide a little back along the hip while the arm swings slightly
    // forward in front of it. It never slides so far that it hangs behind the body: most of the bag
    // stays at the side. Of the combinations that keep the arm natural, the least contrived wins.
    const MAX_NATURAL_ABDUCTION = 44;
    const MAX_SHIFT = Math.max(4, W / 2 - 5);
    const solveFor = (z: number, shoulderFlexDeg: number, maxAbductionDeg?: number) => {
      const box = bagBox(x, top, z, W, Hb, D, true);
      const straps = strapsFor(z);
      return solveArm(s, H, {
        elbowFlexDeg: 6,
        shoulderFlexDeg,
        allowElbowBend: true,
        maxAbductionDeg,
        extra: (_j, samples) =>
          armClearsBox(samples, H, box, 0.6) &&
          // The strap legs tuck under the upper arm at the armpit (as they do in real life), but the
          // forearm and hand hang outside them and must never cut through a strap.
          samples.every((smp) => {
            if (smp.t < 1.05) return true;
            const q = new Vector3(smp.p[0] * H, smp.p[1] * H, smp.p[2] * H);
            return straps.every((st) => distanceToPolyline(q, st.points) >= smp.r * H + st.radius + 0.2);
          }),
      });
    };
    let best: { pose: ArmPose; z: number; cost: number } | null = null;
    for (const flex of [0, 12, 22, 30]) {
      for (let shift = 0; shift <= MAX_SHIFT + 1e-6; shift += 2) {
        const cost = shift * 0.8 + flex * 0.3;
        if (best && cost >= best.cost) break;
        const pose = solveFor(-shift, flex, MAX_NATURAL_ABDUCTION);
        if (pose.abductionDeg > MAX_NATURAL_ABDUCTION) continue;
        const total = cost + Math.max(0, pose.abductionDeg - 12) * 0.45;
        if (!best || total < best.cost) best = { pose, z: -shift, cost: total };
      }
    }
    // Very deep bags: no relaxed pose exists, so take the bag at the shift limit with whatever lift
    // the arm needs (it simply rests further out over the bag).
    const z = best?.z ?? -MAX_SHIFT;
    const left = best?.pose ?? solveFor(-MAX_SHIFT, 22);
    return { leftArm: left, rightArm: relaxed, bagPosition: new Vector3(x, top, z), bagRotationY: Math.PI / 2, straps: strapsFor(z) };
  }

  // Crossbody: strap over the opposite shoulder, bag resting on the front of the hip.
  const top = 0.6 * H - Math.max(0, Hb - 0.2 * H) * 0.5;
  // Bag on the hip of the carrying side, strap over the OPPOSITE shoulder: the classic diagonal.
  const cx = s * Math.min(0.085 * H, Math.max(0.03 * H, 0.16 * H - W / 2));
  const behind = maxBodyFrontZCm(cx - W / 2, cx + W / 2, top - Hb, top, H) + 0.5;
  const bz = behind + D / 2;
  const box = bagBox(cx, top, bz, W, Hb, D, false);
  const left = solveArm(s, H, { elbowFlexDeg: 4, marginCm: 2.0, extra: (_j, samples) => armClearsBox(samples, H, box, 0.6) });
  const right = solveArm(-1, H, { elbowFlexDeg: 4, extra: (_j, samples) => armClearsBox(samples, H, box, 0.6) });
  // The strap rests on top of the shoulder between neck and shoulder tip (not on the deltoid cap).
  const Q = new Vector3(-s * 0.07 * H, 0.842 * H, SHOULDER.z * H);
  const aIn = new Vector3(cx - s * (W / 2 - 1), top, bz);
  const aOut = new Vector3(cx + s * (W / 2 - 1), top, bz);
  const clear = STRAP_RADIUS + 0.35;
  // Front: one straight diagonal from the bag up to the shoulder, bridging over the bust.
  const front = tautOver(aIn, Q, (x, y) => bodyFrontZAt(x / H, y / H) * H + clear, 1);
  // Back: diagonally down across the back to the hip on the bag's side, then in one smooth arc
  // round the side of the hip (an ellipse just outside the body's cross-section there) and
  // straight on to the bag's outer end.
  const hipY = top + 1.5;
  const hip = trunkAt(hipY / H) ?? { hw: 0.1, front: 0.06, back: 0.07 };
  const hw = hip.hw * H + clear;
  const onHip = (th: number, y: number) => new Vector3(s * hw * Math.sin(th), y, Math.cos(th) * (Math.cos(th) >= 0 ? hip.front * H + clear : hip.back * H + clear));
  const thBack = Math.PI - Math.asin(0.72);
  const backEnd = onHip(thBack, hipY + 2);
  const back = tautOver(Q, backEnd, (x, y) => bodyBackZAt(x / H, y / H) * H + clear, -1);
  // Round the hip until the bag's outer end comes into view, then straight (taut) to it: the
  // first point on the way round from which the line to the attachment clears the hip.
  const outsideHip = (p: Vector3) => {
    const dz = p.z >= 0 ? hip.front * H + clear : hip.back * H + clear;
    return (p.x / hw) ** 2 + (p.z / dz) ** 2 >= 0.999;
  };
  const clearsHip = (from: Vector3) => {
    for (let k = 1; k < 20; k++) if (!outsideHip(from.clone().lerp(new Vector3(aOut.x, from.y, aOut.z), k / 20))) return false;
    return true;
  };
  let thFront = 0;
  for (let th = thBack; th >= 0; th -= 0.02) {
    if (clearsHip(onHip(th, hipY))) {
      thFront = th;
      break;
    }
  }
  const steps = Math.max(2, Math.ceil((thBack - thFront) / 0.15));
  const side: Vector3[] = [];
  for (let k = 1; k <= steps; k++) side.push(onHip(lerp(thBack, thFront, k / steps), lerp(hipY + 2, hipY, k / steps)));
  side.push(aOut);
  const points = [...front, ...back.slice(1), ...side];
  // The strap's width lies in the chest's plane where it leaves the bag.
  const hint = new Vector3().subVectors(points[1], points[0]).normalize().cross(new Vector3(0, 0, 1));
  return {
    leftArm: left,
    rightArm: right,
    bagPosition: new Vector3(cx, top, bz),
    bagRotationY: 0,
    straps: [{ radius: STRAP_RADIUS, points, flat: { ...FLAT_CROSSBODY, hint }, rings: true }],
  };
}
