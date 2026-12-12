"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin, logAdminAction } from "@/lib/admin/auth";
import { previewItemTracking, saveItemTracking, type SavedStep } from "@/lib/fulfillment/item-tracking";
import type { PlanEntry, PlanStep } from "@/lib/fulfillment/item-tracking-plan";

/**
 * Tracking numbers per product (admin → Ordrar → Spårningsnummer). Open to every admin role,
 * fulfillment_staff included: registering shipments and tracking numbers is exactly that role's
 * job (same as "Lägg till leverans" / "Redigera spårning" on the order page).
 */

export async function previewTrackingAction(entries: PlanEntry[]): Promise<{ ok: true; steps: PlanStep[] } | { ok: false; error: string }> {
  await requireAdmin();
  try {
    return { ok: true, steps: await previewItemTracking(entries) };
  } catch (err) {
    console.error("previewTrackingAction failed", err);
    return { ok: false, error: "Kunde inte kontrollera spårningsnumren." };
  }
}

export async function saveTrackingAction(entries: PlanEntry[]): Promise<{ ok: true; steps: SavedStep[] } | { ok: false; error: string }> {
  const admin = await requireAdmin();
  let steps: SavedStep[];
  try {
    steps = await saveItemTracking(entries, { source: "admin", actorId: admin.adminId, auditAction: "orders.tracking_page.create_fulfillment" });
  } catch (err) {
    console.error("saveTrackingAction failed", err);
    return { ok: false, error: "Kunde inte spara spårningsnumren." };
  }
  await logAdminAction(admin.adminId, "orders.tracking_page.save", undefined, undefined, {
    entries: entries.length,
    outcomes: steps.map((s) => ({ order: s.orderNumber, kind: s.kind, outcome: s.outcome, trackingNumber: s.trackingNumber })),
  });
  for (const orderId of new Set(steps.map((s) => s.orderId).filter((id): id is string => !!id))) revalidatePath(`/admin/orders/${orderId}`);
  revalidatePath("/admin/orders");
  revalidatePath("/admin/orders/sparning");
  return { ok: true, steps };
}
