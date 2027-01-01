/**
 * Verifies the 3D size guide's geometry numerically -- no browser needed.
 *
 *   npx tsx scripts/bag-size/verify.ts
 *
 * Checks:
 *   1. Measurement parsing (real description formats, ambiguous ones rejected).
 *   2. Every generic bag model's body is EXACTLY width × height × depth (±0.01 cm) for a spread of
 *      real catalog sizes, incl. the extremes (2,5 cm clutch depth, 50 cm tote).
 *   3. The mannequin is exactly the chosen height (150/170/190 cm), feet on the floor, normals out.
 *   4. For every shape × carry mode × height: the bag keeps its exact size, sits above the floor,
 *      hangs where the mode says (hand / shoulder / hip) and never intersects the body or arms.
 *   5. Changing the height never changes the bag's size.
 * Exits non-zero on any failure.
 */
import { Box3, Matrix4, Mesh, Quaternion, Vector3 } from "three";
import { createBagModel } from "@/components/product/bag-size-guide/bag-models";
import { createMannequin } from "@/components/product/bag-size-guide/mannequin";
import { computePlacement } from "@/components/product/bag-size-guide/placement";
import { analyzeBagPhoto, photoMatchesSize } from "@/components/product/bag-size-guide/photo-analysis";
import { createPhotoBagModel } from "@/components/product/bag-size-guide/photo-bag-model";
import { HEAD, SHOULDER, armJoints, armRadiusAt, legAt, trunkAt, type ArmPose } from "@/lib/bag-size/anthropometry";
import { getBagSizeSpec, parseMattValue, type BagShape, type CarryMode } from "@/lib/bag-size/spec";
import { BAG_PHOTO_CUTOUTS, bagPhotoCutout } from "@/lib/bag-size/photo-cutouts";
import { existsSync } from "node:fs";
import { join } from "node:path";

let failures = 0;
let checks = 0;
function check(ok: boolean, msg: string) {
  checks++;
  if (!ok) {
    failures++;
    console.error("  FAIL:", msg);
  }
}
const near = (a: number, b: number, tol = 0.01) => Math.abs(a - b) <= tol;

// 1. Parsing -------------------------------------------------------------------------------------
console.log("1. Parsing");
const p1 = parseMattValue("Bredd: 25,5 cm × Höjd: 20 cm × Djup: 6,5 cm");
check(!!p1 && p1.widthCm === 25.5 && p1.heightCm === 20 && p1.depthCm === 6.5, "Bredd/Höjd/Djup with decimal commas");
const same = (v: ReturnType<typeof parseMattValue>, w: number, h: number, d: number) => !!v && v.widthCm === w && v.heightCm === h && v.depthCm === d;
check(same(parseMattValue("Längd 29 cm, Bredd 14 cm, Höjd 21 cm, Handtag 13 cm"), 29, 21, 14), "Längd + Bredd + Höjd -> Längd wide, Bredd deep (Joélle)");
check(same(parseMattValue("Längd 22 cm, Bredd 7 cm, Djup 14 cm"), 22, 14, 7), "Längd + Bredd + Djup -> larger of the two is the height (Noélle Mini)");
check(same(parseMattValue("Längd 22 cm, Bredd 12 cm, Djup 9 cm"), 22, 12, 9), "Längd + Bredd + Djup -> 22 × 12 × 9 (H sminkväska)");
check(parseMattValue("Längd 18 cm, Bredd 25 cm") === null, "Längd + Bredd only: depth unknown -> rejected");
check(parseMattValue("Bredd: 18 cm × Längd: 15 cm") === null, "Bredd + Längd only -> rejected");
check(parseMattValue("Längd 10 cm, Bredd 14 cm, Höjd 21 cm") === null, "Längd shorter than the other sides -> not read as the width");
check(parseMattValue("Bredd: 19 cm × Höjd: 17 cm") === null, "missing depth -> rejected");
check(parseMattValue("Bredd: 20 cm") === null, "width only -> rejected");
check(getBagSizeSpec({ title: "Svea väska", templateSuffix: "vaskor", tags: [], descriptionHtml: "<p>Liten midjeväska i beige quiltat kaviarläder med klaff, guldfärgad CC-logga och kedjebälte i guld.</p><p>Mått: Bredd: 11 cm × Höjd: 7,5 cm × Djup: 2 cm</p>" })?.chain === "gold", "kedjebälte -> gold chain");
const joelle = getBagSizeSpec({ title: "Joélle väska", templateSuffix: "erbjudande-vaskor", tags: [], descriptionHtml: "<p>Material: PU-Läder</p><p>Mått: Längd 29 cm, Bredd 14 cm, Höjd 21 cm, Handtag 13 cm</p><p>Axelrem: Medföljer</p>" });
check(joelle?.shape === "handbag" && joelle.widthCm === 29 && joelle.heightCm === 21 && joelle.depthCm === 14 && joelle.carryModes[0] === "hand", "Joélle: 29 × 21 × 14 handbag (handle drop in the Mått line)");
check(getBagSizeSpec({ title: "Lady Väska", templateSuffix: "erbjudande-vaskor", tags: [], descriptionHtml: "<p>Mått: Längd 18 cm, Bredd 21 cm</p><p>Axelrem: Medföljer</p>" }) === null, "Lady Väska: two measures, no depth -> no guide");
const viaHtml = getBagSizeSpec({
  title: "Ada väska",
  templateSuffix: "vaskor",
  tags: [],
  descriptionHtml: "<p>Svart sadelformad axelväska i mönstrad oblique-jacquard.</p><p>Material: Jacquard<br>Mått: Bredd: 25,5 cm &times; Höjd: 20 cm &times; Djup: 6,5 cm<br>Axelrem: Medföljer</p>",
});
check(viaHtml?.shape === "shoulder" && viaHtml.widthCm === 25.5 && viaHtml.hasStrap, "real description HTML -> shoulder bag 25,5 × 20 × 6,5");
const viaTag = getBagSizeSpec({ templateSuffix: "vaskor", tags: ["3d-matt:29x21x14", "3d-typ:handväska"], descriptionHtml: "<p>Mått: Längd 29 cm, Bredd 14 cm, Höjd 21 cm</p>" });
check(viaTag?.widthCm === 29 && viaTag.heightCm === 21 && viaTag.depthCm === 14 && viaTag.shape === "handbag" && viaTag.source === "tag", "3d-matt / 3d-typ tags override");
{
  // Real descriptions: a flat bag is never shown as a wallet held in the palm if it has a handle or a chain.
  const spec = (prose: string, extra = "") =>
    getBagSizeSpec({ templateSuffix: "vaskor", tags: [], descriptionHtml: `<p>${prose}</p><p>Material: Äkta läder</p><p>Mått: Bredd: 23,5 cm × Höjd: 14 cm × Djup: 3 cm</p>${extra}` });
  const vanja = spec("Liten väska i blå denim med monogrammönster, två framfickor och handtag i naturfärgat läder.");
  check(vanja?.shape === "shoulder" && vanja.carryModes.join() === "shoulder", `flat bag with a handle -> pochette on the shoulder (got ${vanja?.shape} ${vanja?.carryModes})`);
  const woc = spec("Liten plånboksväska i rosa präglat läder med överfall, guldfärgad knapp och tunn kedja.");
  check(woc?.shape === "shoulder" && woc.carryModes[0] === "shoulder" && !woc.carryModes.includes("hand"), `wallet bag on a chain -> worn on the shoulder (got ${woc?.shape} ${woc?.carryModes})`);
  const pouch = spec("Liten necessärformad väska i canvas med dragkedja.");
  check(pouch?.shape === "clutch" && pouch.carryModes.join() === "hand", `zip pouch without strap -> clutch in the hand (got ${pouch?.shape} ${pouch?.carryModes})`);
  const plain = spec("", "<p>Axelrem: Medföljer</p>");
  check(plain?.shape === "shoulder" && plain.carryModes[0] === "shoulder", `flat bag with a strap -> shoulder (got ${plain?.shape} ${plain?.carryModes})`);
  const small = getBagSizeSpec({ templateSuffix: "vaskor", tags: [], descriptionHtml: "<p>Liten väska med överfall, guldfärgat lås, handtag och kedja.</p><p>Mått: Bredd: 21,5 cm × Höjd: 13,5 cm × Djup: 6 cm</p>" });
  check(small?.shape === "handbag" && small.carryModes.join() === "hand,shoulder,crossbody", `handle + chain -> handbag, also on the shoulder (got ${small?.shape} ${small?.carryModes})`);
  const shopping = getBagSizeSpec({ templateSuffix: "vaskor", tags: [], descriptionHtml: "<p>Svart väska i präglat läder. Öppen shoppingmodell med två platta handtag.</p><p>Mått: Bredd: 32 cm × Höjd: 29 cm × Djup: 17 cm</p>" });
  check(shopping?.shape === "tote", `"shoppingmodell" -> tote (got ${shopping?.shape})`);
  // A chain worn alongside a wide strap ("textilrem") is not the strap the bag is shown on.
  check(spec("Rosa axelväska i saffianoläder med kedja, avtagbart litet etui och bred rosa textilrem med text.")?.chain === undefined, "chain + textile strap -> shown on the strap");
  check(woc?.chain === "gold", `wallet bag on a thin chain -> chain strap (got ${woc?.chain})`);
}
check(getBagSizeSpec({ templateSuffix: "armband", tags: [], descriptionHtml: "<p>Mått: Bredd: 2 cm × Höjd: 2 cm × Djup: 1 cm</p>" }) === null, "non-bag products are skipped");
check(getBagSizeSpec({ templateSuffix: "vaskor", tags: [], descriptionHtml: "<p>Mått: Bredd: 250 cm × Höjd: 20 cm × Djup: 6 cm</p>" }) === null, "implausible size rejected");

// 2. Bag models ----------------------------------------------------------------------------------
console.log("2. Bag bodies are exactly W × H × D");
const SHAPES: BagShape[] = ["tote", "handbag", "shoulder", "crossbody", "clutch"];
const SIZES: [number, number, number][] = [
  [25.5, 20, 6.5],
  [19, 11, 2.5],
  [45, 28, 25],
  [50, 29, 22],
  [16, 10, 7.5],
  [42, 35, 18.5],
  [20, 8.5, 8.5],
  [25, 15, 19],
];
function bagBodyBox(shape: BagShape, W: number, H: number, D: number) {
  const m = createBagModel(shape, W, H, D);
  const box = new Box3();
  for (const mesh of m.bodyMeshes) {
    mesh.geometry.computeBoundingBox();
    box.union(mesh.geometry.boundingBox!);
  }
  m.dispose();
  return box;
}
for (const shape of SHAPES) {
  for (const [W, H, D] of SIZES) {
    const box = bagBodyBox(shape, W, H, D);
    const s = box.getSize(new Vector3());
    check(near(s.x, W) && near(s.y, H) && near(s.z, D), `${shape} ${W}×${H}×${D} measured ${s.x.toFixed(3)}×${s.y.toFixed(3)}×${s.z.toFixed(3)}`);
    check(near(box.max.y, 0) && near(box.min.y, -H) && near(box.min.x, -W / 2) && near(box.min.z, -D / 2), `${shape} ${W}×${H}×${D} local frame (top at y=0, centred)`);
  }
}

{
  // Bags made from their own photo: a synthetic studio shot (plain background, soft shadow, a dark
  // bag with a thin strap loop over it and a charm) must give back just the body, in proportion.
  const w = 400;
  const h = 300;
  const data = new Uint8ClampedArray(w * h * 4);
  const set = (x: number, y: number, c: [number, number, number]) => {
    const i = (y * w + x) * 4;
    data[i] = c[0];
    data[i + 1] = c[1];
    data[i + 2] = c[2];
    data[i + 3] = 255;
  };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) set(x, y, [240, 239, 235]);
  // Soft shadow under the bag.
  for (let y = 250; y < 262; y++) for (let x = 90; x < 310; x++) set(x, y, [240 - (262 - y), 239 - (262 - y), 235 - (262 - y)]);
  // Body 200 × 120 px with rounded bottom corners, plus a 4 px strap arching 80 px above it.
  for (let y = 130; y < 250; y++) {
    for (let x = 100; x < 300; x++) {
      const cx = x < 115 ? 115 : x > 285 ? 285 : x;
      const cy = y > 235 ? 235 : y;
      if ((x - cx) ** 2 + (y - cy) ** 2 <= 15 * 15) set(x, y, [40 + ((x * 7 + y * 3) % 9), 32, 28]);
    }
  }
  for (let a = 0; a <= Math.PI; a += 0.002) {
    for (let t = -2; t <= 2; t++) {
      const x = Math.round(200 + (95 + t) * Math.cos(a));
      const y = Math.round(130 - (80 + t) * Math.sin(a));
      set(x, y, [150, 110, 70]);
    }
  }
  for (let y = 250; y < 270; y++) for (let x = 296; x < 299; x++) set(x, y, [200, 170, 90]); // charm string
  const a = analyzeBagPhoto({ width: w, height: h, data });
  check(!!a && Math.abs(a.box.x0 - 100) <= 3 && Math.abs(a.box.x1 - 300) <= 3 && Math.abs(a.box.y0 - 130) <= 3 && Math.abs(a.box.y1 - 250) <= 4, `photo: body found without strap, shadow or charm (box ${a && JSON.stringify(a.box)})`);
  check(!!a && photoMatchesSize(a, 30, 18) && !photoMatchesSize(a, 30, 30), `photo: proportions checked against the real size (aspect ${a?.aspect.toFixed(2)})`);
  check(!!a && !!a.strapColor && Math.abs(a.strapColor[0] - 150) < 20, `photo: strap colour read from the photo (${a?.strapColor})`);
  // A photo-shaped body is exactly W × H × D too, for any outline (rounded, saddle-like, concave).
  const saddle: [number, number][] = [];
  for (let i = 0; i < 90; i++) {
    const t = (i / 90) * Math.PI * 2;
    saddle.push([0.5 + 0.5 * Math.cos(t) * (1 - 0.25 * Math.sin(t) ** 2), 0.5 + 0.5 * Math.sin(t) * (0.8 + 0.2 * Math.cos(2 * t))]);
  }
  const shapes: [string, [number, number][]][] = [["photo outline", a?.outline ?? []], ["saddle outline", saddle]];
  for (const [name, outline] of shapes) {
    if (outline.length < 3) continue;
    for (const [W, H, D] of SIZES) {
      const m = createPhotoBagModel({ outline, texture: null, bodyColor: [60, 50, 40], strapColor: null }, W, H, D);
      const box = new Box3();
      for (const mesh of m.bodyMeshes) {
        mesh.geometry.computeBoundingBox();
        box.union(mesh.geometry.boundingBox!);
      }
      const sz = box.getSize(new Vector3());
      check(near(sz.x, W) && near(sz.y, H) && near(sz.z, D) && near(box.max.y, 0) && near(box.min.x, -W / 2) && near(box.min.z, -D / 2), `${name} ${W}×${H}×${D} measured ${sz.x.toFixed(3)}×${sz.y.toFixed(3)}×${sz.z.toFixed(3)}`);
      const pos = m.bodyMeshes[0].geometry.getAttribute("position");
      let finite = true;
      for (let i = 0; i < pos.count; i++) finite &&= Number.isFinite(pos.getX(i) + pos.getY(i) + pos.getZ(i));
      check(finite, `${name} ${W}×${H}×${D}: geometry finite`);
      m.dispose();
    }
  }
}

{
  // Cut-outs of white bags (transparent background): the alpha channel is the silhouette, and a
  // transparent window inside a handle stays a hole, not part of the body.
  const w = 300;
  const h = 300;
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 120; y < 240; y++) for (let x = 60; x < 240; x++) data.set([236, 234, 230, 255], (y * w + x) * 4);
  for (let y = 40; y < 120; y++) for (let x = 110; x < 190; x++) if (x < 118 || x >= 182 || y < 48) data.set([236, 234, 230, 255], (y * w + x) * 4);
  const a = analyzeBagPhoto({ width: w, height: h, data });
  check(!!a && Math.abs(a.box.y0 - 120) <= 3 && Math.abs(a.box.y1 - 240) <= 3 && Math.abs(a.box.x0 - 60) <= 3 && Math.abs(a.box.x1 - 240) <= 3, `cut-out: white body found below its handle (box ${a && JSON.stringify(a.box)})`);
  // A body-only cut-out (hobo bag with pointed ends) is taken as it is: the narrow ends stay.
  const hobo = new Uint8ClampedArray(w * h * 4);
  for (let y = 40; y < 240; y++) {
    for (let x = 40; x < 260; x++) {
      const t = (x - 40) / 220;
      const top = 40 + 120 * (1 - Math.abs(2 * t - 1) ** 2.2);
      const horn = (t < 0.06 || t > 0.94) || y >= top;
      if (horn) hobo.set([30, 30, 30, 255], (y * w + x) * 4);
    }
  }
  const hb = analyzeBagPhoto({ width: w, height: h, data: hobo }, { bodyOnly: true });
  check(!!hb && hb.box.y0 <= 41 && hb.box.y1 >= 239 && hb.box.x0 <= 41 && hb.box.x1 >= 259, `cut-out: body-only keeps the pointed ends (box ${hb && JSON.stringify(hb.box)})`);
  const base = "https://x.supabase.co/storage/v1/object/public/product-media/";
  for (const [path, file] of Object.entries(BAG_PHOTO_CUTOUTS)) {
    check(existsSync(join(process.cwd(), "public", "bag-3d", `${file.file}.webp`)), `cut-out file for ${file.file} exists`);
    check(bagPhotoCutout(`${base}${path}`)?.url === `/bag-3d/${file.file}.webp` && bagPhotoCutout(`${base}${path}.w960.webp`)?.url === `/bag-3d/${file.file}.webp`, `cut-out found for ${file.file}'s photo`);
  }
  check(bagPhotoCutout(`${base}products/other/photo.png`) === null, "no cut-out for another photo");
}

// 3. Mannequin -----------------------------------------------------------------------------------
console.log("3. Mannequin height and proportions");
const mq = createMannequin();
for (const H of [150, 170, 190]) {
  mq.group.scale.setScalar(H);
  mq.group.updateMatrixWorld(true);
  const box = new Box3().setFromObject(mq.group);
  check(near(box.max.y, H, 0.15), `stature ${H}: top of head at ${box.max.y.toFixed(2)} cm`);
  check(box.min.y >= -0.05 && box.min.y < 0.6, `stature ${H}: feet on the floor (lowest point ${box.min.y.toFixed(2)} cm)`);
  const shoulderW = box.max.x - box.min.x; // arms hang close to the body; includes them
  check(shoulderW > 0.25 * H && shoulderW < 0.36 * H, `stature ${H}: overall width ${shoulderW.toFixed(1)} cm plausible`);
}
mq.group.scale.setScalar(1);
mq.group.updateMatrixWorld(true);
{
  const torso = mq.group.getObjectByName("torso") as Mesh;
  const pos = torso.geometry.getAttribute("position");
  const nor = torso.geometry.getAttribute("normal");
  let frontOut = 0;
  let frontAll = 0;
  for (let i = 0; i < pos.count; i++) {
    if (pos.getZ(i) > 0.04 && Math.abs(pos.getX(i)) < 0.02) {
      frontAll++;
      if (nor.getZ(i) > 0.5) frontOut++;
    }
  }
  check(frontAll > 0 && frontOut / frontAll > 0.95, `torso normals point outwards (${frontOut}/${frontAll})`);
}
mq.dispose();

// 4./5. Placement --------------------------------------------------------------------------------
console.log("4. Placement: exact size, on the body, never through it");

/** Signed "inside" test against the body's analytic volume (cm). */
function insideBody(p: Vector3, H: number, arms: { left: ArmPose; right: ArmPose }): string | null {
  const y = p.y / H;
  const t = trunkAt(y); // torso, or the dress over it
  if (t) {
    const hz = (p.z >= 0 ? t.front : t.back) * H;
    if ((p.x / (t.hw * H)) ** 2 + (p.z / hz) ** 2 < 1) return "torso";
  }
  const l = legAt(y);
  if (l) {
    for (const s of [1, -1]) {
      if (((p.x - s * l.x * H) / (l.rx * H)) ** 2 + ((p.z - l.z * H) / (l.rz * H)) ** 2 < 1) return "leg";
    }
  }
  if (y > HEAD[0].y && y < 1 && (p.x / (0.045 * H)) ** 2 + (p.z / (0.057 * H)) ** 2 < 1) return "head";
  for (const [side, pose] of [[1, arms.left], [-1, arms.right]] as const) {
    const j = armJoints(side, pose);
    const pts = [j.shoulder, j.elbow, j.wrist, j.tip].map((q) => new Vector3(q[0] * H, q[1] * H, q[2] * H));
    for (let seg = 0; seg < 3; seg++) {
      const a = pts[seg];
      const b = pts[seg + 1];
      const ab = b.clone().sub(a);
      const u = Math.max(0, Math.min(1, p.clone().sub(a).dot(ab) / ab.lengthSq()));
      const q = a.clone().addScaledVector(ab, u);
      const r = armRadiusAt(seg + u);
      if (p.distanceTo(q) < Math.min(r.rx, r.rz) * H * 0.98) {
        // The hand legitimately closes around a clutch / handles: only the fingers' segment may touch.
        return seg === 2 ? "hand" : "arm";
      }
    }
  }
  return null;
}

const MODES: CarryMode[] = ["hand", "shoulder", "crossbody"];
for (const shape of SHAPES) {
  for (const [W, Hb, D] of SIZES) {
    for (const mode of MODES) {
      if (mode === "hand" && (shape === "shoulder" || shape === "crossbody")) continue;
      if (mode === "crossbody" && shape === "tote" && W >= 30) continue; // not offered (lib/bag-size/spec.ts)
      const sizes: string[] = [];
      for (const H of [150, 170, 190]) {
        const pl = computePlacement(shape, mode, W, Hb, D, H);
        const model = createBagModel(shape, W, Hb, D);
        const m = new Matrix4().compose(pl.bagPosition, new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), pl.bagRotationY), new Vector3(1, 1, 1));
        const local = new Box3();
        for (const mesh of model.bodyMeshes) {
          mesh.geometry.computeBoundingBox();
          local.union(mesh.geometry.boundingBox!);
        }
        const ls = local.getSize(new Vector3());
        sizes.push(`${ls.x.toFixed(3)}×${ls.y.toFixed(3)}×${ls.z.toFixed(3)}`);
        const world = local.clone().applyMatrix4(m);
        const tag = `${shape} ${W}×${Hb}×${D} ${mode} @${H}cm`;
        check(world.min.y >= 0.5, `${tag}: bag above the floor (bottom ${world.min.y.toFixed(1)} cm)`);
        // Sample the bag body's outer box surface densely and make sure nothing is inside the body.
        let hit: string | null = null;
        const N = 10;
        for (let i = 0; i <= N && !hit; i++) {
          for (let k = 0; k <= N && !hit; k++) {
            for (const face of [0, 1, 2, 3, 4, 5]) {
              const u = i / N;
              const v = k / N;
              const lp = new Vector3(
                face === 0 ? local.min.x : face === 1 ? local.max.x : local.min.x + u * ls.x,
                face === 2 ? local.min.y : face === 3 ? local.max.y : local.min.y + (face < 2 ? u : v) * ls.y,
                face === 4 ? local.min.z : face === 5 ? local.max.z : local.min.z + v * ls.z
              );
              // Shrink 3 % towards the centre: the real body has rounded edges inside the box.
              const c = local.getCenter(new Vector3());
              lp.lerp(c, 0.03);
              const wp = lp.applyMatrix4(m);
              const what = insideBody(wp, H, { left: pl.leftArm, right: pl.rightArm });
              if (what && !(what === "hand" && (mode === "hand" || shape === "clutch"))) hit = `${what} at (${wp.x.toFixed(1)}, ${wp.y.toFixed(1)}, ${wp.z.toFixed(1)})`;
            }
          }
        }
        check(!hit, `${tag}: bag must not intersect the body -- ${hit}`);
        const shoulderY = 0.836 * H;
        if (mode === "hand") {
          const grip = armJoints(1, pl.leftArm).grip[1] * H;
          check(shape === "clutch" ? world.min.y < grip && world.max.y > grip - 8 : world.max.y < grip, `${tag}: bag at the hand (bag ${world.min.y.toFixed(1)}-${world.max.y.toFixed(1)} cm, grip ${grip.toFixed(1)} cm)`);
        }
        if (mode === "shoulder") check(world.max.y < shoulderY - 20 && world.min.x > 0, `${tag}: bag under the shoulder, at the side`);
        // ...and AT the side, not slid round behind the back: its front edge stays forward of the
        // side's midline (z = 0), so at least part of the bag is always beside the hip.
        if (mode === "shoulder") check(world.max.z > 0.9, `${tag}: bag at the side, not behind the body (front edge z ${world.max.z.toFixed(1)} cm)`);
        if (mode === "crossbody") check(world.min.z > 0 && world.max.y <= 0.61 * H, `${tag}: bag in front at the hip`);
        check(pl.straps.every((s) => s.points.every((p) => Number.isFinite(p.x + p.y + p.z))), `${tag}: strap geometry finite`);
        // Straps: continuous, never through the body or the dress, and resting ON the shoulder --
        // never lifting off it in a loop or hanging somewhere beside it.
        for (const st of pl.straps) {
          // Every centimetre along the strap, not just its control points.
          const dense = st.points.flatMap((p, i) => {
            if (i === 0) return [p];
            const a = st.points[i - 1];
            const n = Math.max(1, Math.ceil(a.distanceTo(p)));
            return Array.from({ length: n }, (_, k) => a.clone().lerp(p, (k + 1) / n));
          });
          const inside = dense.map((p) => insideBody(p, H, { left: pl.leftArm, right: pl.rightArm })).find((w) => w === "torso" || w === "leg" || w === "head");
          check(!inside, `${tag}: strap stays outside the body (${inside})`);
          if (mode === "shoulder" || mode === "crossbody") {
            const apex = st.points.reduce((a, b) => (b.y > a.y ? b : a));
            const side = mode === "shoulder" ? 1 : -1;
            const capTop = (SHOULDER.y + SHOULDER.r) * H;
            check(
              apex.y > capTop - 1.5 && apex.y < 0.85 * H && side * apex.x > 0.06 * H && side * apex.x < 0.11 * H,
              `${tag}: strap rests on the ${side === 1 ? "bag-side" : "opposite"} shoulder (apex ${apex.x.toFixed(1)}, ${apex.y.toFixed(1)} cm)`
            );
          }
        }
        model.dispose();
      }
      check(new Set(sizes).size === 1 && near(Number(sizes[0].split("×")[0]), W), `${shape} ${W}×${Hb}×${D} ${mode}: identical bag size at 150/170/190 cm (${sizes.join(" | ")})`);
    }
  }
}

console.log(`\n${checks - failures}/${checks} checks passed`);
if (failures) {
  console.error(`${failures} FAILED`);
  process.exit(1);
}
