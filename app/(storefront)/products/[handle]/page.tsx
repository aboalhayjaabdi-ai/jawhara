import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { getProductByHandle, isEligibleForGiftPromo, isEligibleForThreeForTwo } from "@/lib/queries";
import { PRODUCT_INTROS } from "@/lib/product-intros";
import { getColorName, getColorOptions } from "@/lib/product-colors";
import { SITE_URL, clip, jsonLd, openGraphFor, stripHtml } from "@/lib/seo";
import { isVariantAvailable } from "@/lib/inventory";
import { getProductTemplateContent } from "@/lib/product-templates";
import { ProductDetail } from "@/components/product/product-detail";
import { RelatedProducts } from "@/components/product/related-products";
import { ComplementaryProducts } from "@/components/product/complementary-products";
import { BLACK_MONTH } from "@/lib/campaign";
import { getBagSizeSpec } from "@/lib/bag-size/spec";

export const revalidate = 3600; // admin edits refresh these pages at once (revalidatePath); this only bounds staleness from other changes (e.g. stock after orders)

// generateStaticParams is required for revalidate to take effect on this dynamic segment (without
// it the route compiled as "ƒ Dynamic" and was rendered on every request). It returns no handles:
// building every product on each deploy fired thousands of queries at the small Supabase database
// within minutes and took it down twice on 2026-11-17. Each page is rendered on its first visit
// instead (dynamicParams defaults to true) and then cached; admin edits still refresh it at once.
export async function generateStaticParams() {
  return [];
}

type SeoProduct = { handle: string; title: string; seo_title: string | null; seo_description: string | null; description_html: string | null };

/**
 * Many products are the same model in another colour and share one title ("H armband smal" x49),
 * which gave dozens of pages the identical <title>. The colour the product is sold as
 * (lib/product-colors.ts) tells them apart; it is only added when the title doesn't already say it.
 */
function seoTitle(p: SeoProduct): string {
  if (p.seo_title) return p.seo_title;
  const color = getColorName(p.handle);
  return color && !p.title.toLowerCase().includes(color.toLowerCase()) ? `${p.title} – ${color}` : p.title;
}

/** Own SEO text if set, else the product's own intro paragraph (unique per product), else its description. */
function seoDescription(p: SeoProduct): string {
  if (p.seo_description) return clip(p.seo_description);
  const intro = PRODUCT_INTROS[p.handle];
  if (intro) return clip(intro);
  const body = stripHtml(p.description_html);
  return clip(body ? `${seoTitle(p)}. ${body}` : `${seoTitle(p)} från Jawhara.`);
}

export async function generateMetadata({ params }: { params: Promise<{ handle: string }> }): Promise<Metadata> {
  const { handle } = await params;
  const product = await getProductByHandle(handle);
  if (!product) return {};
  const title = seoTitle(product);
  const description = seoDescription(product);
  return {
    title,
    description,
    alternates: { canonical: `/products/${handle}` },
    openGraph: openGraphFor({ title, description, path: `/products/${handle}`, images: product.images.slice(0, 4) }),
  };
}

/** schema.org Product for rich results: price, stock and (when there are any) review stars. */
function productJsonLd(product: NonNullable<Awaited<ReturnType<typeof getProductByHandle>>>) {
  const url = `${SITE_URL}/products/${product.handle}`;
  const offers = product.variants.map((v) => ({
    "@type": "Offer",
    url,
    price: Number(v.price).toFixed(2),
    priceCurrency: "SEK",
    itemCondition: "https://schema.org/NewCondition",
    availability: isVariantAvailable(
      { productStatus: product.status, inventoryTracked: v.inventory_tracked, inventoryPolicy: v.inventory_policy, inventoryQuantity: v.inventory_quantity },
      1
    )
      ? "https://schema.org/InStock"
      : "https://schema.org/OutOfStock",
  }));
  const ratings = product.reviews.map((r) => Number(r.rating)).filter((n) => n >= 1 && n <= 5);
  return {
    "@context": "https://schema.org",
    "@type": "Product",
    name: seoTitle(product),
    url,
    image: product.images.slice(0, 6),
    description: PRODUCT_INTROS[product.handle] ?? (stripHtml(product.description_html) || undefined),
    // No sku: the catalogue's SKU field holds the material ("18K GULDPLÄTERAT TITAN STÅL"), not an article number.
    brand: { "@type": "Brand", name: "Jawhara" },
    offers: offers.length === 1 ? offers[0] : offers,
    ...(ratings.length > 0
      ? {
          aggregateRating: {
            "@type": "AggregateRating",
            ratingValue: (ratings.reduce((a, b) => a + b, 0) / ratings.length).toFixed(1),
            reviewCount: ratings.length,
            bestRating: 5,
            worstRating: 1,
          },
        }
      : {}),
  };
}

export default async function ProductPage({ params }: { params: Promise<{ handle: string }> }) {
  const { handle } = await params;
  const product = await getProductByHandle(handle);
  if (!product) notFound();

  const [content, giftPromoEligible, threeForTwoEligible, colorOptions] = await Promise.all([
    getProductTemplateContent(product.template_suffix),
    isEligibleForGiftPromo(product.id, product.shopify_id ?? null),
    isEligibleForThreeForTwo(product.id),
    getColorOptions(product.handle),
  ]);

  // Black Month additions (lib/campaign.ts). The 3 för 2 box only appears on products that are
  // genuinely in the live "3 för 2" discount's scope; the bag line only on bag templates.
  const isBag = (BLACK_MONTH.bagTemplateKeys as readonly string[]).includes(product.template_suffix ?? "");
  const promoBox = BLACK_MONTH.active && threeForTwoEligible ? { heading: BLACK_MONTH.threeForTwo.pdpHeading, body: BLACK_MONTH.threeForTwo.pdpBody } : null;
  const salePriceNote = BLACK_MONTH.active && isBag ? BLACK_MONTH.bagPriceNote : null;
  // 3D size guide (lib/bag-size/spec.ts): only when the product's real width/height/depth can be
  // read unambiguously -- otherwise null and no button, never invented measurements.
  const bagSize = getBagSizeSpec({ title: product.title, descriptionHtml: product.description_html, tags: product.tags, templateSuffix: product.template_suffix });

  return (
    <>
    <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd(productJsonLd(product)) }} />
    <ProductDetail
      productId={product.id}
      title={product.title}
      handle={product.handle}
      status={product.status}
      descriptionHtml={product.description_html}
      images={product.images}
      variants={product.variants}
      sizeOptions={product.sizeOptions}
      reviews={product.reviews}
      content={
        content && {
          ...content,
          // The product's own intro (lib/product-intros.ts) replaces the category template's.
          introParagraph: PRODUCT_INTROS[product.handle] ?? content.introParagraph,
          // The offer box's text only reaches the page when this product is in the live offer.
          offerMessage: giftPromoEligible ? content.offerMessage : null,
        }
      }
      relatedProducts={<RelatedProducts productId={product.id} excludeHandle={product.handle} />}
      complementaryProducts={<ComplementaryProducts productId={product.id} />}
      variantImageIndex={product.variantImageIndex}
      variantGallery={product.variantGallery}
      giftPromoEligible={giftPromoEligible}
      threeForTwoEligible={threeForTwoEligible}
      colorOptions={colorOptions}
      promoBox={promoBox}
      salePriceNote={salePriceNote}
      bagSize={bagSize}
    />
    </>
  );
}
