/**
 * Reads a bag's own product photo: where the bag BODY is (its silhouette, without straps, chains,
 * handles or hanging charms) and what colour its strap is. Pure pixel maths on an RGBA buffer -- no
 * DOM, no three.js -- so it runs the same in the browser and in Node (scripts/bag-size).
 *
 * The photos are studio shots straight from the front on a plain light background (or a transparent
 * PNG). The body is found by flooding the background in from the photo's edges, opening the result
 * (which removes everything thinner than a few percent of the photo: straps, chains, handle loops),
 * keeping the largest piece and trimming narrow bits that stick out at the top/bottom/sides (handle
 * posts, charms). Callers must check the result against the bag's real proportions: a photo taken
 * at an angle or of a bag on a busy background is rejected rather than trusted.
 */

export type Rgba = { width: number; height: number; data: Uint8ClampedArray | Uint8Array };

export type PhotoAnalysis = {
  /** Size of the analysed buffer. */
  width: number;
  height: number;
  /** The bag body's bounding box in the buffer (pixels, inclusive-exclusive). */
  box: { x0: number; y0: number; x1: number; y1: number };
  /** Body mask over the whole buffer (1 = bag body), holes filled. */
  mask: Uint8Array;
  /** Body outline, counter-clockwise, normalised to its bounding box: x 0..1 left->right, y 0..1 bottom->top. */
  outline: [number, number][];
  /** Body height / width in the photo. */
  aspect: number;
  /** Median colour of the body and of the straps/handles cut off it (sRGB 0..255), if any. */
  bodyColor: [number, number, number];
  strapColor: [number, number, number] | null;
};

const idx = (x: number, y: number, w: number) => y * w + x;

/** Chamfer (3-4) distance, in pixels, from every pixel to the nearest pixel where `src` is 0. */
function distanceInside(src: Uint8Array, w: number, h: number): Float32Array {
  const INF = 1e9;
  const d = new Float32Array(w * h);
  for (let i = 0; i < d.length; i++) d[i] = src[i] ? INF : 0;
  const a = 1;
  const b = Math.SQRT2;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = idx(x, y, w);
      if (!d[i]) continue;
      let v = d[i];
      if (x > 0) v = Math.min(v, d[i - 1] + a);
      else v = Math.min(v, a);
      if (y > 0) {
        v = Math.min(v, d[i - w] + a);
        if (x > 0) v = Math.min(v, d[i - w - 1] + b);
        if (x < w - 1) v = Math.min(v, d[i - w + 1] + b);
      } else v = Math.min(v, a);
      d[i] = v;
    }
  }
  for (let y = h - 1; y >= 0; y--) {
    for (let x = w - 1; x >= 0; x--) {
      const i = idx(x, y, w);
      if (!d[i]) continue;
      let v = d[i];
      if (x < w - 1) v = Math.min(v, d[i + 1] + a);
      else v = Math.min(v, a);
      if (y < h - 1) {
        v = Math.min(v, d[i + w] + a);
        if (x < w - 1) v = Math.min(v, d[i + w + 1] + b);
        if (x > 0) v = Math.min(v, d[i + w - 1] + b);
      } else v = Math.min(v, a);
      d[i] = v;
    }
  }
  return d;
}

function erode(m: Uint8Array, w: number, h: number, r: number): Uint8Array {
  const d = distanceInside(m, w, h);
  const out = new Uint8Array(w * h);
  for (let i = 0; i < out.length; i++) out[i] = d[i] > r ? 1 : 0;
  return out;
}

function dilate(m: Uint8Array, w: number, h: number, r: number): Uint8Array {
  const inv = new Uint8Array(w * h);
  for (let i = 0; i < inv.length; i++) inv[i] = m[i] ? 0 : 1;
  const d = distanceInside(inv, w, h);
  const out = new Uint8Array(w * h);
  for (let i = 0; i < out.length; i++) out[i] = m[i] || d[i] <= r ? 1 : 0;
  return out;
}

/** Labels 4-connected components of `m`; returns the label image and each component's size. */
function components(m: Uint8Array, w: number, h: number): { labels: Int32Array; sizes: number[] } {
  const labels = new Int32Array(w * h).fill(-1);
  const sizes: number[] = [];
  const stack: number[] = [];
  for (let s = 0; s < m.length; s++) {
    if (!m[s] || labels[s] >= 0) continue;
    const id = sizes.length;
    let n = 0;
    labels[s] = id;
    stack.push(s);
    while (stack.length) {
      const i = stack.pop()!;
      n++;
      const x = i % w;
      const y = (i - x) / w;
      const nb = [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y > 0 ? i - w : -1, y < h - 1 ? i + w : -1];
      for (const j of nb) {
        if (j >= 0 && m[j] && labels[j] < 0) {
          labels[j] = id;
          stack.push(j);
        }
      }
    }
    sizes.push(n);
  }
  return { labels, sizes };
}

/** Fills every hole: whatever 0-region does not touch the border becomes 1. */
function fillHoles(m: Uint8Array, w: number, h: number): Uint8Array {
  const outside = new Uint8Array(w * h);
  const stack: number[] = [];
  const push = (i: number) => {
    if (!m[i] && !outside[i]) {
      outside[i] = 1;
      stack.push(i);
    }
  };
  for (let x = 0; x < w; x++) {
    push(idx(x, 0, w));
    push(idx(x, h - 1, w));
  }
  for (let y = 0; y < h; y++) {
    push(idx(0, y, w));
    push(idx(w - 1, y, w));
  }
  while (stack.length) {
    const i = stack.pop()!;
    const x = i % w;
    const y = (i - x) / w;
    if (x > 0) push(i - 1);
    if (x < w - 1) push(i + 1);
    if (y > 0) push(i - w);
    if (y < h - 1) push(i + w);
  }
  const out = new Uint8Array(w * h);
  for (let i = 0; i < out.length; i++) out[i] = outside[i] ? 0 : 1;
  return out;
}

function median(values: number[]): number {
  if (!values.length) return 0;
  const s = [...values].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
}

function medianColor(img: Rgba, pick: (i: number) => boolean, step = 1): [number, number, number] | null {
  const r: number[] = [];
  const g: number[] = [];
  const b: number[] = [];
  const n = img.width * img.height;
  for (let i = 0; i < n; i += step) {
    if (!pick(i)) continue;
    r.push(img.data[i * 4]);
    g.push(img.data[i * 4 + 1]);
    b.push(img.data[i * 4 + 2]);
  }
  if (!r.length) return null;
  return [median(r), median(g), median(b)];
}

/**
 * Separates the photo's subject from its plain background: `subject` = 1 on the bag (with straps),
 * `holes` = 1 where the background shows through inside it (a handle loop).
 */
function subjectMask(img: Rgba): { subject: Uint8Array; holes: Uint8Array } {
  const { width: w, height: h, data } = img;
  const n = w * h;
  const border: number[] = [];
  for (let x = 0; x < w; x++) border.push(idx(x, 0, w), idx(x, 1, w), idx(x, h - 1, w), idx(x, h - 2, w));
  for (let y = 0; y < h; y++) border.push(idx(0, y, w), idx(1, y, w), idx(w - 1, y, w), idx(w - 2, y, w));

  // Transparent PNG: the alpha channel already is the answer.
  const transparent = border.filter((i) => data[i * 4 + 3] < 128).length;
  if (transparent > border.length * 0.6) {
    const m = new Uint8Array(n);
    const holes = new Uint8Array(n);
    for (let i = 0; i < n; i++) m[i] = data[i * 4 + 3] >= 128 ? 1 : 0;
    // Enclosed transparent areas (inside a handle) are holes too.
    const filled = fillHoles(m, w, h);
    for (let i = 0; i < n; i++) holes[i] = filled[i] && !m[i] ? 1 : 0;
    return { subject: m, holes };
  }

  const bg = [0, 1, 2].map((c) => median(border.map((i) => data[i * 4 + c])));
  const bgLum = (bg[0] + bg[1] + bg[2]) / 3;
  const dist = (i: number) => Math.max(Math.abs(data[i * 4] - bg[0]), Math.abs(data[i * 4 + 1] - bg[1]), Math.abs(data[i * 4 + 2] - bg[2]));
  // Grey shift: how far a pixel's colour (not its brightness) is from the background's.
  const chroma = (i: number) => {
    const l = (data[i * 4] + data[i * 4 + 1] + data[i * 4 + 2]) / 3;
    const dl = l - bgLum;
    return Math.max(Math.abs(data[i * 4] - bg[0] - dl), Math.abs(data[i * 4 + 1] - bg[1] - dl), Math.abs(data[i * 4 + 2] - bg[2] - dl));
  };
  const step = (i: number, j: number) => Math.max(Math.abs(data[i * 4] - data[j * 4]), Math.abs(data[i * 4 + 1] - data[j * 4 + 1]), Math.abs(data[i * 4 + 2] - data[j * 4 + 2]));

  // Flood the background in from the edges: background-coloured pixels, plus the soft, grey,
  // slowly darkening shadow a bag casts (a smooth gradient, unlike the bag's own sharp edge).
  const bgMask = new Uint8Array(n);
  const stack: number[] = [];
  for (const i of border) {
    if (!bgMask[i] && dist(i) < 40) {
      bgMask[i] = 1;
      stack.push(i);
    }
  }
  const enter = (from: number, to: number) => {
    if (bgMask[to]) return;
    const d = dist(to);
    const ok = d < 14 || (d < 70 && step(from, to) <= 5 && chroma(to) < 9);
    if (ok) {
      bgMask[to] = 1;
      stack.push(to);
    }
  };
  while (stack.length) {
    const i = stack.pop()!;
    const x = i % w;
    const y = (i - x) / w;
    if (x > 0) enter(i, i - 1);
    if (x < w - 1) enter(i, i + 1);
    if (y > 0) enter(i, i - w);
    if (y < h - 1) enter(i, i + w);
  }

  // Background seen through a handle loop or between a strap and the bag: an enclosed patch of
  // exactly the background colour.
  const holeLike = new Uint8Array(n);
  // (Often a little brighter or darker than the edges of the photo, but just as grey.)
  for (let i = 0; i < n; i++) {
    const l = (data[i * 4] + data[i * 4 + 1] + data[i * 4 + 2]) / 3;
    holeLike[i] = !bgMask[i] && (dist(i) < 9 || (chroma(i) < 6 && Math.abs(l - bgLum) < 20)) ? 1 : 0;
  }
  const { labels, sizes } = components(holeLike, w, h);
  const minHole = n * 0.0012;
  const m = new Uint8Array(n);
  const holes = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    holes[i] = labels[i] >= 0 && sizes[labels[i]] >= minHole ? 1 : 0;
    m[i] = bgMask[i] || holes[i] ? 0 : 1;
  }
  return { subject: m, holes };
}

/** Cuts narrow parts off the mask's ends: rows/columns much narrower than the body (handle posts, charms). */
function trim(m: Uint8Array, w: number, h: number, box: { x0: number; y0: number; x1: number; y1: number }, frac: number) {
  const rows = new Array(h).fill(0);
  const cols = new Array(w).fill(0);
  for (let y = box.y0; y < box.y1; y++) {
    for (let x = box.x0; x < box.x1; x++) {
      if (m[idx(x, y, w)]) {
        rows[y]++;
        cols[x]++;
      }
    }
  }
  const maxR = Math.max(...rows);
  const maxC = Math.max(...cols);
  let { x0, y0, x1, y1 } = box;
  while (y0 < y1 - 1 && rows[y0] < maxR * frac) y0++;
  while (y1 - 1 > y0 && rows[y1 - 1] < maxR * frac) y1--;
  while (x0 < x1 - 1 && cols[x0] < maxC * frac) x0++;
  while (x1 - 1 > x0 && cols[x1 - 1] < maxC * frac) x1--;
  return { x0, y0, x1, y1 };
}

/** Moore-neighbour trace of the outer boundary of a single filled region; returns pixel centres. */
function traceBoundary(m: Uint8Array, w: number, h: number): [number, number][] {
  let start = -1;
  for (let i = 0; i < m.length && start < 0; i++) if (m[i]) start = i;
  if (start < 0) return [];
  const at = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && m[idx(x, y, w)] === 1;
  // Neighbour directions clockwise (in image coordinates), starting west.
  const dirs: [number, number][] = [
    [-1, 0],
    [-1, -1],
    [0, -1],
    [1, -1],
    [1, 0],
    [1, 1],
    [0, 1],
    [-1, 1],
  ];
  const sx = start % w;
  const sy = (start - sx) / w;
  const out: [number, number][] = [[sx, sy]];
  let cx = sx;
  let cy = sy;
  let back = 0; // we entered the start pixel scanning from the west
  for (let guard = 0; guard < m.length * 2; guard++) {
    let found = false;
    for (let k = 1; k <= 8; k++) {
      const d = (back + k) % 8;
      const nx = cx + dirs[d][0];
      const ny = cy + dirs[d][1];
      if (at(nx, ny)) {
        // The next search starts just after the pixel we came from, seen from the new pixel.
        back = (d + 4 + 2) % 8 === 0 ? 0 : (d + 6) % 8;
        cx = nx;
        cy = ny;
        found = true;
        break;
      }
    }
    if (!found) break;
    if (cx === sx && cy === sy) break;
    out.push([cx, cy]);
  }
  return out;
}

/** Ramer-Douglas-Peucker on a closed polyline. */
function simplifyClosed(pts: [number, number][], eps: number): [number, number][] {
  if (pts.length < 8) return pts;
  // Split at the point farthest from the first one, simplify both halves.
  let far = 0;
  let best = -1;
  for (let i = 1; i < pts.length; i++) {
    const d = (pts[i][0] - pts[0][0]) ** 2 + (pts[i][1] - pts[0][1]) ** 2;
    if (d > best) {
      best = d;
      far = i;
    }
  }
  const rdp = (a: [number, number][]): [number, number][] => {
    if (a.length < 3) return a;
    const [x0, y0] = a[0];
    const [x1, y1] = a[a.length - 1];
    const L = Math.hypot(x1 - x0, y1 - y0) || 1;
    let maxD = -1;
    let maxI = 0;
    for (let i = 1; i < a.length - 1; i++) {
      const d = Math.abs((x1 - x0) * (y0 - a[i][1]) - (x0 - a[i][0]) * (y1 - y0)) / L;
      if (d > maxD) {
        maxD = d;
        maxI = i;
      }
    }
    if (maxD <= eps) return [a[0], a[a.length - 1]];
    const l = rdp(a.slice(0, maxI + 1));
    const r = rdp(a.slice(maxI));
    return [...l.slice(0, -1), ...r];
  };
  const first = rdp(pts.slice(0, far + 1));
  const second = rdp([...pts.slice(far), pts[0]]);
  return [...first.slice(0, -1), ...second.slice(0, -1)];
}

/** Chaikin corner cutting, keeping sharp-ish corners readable (one or two rounds). */
function chaikin(pts: [number, number][], rounds: number): [number, number][] {
  let p = pts;
  for (let r = 0; r < rounds; r++) {
    const q: [number, number][] = [];
    for (let i = 0; i < p.length; i++) {
      const a = p[i];
      const b = p[(i + 1) % p.length];
      q.push([a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25], [a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75]);
    }
    p = q;
  }
  return p;
}

export type AnalyzeOptions = {
  /**
   * The photo is already just the bag's body on a transparent background (a hand-made cut-out,
   * see lib/bag-size/photo-cutouts.ts): its alpha is the silhouette as it is. Nothing is cut off
   * it, so narrow parts of the body itself (the pointed ends of a hobo bag) stay.
   */
  bodyOnly?: boolean;
};

export function analyzeBagPhoto(img: Rgba, options: AnalyzeOptions = {}): PhotoAnalysis | null {
  const { width: w, height: h } = img;
  const n = w * h;
  const { subject, holes } = subjectMask(img);
  const whole = subject.slice(); // with straps and handles, for their colour
  if (options.bodyOnly) {
    const c = components(subject, w, h);
    if (!c.sizes.length) return null;
    const big = c.sizes.indexOf(Math.max(...c.sizes));
    if (c.sizes[big] < n * 0.03) return null;
    const body = new Uint8Array(n);
    for (let i = 0; i < n; i++) body[i] = c.labels[i] === big ? 1 : 0;
    const box = { x0: w, y0: h, x1: 0, y1: 0 };
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (!body[idx(x, y, w)]) continue;
        box.x0 = Math.min(box.x0, x);
        box.y0 = Math.min(box.y0, y);
        box.x1 = Math.max(box.x1, x + 1);
        box.y1 = Math.max(box.y1, y + 1);
      }
    }
    return finish(img, fillHoles(body, w, h), box, whole);
  }

  // A top handle stands over the body around a hole (the background seen through it): everything
  // above the bottom of such a hole in the top part of the subject is handle, not body.
  {
    let top = h;
    let bottom = 0;
    for (let i = 0; i < n; i++) {
      if (!subject[i]) continue;
      const y = Math.floor(i / w);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
    }
    const hc = components(holes, w, h);
    const lowest = new Array(hc.sizes.length).fill(-1);
    for (let i = 0; i < n; i++) if (hc.labels[i] >= 0) lowest[hc.labels[i]] = Math.max(lowest[hc.labels[i]], Math.floor(i / w));
    // Subject pixels above each row, to check that only a slim handle sits above the cut (a light
    // patch inside the body itself must not cut the bag in half).
    const above = new Array(h + 1).fill(0);
    let total = 0;
    for (let y = 0; y < h; y++) {
      let c = 0;
      for (let x = 0; x < w; x++) c += subject[idx(x, y, w)];
      above[y + 1] = above[y] + c;
      total += c;
    }
    const handleHole = lowest.map((yb) => yb >= 0 && yb < top + (bottom - top) * 0.45 && above[yb + 1] < total * 0.2);
    // Column by column, clear what lies above the hole (the arch); the handle's sides become thin
    // posts that the opening and trimming below remove. The body's own (rounded) top stays.
    const cutAt = new Array(w).fill(-1);
    for (let i = 0; i < n; i++) {
      const l = hc.labels[i];
      if (l >= 0 && handleHole[l]) {
        const x = i % w;
        cutAt[x] = Math.max(cutAt[x], Math.floor(i / w));
      }
    }
    for (let x = 0; x < w; x++) for (let y = 0; y < cutAt[x]; y++) subject[idx(x, y, w)] = 0;
  }

  // Opening removes everything thinner than ~2r: straps, chains, handle loops, tassels.
  const r = Math.max(3, Math.round(Math.max(w, h) * 0.02));
  let body = dilate(erode(subject, w, h, r), w, h, r);
  for (let i = 0; i < n; i++) body[i] = body[i] && subject[i] ? 1 : 0;
  const { labels, sizes } = components(body, w, h);
  if (!sizes.length) return null;
  const biggest = sizes.indexOf(Math.max(...sizes));
  if (sizes[biggest] < n * 0.03) return null;
  for (let i = 0; i < n; i++) body[i] = labels[i] === biggest ? 1 : 0;
  // Fill what is part of the bag but was lost (light details), not the background inside a thick
  // handle loop: that stays open, so the handle is a narrow arch that trimming then cuts off.
  body = fillHoles(body, w, h);
  for (let i = 0; i < n; i++) if (holes[i]) body[i] = 0;

  let box = { x0: w, y0: h, x1: 0, y1: 0 };
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (!body[idx(x, y, w)]) continue;
      box.x0 = Math.min(box.x0, x);
      box.y0 = Math.min(box.y0, y);
      box.x1 = Math.max(box.x1, x + 1);
      box.y1 = Math.max(box.y1, y + 1);
    }
  }
  box = trim(body, w, h, box, 0.3);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (x < box.x0 || x >= box.x1 || y < box.y0 || y >= box.y1) body[idx(x, y, w)] = 0;
  // Trimming can leave a cut-off sliver: keep the main piece again (closed, for tracing).
  {
    const c = components(body, w, h);
    const big = c.sizes.indexOf(Math.max(...c.sizes));
    for (let i = 0; i < n; i++) body[i] = c.labels[i] === big ? 1 : 0;
    body = fillHoles(body, w, h);
  }
  return finish(img, body, box, whole);
}

/** From the body mask on: outline, proportions and colours. */
function finish(img: Rgba, body: Uint8Array, box: { x0: number; y0: number; x1: number; y1: number }, whole: Uint8Array): PhotoAnalysis | null {
  const { width: w, height: h } = img;
  const n = w * h;
  const bw = box.x1 - box.x0;
  const bh = box.y1 - box.y0;
  if (bw < w * 0.15 || bh < h * 0.1) return null;

  const boundary = traceBoundary(body, w, h);
  if (boundary.length < 16) return null;
  const simple = simplifyClosed(boundary, Math.max(1, Math.max(bw, bh) * 0.006));
  // Image y runs down; the outline's y runs up. Trace order is clockwise on screen = counter-
  // clockwise once y is flipped.
  const smooth = chaikin(simple, 2);
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const [x, y] of smooth) {
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
    minY = Math.min(minY, y);
    maxY = Math.max(maxY, y);
  }
  const outline: [number, number][] = smooth.map(([x, y]) => [(x - minX) / (maxX - minX || 1), 1 - (y - minY) / (maxY - minY || 1)]);
  // Make sure it winds counter-clockwise (positive area) in the y-up frame.
  let area = 0;
  for (let i = 0; i < outline.length; i++) {
    const [ax, ay] = outline[i];
    const [bx, by] = outline[(i + 1) % outline.length];
    area += ax * by - bx * ay;
  }
  if (area < 0) outline.reverse();

  const inner = erode(body, w, h, 2);
  const bodyColor = medianColor(img, (i) => inner[i] === 1, 3) ?? [60, 50, 45];
  // What the opening cut off and lies outside the body: straps, handles, chains.
  const near = dilate(body, w, h, 3);
  let strapPixels = 0;
  const strapPick = (i: number) => whole[i] === 1 && !near[i];
  for (let i = 0; i < n; i++) if (strapPick(i)) strapPixels++;
  const strapColor = strapPixels > n * 0.002 ? medianColor(img, strapPick) : null;

  return { width: w, height: h, box, mask: body, outline, aspect: bh / bw, bodyColor, strapColor };
}

/** Whether a photo's body proportions are close enough to the real measurements to trust it. */
export function photoMatchesSize(analysis: PhotoAnalysis, widthCm: number, heightCm: number): boolean {
  const ratio = analysis.aspect / (heightCm / widthCm);
  return ratio > 0.72 && ratio < 1.4;
}
