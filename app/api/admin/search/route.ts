import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin/auth";
import { createAuthServerClient } from "@/lib/supabase/server-auth";
import { mediaUrl } from "@/lib/supabase/media";

/**
 * Global admin search (top bar / mobile search sheet). All matching and ranking happens in the
 * database -- public.admin_search() in supabase/migrations/0058_admin_global_search.sql -- over
 * the whole catalogue, not just the rows a page happens to show: order numbers, names, e-mail,
 * phone numbers in any format, shipping addresses, postcodes, tracking numbers, SKUs, variants and
 * product ids, diacritic- and case-insensitive with typo tolerance on names/titles.
 *
 * Runs as the signed-in admin (cookie-bound client); the SQL function re-checks is_admin() itself,
 * and middleware already keeps the fulfillment_staff role off /api/admin/*.
 */
export const dynamic = "force-dynamic";

const EMPTY = { orders: [], customers: [], products: [], orders_total: 0, customers_total: 0, products_total: 0 };

export async function GET(request: Request) {
  await requireAdmin();

  const url = new URL(request.url);
  const q = (url.searchParams.get("q") ?? "").trim().slice(0, 120);
  const limit = Math.min(Math.max(Number(url.searchParams.get("limit")) || 6, 1), 25);
  if (q.length < 2) return NextResponse.json(EMPTY);

  const supabase = await createAuthServerClient();
  const { data, error } = await supabase.rpc("admin_search", { p_q: q, p_limit: limit });

  if (error) {
    console.error("admin_search failed", error);
    return NextResponse.json({ ...EMPTY, error: "Sökningen misslyckades. Försök igen." }, { status: 500 });
  }

  const result = (data ?? EMPTY) as Omit<typeof EMPTY, "products"> & { products: ({ image_path: string | null } & Record<string, unknown>)[] };
  return NextResponse.json(
    {
      ...result,
      products: (result.products ?? []).map(({ image_path, ...p }) => ({ ...p, image_url: image_path ? mediaUrl(image_path) : null })),
    },
    { headers: { "Cache-Control": "private, no-store" } }
  );
}
