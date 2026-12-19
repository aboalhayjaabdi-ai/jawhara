import Link from "next/link";
import { createAuthServerClient } from "@/lib/supabase/server-auth";
import { PageHeader, ResourceList, EmptyState } from "@/components/admin/ui";
import { IconPlus, IconTemplate } from "@/components/admin/icons";

export const dynamic = "force-dynamic";
export const metadata = { title: "Produktmallar" };

export default async function AdminProductTemplatesPage() {
  const supabase = await createAuthServerClient();
  const [{ data: templates }, { data: products }, { data: collections }] = await Promise.all([
    supabase.from("product_templates").select("id, key, name").order("name"),
    supabase.from("products").select("template_suffix").not("template_suffix", "is", null).range(0, 9999),
    supabase.from("collections").select("template_suffix").not("template_suffix", "is", null).range(0, 9999),
  ]);
  const productCount = new Map<string, number>();
  const collectionCount = new Map<string, number>();
  for (const p of products ?? []) productCount.set(p.template_suffix, (productCount.get(p.template_suffix) ?? 0) + 1);
  for (const c of collections ?? []) collectionCount.set(c.template_suffix, (collectionCount.get(c.template_suffix) ?? 0) + 1);
  const usage = (key: string) => {
    const p = productCount.get(key) ?? 0;
    const c = collectionCount.get(key) ?? 0;
    if (!p && !c) return "Används inte";
    return [p && `${p} ${p === 1 ? "produkt" : "produkter"}`, c && `${c} ${c === 1 ? "kollektion" : "kollektioner"}`].filter(Boolean).join(" · ");
  };

  return (
    <div className="adm-page-narrow">
      <PageHeader
        title="Produktmallar"
        actions={
          <Link href="/admin/product-templates/new" className="adm-btn-primary">
            <IconPlus size={16} />
            Skapa mall
          </Link>
        }
      />
      <ResourceList
        items={(templates ?? []).map((t) => ({ key: t.id, href: `/admin/product-templates/${t.id}`, title: t.name, meta: `Nyckel: ${t.key}`, aside: <span className="hidden text-xs sm:inline">{usage(t.key)}</span> }))}
        empty={<EmptyState icon={<IconTemplate />} title="Inga mallar ännu" />}
      />
    </div>
  );
}
