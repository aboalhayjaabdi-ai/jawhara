import { redirect } from "next/navigation";

// Moved: the template editor now lives under E-post → Mallar (all e-mails in one place).
export default function EmailTemplatesMovedPage() {
  redirect("/admin/email/mallar");
}
