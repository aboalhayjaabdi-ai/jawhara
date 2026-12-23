import { BufferGeometry, CatmullRomCurve3, Float32BufferAttribute, Matrix4, TorusGeometry, Vector3 } from "three";

/**
 * A flat strap (leather strap, webbing handle) along a polyline: a slim rounded-rectangle section
 * swept along a smooth curve with a rotation-minimising frame, so it lies flat and never twists on
 * its own. `hint` is the direction the strap's width runs at its start (e.g. sideways across the
 * shoulder). UVs are in cm (u along the strap, v across), for the bag's tiled surface textures.
 */
export function flatStrapGeometry(points: Vector3[], width: number, thickness: number, hint: Vector3): BufferGeometry {
  const curve = new CatmullRomCurve3(points, false, "centripetal");
  const length = curve.getLength();
  const n = Math.max(24, Math.ceil(length / 1.2));
  const P: Vector3[] = [];
  const T: Vector3[] = [];
  for (let i = 0; i <= n; i++) {
    P.push(curve.getPointAt(i / n));
    T.push(curve.getTangentAt(i / n).normalize());
  }
  // Rotation-minimising frame (double reflection, Wang et al. 2008).
  const Wd: Vector3[] = [];
  let w = hint.clone().addScaledVector(T[0], -hint.dot(T[0]));
  if (w.lengthSq() < 1e-6) w = new Vector3(0, 1, 0).cross(T[0]);
  Wd.push(w.normalize());
  for (let i = 0; i < n; i++) {
    const v1 = P[i + 1].clone().sub(P[i]);
    const c1 = v1.dot(v1) || 1e-9;
    const wL = Wd[i].clone().addScaledVector(v1, (-2 / c1) * v1.dot(Wd[i]));
    const tL = T[i].clone().addScaledVector(v1, (-2 / c1) * v1.dot(T[i]));
    const v2 = T[i + 1].clone().sub(tL);
    const c2 = v2.dot(v2) || 1e-9;
    Wd.push(wL.addScaledVector(v2, (-2 / c2) * v2.dot(wL)).normalize());
  }

  // Section: a rounded rectangle, width × thickness, as (across, through) offsets.
  const hw = width / 2;
  const ht = thickness / 2;
  const r = ht * 0.9;
  const section: [number, number][] = [];
  const arc = (cx: number, cy: number, a0: number) => {
    for (let k = 0; k <= 3; k++) {
      const a = a0 + (k / 3) * (Math.PI / 2);
      section.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
    }
  };
  arc(hw - r, ht - r, 0);
  arc(-(hw - r), ht - r, Math.PI / 2);
  arc(-(hw - r), -(ht - r), Math.PI);
  arc(hw - r, -(ht - r), (3 * Math.PI) / 2);
  section.push(section[0]);

  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const m = section.length;
  let s = 0;
  for (let i = 0; i <= n; i++) {
    if (i > 0) s += P[i].distanceTo(P[i - 1]);
    const across = Wd[i];
    const through = T[i].clone().cross(across).normalize();
    let perim = 0;
    section.forEach(([a, b], k) => {
      if (k > 0) perim += Math.hypot(a - section[k - 1][0], b - section[k - 1][1]);
      const p = P[i].clone().addScaledVector(across, a).addScaledVector(through, b);
      pos.push(p.x, p.y, p.z);
      uv.push(s, perim);
    });
  }
  for (let i = 0; i < n; i++) {
    for (let k = 0; k < m - 1; k++) {
      const a = i * m + k;
      const b = a + 1;
      const c = a + m;
      const d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new Float32BufferAttribute(pos, 3));
  g.setAttribute("uv", new Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  // Make sure the normals face out of the section (the winding depends on the frame's handedness).
  const nor = g.getAttribute("normal");
  const probe = new Vector3(nor.getX(0), nor.getY(0), nor.getZ(0));
  const out = new Vector3(pos[0] - P[0].x, pos[1] - P[0].y, pos[2] - P[0].z);
  if (probe.dot(out) < 0) {
    for (let i = 0; i < idx.length; i += 3) [idx[i + 1], idx[i + 2]] = [idx[i + 2], idx[i + 1]];
    g.setIndex(idx);
    g.computeVertexNormals();
  }
  g.userData.ends = [
    { at: P[0], dir: T[0].clone(), across: Wd[0].clone() },
    { at: P[n], dir: T[n].clone().negate(), across: Wd[n].clone() },
  ];
  return g;
}

/**
 * A metal ring where a strap meets the bag: the strap runs through it, so the ring's plane holds
 * the strap's direction (`dir`, pointing away from the bag) and its width (`across`).
 */
export function strapRingGeometry(at: Vector3, dir: Vector3, across: Vector3, strapWidth: number): BufferGeometry {
  const R = strapWidth * 0.62;
  const g = new TorusGeometry(R, 0.17, 8, 28);
  const x = dir.clone().normalize();
  const y = across.clone().addScaledVector(x, -across.dot(x)).normalize();
  const z = x.clone().cross(y);
  g.applyMatrix4(new Matrix4().makeBasis(x, y, z));
  g.translate(at.x + x.x * R * 0.55, at.y + x.y * R * 0.55, at.z + x.z * R * 0.55);
  return g;
}

/**
 * A metal chain along a polyline (a chain strap): oval links, each turned a quarter turn from the
 * last, as one merged geometry. Uses the same rotation-minimising frame idea as the flat strap, so
 * the links don't spin round the chain.
 */
export function chainGeometry(points: Vector3[], hint: Vector3, linkLength = 1.15, wire = 0.11): BufferGeometry {
  const curve = new CatmullRomCurve3(points, false, "centripetal");
  const length = curve.getLength();
  const pitch = linkLength * 0.74; // links overlap where they interlock
  const count = Math.max(2, Math.floor(length / pitch));
  const R = linkLength / 2 / 1.3 - wire / 2;
  const link = new TorusGeometry(R, wire, 6, 14);
  link.scale(1.3, 1, 1); // oval along its own x
  link.deleteAttribute("uv");
  const parts: BufferGeometry[] = [];
  let side = hint.clone();
  for (let i = 0; i < count; i++) {
    const t = (i + 0.5) / count;
    const at = curve.getPointAt(t);
    const x = curve.getTangentAt(t).normalize();
    side = side.addScaledVector(x, -side.dot(x));
    if (side.lengthSq() < 1e-6) side = new Vector3(0, 1, 0).cross(x);
    side.normalize();
    const up = x.clone().cross(side);
    // Alternate links lie in the two planes through the chain's direction.
    const y = i % 2 === 0 ? side : up;
    const z = x.clone().cross(y);
    const g = link.clone();
    g.applyMatrix4(new Matrix4().makeBasis(x, y, z).setPosition(at));
    parts.push(g);
  }
  link.dispose();
  // Merge by hand (positions, normals, indices): no extra import for a simple, uniform mesh.
  const pos: number[] = [];
  const nor: number[] = [];
  const idx: number[] = [];
  let offset = 0;
  for (const g of parts) {
    const p = g.getAttribute("position");
    const nn = g.getAttribute("normal");
    for (let i = 0; i < p.count; i++) {
      pos.push(p.getX(i), p.getY(i), p.getZ(i));
      nor.push(nn.getX(i), nn.getY(i), nn.getZ(i));
    }
    const index = g.getIndex()!;
    for (let i = 0; i < index.count; i++) idx.push(index.getX(i) + offset);
    offset += p.count;
    g.dispose();
  }
  const out = new BufferGeometry();
  out.setAttribute("position", new Float32BufferAttribute(pos, 3));
  out.setAttribute("normal", new Float32BufferAttribute(nor, 3));
  out.setIndex(idx);
  out.userData.ends = [
    { at: curve.getPointAt(0), dir: curve.getTangentAt(0).normalize(), across: hint.clone() },
    { at: curve.getPointAt(1), dir: curve.getTangentAt(1).normalize().negate(), across: hint.clone() },
  ];
  return out;
}
