import { requireAdmin } from "@/lib/admin/auth";
import { listStaff } from "@/lib/admin/staff";
import { StaffList } from "@/components/admin/staff-list";
import { Banner, PageHeader } from "@/components/admin/ui";

export const dynamic = "force-dynamic";
export const metadata = { title: "Personal" };

export default async function AdminStaffPage() {
  const admin = await requireAdmin();

  if (admin.role !== "admin") {
    return (
      <div className="adm-page-narrow">
        <PageHeader title="Personal" backHref="/admin/settings" backLabel="Tillbaka till inställningar" />
        <Banner tone="info">
          Den här sidan är endast tillgänglig för administratörer. Kontakta en administratör om du behöver hantera personalkonton.
        </Banner>
      </div>
    );
  }

  const staff = await listStaff();

  return (
    <div className="adm-page-narrow">
      <PageHeader title="Personal" backHref="/admin/settings" backLabel="Tillbaka till inställningar" subtitle="Bjud in medarbetare, hantera roller och inaktivera åtkomst." />
      <StaffList initial={staff} selfAdminId={admin.adminId} />
    </div>
  );
}
