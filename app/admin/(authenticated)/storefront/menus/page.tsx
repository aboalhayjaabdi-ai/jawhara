import { listMenusWithItems } from "@/lib/admin/storefront-menus";
import { MenuItemList } from "@/components/admin/menu-item-list";
import { PageHeader } from "@/components/admin/ui";

export const dynamic = "force-dynamic";

export default async function StorefrontMenusPage() {
  const menus = await listMenusWithItems();

  return (
    <div className="adm-page-narrow">
      <PageHeader title="Menyer" backHref="/admin/storefront" backLabel="Tillbaka till webbutiken" subtitle="Huvudmenyn (desktop/mobil-navigering) och de fyra fotlänkskolumnerna. Ändringar sparas och blir synliga direkt – de har inget separat utkast/publicera-steg som startsidans sektioner." />

      <div className="space-y-4">
        {menus.map((menu) => (
          <MenuItemList key={menu.id} menu={menu} />
        ))}
      </div>
    </div>
  );
}
