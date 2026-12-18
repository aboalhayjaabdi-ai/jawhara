import Link from "next/link";
import { getDraftSections, getLayoutMeta } from "@/lib/admin/storefront-layout";
import { StorefrontEditor } from "@/components/admin/storefront-editor";
import { PageHeader } from "@/components/admin/ui";

export const dynamic = "force-dynamic";
export const metadata = { title: "Webbutik" };

export default async function AdminStorefrontPage() {
  const [sections, meta] = await Promise.all([getDraftSections("home"), getLayoutMeta("home")]);

  return (
    <div className="mx-auto w-full max-w-[110rem]">
      <PageHeader
        title="Webbutik"
        subtitle={
          <>
            Startsidans sektioner. Bilder och underkategorier för kollektioner hanteras under{" "}
            <Link href="/admin/collections" className="adm-link">
              Kollektioner
            </Link>
            .
          </>
        }
        actions={
          <>
            <Link href="/admin/storefront/menus" className="adm-btn">
              Menyer
            </Link>
            <Link href="/admin/storefront/history" className="adm-btn">
              Versioner
            </Link>
            <a href="/" target="_blank" rel="noreferrer" className="adm-btn hidden sm:inline-flex">
              Visa butiken
            </a>
          </>
        }
      />
      <StorefrontEditor initialSections={sections} meta={meta} />
    </div>
  );
}
