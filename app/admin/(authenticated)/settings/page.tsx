import Link from "next/link";
import { getStoreSettings } from "@/lib/admin/store-settings";
import { StoreSettingsForm } from "@/components/admin/store-settings-form";
import { PageHeader } from "@/components/admin/ui";
import { IconChevronRight, IconTruck, IconDiscount, IconAnalytics, IconArrowRight, IconStaff, IconShield, IconList, IconRefresh } from "@/components/admin/icons";

export const dynamic = "force-dynamic";
export const metadata = { title: "Inställningar" };

const SECTIONS = [
  { href: "/admin/settings/shipping", label: "Frakt och leverans", description: "Fraktzoner, priser och transportörer", icon: IconTruck },
  { href: "/admin/settings/payments", label: "Betalningar", description: "Betalleverantör, kassa och betalningar", icon: IconDiscount },
  { href: "/admin/settings/marketing", label: "Marknadsföring och analys", description: "Spårningspixlar och Meta CAPI", icon: IconAnalytics },
  { href: "/admin/settings/redirects", label: "Omdirigeringar", description: "Skicka gamla länkar vidare till nya sidor", icon: IconArrowRight },
  { href: "/admin/settings/shopify-synk", label: "Synka nya produkter till Shopify", description: "Gör nya produkter köpbara i kassan", icon: IconRefresh },
  { href: "/admin/staff", label: "Personal", description: "Konton och behörigheter", icon: IconStaff },
  { href: "/admin/security", label: "Säkerhet", description: "Tvåfaktorsautentisering för ditt konto", icon: IconShield },
  { href: "/admin/audit-log", label: "Aktivitetslogg", description: "Alla ändringar som gjorts i admin", icon: IconList },
];

export default async function AdminSettingsPage() {
  const settings = await getStoreSettings();

  return (
    <div className="adm-page-narrow">
      <PageHeader title="Inställningar" />

      <nav aria-label="Inställningsområden" className="adm-card mb-4 overflow-hidden">
        <ul className="grid grid-cols-1 gap-px bg-gray-100 sm:grid-cols-2">
          {SECTIONS.map(({ href, label, description, icon: Icon }) => (
            <li key={href} className="bg-white sm:last:odd:col-span-2">
              <Link href={href} prefetch={false} className="flex items-center gap-3 px-4 py-3 hover:bg-gray-50 active:bg-gray-50">
                <span className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg bg-gray-100 text-gray-700">
                  <Icon size={16} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[13px] font-semibold text-gray-900">{label}</span>
                  <span className="block truncate text-xs text-gray-600">{description}</span>
                </span>
                <IconChevronRight size={16} className="flex-shrink-0 text-gray-400" />
              </Link>
            </li>
          ))}
        </ul>
      </nav>

      <h2 className="mb-2 mt-6 text-[13px] font-semibold text-gray-900">Butiksuppgifter</h2>
      <StoreSettingsForm
        initial={{
          businessName: settings.businessName,
          supportEmail: settings.supportEmail,
          supportPhone: settings.supportPhone,
          businessAddress: settings.businessAddress,
          vatRatePercent: settings.vatRatePercent,
        }}
        initialLogoUrl={settings.logoUrl}
      />
    </div>
  );
}
