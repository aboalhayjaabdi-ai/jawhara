import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { getPageContent } from "@/lib/pages-content";
import { clip, openGraphFor, stripHtml } from "@/lib/seo";
import { FaqAccordion } from "@/components/pages/faq-accordion";
import { ContactForm } from "@/components/pages/contact-form";

// Matches the same revalidate convention as every other DB-backed storefront page (e.g.
// products/[handle]) -- without this, Next statically caches the page indefinitely (no dynamic
// API is otherwise called here), so an admin edit would never show up without a full rebuild.
// The content actions also call revalidatePath() for immediate consistency after a save.
export const revalidate = 3600; // admin edits refresh these pages at once (revalidatePath); this only bounds staleness from other changes (e.g. stock after orders)

export async function generateMetadata({ params }: { params: Promise<{ handle: string }> }): Promise<Metadata> {
  const { handle } = await params;
  const content = await getPageContent(handle);
  if (!content) return { title: "Sidan hittades inte" };
  // No page has its own SEO text: the description is the start of the page's own text (or, for the
  // FAQ/contact pages, their own intro), never invented copy.
  const text =
    content.type === "html"
      ? stripHtml(content.bodyHtml)
      : content.type === "faq"
        ? content.items.map((i) => i.q).join(" · ")
        : content.intro;
  const description = text ? clip(text) : undefined;
  return {
    title: content.title,
    description,
    alternates: { canonical: `/pages/${handle}` },
    openGraph: openGraphFor({ title: content.title, description, path: `/pages/${handle}` }),
  };
}

export default async function StaticPage({ params }: { params: Promise<{ handle: string }> }) {
  const { handle } = await params;
  const content = await getPageContent(handle);
  if (!content) notFound();

  return (
    <div className="mx-auto max-w-[760px] px-6 py-16 lg:px-0">
      <h1 className="mb-10 text-4xl">{content.title}</h1>

      {content.type === "html" && (
        <div
          className="text-[15px] leading-7 text-muted [&_a]:text-fg [&_a]:underline [&_h4]:mt-8 [&_h4]:mb-2 [&_h4]:text-fg [&_h4]:text-base [&_h4]:font-semibold [&_h4]:uppercase [&_h4]:tracking-wide [&_h5]:mt-5 [&_h5]:mb-1 [&_h5]:text-fg [&_h5]:text-sm [&_h5]:font-semibold [&_h5]:uppercase [&_p]:mb-3 [&_table]:w-full [&_table]:border-collapse [&_td]:border [&_td]:border-line [&_td]:p-2 [&_th]:border [&_th]:border-line [&_th]:p-2 [&_th]:text-left [&_ul]:mb-3 [&_ul]:list-disc [&_ul]:pl-5"
          dangerouslySetInnerHTML={{ __html: content.bodyHtml }}
        />
      )}

      {content.type === "faq" && <FaqAccordion items={content.items} />}

      {content.type === "contact" && (
        <div>
          <p className="mb-8 text-sm leading-6 text-muted">{content.intro}</p>
          <ContactForm />
          <p className="mt-8 text-sm text-muted">{content.emailNote}</p>
        </div>
      )}
    </div>
  );
}
