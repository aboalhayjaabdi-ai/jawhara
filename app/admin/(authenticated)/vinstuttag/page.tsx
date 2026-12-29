import { redirect } from "next/navigation";
import { requireAdmin } from "@/lib/admin/auth";
import { getCashReport } from "@/lib/profit/cash-report";
import { PageHeader } from "@/components/admin/ui";
import { CashPlanView } from "@/components/admin/profit/cash-plan";
import { isRestrictedRole } from "@/lib/admin/permissions";

export const dynamic = "force-dynamic";
export const metadata = { title: "Vinstuttag", robots: { index: false, follow: false } };

export default async function CashPlanPage() {
  const admin = await requireAdmin();
  // The bank balance and the profit are for the owner's full admin accounts only.
  if (isRestrictedRole(admin.role)) redirect("/admin/orders");
  const report = await getCashReport();

  return (
    <div className="adm-page-narrow">
      <PageHeader title="Vinstuttag" backHref="/admin" backLabel="Startsida" subtitle="Hur mycket du kan ta ut från företagskontot utan att det saknas pengar till inköp eller frakt. Skatt och moms räknas inte här." />
      <CashPlanView report={report} />
    </div>
  );
}
