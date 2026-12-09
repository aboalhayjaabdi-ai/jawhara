import Link from "next/link";
import { createAuthServerClient } from "@/lib/supabase/server-auth";

export const dynamic = "force-dynamic";

export default async function AdminProductTemplatesPage() {
  const supabase = await createAuthServerClient();
  const { data: templates } = await supabase.from("product_templates").select("id, key, name").order("name");

  const { data: products } = await supabase.from("products").select("template_suffix").not("template_suffix", "is", null);
  const { data: collections } = await supabase.from("collections").select("template_suffix").not("template_suffix", "is", null);
  const usageCount = new Map<string, number>();
  for (const p of products ?? []) usageCount.set(p.template_suffix, (usageCount.get(p.template_suffix) ?? 0) + 1);
  for (const c of collections ?? []) usageCount.set(c.template_suffix, (usageCount.get(c.template_suffix) ?? 0) + 1);

  return (
    <div>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <h1 className="adm-page-title">Produktmallar</h1>
        <Link href="/admin/product-templates/new" className="adm-btn-primary">
          Ny mall
        </Link>
      </div>

      <div className="overflow-hidden adm-card">
        <table className="adm-table">
          <thead>
            <tr className="border-b border-gray-200 bg-gray-50 text-left adm-card-title">
              <th className="px-5 py-3">Namn</th>
              <th className="px-5 py-3">Nyckel</th>
              <th className="px-5 py-3">Används av</th>
            </tr>
          </thead>
          <tbody>
            {(templates ?? []).map((t) => (
              <tr key={t.id} className="">
                <td className="px-5 py-3">
                  <Link href={`/admin/product-templates/${t.id}`} className="font-medium text-gray-900 hover:underline">
                    {t.name}
                  </Link>
                </td>
                <td className="px-5 py-3 text-gray-500">{t.key}</td>
                <td className="px-5 py-3 text-gray-500">{usageCount.get(t.key) ?? 0} produkter/kollektioner</td>
              </tr>
            ))}
          </tbody>
        </table>
        {(templates ?? []).length === 0 && <p className="py-12 text-center text-[13px] text-gray-500">Inga mallar ännu.</p>}
      </div>
    </div>
  );
}
