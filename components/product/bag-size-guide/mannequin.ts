import { DoubleSide, Group, Mesh, MeshStandardMaterial, SphereGeometry, Vector3, type BufferGeometry } from "three";
import { loftGeometry, type LoftStation } from "./loft";
import {
  ARM_RADII,
  DRESS,
  FOOT,
  FOOT_X_OFFSET,
  HEAD,
  HEAD_TOP,
  HEAD_Z,
  LEG,
  NECK,
  SHOULDER,
  SLEEVE_EASE,
  SLEEVE_END,
  TORSO,
  armJoints,
  armRadiusAt,
  type ArmPose,
  type V3,
} from "@/lib/bag-size/anthropometry";

/**
 * Neutral, featureless female mannequin, built entirely from code (no model files) out of
 * lib/bag-size/anthropometry.ts's stature-relative proportions. Its geometry lives in "stature
 * units" (1.0 = full height); the scene sets `group.scale` to the chosen height in cm, so changing
 * the height scales the body -- and only the body.
 *
 * Deliberately a dress-form/mannequin look: one matte, uniform material, no face, skin or hair,
 * dressed in a plain grey, fitted knee-length dress with a round neck and short sleeves (its shape lives in anthropometry.ts, so the
 * placement maths knows about it too).
 */

const v = (p: V3) => new Vector3(p[0], p[1], p[2]);

/** Torso-like loft going upwards: `ra` (tangent x side) points backwards (-z) for an upward path. */
function verticalLoft(stations: { y: number; hw: number; front: number; back: number }[], z = 0, capStart?: number | false, capEnd?: number | false) {
  const st: LoftStation[] = stations.map((s) => ({ c: new Vector3(0, s.y, z), rx: s.hw, ra: s.back, rb: s.front }));
  return loftGeometry(st, { radial: 40, subdiv: 5, capStart, capEnd });
}

function legGeometry(side: 1 | -1) {
  // Path runs downwards, so `up` = (-y) x (+x) = +z: ra = front, rb = back.
  const st: LoftStation[] = LEG.map((s) => ({ c: new Vector3(side * s.x, s.y, s.z), rx: s.rx, ra: s.rz, rb: s.rz }));
  return loftGeometry(st, { radial: 32, subdiv: 4, capStart: 0.02, capEnd: 0.012 });
}

function footGeometry(side: 1 | -1) {
  const x = side * (LEG[LEG.length - 1].x + FOOT_X_OFFSET);
  // Path along +z: up = z x x = +y, so ra = upper half, rb = lower half (flatter sole).
  const st: LoftStation[] = FOOT.map((s) => ({ c: new Vector3(x, s.y, s.z), rx: s.rx, ra: s.ry, rb: s.ry * 0.92 }));
  return loftGeometry(st, { radial: 28, subdiv: 4, capStart: 0.012, capEnd: 0.014 });
}

/** Arm loft through shoulder -> elbow -> wrist -> fingertip, with the anthropometric radii. */
export function armGeometry(side: 1 | -1, pose: ArmPose): BufferGeometry {
  const j = armJoints(side, pose);
  const pts = [v(j.shoulder), v(j.elbow), v(j.wrist), v(j.tip)];
  const at = (t: number) => {
    const i = Math.min(2, Math.floor(t));
    return pts[i].clone().lerp(pts[i + 1], t - i);
  };
  // Path runs (mostly) downwards: up = +z-ish, so ra/rb = front-back radius.
  const st: LoftStation[] = ARM_RADII.filter((r) => r.t < 3).map((r) => ({ c: at(r.t), rx: r.rx, ra: r.rz, rb: r.rz }));
  return loftGeometry(st, { radial: 24, subdiv: 4, capStart: 0.02, capEnd: 0.016 });
}

/** The dress's short sleeve: a slightly wider tube over the top of the arm, open at its hem. */
export function sleeveGeometry(side: 1 | -1, pose: ArmPose): BufferGeometry {
  const j = armJoints(side, pose);
  const a = v(j.shoulder);
  const b = v(j.elbow);
  const st: LoftStation[] = [0, 0.12, 0.25, SLEEVE_END - 0.04, SLEEVE_END].map((t) => {
    const r = armRadiusAt(t);
    // A touch of flare towards the hem, like a real cap sleeve.
    const ease = SLEEVE_EASE * (t >= SLEEVE_END - 0.05 ? 1.25 : 1);
    return { c: a.clone().lerp(b, t), rx: r.rx + ease, ra: r.rz + ease, rb: r.rz + ease };
  });
  return loftGeometry(st, { radial: 24, subdiv: 3, capStart: false, capEnd: false });
}

export type Mannequin = {
  group: Group;
  setArms(left: ArmPose, right: ArmPose): void;
  dispose(): void;
};

export function createMannequin(material?: MeshStandardMaterial): Mannequin {
  const mat = material ?? new MeshStandardMaterial({ color: "#dcd7cf", roughness: 0.82, metalness: 0 });
  // Matte jersey grey; double-sided so the neckline, sleeve hems and hem read as fabric edges.
  const dressMat = new MeshStandardMaterial({ color: "#8f8c88", roughness: 0.92, metalness: 0, side: DoubleSide });
  const group = new Group();
  group.name = "mannequin";

  const add = (g: BufferGeometry, name: string) => {
    const m = new Mesh(g, mat);
    m.name = name;
    m.castShadow = true;
    m.receiveShadow = true;
    group.add(m);
    return m;
  };

  add(verticalLoft(TORSO, 0, 0.012, 0.004), "torso");
  const dress = new Mesh(verticalLoft(DRESS, 0, false, false), dressMat);
  dress.name = "dress";
  dress.castShadow = true;
  dress.receiveShadow = true;
  group.add(dress);
  add(
    loftGeometry(
      [
        { c: new Vector3(0, NECK.yBottom, NECK.z), rx: NECK.hw * 1.15, ra: NECK.back * 1.1, rb: NECK.front * 1.05 },
        { c: new Vector3(0, (NECK.yBottom + NECK.yTop) / 2, NECK.z), rx: NECK.hw, ra: NECK.back, rb: NECK.front },
        { c: new Vector3(0, NECK.yTop, NECK.z + 0.004), rx: NECK.hw * 0.95, ra: NECK.back * 0.95, rb: NECK.front * 0.95 },
      ],
      { radial: 28, subdiv: 3, capStart: false, capEnd: false }
    ),
    "neck"
  );
  add(verticalLoft(HEAD, HEAD_Z, 0.008, HEAD_TOP - HEAD[HEAD.length - 1].y), "head");
  for (const side of [1, -1] as const) {
    add(legGeometry(side), side === 1 ? "leg-left" : "leg-right");
    add(footGeometry(side), side === 1 ? "foot-left" : "foot-right");
    // The shoulder caps are covered by the dress (its sleeves start here).
    const cap = add(new SphereGeometry(SHOULDER.r, 28, 20), side === 1 ? "shoulder-left" : "shoulder-right");
    cap.material = dressMat;
    cap.position.set(side * SHOULDER.x, SHOULDER.y, SHOULDER.z);
  }

  const armLeft = add(armGeometry(1, { abductionDeg: 6, elbowFlexDeg: 4 }), "arm-left");
  const armRight = add(armGeometry(-1, { abductionDeg: 6, elbowFlexDeg: 4 }), "arm-right");
  const sleeve = (side: 1 | -1) => {
    const m = new Mesh(sleeveGeometry(side, { abductionDeg: 6, elbowFlexDeg: 4 }), dressMat);
    m.name = side === 1 ? "sleeve-left" : "sleeve-right";
    m.castShadow = true;
    m.receiveShadow = true;
    group.add(m);
    return m;
  };
  const sleeveLeft = sleeve(1);
  const sleeveRight = sleeve(-1);
  let lastKey = "";

  return {
    group,
    setArms(left, right) {
      const key = JSON.stringify([left, right]);
      if (key === lastKey) return;
      lastKey = key;
      armLeft.geometry.dispose();
      armLeft.geometry = armGeometry(1, left);
      armRight.geometry.dispose();
      armRight.geometry = armGeometry(-1, right);
      sleeveLeft.geometry.dispose();
      sleeveLeft.geometry = sleeveGeometry(1, left);
      sleeveRight.geometry.dispose();
      sleeveRight.geometry = sleeveGeometry(-1, right);
    },
    dispose() {
      group.traverse((o) => {
        if (o instanceof Mesh) o.geometry.dispose();
      });
      if (!material) mat.dispose();
      dressMat.dispose();
    },
  };
}
