import { listMenusWithItems } from "@/lib/admin/storefront-menus";
import { MenuItemList } from "@/components/admin/menu-item-list";
import { Banner, PageHeader } from "@/components/admin/ui";

export const dynamic = "force-dynamic";
export const metadata = { title: "Menyer" };

export default async function StorefrontMenusPage() {
  const menus = await listMenusWithItems();

  return (
    <div className="adm-page-narrow">
      <PageHeader title="Menyer" backHref="/admin/storefront" backLabel="Tillbaka till webbutiken" subtitle="Huvudmenyn och sidfotens länkkolumner." />

      <Banner tone="info" className="mb-4">Ändringar i menyerna syns i webbutiken direkt – de har inget utkast som startsidan.</Banner>

      <div className="space-y-4">
        {menus.map((menu) => (
          <MenuItemList key={menu.id} menu={menu} />
        ))}
      </div>
    </div>
  );
}
