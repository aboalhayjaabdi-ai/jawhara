import Link from "next/link";
import { notFound } from "next/navigation";
import { createAuthServerClient } from "@/lib/supabase/server-auth";
import { ReviewForm, type ReviewFormInitial } from "@/components/admin/review-form";
import { ReviewReplyCard } from "@/components/admin/review-reply-card";
import { PageHeader } from "@/components/admin/ui";
import { IconExternal } from "@/components/admin/icons";

export const dynamic = "force-dynamic";

export default async function AdminReviewDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createAuthServerClient();

  const { data: review } = await supabase
    .from("reviews")
    .select("*, products(id, title, handle), orders(id, order_number)")
    .eq("id", id)
    .maybeSingle();
  if (!review) notFound();

  const photoUrls: string[] = Array.isArray(review.photo_urls) ? review.photo_urls : [];

  const initial: ReviewFormInitial = {
    rating: review.rating,
    authorName: review.author_name,
    body: review.body,
    verifiedBuyer: review.verified_buyer,
    status: review.status,
    source: review.source,
    customerEmail: review.customer_email,
    createdAt: review.created_at,
  };

  return (
    <div className="adm-page-narrow">
      <PageHeader
        title={(review as any).products?.title ?? "(okänd produkt)"}
        backHref="/admin/reviews"
        backLabel="Tillbaka till recensioner"
        subtitle="Recension"
        actions={
          (review as any).products?.handle && (
            <a href={`/products/${(review as any).products.handle}`} target="_blank" rel="noreferrer" className="adm-btn">
              <IconExternal size={16} />
              <span className="hidden sm:inline">Visa i webbutiken</span>
            </a>
          )
        }
      />

      {(review as any).orders?.id && (
        <div className="adm-banner adm-banner-success mb-4">
          Kopplad till order{" "}
          <Link href={`/admin/orders/${(review as any).orders.id}`} className="font-medium underline">
            {(review as any).orders.order_number}
          </Link>{" "}
          – köpet är bekräftat (via mejllänk, e-post eller namn på ordern).
        </div>
      )}

      <div className="flex flex-col gap-4">
        {photoUrls.length > 0 && (
          <section className="adm-card adm-card-pad">
            <h2 className="adm-card-title mb-3">Bilder från kunden</h2>
            <div className="flex flex-wrap gap-2">
              {photoUrls.map((url, i) => (
                <a key={url} href={url} target="_blank" rel="noreferrer" aria-label={`Öppna bild ${i + 1}`}>
                  <img src={url} alt="" className="h-20 w-20 rounded-lg border border-gray-200 object-cover sm:h-24 sm:w-24" />
                </a>
              ))}
            </div>
          </section>
        )}
        <ReviewForm reviewId={id} initial={initial} />
        <ReviewReplyCard reviewId={id} initialReply={review.merchant_reply_body} />
      </div>
    </div>
  );
}
