import { supabaseService } from "@/lib/supabase/service-client";
import { NOTIFICATION_KINDS, getEmailSettings, type NotificationKind } from "./settings";

if (typeof window !== "undefined") {
  throw new Error("lib/email/system/notifications.ts must never be imported into client code");
}

const DEFAULT_PRIORITY = new Map<string, string>(NOTIFICATION_KINDS.map(([k, , p]) => [k, p]));

/**
 * Creates an in-admin notification (bell in E-post). Respects the admin's choice of which kinds to
 * show; `dedupeKey` makes repeated calls for the same event a no-op. Never throws.
 */
export async function notify(input: {
  kind: NotificationKind;
  title: string;
  body?: string | null;
  link?: string | null;
  dedupeKey?: string | null;
  priority?: "low" | "normal" | "high" | "urgent";
}): Promise<void> {
  try {
    const settings = await getEmailSettings();
    if (settings.notifications[input.kind] === false) return;
    await supabaseService.from("email_notifications").upsert(
      {
        kind: input.kind,
        priority: input.priority ?? DEFAULT_PRIORITY.get(input.kind) ?? "normal",
        title: input.title.slice(0, 200),
        body: input.body?.slice(0, 1000) ?? null,
        link: input.link ?? null,
        dedupe_key: input.dedupeKey ?? null,
      },
      { onConflict: "dedupe_key", ignoreDuplicates: true }
    );
  } catch (err) {
    console.error("notify failed", err);
  }
}
