/**
 * Cut-out photos for the 3D size guide only: white and pale bags photographed on the pale studio
 * background, where the guide's own background removal can't tell bag from background, and bags
 * photographed behind their own strap and pouch. Each file
 * in public/bag-3d/ is the product's first photo with its background removed (transparent WebP);
 * the product page keeps showing the original photo.
 *
 * Keyed by the original photo's storage path in the product-media bucket, so a cut-out is only
 * used while the product still shows the photo it was made from: a new first photo falls back to
 * the guide's normal reading of the photo. See docs/bag-size-guide-3d.md for how to add one.
 */
export type BagPhotoCutout = {
  /** public/bag-3d/<file>.webp */
  file: string;
  /**
   * The file is the bag's body alone: straps, chains and the pouch in front of it in the photo
   * were taken out and the leather behind them filled in (Prada Re-Edition photos), so the guide
   * takes its silhouette as it is. Its strap colour is then given here, read off the photo.
   */
  bodyOnly?: true;
  strapColor?: [number, number, number];
};

export const BAG_PHOTO_CUTOUTS: Record<string, BagPhotoCutout> = {
  "products/d9b82544-69e2-403b-8eee-028307de72b6/a03eb7b4-f1cd-4650-9edd-95d9974918ff.png": { file: "aina-vaska" },
  "products/f2ed8c29-a070-44bc-a01a-70ce4e5f8a9d/4a5ee6ed-9c6e-4434-be22-203fd889886f.png": { file: "berit-vaska" },
  "products/2364d971-a7e1-4191-8cb8-9aa5148a5b7b/e67bc35d-4525-4ab3-b470-03ef2b39c2c9.png": { file: "dagny-vaska" },
  "products/54714b3c-c630-4dc2-ab53-f4f6dfd5ca41/51fc3c07-28d8-4250-9026-af6f6e11034f.png": { file: "dina-vaska" },
  "products/892a984d-ddca-4c5b-912d-6787813668f9/6f7d0a3d-fafc-4ef8-ae00-419c5bed5bca.png": { file: "emmy-vaska" },
  "products/910c0e10-3eb0-4a85-8bb3-1b7258df8642/d40a19cb-2453-4c83-b24c-bb2e4be8b372.png": { file: "ester-vaska" },
  "products/d3e68f81-d8e9-4682-89a1-8947f15acf03/3bfe7877-41ca-4dbb-b60a-26c15099a146.png": { file: "gudrun-vaska" },
  "products/6665aaed-4b09-46ea-afb2-d6cb579a35d5/8602a44d-e162-4600-8f88-f52a8b80fc89.png": { file: "harriet-vaska" },
  "products/007275b7-89d4-46d0-8857-1b205554628f/4cc47528-576d-4419-a555-fbaee28c808e.png": { file: "ingela-vaska" },
  "imports/amarenti/jolie-vaska-2-hd2.png": { file: "jolie-vaska-2" },
  "products/3b2a8a4a-a785-4376-9cf0-32c7a03628c0/a5417aeb-d8ce-401d-81e0-645446552e20.png": { file: "klara-vaska" },
  "products/ca7f9581-aa8a-43ab-aad9-38a2bc930910/e9c0f3e3-71d0-4df3-8794-39a09cef8a67.png": { file: "lykke-vaska" },
  "products/a9e5cd67-4ccf-46f8-a352-7ff98196ef91/18f1d028-8fc9-4223-9f88-1ff6632efc77.png": { file: "nina-vaska" },
  "products/dff44fd2-6dae-4f11-b81a-6535b607a2cb/e2a12801-2671-4165-89a2-e0d24c36f242.png": { file: "ofelia-vaska" },
  "products/52b3051d-bc88-41b5-9207-2cf51ca0af9d/56ff07c4-fa90-4bc8-8a4d-d20057495a73.png": { file: "ruth-vaska" },
  "products/2c95b92c-e27e-4d98-ad82-f9a1c20bd1a2/eb7cb4d9-c07e-4fa9-9cb7-bbb6f0d900f5.png": { file: "sigrid-vaska" },
  "products/fdc0c961-de32-4215-9ffd-3202df3ee48d/9718491f-81ed-49dc-ba26-e8fc2550d4d1.png": { file: "tuva-vaska" },
  "products/ec4efd62-dd2c-4f88-a90e-8a43ecc7ce46/2253cbf0-e4a9-44e6-afca-337a5fb751f1.png": { file: "ann-vaska", bodyOnly: true, strapColor: [47, 47, 47] },
  "products/a4c44bfd-2274-46d2-841f-92f9a94b2ebd/d0503715-b3b6-4a79-9fad-555d552bdd1f.png": { file: "annelie-vaska", bodyOnly: true, strapColor: [24, 24, 24] },
  "products/26515be4-a1b6-47ce-966c-bae76358ce47/aa42be45-0717-4c46-aa93-e07871c0ab32.png": { file: "asta-vaska", bodyOnly: true, strapColor: [227, 219, 206] },
  "products/88b381bd-4d0f-4360-be4a-2d8a4f2912ce/5bf30f37-a8a4-4ac0-b547-8937050bd7ce.png": { file: "berta-vaska", bodyOnly: true, strapColor: [136, 101, 62] },
  "products/927781b9-fd77-4e33-8fc5-11dd2d26d147/3c983106-0746-400b-a566-f1753516115e.png": { file: "britt-vaska", bodyOnly: true, strapColor: [205, 182, 148] },
  "products/ffb6a0d6-16fd-4b02-95ef-912f2f0687fa/ae874478-87c2-4a6d-b97a-291424de3129.png": { file: "elna-vaska", bodyOnly: true, strapColor: [163, 179, 191] },
  "products/43cf85d2-614b-4392-9c7f-b6343520d998/4923d375-3a7d-4d71-8b87-7d7e66c0a97b.png": { file: "kicki-vaska", bodyOnly: true, strapColor: [210, 79, 105] },
};

const BUCKET = "/product-media/";

export type BagPhotoSource = { url: string; bodyOnly?: boolean; strapColor?: [number, number, number] };

/** The 3D guide's cut-out of this product photo, if one was made from exactly this photo. */
export function bagPhotoCutout(src: string): BagPhotoSource | null {
  const at = src.indexOf(BUCKET);
  if (at < 0) return null;
  const path = src.slice(at + BUCKET.length).replace(/\.w\d+\.webp$/, "").split("?")[0];
  const c = BAG_PHOTO_CUTOUTS[path];
  return c ? { url: `/bag-3d/${c.file}.webp`, bodyOnly: c.bodyOnly, strapColor: c.strapColor } : null;
}
