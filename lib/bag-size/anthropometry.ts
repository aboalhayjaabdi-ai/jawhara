/**
 * 3D size guide -- the human model's proportions and pose math. Pure numbers, no three.js, so the
 * same data drives the mesh (components/product/bag-size-guide/mannequin.ts), the bag placement
 * and the verification script (scripts/bag-size/verify.ts).
 *
 * Units: every body measurement here is a FRACTION OF STATURE. Multiply by the chosen height in cm
 * to get centimetres. The scene itself is in plain centimetres (1 scene unit = 1 cm), so the bag --
 * modelled directly in cm from the product's real measurements -- never scales with the body.
 *
 * Source of the proportions: means of the female sample of the US Army ANSUR II anthropometric
 * survey (2012; n = 1 986, mean stature 162.9 cm), each divided by that mean stature, cross-checked
 * against Drillis & Contini's segment-length ratios (as tabulated in Winter, "Biomechanics and Motor
 * Control of Human Movement"). Linear scaling with stature is the standard simplification used for
 * such models. Key values (x stature): acromion (shoulder) height 0.820, chin 0.868, elbow 0.631,
 * wrist 0.485, fingertip 0.377, waist (natural) 0.635, hip / trochanter 0.515, crotch 0.456, knee
 * 0.286, ankle 0.040; biacromial breadth 0.224, bideltoid breadth 0.262, hip breadth 0.216, waist
 * breadth 0.165, chest (bust) depth 0.152, head height 0.133, head breadth 0.090, foot length 0.150.
 *
 * Axes: y up from the floor, z forward (the mannequin faces +z), x to the mannequin's LEFT. Bags are
 * carried on the left side (+x), which is the side the "Från sidan" view looks at.
 */

export type V3 = [number, number, number];

/** Torso cross-sections: y, half breadth, depth in front of / behind the body's mid-plane. */
export type TorsoStation = { y: number; hw: number; front: number; back: number };

export const TORSO: TorsoStation[] = [
  { y: 0.445, hw: 0.118, front: 0.046, back: 0.056 },
  { y: 0.47, hw: 0.198, front: 0.058, back: 0.074 }, // gluteal fold / upper thighs
  { y: 0.5, hw: 0.214, front: 0.063, back: 0.083 },
  { y: 0.515, hw: 0.216, front: 0.064, back: 0.084 }, // trochanter: hip breadth 0.216
  { y: 0.54, hw: 0.212, front: 0.064, back: 0.08 },
  { y: 0.575, hw: 0.197, front: 0.064, back: 0.07 }, // iliac crest
  { y: 0.61, hw: 0.174, front: 0.062, back: 0.062 },
  { y: 0.635, hw: 0.165, front: 0.06, back: 0.058 }, // natural waist: breadth 0.165
  { y: 0.67, hw: 0.17, front: 0.068, back: 0.058 }, // under-bust
  { y: 0.705, hw: 0.176, front: 0.091, back: 0.061 }, // bust: depth 0.152
  { y: 0.735, hw: 0.174, front: 0.085, back: 0.063 },
  { y: 0.765, hw: 0.178, front: 0.071, back: 0.064 }, // axilla: chest breadth 0.168 + lats
  { y: 0.795, hw: 0.204, front: 0.058, back: 0.062 },
  { y: 0.815, hw: 0.21, front: 0.05, back: 0.055 }, // acromion line: biacromial 0.224 incl. caps
  { y: 0.832, hw: 0.15, front: 0.04, back: 0.045 },
  { y: 0.846, hw: 0.068, front: 0.031, back: 0.034 }, // base of neck
].map((s) => ({ ...s, hw: s.hw / 2 })); // listed as full breadth for readability, stored as half

/** Head: an egg-shaped, featureless mannequin head (vertex at 1.0, chin at 0.868). */
export const HEAD: TorsoStation[] = [
  { y: 0.87, hw: 0.016, front: 0.022, back: 0.012 },
  { y: 0.885, hw: 0.034, front: 0.046, back: 0.028 },
  { y: 0.91, hw: 0.042, front: 0.054, back: 0.048 },
  { y: 0.94, hw: 0.045, front: 0.056, back: 0.057 },
  { y: 0.965, hw: 0.042, front: 0.05, back: 0.054 },
  { y: 0.985, hw: 0.031, front: 0.036, back: 0.04 },
];
export const HEAD_TOP = 1.0;
export const HEAD_Z = 0.006;

export const NECK = { yBottom: 0.83, yTop: 0.89, hw: 0.0295, front: 0.031, back: 0.031, z: -0.004 };

/** One leg (left, +x; the right leg mirrors x). x = centre line, rx/rz = half breadth / half depth. */
export const LEG: { y: number; x: number; rx: number; rz: number; z: number }[] = [
  { y: 0.5, x: 0.052, rx: 0.058, rz: 0.062, z: 0.0 },
  { y: 0.455, x: 0.056, rx: 0.059, rz: 0.061, z: 0.0 },
  { y: 0.4, x: 0.055, rx: 0.051, rz: 0.054, z: 0.001 },
  { y: 0.34, x: 0.051, rx: 0.041, rz: 0.044, z: 0.002 },
  { y: 0.29, x: 0.048, rx: 0.035, rz: 0.039, z: 0.004 }, // knee 0.286
  { y: 0.245, x: 0.047, rx: 0.035, rz: 0.04, z: 0.0 },
  { y: 0.2, x: 0.046, rx: 0.036, rz: 0.041, z: -0.004 }, // calf
  { y: 0.13, x: 0.045, rx: 0.027, rz: 0.029, z: -0.003 },
  { y: 0.075, x: 0.044, rx: 0.021, rz: 0.022, z: -0.002 },
  { y: 0.045, x: 0.044, rx: 0.02, rz: 0.021, z: -0.003 }, // ankle 0.040
];

/** Foot, lofted heel -> toe along +z. Foot length 0.150, breadth 0.057. */
export const FOOT: { z: number; y: number; rx: number; ry: number }[] = [
  { z: -0.03, y: 0.027, rx: 0.018, ry: 0.022 },
  { z: -0.005, y: 0.032, rx: 0.022, ry: 0.03 },
  { z: 0.035, y: 0.026, rx: 0.026, ry: 0.024 },
  { z: 0.075, y: 0.017, rx: 0.0285, ry: 0.016 },
  { z: 0.1, y: 0.012, rx: 0.025, ry: 0.011 },
];
export const FOOT_X_OFFSET = 0.002;

/** Shoulder (deltoid) cap: sphere at the shoulder joint, outer edge gives bideltoid breadth 0.262. */
export const SHOULDER = { x: 0.098, y: 0.803, z: -0.004, r: 0.033 };

/** Segment lengths, joint to joint (fractions of stature). */
export const ARM = {
  upper: 0.172, // shoulder joint -> elbow: elbow height 0.631
  forearm: 0.146, // elbow -> wrist: wrist height 0.485
  hand: 0.108, // wrist -> fingertip: fingertip height 0.377
  gripFromWrist: 0.045, // centre of a closed grip, ~0.42 of the hand length
};

/** Radii along the arm: t = 0 shoulder, 1 elbow, 2 wrist, 3 fingertip. rx = across, rz = front-back. */
export const ARM_RADII: { t: number; rx: number; rz: number }[] = [
  { t: 0.0, rx: 0.03, rz: 0.031 },
  { t: 0.5, rx: 0.027, rz: 0.028 },
  { t: 0.92, rx: 0.021, rz: 0.022 },
  { t: 1.0, rx: 0.021, rz: 0.022 },
  { t: 1.25, rx: 0.022, rz: 0.024 },
  { t: 1.6, rx: 0.018, rz: 0.019 },
  { t: 2.0, rx: 0.011, rz: 0.017 }, // wrist: palm faces the body, so breadth is front-back
  { t: 2.15, rx: 0.0095, rz: 0.022 },
  { t: 2.55, rx: 0.0085, rz: 0.024 }, // palm: hand breadth 0.047
  { t: 2.85, rx: 0.0075, rz: 0.021 },
  { t: 3.0, rx: 0.006, rz: 0.012 },
];

export function lerp(a: number, b: number, t: number) {
  return a + (b - a) * t;
}

function interpStations<T extends { y: number }>(stations: T[], y: number): [T, T, number] | null {
  if (y < stations[0].y || y > stations[stations.length - 1].y) return null;
  for (let i = 0; i < stations.length - 1; i++) {
    const a = stations[i];
    const b = stations[i + 1];
    if (y >= a.y && y <= b.y) return [a, b, (y - a.y) / (b.y - a.y || 1)];
  }
  return null;
}

/** Torso half breadth / front / back at height y (fractions), or null outside the torso. */
export function torsoAt(y: number): { hw: number; front: number; back: number } | null {
  const r = interpStations(TORSO, y);
  if (!r) return null;
  const [a, b, t] = r;
  return { hw: lerp(a.hw, b.hw, t), front: lerp(a.front, b.front, t), back: lerp(a.back, b.back, t) };
}

export function legAt(y: number): { x: number; rx: number; rz: number; z: number } | null {
  const desc = [...LEG].reverse(); // ascending y
  const r = interpStations(desc, y);
  if (!r) return null;
  const [a, b, t] = r;
  return { x: lerp(a.x, b.x, t), rx: lerp(a.rx, b.rx, t), rz: lerp(a.rz, b.rz, t), z: lerp(a.z, b.z, t) };
}

/**
 * The mannequin's dress: a plain, fitted knee-length sheath with a high round neckline and short
 * cap sleeves, so the shoulders are covered. Its cross-sections are derived from the body itself, so
 * it always encloses it: a small ease over the torso, a taut drape from the bust down to the waist,
 * over the shoulders up to a snug neckline at the base of the neck, and from the waist down a pencil
 * skirt just wide enough to hold both legs, the fabric running taut between the widest points (no
 * dips) to a slightly narrower hem. The sleeves follow the arm (see SLEEVE_END). Because the body
 * queries below (half width, front/back surface) include the dress, bags, arms and straps are all
 * placed on top of the fabric.
 */
export const DRESS_HEM_Y = 0.305;
/** The neckline: just above the base of the neck, where a round neck sits. */
export const DRESS_TOP_Y = 0.85;
const DRESS_EASE = 0.0035;
/** Short sleeves: from the shoulder down to this far along the upper arm (t, 1 = elbow). */
export const SLEEVE_END = 0.42;
export const SLEEVE_EASE = 0.003;

/**
 * The smallest elliptical skirt section (by area) that holds both legs at height y: a wider
 * ellipse needs less depth, so the half width is searched for the best trade-off.
 */
function legEnvelope(y: number): { hw: number; front: number; back: number } | null {
  const l = legAt(y);
  if (!l) return null;
  const need = (hw: number) => {
    let front = 0;
    let back = 0;
    for (let i = 0; i <= 36; i++) {
      const a = (i / 36) * Math.PI * 2;
      const x = l.x + l.rx * Math.cos(a);
      const z = l.z + l.rz * Math.sin(a);
      const k = Math.sqrt(Math.max(1e-6, 1 - (x / hw) ** 2));
      if (z >= 0) front = Math.max(front, z / k);
      else back = Math.max(back, -z / k);
    }
    return { hw, front: front + 0.004, back: back + 0.004 };
  };
  let best = need(l.x + l.rx + 0.005);
  for (let hw = best.hw; hw <= l.x + l.rx + 0.04; hw += 0.0005) {
    const c = need(hw);
    if (c.hw * (c.front + c.back) < best.hw * (best.front + best.back)) best = c;
  }
  return best;
}

export const DRESS: TorsoStation[] = (() => {
  const ys = [DRESS_HEM_Y, 0.33, 0.36, 0.39, 0.42, 0.445, 0.47, 0.5, 0.515, 0.54, 0.575, 0.61, 0.635, 0.67, 0.705, 0.735, 0.765, 0.795, 0.815, 0.832, 0.846];
  const raw = ys.map((y) => {
    const t = torsoAt(y);
    const l = legEnvelope(y);
    return {
      y,
      hw: Math.max(t ? t.hw + DRESS_EASE : 0, l?.hw ?? 0),
      front: Math.max(t ? t.front + DRESS_EASE : 0, l?.front ?? 0),
      back: Math.max(t ? t.back + DRESS_EASE : 0, l?.back ?? 0),
    };
  });
  const keys = ["hw", "front", "back"] as const;
  const below = raw.filter((r) => r.y <= 0.5);
  // A slightly tapered hem: a little narrower than the widest part of the skirt.
  for (const key of keys) raw[0][key] = Math.max(raw[0][key], Math.max(...below.map((r) => r[key])) * (key === "hw" ? 0.9 : 0.86));
  // Fabric spans hollows: over each region the profile is replaced by its upper (concave) hull.
  const hull = (key: (typeof keys)[number], y0: number, y1: number) => {
    const pts = raw.filter((r) => r.y >= y0 && r.y <= y1);
    const h: typeof pts = [];
    for (const p of pts) {
      while (h.length >= 2) {
        const [a, b] = [h[h.length - 2], h[h.length - 1]];
        if ((b.y - a.y) * (p[key] - a[key]) - (b[key] - a[key]) * (p.y - a.y) >= 0) h.pop();
        else break;
      }
      h.push(p);
    }
    for (const r of pts) {
      for (let i = 0; i < h.length - 1; i++) {
        if (r.y >= h[i].y && r.y <= h[i + 1].y) r[key] = Math.max(r[key], lerp(h[i][key], h[i + 1][key], (r.y - h[i].y) / (h[i + 1].y - h[i].y || 1)));
      }
    }
  };
  for (const key of keys) hull(key, DRESS_HEM_Y, 0.635); // skirt: hem -> waist
  hull("front", 0.635, 0.705); // bust -> waist in front
  hull("front", 0.705, 0.846); // bust -> collarbones: no hollow above the bust
  // Round neckline, snug around the neck just above its base (the neck loft tapers from 1.15x its
  // radii at the base to 1x at mid-neck; it is centred at NECK.z, the dress at z = 0).
  const k = (DRESS_TOP_Y - NECK.yBottom) / ((NECK.yTop - NECK.yBottom) / 2);
  const e = DRESS_EASE * 0.5;
  raw.push({
    y: DRESS_TOP_Y,
    hw: NECK.hw * lerp(1.15, 1, k) + e,
    front: NECK.front * lerp(1.05, 1, k) + NECK.z + e,
    back: NECK.back * lerp(1.1, 1, k) - NECK.z + e,
  });
  return raw;
})();

/** The dress's cross-section at height y, or null above/below it. */
export function dressAt(y: number): { hw: number; front: number; back: number } | null {
  const r = interpStations(DRESS, y);
  if (!r) return null;
  const [a, b, t] = r;
  return { hw: lerp(a.hw, b.hw, t), front: lerp(a.front, b.front, t), back: lerp(a.back, b.back, t) };
}

/** The outer shell around the trunk at height y: the dress where there is one, else the torso. */
export function trunkAt(y: number): { hw: number; front: number; back: number } | null {
  const t = torsoAt(y);
  const d = dressAt(y);
  if (!d) return t;
  if (!t) return d;
  return { hw: Math.max(t.hw, d.hw), front: Math.max(t.front, d.front), back: Math.max(t.back, d.back) };
}

/** Outermost |x| of the body (torso, legs, shoulder caps) at height y, at the body's mid-plane. */
export function bodyHalfWidthAt(y: number): number {
  let w = 0;
  const t = trunkAt(y);
  if (t) w = Math.max(w, t.hw);
  const l = legAt(y);
  if (l) w = Math.max(w, l.x + l.rx);
  const dy = y - SHOULDER.y;
  if (Math.abs(dy) < SHOULDER.r) w = Math.max(w, SHOULDER.x + Math.sqrt(SHOULDER.r ** 2 - dy ** 2));
  return w;
}

/** Front surface z of the body at (x, y), or -Infinity if (x, y) is outside the body's silhouette. */
export function bodyFrontZAt(x: number, y: number): number {
  let z = -Infinity;
  const t = trunkAt(y);
  if (t && Math.abs(x) < t.hw) z = Math.max(z, t.front * Math.sqrt(1 - (x / t.hw) ** 2));
  const l = legAt(y);
  if (l) {
    const dx = Math.abs(x) - l.x;
    if (Math.abs(dx) < l.rx) z = Math.max(z, l.z + l.rz * Math.sqrt(1 - (dx / l.rx) ** 2));
  }
  return z;
}

/** Back surface (as a positive distance behind the mid-plane) at (x, y), or -Infinity. */
export function bodyBackZAt(x: number, y: number): number {
  let z = -Infinity;
  const t = trunkAt(y);
  if (t && Math.abs(x) < t.hw) z = Math.max(z, t.back * Math.sqrt(1 - (x / t.hw) ** 2));
  const l = legAt(y);
  if (l) {
    const dx = Math.abs(x) - l.x;
    if (Math.abs(dx) < l.rx) z = Math.max(z, -l.z + l.rz * Math.sqrt(1 - (dx / l.rx) ** 2));
  }
  return z;
}

export function armRadiusAt(t: number): { rx: number; rz: number } {
  const s = ARM_RADII;
  if (t <= s[0].t) return s[0];
  for (let i = 0; i < s.length - 1; i++) {
    if (t >= s[i].t && t <= s[i + 1].t) {
      const k = (t - s[i].t) / (s[i + 1].t - s[i].t);
      return { rx: lerp(s[i].rx, s[i + 1].rx, k), rz: lerp(s[i].rz, s[i + 1].rz, k) };
    }
  }
  return s[s.length - 1];
}

export type ArmPose = {
  /** Sideways lift of the upper arm, degrees (0 = hanging straight down). */
  abductionDeg: number;
  /** Sideways angle of the forearm, degrees. Omitted = same as the upper arm (a straight arm);
   * smaller = elbow bent so the forearm hangs closer to vertical (an arm resting over a bag). */
  forearmAbductionDeg?: number;
  /** Elbow bend, forearm swinging forward, degrees. */
  elbowFlexDeg: number;
  /** Whole arm swung forward at the shoulder, degrees (0 = hanging in the body's side plane). */
  shoulderFlexDeg?: number;
};

export type ArmJoints = { shoulder: V3; elbow: V3; wrist: V3; tip: V3; grip: V3 };

/** Joint positions in stature fractions for one arm. side = +1 (left, bag side) or -1. */
export function armJoints(side: 1 | -1, pose: ArmPose): ArmJoints {
  const a = (pose.abductionDeg * Math.PI) / 180;
  const f = (pose.elbowFlexDeg * Math.PI) / 180;
  const shoulder: V3 = [side * SHOULDER.x, SHOULDER.y, SHOULDER.z];
  const a2 = ((pose.forearmAbductionDeg ?? pose.abductionDeg) * Math.PI) / 180;
  const d1raw: V3 = [side * Math.sin(a), -Math.cos(a), 0];
  // Elbow flexion swings the forearm forward (+z) out of its frontal-plane direction.
  const d2raw: V3 = [side * Math.sin(a2) * Math.cos(f), -Math.cos(a2) * Math.cos(f), Math.sin(f)];
  // Shoulder flexion: rotate the whole arm about the x axis, swinging "down" towards +z.
  const fs = ((pose.shoulderFlexDeg ?? 0) * Math.PI) / 180;
  const flex = (d: V3): V3 => [d[0], d[1] * Math.cos(fs) - d[2] * Math.sin(fs), -d[1] * Math.sin(fs) + d[2] * Math.cos(fs)];
  const d1 = flex(d1raw);
  const d2 = flex(d2raw);
  const add = (p: V3, d: V3, s: number): V3 => [p[0] + d[0] * s, p[1] + d[1] * s, p[2] + d[2] * s];
  const elbow = add(shoulder, d1, ARM.upper);
  const wrist = add(elbow, d2, ARM.forearm);
  const tip = add(wrist, d2, ARM.hand);
  const grip = add(wrist, d2, ARM.gripFromWrist);
  return { shoulder, elbow, wrist, tip, grip };
}

/** Sample points along the arm (fractions) with their radius, skipping the part inside the shoulder. */
export function armSamples(j: ArmJoints): ArmSample[] {
  const out: ArmSample[] = [];
  const segs: [V3, V3, number][] = [
    [j.shoulder, j.elbow, 0],
    [j.elbow, j.wrist, 1],
    [j.wrist, j.tip, 2],
  ];
  for (const [a, b, t0] of segs) {
    for (let i = 0; i <= 8; i++) {
      const k = i / 8;
      const t = t0 + k;
      if (t < 0.35) continue; // still inside the shoulder cap / armpit
      const r = armRadiusAt(t);
      const sleeve = t <= SLEEVE_END ? SLEEVE_EASE : 0; // the dress's short sleeve over the upper arm
      out.push({ p: [lerp(a[0], b[0], k), lerp(a[1], b[1], k), lerp(a[2], b[2], k)], r: Math.max(r.rx, Math.min(r.rz, r.rx * 1.6)) + sleeve, t });
    }
  }
  return out;
}

export type ArmSample = { p: V3; r: number; t: number };

/** Axis-aligned box in cm (world). */
export type BoxCm = { min: V3; max: V3 };

export function distanceToBoxCm(p: V3, b: BoxCm): number {
  const dx = Math.max(b.min[0] - p[0], 0, p[0] - b.max[0]);
  const dy = Math.max(b.min[1] - p[1], 0, p[1] - b.max[1]);
  const dz = Math.max(b.min[2] - p[2], 0, p[2] - b.max[2]);
  return Math.hypot(dx, dy, dz);
}

/** Does the arm (all samples up to `maxT`; 3 = fingertips) stay `marginCm` away from the box? */
export function armClearsBox(samples: ArmSample[], statureCm: number, box: BoxCm, marginCm: number, maxT = 3): boolean {
  return samples.every((s) => s.t > maxT || distanceToBoxCm([s.p[0] * statureCm, s.p[1] * statureCm, s.p[2] * statureCm], box) >= s.r * statureCm + marginCm);
}

/**
 * The most natural arm pose (least lifted, then straightest) for which the arm clears the body by
 * `marginCm` and `extra` holds (e.g. "the bag in this hand clears the thigh" / "the arm clears the
 * bag"). Searches upper-arm abduction 4°-65° in 0.5° steps; with `allowElbowBend`, also lets the
 * forearm hang closer to vertical than the upper arm (an arm resting over a deep shoulder bag)
 * instead of sticking straight out. Everything in cm via `statureCm`.
 */
export function solveArm(
  side: 1 | -1,
  statureCm: number,
  opts: { elbowFlexDeg: number; shoulderFlexDeg?: number; allowElbowBend?: boolean; marginCm?: number; maxAbductionDeg?: number; extra?: (joints: ArmJoints, samples: ArmSample[]) => boolean }
): ArmPose {
  const margin = opts.marginCm ?? 0.4;
  // The upper half of the upper arm is anatomically attached at the armpit, so only the arm from
  // mid upper arm down has to clear the body's side.
  const clearsBody = (samples: ArmSample[]) =>
    samples.every((s) => s.t < 0.6 || Math.abs(s.p[0]) * statureCm - s.r * statureCm >= bodyHalfWidthAt(s.p[1]) * statureCm + margin);
  const maxA = opts.maxAbductionDeg ?? 65;
  for (let a = 4; a <= maxA; a += 0.5) {
    // With elbow bend allowed, prefer the forearm hanging close to vertical (resting over a bag).
    const forearms: (number | undefined)[] = [];
    if (opts.allowElbowBend) for (let a2 = 2; a2 < a; a2 += 3) forearms.push(a2);
    forearms.push(undefined);
    for (const a2 of forearms) {
      const pose: ArmPose = { abductionDeg: a, forearmAbductionDeg: a2, elbowFlexDeg: opts.elbowFlexDeg, shoulderFlexDeg: opts.shoulderFlexDeg };
      const j = armJoints(side, pose);
      const samples = armSamples(j);
      if (clearsBody(samples) && (!opts.extra || opts.extra(j, samples))) return pose;
    }
  }
  // Nothing within the limit: report "over the limit" so callers can try another bag position.
  return { abductionDeg: maxA + 1, forearmAbductionDeg: 10, elbowFlexDeg: opts.elbowFlexDeg, shoulderFlexDeg: opts.shoulderFlexDeg };
}

export const STATURE_DEFAULT_CM = 170;
export const STATURE_MIN_CM = 150;
export const STATURE_MAX_CM = 190;
