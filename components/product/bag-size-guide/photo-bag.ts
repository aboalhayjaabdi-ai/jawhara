import { analyzeBagPhoto, photoMatchesSize, type AnalyzeOptions, type PhotoAnalysis } from "./photo-analysis";

/**
 * The bag's own product photo, prepared for the 3D model (browser only): the body's silhouette and
 * a texture of the bag cut out of its background. The texture covers exactly the body's bounding
 * box; outside the silhouette it is filled with the colours at the bag's edge, so the model's side
 * walls (which sample the outline) show the bag's edge colour and never the studio background.
 */
export type BagPhoto = {
  analysis: PhotoAnalysis;
  texture: HTMLCanvasElement;
};

const ANALYSIS_SIZE = 400;
const TEXTURE_MAX = 1024;

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.decoding = "async";
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("image failed to load"));
    img.src = url;
  });
}

function canvas(w: number, h: number) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return c;
}

/**
 * Loads and reads the photo. Resolves null (and the caller keeps the generic model) when the photo
 * can't be read, can't be separated from its background, or its proportions don't match the bag's
 * real width and height -- an angled or styled shot is never forced onto the measurements.
 */
export async function loadBagPhoto(url: string, widthCm: number, heightCm: number, options: AnalyzeOptions = {}): Promise<BagPhoto | null> {
  let img: HTMLImageElement;
  try {
    img = await loadImage(url);
  } catch {
    return null;
  }
  const iw = img.naturalWidth;
  const ih = img.naturalHeight;
  if (!iw || !ih) return null;

  const k = ANALYSIS_SIZE / Math.max(iw, ih);
  const aw = Math.max(1, Math.round(iw * k));
  const ah = Math.max(1, Math.round(ih * k));
  const small = canvas(aw, ah);
  const sctx = small.getContext("2d", { willReadFrequently: true });
  if (!sctx) return null;
  sctx.drawImage(img, 0, 0, aw, ah);
  let pixels: ImageData;
  try {
    pixels = sctx.getImageData(0, 0, aw, ah);
  } catch {
    return null; // cross-origin without CORS
  }
  const analysis = analyzeBagPhoto({ width: aw, height: ah, data: pixels.data }, options);
  if (!analysis || !photoMatchesSize(analysis, widthCm, heightCm)) return null;

  const { box, mask } = analysis;
  const bw = box.x1 - box.x0;
  const bh = box.y1 - box.y0;

  // 1. Edge-colour fill at analysis resolution: every pixel of the crop gets the colour of the
  //    nearest pixel safely inside the bag (a multi-source breadth-first fill).
  const inside = new Uint8Array(aw * ah);
  // Two pixels in from the silhouette: the very edge is anti-aliased with the background.
  for (let y = 2; y < ah - 2; y++) {
    for (let x = 2; x < aw - 2; x++) {
      const i = y * aw + x;
      inside[i] = mask[i] && mask[i - 2] && mask[i + 2] && mask[i - 2 * aw] && mask[i + 2 * aw] ? 1 : 0;
    }
  }
  const fill = sctx.createImageData(bw, bh);
  const src = pixels.data;
  const seen = new Int32Array(bw * bh).fill(-1);
  let queue: number[] = [];
  for (let y = 0; y < bh; y++) {
    for (let x = 0; x < bw; x++) {
      const si = (y + box.y0) * aw + (x + box.x0);
      if (inside[si]) {
        seen[y * bw + x] = si;
        queue.push(y * bw + x);
      }
    }
  }
  if (!queue.length) return null;
  while (queue.length) {
    const next: number[] = [];
    for (const i of queue) {
      const x = i % bw;
      const y = (i - x) / bw;
      for (const j of [x > 0 ? i - 1 : -1, x < bw - 1 ? i + 1 : -1, y > 0 ? i - bw : -1, y < bh - 1 ? i + bw : -1]) {
        if (j >= 0 && seen[j] < 0) {
          seen[j] = seen[i];
          next.push(j);
        }
      }
    }
    queue = next;
  }
  for (let i = 0; i < bw * bh; i++) {
    const si = seen[i] * 4;
    fill.data[i * 4] = src[si];
    fill.data[i * 4 + 1] = src[si + 1];
    fill.data[i * 4 + 2] = src[si + 2];
    fill.data[i * 4 + 3] = 255;
  }
  const fillCanvas = canvas(bw, bh);
  fillCanvas.getContext("2d")!.putImageData(fill, 0, 0);

  // 2. The bag itself at full resolution, cut out with the (slightly shrunk) silhouette.
  const maskImg = sctx.createImageData(bw, bh);
  for (let y = 0; y < bh; y++) {
    for (let x = 0; x < bw; x++) {
      const si = (y + box.y0) * aw + (x + box.x0);
      const o = (y * bw + x) * 4;
      maskImg.data[o] = maskImg.data[o + 1] = maskImg.data[o + 2] = 255;
      maskImg.data[o + 3] = inside[si] ? 255 : 0;
    }
  }
  const maskCanvas = canvas(bw, bh);
  maskCanvas.getContext("2d")!.putImageData(maskImg, 0, 0);

  const scale = Math.min(TEXTURE_MAX / (bw / k), TEXTURE_MAX / (bh / k), 1);
  const tw = Math.max(16, Math.round((bw / k) * scale));
  const th = Math.max(16, Math.round((bh / k) * scale));
  const cut = canvas(tw, th);
  const cctx = cut.getContext("2d")!;
  cctx.imageSmoothingQuality = "high";
  cctx.drawImage(img, box.x0 / k, box.y0 / k, bw / k, bh / k, 0, 0, tw, th);
  cctx.globalCompositeOperation = "destination-in";
  cctx.drawImage(maskCanvas, 0, 0, tw, th);

  const texture = canvas(tw, th);
  const tctx = texture.getContext("2d")!;
  tctx.imageSmoothingQuality = "high";
  tctx.drawImage(fillCanvas, 0, 0, tw, th);
  tctx.drawImage(cut, 0, 0);
  return { analysis, texture };
}
