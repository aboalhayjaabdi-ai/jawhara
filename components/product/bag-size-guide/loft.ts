import { BufferGeometry, Float32BufferAttribute, Vector3 } from "three";

/**
 * A smooth tube through a list of elliptical cross-sections ("loft") -- the building block for
 * every body part of the mannequin. Centres and radii are interpolated with Catmull-Rom so a
 * handful of anthropometric stations becomes a smooth, organic surface; both ends can be closed
 * with a dome so limbs and the head have rounded ends instead of flat cuts.
 *
 * Each station's ellipse lies in the plane perpendicular to the path. Its axes: `side` = world X
 * projected onto that plane (world Z when the path runs along X), and `up` = tangent × side.
 * `ra` is the radius along +up, `rb` along -up (lets the torso bulge more at the front than the
 * back, or the other way round), `rx` along side.
 */
export type LoftStation = { c: Vector3; rx: number; ra: number; rb: number };

function catmull(p0: number, p1: number, p2: number, p3: number, t: number) {
  const t2 = t * t;
  const t3 = t2 * t;
  return 0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3);
}

function sampleStations(st: LoftStation[], subdiv: number): LoftStation[] {
  if (st.length < 2) return st;
  const out: LoftStation[] = [];
  const at = (i: number) => st[Math.max(0, Math.min(st.length - 1, i))];
  for (let i = 0; i < st.length - 1; i++) {
    const p0 = at(i - 1);
    const p1 = at(i);
    const p2 = at(i + 1);
    const p3 = at(i + 2);
    for (let k = 0; k < subdiv; k++) {
      const t = k / subdiv;
      out.push({
        c: new Vector3(catmull(p0.c.x, p1.c.x, p2.c.x, p3.c.x, t), catmull(p0.c.y, p1.c.y, p2.c.y, p3.c.y, t), catmull(p0.c.z, p1.c.z, p2.c.z, p3.c.z, t)),
        rx: Math.max(0, catmull(p0.rx, p1.rx, p2.rx, p3.rx, t)),
        ra: Math.max(0, catmull(p0.ra, p1.ra, p2.ra, p3.ra, t)),
        rb: Math.max(0, catmull(p0.rb, p1.rb, p2.rb, p3.rb, t)),
      });
    }
  }
  out.push(st[st.length - 1]);
  return out;
}

const X = new Vector3(1, 0, 0);
const Z = new Vector3(0, 0, 1);

function frame(tangent: Vector3): { side: Vector3; up: Vector3 } {
  const ref = Math.abs(tangent.dot(X)) > 0.95 ? Z : X;
  const side = ref.clone().sub(tangent.clone().multiplyScalar(ref.dot(tangent))).normalize();
  const up = new Vector3().crossVectors(tangent, side).normalize();
  return { side, up };
}

export function loftGeometry(
  stations: LoftStation[],
  opts: { radial?: number; subdiv?: number; capStart?: number | false; capEnd?: number | false; capSteps?: number } = {}
): BufferGeometry {
  const radial = opts.radial ?? 32;
  const capSteps = opts.capSteps ?? 6;
  const rings = sampleStations(stations, opts.subdiv ?? 5);

  const tangents = rings.map((_, i) => {
    const a = rings[Math.max(0, i - 1)].c;
    const b = rings[Math.min(rings.length - 1, i + 1)].c;
    return b.clone().sub(a).normalize();
  });

  // Dome caps: extra, shrinking rings beyond each end along the end tangent.
  type Ring = { c: Vector3; rx: number; ra: number; rb: number; t: Vector3 };
  const all: Ring[] = rings.map((r, i) => ({ ...r, t: tangents[i] }));
  let startTip: Vector3 | null = null;
  let endTip: Vector3 | null = null;
  const capLen = (r: LoftStation, len: number | false | undefined) => (len === false ? 0 : len ?? Math.min(r.rx, (r.ra + r.rb) / 2));
  const startLen = capLen(rings[0], opts.capStart);
  if (startLen > 0) {
    const r0 = all[0];
    const pre: Ring[] = [];
    for (let k = capSteps - 1; k >= 1; k--) {
      const phi = (k / capSteps) * (Math.PI / 2);
      pre.push({ c: r0.c.clone().addScaledVector(r0.t, -startLen * Math.sin(phi)), rx: r0.rx * Math.cos(phi), ra: r0.ra * Math.cos(phi), rb: r0.rb * Math.cos(phi), t: r0.t });
    }
    startTip = r0.c.clone().addScaledVector(r0.t, -startLen);
    all.unshift(...pre);
  }
  const endLen = capLen(rings[rings.length - 1], opts.capEnd);
  if (endLen > 0) {
    const rN = all[all.length - 1];
    for (let k = 1; k < capSteps; k++) {
      const phi = (k / capSteps) * (Math.PI / 2);
      all.push({ c: rN.c.clone().addScaledVector(rN.t, endLen * Math.sin(phi)), rx: rN.rx * Math.cos(phi), ra: rN.ra * Math.cos(phi), rb: rN.rb * Math.cos(phi), t: rN.t });
    }
    endTip = rN.c.clone().addScaledVector(rN.t, endLen);
  }

  const pos: number[] = [];
  for (const r of all) {
    const { side, up } = frame(r.t);
    for (let j = 0; j < radial; j++) {
      const th = (j / radial) * Math.PI * 2;
      const s = Math.sin(th);
      const p = r.c
        .clone()
        .addScaledVector(side, r.rx * Math.cos(th))
        .addScaledVector(up, (s >= 0 ? r.ra : r.rb) * s);
      pos.push(p.x, p.y, p.z);
    }
  }
  const idx: number[] = [];
  for (let i = 0; i < all.length - 1; i++) {
    for (let j = 0; j < radial; j++) {
      const a = i * radial + j;
      const b = i * radial + ((j + 1) % radial);
      const c = (i + 1) * radial + j;
      const d = (i + 1) * radial + ((j + 1) % radial);
      idx.push(a, b, c, b, d, c);
    }
  }
  if (startTip) {
    const tip = pos.length / 3;
    pos.push(startTip.x, startTip.y, startTip.z);
    for (let j = 0; j < radial; j++) idx.push(tip, (j + 1) % radial, j);
  }
  if (endTip) {
    const tip = pos.length / 3;
    pos.push(endTip.x, endTip.y, endTip.z);
    const base = (all.length - 1) * radial;
    for (let j = 0; j < radial; j++) idx.push(tip, base + j, base + ((j + 1) % radial));
  }

  const g = new BufferGeometry();
  g.setAttribute("position", new Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}
