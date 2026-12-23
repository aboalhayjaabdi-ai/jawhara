import {
  ACESFilmicToneMapping,
  Box3,
  BufferGeometry,
  CatmullRomCurve3,
  Color,
  DirectionalLight,
  Float32BufferAttribute,
  Group,
  HemisphereLight,
  LineBasicMaterial,
  LineSegments,
  Mesh,
  MeshStandardMaterial,
  PCFSoftShadowMap,
  PerspectiveCamera,
  PlaneGeometry,
  Scene,
  ShadowMaterial,
  Spherical,
  SRGBColorSpace,
  TubeGeometry,
  Vector3,
  WebGLRenderer,
} from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { STATURE_DEFAULT_CM, STATURE_MAX_CM } from "@/lib/bag-size/anthropometry";
import { formatCm, type BagSizeSpec, type CarryMode } from "@/lib/bag-size/spec";
import { createBagModel, type BagModel } from "./bag-models";
import { chainGeometry, flatStrapGeometry, strapRingGeometry } from "./strap-geometry";
import { loadBagPhoto } from "./photo-bag";
import type { BagPhotoSource } from "@/lib/bag-size/photo-cutouts";
import { createPhotoBagModel } from "./photo-bag-model";
import { createMannequin, type Mannequin } from "./mannequin";
import { computePlacement } from "./placement";

export type ViewName = "overview" | "front" | "side" | "back" | "detail";

export const BACKGROUND = "#F0EFEB";

type Label = { el: HTMLDivElement; anchor: Vector3; local: boolean; line?: [Vector3, Vector3] };

/**
 * The whole 3D size guide scene. Plain three.js (no React renderer) so it can be created inside a
 * lazily loaded chunk and fully disposed when the modal closes. 1 scene unit = 1 cm.
 */
export class BagSizeScene {
  private renderer: WebGLRenderer;
  private scene = new Scene();
  private camera: PerspectiveCamera;
  private controls: OrbitControls;
  private mannequin: Mannequin;
  private bag: BagModel;
  private bagPivot = new Group();
  private strapGroup = new Group();
  private dimsGroup = new Group();
  private rulerGroup = new Group();
  private lineMaterial = new LineBasicMaterial({ color: "#000000", depthTest: false, transparent: true, opacity: 0.85 });
  private rulerMaterial = new LineBasicMaterial({ color: "#7a756c", transparent: true, opacity: 0.55 });
  private labels: Label[] = [];
  private rulerLabel: Label;
  private stature = STATURE_DEFAULT_CM;
  private mode: CarryMode;
  private showDims = false;
  private view: ViewName = "overview";
  private raf = 0;
  private layoutPending = false;
  private dirty = true;
  private tween: { from: Vector3; to: Vector3; fromT: Vector3; toT: Vector3; start: number; dur: number } | null = null;
  private resizeObserver: ResizeObserver;
  private reducedMotion: boolean;
  private disposed = false;

  /** True once the bag is shown in its own photo's shape and look (see loadPhoto). */
  photoShown = false;

  constructor(
    private container: HTMLElement,
    private labelLayer: HTMLElement,
    private spec: BagSizeSpec,
    photo?: BagPhotoSource | null
  ) {
    this.mode = spec.carryModes[0];
    this.reducedMotion = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

    this.renderer = new WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.outputColorSpace = SRGBColorSpace;
    this.renderer.toneMapping = ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = PCFSoftShadowMap;
    this.renderer.domElement.style.display = "block";
    this.renderer.domElement.style.width = "100%";
    this.renderer.domElement.style.height = "100%";
    this.renderer.domElement.style.touchAction = "none";
    container.appendChild(this.renderer.domElement);

    this.scene.background = new Color(BACKGROUND);
    this.camera = new PerspectiveCamera(30, 1, 5, 3000);

    // Soft, gallery-like light: sky/ground fill + one shadow-casting key + a gentle rim.
    this.scene.add(new HemisphereLight("#ffffff", "#d9d3c8", 1.55));
    const key = new DirectionalLight("#ffffff", 2.1);
    key.position.set(120, 260, 180);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    key.shadow.camera.left = -110;
    key.shadow.camera.right = 110;
    key.shadow.camera.top = 220;
    key.shadow.camera.bottom = -20;
    key.shadow.camera.near = 50;
    key.shadow.camera.far = 700;
    key.shadow.bias = -0.0004;
    key.shadow.normalBias = 0.4;
    key.shadow.radius = 6;
    this.scene.add(key);
    const rim = new DirectionalLight("#fff8ee", 0.7);
    rim.position.set(-160, 180, -200);
    this.scene.add(rim);

    const floor = new Mesh(new PlaneGeometry(600, 600), new ShadowMaterial({ opacity: 0.13 }));
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    this.scene.add(floor);

    this.mannequin = createMannequin();
    this.scene.add(this.mannequin.group);

    this.bag = createBagModel(spec.shape, spec.widthCm, spec.heightCm, spec.depthCm, { material: spec.material ?? "leather" });
    this.bagPivot.add(this.bag.group);
    this.bagPivot.add(this.dimsGroup);
    this.dimsGroup.visible = this.showDims;
    // The bag is a child of the SCENE, never of the mannequin: changing the height scales the body
    // group only, so the bag keeps its real size by construction.
    this.scene.add(this.bagPivot);
    this.scene.add(this.strapGroup);
    this.scene.add(this.rulerGroup);

    this.buildDimensionLines();
    this.rulerLabel = this.makeLabel("", new Vector3(), false, "ruler");

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.enablePan = false;
    this.controls.minDistance = 35;
    this.controls.maxDistance = 650;
    this.controls.minPolarAngle = 0.15;
    this.controls.maxPolarAngle = Math.PI * 0.56;
    this.controls.rotateSpeed = 0.7;
    this.controls.zoomSpeed = 0.9;
    this.controls.addEventListener("change", () => (this.dirty = true));
    this.controls.addEventListener("start", () => (this.tween = null));

    this.layout();
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(container);
    this.resize();
    this.setView("overview", true);
    this.loop();
    if (photo) void this.loadPhoto(photo);
  }

  /**
   * Swap the generic model for one made from the product's own photo (its silhouette, colours and
   * surface), once that has loaded and been checked against the real width and height. Until then,
   * or if the photo can't be used, the generic model stays.
   */
  private async loadPhoto(source: BagPhotoSource) {
    const { widthCm: W, heightCm: H, depthCm: D } = this.spec;
    const photo = await loadBagPhoto(source.url, W, H, { bodyOnly: source.bodyOnly });
    if (!photo || this.disposed) return;
    const a = photo.analysis;
    const strapColor = source.strapColor ?? a.strapColor;
    const model = createPhotoBagModel({ outline: a.outline, texture: photo.texture, bodyColor: a.bodyColor, strapColor }, W, H, D, {
      material: this.spec.material ?? "leather",
      chain: this.spec.chain,
    });
    this.bagPivot.remove(this.bag.group);
    this.bag.dispose();
    this.bag = model;
    this.bagPivot.add(model.group);
    this.photoShown = true;
    this.layout();
    if (this.view === "detail") this.setView("detail", true);
    this.onChange?.();
  }

  /** Called when something the UI may show changes (the photo model arriving). */
  onChange?: () => void;

  // --- public API ------------------------------------------------------------------------------

  setStature(cm: number) {
    if (cm === this.stature) return;
    this.stature = cm;
    // The camera deliberately stays where it is (full views are framed for the tallest setting), so
    // the body visibly grows/shrinks while the bag stays exactly the same size on screen. Relayout
    // happens in the render loop: at most once per frame however fast the slider moves.
    this.layoutPending = true;
  }

  setCarryMode(mode: CarryMode) {
    if (mode === this.mode) return;
    this.mode = mode;
    this.layout();
    if (this.view === "detail") this.setView("detail");
  }

  setShowDimensions(show: boolean) {
    this.showDims = show;
    this.dimsGroup.visible = show;
    this.dirty = true;
  }

  /** Animate the camera to a preset view. */
  setView(view: ViewName, instant = false) {
    this.view = view;
    const target = new Vector3();
    let dist: number;
    let azimuth = 0;
    let elevation = 0.06;
    if (view === "detail") {
      const box = new Box3().setFromObject(this.bag.group);
      box.getCenter(target);
      const size = box.getSize(new Vector3());
      dist = Math.max(70, this.fitDistance(Math.max(size.y, 22) * 3.1, Math.max(size.x, size.z, 22) * 3.1));
      azimuth = this.bagPivot.rotation.y !== 0 ? Math.PI / 2 - 0.5 : 0.5;
      elevation = 0.12;
    } else {
      // Framed for the tallest model, not the current one: a constant camera keeps the scale
      // comparable between heights. Target sits a little low so the feet clear the view buttons.
      const H = STATURE_MAX_CM;
      target.set(0, H * 0.46, 0);
      dist = this.fitDistance(H * 1.2, 100);
      azimuth = view === "front" ? 0 : view === "side" ? Math.PI / 2 : view === "back" ? Math.PI : 0.55;
      if (view === "overview") elevation = 0.1;
    }
    const pos = new Vector3(Math.sin(azimuth) * Math.cos(elevation), Math.sin(elevation), Math.cos(azimuth) * Math.cos(elevation)).multiplyScalar(dist).add(target);
    if (instant || this.reducedMotion) {
      this.tween = null;
      this.camera.position.copy(pos);
      this.controls.target.copy(target);
      this.controls.update();
    } else {
      this.tween = { from: this.camera.position.clone(), to: pos, fromT: this.controls.target.clone(), toT: target, start: performance.now(), dur: 650 };
    }
    this.dirty = true;
  }

  /** Measured, world-space facts for QA (exposed as data-* attributes by the modal). */
  measure() {
    if (this.layoutPending) {
      this.layoutPending = false;
      this.layout();
    }
    const bagBox = new Box3();
    for (const m of this.bag.bodyMeshes) {
      m.geometry.computeBoundingBox();
      bagBox.union(m.geometry.boundingBox!);
    }
    const local = bagBox.getSize(new Vector3());
    const ws = this.bag.group.getWorldScale(new Vector3());
    const body = new Box3().setFromObject(this.mannequin.group);
    return {
      bagWidthCm: local.x * ws.x,
      bagHeightCm: local.y * ws.y,
      bagDepthCm: local.z * ws.z,
      mannequinHeightCm: body.max.y - Math.min(0, body.min.y),
      mannequinFloorCm: body.min.y,
      bagBottomCm: new Box3().setFromObject(this.bag.group).min.y,
    };
  }

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    this.resizeObserver.disconnect();
    this.controls.dispose();
    this.mannequin.dispose();
    this.bag.dispose();
    this.clearGroup(this.strapGroup);
    this.clearGroup(this.dimsGroup);
    this.clearGroup(this.rulerGroup);
    this.lineMaterial.dispose();
    this.rulerMaterial.dispose();
    this.scene.traverse((o) => {
      if (o instanceof Mesh) {
        o.geometry.dispose();
        (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => m.dispose());
      }
    });
    for (const l of [...this.labels, this.rulerLabel]) l.el.remove();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.renderer.domElement.remove();
  }

  // --- internals -------------------------------------------------------------------------------

  private fitDistance(heightCm: number, widthCm: number) {
    const vfov = (this.camera.fov * Math.PI) / 180;
    const hfov = 2 * Math.atan(Math.tan(vfov / 2) * this.camera.aspect);
    return Math.max(heightCm / 2 / Math.tan(vfov / 2), widthCm / 2 / Math.tan(hfov / 2));
  }

  private layout() {
    const H = this.stature;
    const { widthCm: W, heightCm: Hb, depthCm: D, shape } = this.spec;
    this.mannequin.group.scale.setScalar(H);
    const p = computePlacement(shape, this.mode, W, Hb, D, H);
    this.mannequin.setArms(p.leftArm, p.rightArm);
    this.bagPivot.position.copy(p.bagPosition);
    this.bagPivot.rotation.y = p.bagRotationY;

    this.clearGroup(this.strapGroup);
    // A shaped (photo) body's top isn't flat: straps and handles end on its real top edge.
    const topAt = this.bag.topAt;
    if (topAt) {
      this.bagPivot.updateMatrixWorld(true);
      const inv = this.bag.group.matrixWorld.clone().invert();
      for (const s of p.straps) {
        const n = s.points.length;
        for (const i of new Set([0, 1, n - 2, n - 1])) {
          if (i < 0 || i >= n) continue;
          const local = s.points[i].clone().applyMatrix4(inv);
          if (local.y < -3.5 || local.y > 0.6) continue;
          // The bag only turns about y, so local y is world y.
          s.points[i].y += topAt(local.x) - this.bag.topY;
        }
      }
    }
    // Straps and handles are made of the bag's own leather/fabric; metal rings where a strap
    // meets the bag; a chain strap is a chain.
    const { body, trim, metal } = this.bag.materials;
    for (const s of p.straps) {
      let geometry: BufferGeometry;
      if (s.flat && s.rings && this.spec.chain) {
        const chain = new Mesh(chainGeometry(s.points, s.flat.hint), metal);
        chain.castShadow = true;
        this.strapGroup.add(chain);
        continue;
      } else if (s.flat) {
        geometry = flatStrapGeometry(s.points, s.flat.width, s.flat.thickness, s.flat.hint);
        if (s.rings) {
          for (const end of geometry.userData.ends as { at: Vector3; dir: Vector3; across: Vector3 }[]) {
            const ring = new Mesh(strapRingGeometry(end.at, end.dir, end.across, s.flat.width), metal);
            ring.castShadow = true;
            this.strapGroup.add(ring);
          }
        }
      } else {
        const curve = new CatmullRomCurve3(s.points, false, "centripetal");
        geometry = new TubeGeometry(curve, Math.max(24, s.points.length * 3), s.radius, 10, false);
      }
      // A tote's handles (flat, no rings) are in the trim leather; straps in the bag's own material.
      const mesh = new Mesh(geometry, s.flat && !s.rings ? trim : body);
      mesh.castShadow = true;
      this.strapGroup.add(mesh);
    }
    this.buildRuler();
    this.dirty = true;
  }

  private clearGroup(g: Group) {
    for (const c of [...g.children]) {
      g.remove(c);
      if (c instanceof Mesh || c instanceof LineSegments) c.geometry.dispose();
    }
  }

  private makeLabel(text: string, anchor: Vector3, local: boolean, variant: "dim" | "ruler" = "dim") {
    const el = document.createElement("div");
    el.textContent = text;
    el.className =
      variant === "dim"
        ? "pointer-events-none absolute left-0 top-0 whitespace-nowrap bg-white/90 px-1.5 py-0.5 text-[11px] font-medium tabular-nums tracking-wide text-black shadow-[0_1px_4px_rgba(0,0,0,0.08)]"
        : "pointer-events-none absolute left-0 top-0 whitespace-nowrap text-[11px] font-medium tabular-nums tracking-[0.12em] text-[#6f6a62]";
    el.style.willChange = "transform";
    this.labelLayer.appendChild(el);
    const label: Label = { el, anchor, local };
    return label;
  }

  /** Dimension lines (with end ticks) around the bag body, in the bag's own frame. */
  private buildDimensionLines() {
    const { widthCm: W, heightCm: H, depthCm: D } = this.spec;
    const off = Math.max(2.2, Math.min(4, Math.max(W, H) * 0.12));
    const tick = Math.min(1.4, off * 0.5);
    const segs: number[] = [];
    const seg = (a: Vector3, b: Vector3) => segs.push(a.x, a.y, a.z, b.x, b.y, b.z);
    const front = D / 2;
    // Width: under the bag, at the front.
    const wy = -H - off;
    seg(new Vector3(-W / 2, wy, front), new Vector3(W / 2, wy, front));
    seg(new Vector3(-W / 2, wy - tick, front), new Vector3(-W / 2, wy + tick, front));
    seg(new Vector3(W / 2, wy - tick, front), new Vector3(W / 2, wy + tick, front));
    // Height: beside the bag (outer edge), at the front.
    const hx = W / 2 + off;
    seg(new Vector3(hx, -H, front), new Vector3(hx, 0, front));
    seg(new Vector3(hx - tick, -H, front), new Vector3(hx + tick, -H, front));
    seg(new Vector3(hx - tick, 0, front), new Vector3(hx + tick, 0, front));
    // Depth: under the bag on the same side as the height line.
    seg(new Vector3(hx, wy, -D / 2), new Vector3(hx, wy, D / 2));
    seg(new Vector3(hx - tick, wy, -D / 2), new Vector3(hx + tick, wy, -D / 2));
    seg(new Vector3(hx - tick, wy, D / 2), new Vector3(hx + tick, wy, D / 2));
    const g = new BufferGeometry();
    g.setAttribute("position", new Float32BufferAttribute(segs, 3));
    const lines = new LineSegments(g, this.lineMaterial);
    lines.renderOrder = 10;
    this.dimsGroup.add(lines);
    const lw = this.makeLabel(`B ${formatCm(W)}`, new Vector3(0, wy, front), true);
    lw.line = [new Vector3(-W / 2, wy, front), new Vector3(W / 2, wy, front)];
    const lh = this.makeLabel(`H ${formatCm(H)}`, new Vector3(hx, -H / 2, front), true);
    lh.line = [new Vector3(hx, -H, front), new Vector3(hx, 0, front)];
    const ld = this.makeLabel(`D ${formatCm(D)}`, new Vector3(hx, wy, 0), true);
    ld.line = [new Vector3(hx, wy, -D / 2), new Vector3(hx, wy, D / 2)];
    this.labels.push(lh, lw, ld);
  }

  /** A slim height scale beside the mannequin (10 cm ticks), so the body's height reads at a glance. */
  private buildRuler() {
    this.clearGroup(this.rulerGroup);
    const H = this.stature;
    const x = -(0.2 * H + 16);
    const segs: number[] = [x, 0, 0, x, H, 0];
    for (let y = 0; y <= H; y += 10) {
      const len = y % 50 === 0 ? 3 : 1.6;
      segs.push(x, y, 0, x + len, y, 0);
    }
    segs.push(x - 2, H, 0, x + 5, H, 0);
    const g = new BufferGeometry();
    g.setAttribute("position", new Float32BufferAttribute(segs, 3));
    this.rulerGroup.add(new LineSegments(g, this.rulerMaterial));
    this.rulerLabel.anchor.set(x, H + 4.5, 0);
    this.rulerLabel.el.textContent = `${Math.round(H)} cm`;
  }

  private resize() {
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.dirty = true;
  }

  private updateLabels() {
    const w = this.container.clientWidth;
    const h = this.container.clientHeight;
    const tmp = new Vector3();
    const toScreen = (p: Vector3) => {
      const v = this.bagPivot.localToWorld(p.clone()).project(this.camera);
      return [((v.x + 1) / 2) * w, ((1 - v.y) / 2) * h];
    };
    const place = (l: Label, visible: boolean) => {
      // A dimension seen (nearly) end-on -- e.g. the width when the bag is viewed from its edge --
      // collapses on screen: its label would only sit on top of the others, so hide it until the
      // line is at least ~40 % of its true length (compared with the same length laid flat to the
      // camera at the same spot) and a readable number of pixels.
      if (visible && l.line) {
        const [a, b] = l.line.map(toScreen);
        const projected = Math.hypot(a[0] - b[0], a[1] - b[1]);
        const len = l.line[0].distanceTo(l.line[1]);
        const mid = this.bagPivot.localToWorld(l.line[0].clone().lerp(l.line[1], 0.5));
        const up = new Vector3(0, 1, 0).applyQuaternion(this.camera.quaternion).multiplyScalar(len);
        const p0 = mid.clone().project(this.camera);
        const p1 = mid.clone().add(up).project(this.camera);
        const reference = Math.hypot(((p1.x - p0.x) / 2) * w, ((p1.y - p0.y) / 2) * h);
        if (projected < reference * 0.4 || projected < 14) visible = false;
      }
      if (!visible) {
        l.el.style.visibility = "hidden";
        return;
      }
      tmp.copy(l.anchor);
      if (l.local) this.bagPivot.localToWorld(tmp);
      tmp.project(this.camera);
      const off = tmp.z > 1 || tmp.x < -1.2 || tmp.x > 1.2 || tmp.y < -1.2 || tmp.y > 1.2;
      l.el.style.visibility = off ? "hidden" : "visible";
      const x = ((tmp.x + 1) / 2) * w;
      const y = ((1 - tmp.y) / 2) * h;
      l.el.style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%)`;
    };
    for (const l of this.labels) place(l, this.showDims);
    place(this.rulerLabel, true);
    // Never let two labels sit on top of each other: keep the first (H, then B, then D).
    const kept: DOMRect[] = [];
    for (const l of [this.rulerLabel, ...this.labels]) {
      if (l.el.style.visibility === "hidden") continue;
      const r = l.el.getBoundingClientRect();
      if (kept.some((k) => r.left < k.right + 2 && r.right > k.left - 2 && r.top < k.bottom + 2 && r.bottom > k.top - 2)) l.el.style.visibility = "hidden";
      else kept.push(r);
    }
  }

  private loop = () => {
    if (this.disposed) return;
    this.raf = requestAnimationFrame(this.loop);
    if (this.tween) {
      const k = Math.min(1, (performance.now() - this.tween.start) / this.tween.dur);
      const e = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
      // Orbit around the target in spherical coordinates (shortest way round), so e.g. front ->
      // back swings around the mannequin instead of flying through it.
      const target = this.tween.fromT.clone().lerp(this.tween.toT, e);
      const a = new Spherical().setFromVector3(this.tween.from.clone().sub(this.tween.fromT));
      const b = new Spherical().setFromVector3(this.tween.to.clone().sub(this.tween.toT));
      let dTheta = b.theta - a.theta;
      if (dTheta > Math.PI) dTheta -= Math.PI * 2;
      if (dTheta < -Math.PI) dTheta += Math.PI * 2;
      const sph = new Spherical(a.radius + (b.radius - a.radius) * e, a.phi + (b.phi - a.phi) * e, a.theta + dTheta * e);
      this.camera.position.setFromSpherical(sph).add(target);
      this.controls.target.copy(target);
      if (k >= 1) this.tween = null;
      this.dirty = true;
    }
    if (this.layoutPending) {
      this.layoutPending = false;
      this.layout();
    }
    const moved = this.controls.update();
    if (moved || this.dirty) {
      this.dirty = false;
      this.renderer.render(this.scene, this.camera);
      this.updateLabels();
    }
  };
}
