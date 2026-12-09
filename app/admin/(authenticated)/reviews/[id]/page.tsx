import Link from "next/link";
import { notFound } from "next/navigation";
import { createAuthServerClient } from "@/lib/supabase/server-auth";
import { ReviewForm, type ReviewFormInitial } from "@/components/admin/review-form";
import { ReviewReplyCard } from "@/components/admin/review-reply-card";
import { PageHeader } from "@/components/admin/ui";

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
      <PageHeader title={(review as any).products?.title ?? "(okänd produkt)"} backHref="/admin/reviews" backLabel="Tillbaka till recensioner" />
      {(review as any).products?.handle && (
        <a
          href={`/products/${(review as any).products.handle}`}
          target="_blank"
          rel="noreferrer"
          className="adm-link text-xs"
        >
          Visa produkt på webbutiken ↗
        </a>
      )}

      {(review as any).orders?.id && (
        <div className="adm-banner adm-banner-success mt-3">
          Kopplad till order{" "}
          <Link href={`/admin/orders/${(review as any).orders.id}`} className="font-medium underline">
            {(review as any).orders.order_number}
          </Link>{" "}
          – köpet är bekräftat (via mejllänk, e-post eller namn på ordern).
        </div>
      )}

      <div className="mt-6 space-y-6">
        {photoUrls.length > 0 && (
          <div className="adm-card p-4">
            <div className="mb-3 adm-card-title">Bilder från kunden</div>
            <div className="flex flex-wrap gap-3">
              {photoUrls.map((url) => (
                <a key={url} href={url} target="_blank" rel="noreferrer">
                  <img src={url} alt="" className="h-24 w-24 rounded-md border border-gray-200 object-cover" />
                </a>
              ))}
            </div>
          </div>
        )}
        <ReviewForm reviewId={id} initial={initial} />
        <ReviewReplyCard reviewId={id} initialReply={review.merchant_reply_body} />
      </div>
    </div>
  );
}
