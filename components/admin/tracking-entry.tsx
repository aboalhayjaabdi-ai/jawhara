"use client";

import { useMemo, useState, useTransition } from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { AdminLocale } from "@/lib/admin/auth";
import { t, type I18nKey } from "@/lib/admin/i18n";
import type { TrackingOrderView, SavedStep } from "@/lib/fulfillment/item-tracking";
import type { PlanStep } from "@/lib/fulfillment/item-tracking-plan";
import { parseTrackingText, type ParseWarning } from "@/lib/fulfillment/parse-tracking-text";
import { previewTrackingAction, saveTrackingAction } from "@/app/admin/(authenticated)/orders/sparning/actions";
import { Dialog } from "./dialog";
import { toast } from "./confirm-dialog";

function formatDate(iso: string, locale: AdminLocale) {
  return new Date(iso).toLocaleDateString(locale === "zh" ? "zh-CN" : "sv-SE", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Stockholm" });
}

const STEP_TONE: Record<PlanStep["kind"], string> = {
  new_shipment: "adm-badge adm-badge-success",
  add_tracking: "adm-badge adm-badge-success",
  change_tracking: "adm-badge adm-badge-warning",
  unchanged: "adm-badge",
  error: "adm-badge adm-badge-critical",
};

const OUTCOME_TONE: Record<SavedStep["outcome"], string> = {
  saved: "adm-badge adm-badge-success",
  pending: "adm-badge adm-badge-info",
  unchanged: "adm-badge",
  failed: "adm-badge adm-badge-critical",
};

function stepError(step: PlanStep | SavedStep, locale: AdminLocale): string | null {
  if ("detail" in step && step.detail && step.outcome === "failed") return step.detail;
  if (step.kind !== "error") return null;
  // The Swedish message may carry the names of the other products in a shared package.
  return locale === "sv" ? step.message : t(locale, `tracking.err.${step.code}` as I18nKey);
}

function StepList({ steps, locale, saved }: { steps: (PlanStep | SavedStep)[]; locale: AdminLocale; saved: boolean }) {
  return (
    <ul className="divide-y divide-gray-100 rounded-lg border border-gray-200">
      {steps.map((s, idx) => {
        const err = stepError(s, locale);
        const outcome = saved && "outcome" in s ? s.outcome : null;
        return (
          <li key={idx} className="px-3 py-2.5 text-[13px]">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <span className="font-semibold text-gray-900">{s.orderNumber ?? "?"}</span>
              <span className="font-mono text-[13px] text-gray-900">{s.trackingNumber}</span>
              {outcome ? (
                <span className={OUTCOME_TONE[outcome]}>{t(locale, `tracking.result.${outcome}` as I18nKey)}</span>
              ) : (
                <span className={STEP_TONE[s.kind]}>{t(locale, `tracking.step.${s.kind}` as I18nKey)}</span>
              )}
              {"customerNotified" in s && s.customerNotified && <span className="text-xs text-gray-500">· {t(locale, "tracking.emailSent")}</span>}
              {s.kind === "change_tracking" && s.previous && (
                <span className="text-xs text-gray-500">
                  ({t(locale, "tracking.previous")}: <s className="font-mono">{s.previous}</s>)
                </span>
              )}
            </div>
            <ul className="mt-1 text-gray-700">
              {s.items.map((i) => (
                <li key={i.orderItemId}>
                  • {i.title}
                  {i.variant ? ` – ${i.variant}` : ""}
                  {i.quantity > 1 ? ` × ${i.quantity}` : ""}
                </li>
              ))}
            </ul>
            {err && <div className="mt-1 text-[#8e1f0b]">{err}</div>}
          </li>
        );
      })}
    </ul>
  );
}

function warningText(w: ParseWarning, locale: AdminLocale): string {
  switch (w.kind) {
    case "unknown_order":
      return `${t(locale, "tracking.warn.unknown_order")} ${w.value}`;
    case "no_order":
      return `${t(locale, "tracking.warn.no_order")} ${w.value}`;
    case "extra_number":
      return `${t(locale, "tracking.warn.extra_number")} ${w.orderNumber}: ${w.value}`;
    case "unassigned":
      return `${w.count} ${t(locale, "tracking.warn.unassigned")} ${w.orderNumber}`;
  }
}

export function TrackingEntry({ orders, locale, emptyText }: { orders: TrackingOrderView[]; locale: AdminLocale; emptyText: string }) {
  const router = useRouter();
  const [values, setValues] = useState<Record<string, string>>({});
  const [filled, setFilled] = useState<Set<string>>(new Set());
  const [paste, setPaste] = useState("");
  const [warnings, setWarnings] = useState<ParseWarning[]>([]);
  const [review, setReview] = useState<PlanStep[] | null>(null);
  const [results, setResults] = useState<SavedStep[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [checking, startCheck] = useTransition();
  const [saving, startSave] = useTransition();

  const entries = useMemo(
    () =>
      Object.entries(values)
        .map(([orderItemId, v]) => ({ orderItemId, trackingNumber: v.trim() }))
        .filter((e) => e.trackingNumber),
    [values]
  );
  const savable = review ? review.filter((s) => s.kind !== "error" && s.kind !== "unchanged").length : 0;

  function fill() {
    const r = parseTrackingText(
      paste,
      orders.map((o) => ({ orderNumber: o.orderNumber, items: o.items.map((i) => ({ id: i.id, title: i.title, variant: i.variant, needsTracking: i.needsTracking })) }))
    );
    setWarnings(r.warnings);
    if (r.numbersFound === 0) {
      toast(t(locale, "tracking.noneFound"), { error: true });
      return;
    }
    setValues((v) => ({ ...v, ...Object.fromEntries(r.assignments.map((a) => [a.orderItemId, a.trackingNumber])) }));
    setFilled(new Set(r.assignments.map((a) => a.orderItemId)));
    if (r.assignments.length) toast(`${r.assignments.length} ${t(locale, "tracking.filled")}`);
    const first = r.assignments[0];
    if (first) document.getElementById(`trk-${first.orderItemId}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
  }

  function check() {
    setError(null);
    startCheck(async () => {
      const res = await previewTrackingAction(entries);
      if (!res.ok) setError(res.error);
      else setReview(res.steps);
    });
  }

  function save() {
    startSave(async () => {
      const res = await saveTrackingAction(entries);
      setReview(null);
      if (!res.ok) {
        setError(res.error);
        return;
      }
      setResults(res.steps);
      // Keep only the numbers that did not go through, so they can be corrected and saved again.
      const failedIds = new Set(res.steps.filter((s) => s.outcome === "failed").flatMap((s) => s.items.map((i) => i.orderItemId)));
      setValues((v) => Object.fromEntries(Object.entries(v).filter(([id]) => failedIds.has(id))));
      setFilled(new Set());
      setPaste("");
      setWarnings([]);
      const ok = res.steps.filter((s) => s.outcome === "saved" || s.outcome === "pending").length;
      const failed = res.steps.filter((s) => s.outcome === "failed").length;
      toast(`${ok} ${t(locale, "tracking.savedCount")}${failed ? ` · ${failed} ${t(locale, "tracking.failedCount")}` : ""}`, { error: failed > 0 });
      router.refresh();
      window.scrollTo({ top: 0, behavior: "smooth" });
    });
  }

  return (
    <div className="pb-24">
      <section className="adm-card adm-card-pad mb-4">
        <h2 className="adm-card-title">{t(locale, "tracking.pasteTitle")}</h2>
        <p className="adm-help mt-1">{t(locale, "tracking.pasteHelp")}</p>
        <textarea
          value={paste}
          onChange={(e) => setPaste(e.target.value)}
          rows={5}
          spellCheck={false}
          placeholder={"#9010189 ZS29441138299\n#9010179 väska 4PX3003517246432CN, plånbok ZS26695156899"}
          className="adm-textarea mt-3 w-full font-mono text-[13px]"
        />
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <button type="button" className="adm-btn adm-btn-primary" onClick={fill} disabled={!paste.trim() || orders.length === 0}>
            {t(locale, "tracking.fill")}
          </button>
        </div>
        {warnings.length > 0 && (
          <ul className="mt-3 space-y-1 text-[13px] text-[#8a6116]">
            {warnings.map((w, i) => (
              <li key={i}>⚠ {warningText(w, locale)}</li>
            ))}
          </ul>
        )}
      </section>

      {error && <div className="adm-banner adm-banner-critical mb-4">{error}</div>}

      {results && results.length > 0 && (
        <section className="adm-card adm-card-pad mb-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="adm-card-title">{t(locale, "tracking.result.saved")}</h2>
            <button type="button" className="adm-btn adm-btn-plain adm-btn-sm" onClick={() => setResults(null)}>
              ✕
            </button>
          </div>
          <div className="mt-3">
            <StepList steps={results} locale={locale} saved />
          </div>
        </section>
      )}

      {orders.length === 0 ? (
        <section className="adm-card">
          <p className="px-4 py-12 text-center text-[13px] text-gray-500">{emptyText}</p>
        </section>
      ) : (
        <div className="space-y-3">
          {orders.map((o) => (
            <section key={o.id} className="adm-card overflow-hidden">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 border-b border-gray-100 px-4 py-3 md:px-5">
                <Link href={`/admin/orders/${o.id}`} className="text-[15px] font-semibold text-gray-900 hover:underline">
                  {o.orderNumber}
                </Link>
                <span className="text-[13px] text-gray-500">{formatDate(o.createdAt, locale)}</span>
                {o.recipient && <span className="text-[13px] text-gray-600">· {o.recipient}</span>}
                {o.testOrder && <span className="adm-badge adm-badge-warning">{t(locale, "tracking.testOrder")}</span>}
                {o.missing > 0 && (
                  <span className="adm-badge adm-badge-warning ml-auto">
                    {o.missing} {t(locale, "tracking.missingCount")}
                  </span>
                )}
              </div>
              <ul className="divide-y divide-gray-100">
                {o.items.map((item) => {
                  const fullyRefunded = item.refunded >= item.quantity;
                  const withNumber = item.tracking.filter((tr) => tr.trackingNumber);
                  const value = values[item.id] ?? "";
                  return (
                    <li key={item.id} id={`trk-${item.id}`} className={`flex gap-3 px-4 py-3 md:px-5 ${filled.has(item.id) ? "bg-[#fff8db]" : ""}`}>
                      <div className="relative h-14 w-14 flex-shrink-0 overflow-hidden rounded-lg border border-gray-200 bg-gray-50">
                        {item.imageUrl ? (
                          <Image src={item.imageUrl} alt="" fill sizes="56px" className="object-cover" />
                        ) : (
                          <div className="flex h-full w-full items-center justify-center p-1 text-center text-[10px] leading-3 text-gray-400">{t(locale, "order.noImage")}</div>
                        )}
                      </div>
                      <div className="min-w-0 flex-1 text-[13px]">
                        <div className="font-medium text-gray-900">{item.title}</div>
                        <div className="text-gray-600">
                          {[item.variant, `${t(locale, "order.qty")}: ${item.quantity}`, item.sku ? `SKU: ${item.sku}` : null].filter(Boolean).join(" · ")}
                        </div>

                        {/* The tracking number this product was shipped with, right under it. */}
                        <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                          {withNumber.map((tr) => (
                            <span key={tr.fulfillmentId} className="inline-flex items-center gap-1.5 rounded-md border border-[#b4e5c8] bg-[#e8f7ee] px-2 py-0.5">
                              <span className="text-[11px] font-medium uppercase tracking-wide text-[#0c5132]">{t(locale, "order.trackingNumber")}</span>
                              {tr.url ? (
                                <a href={tr.url} target="_blank" rel="noreferrer" className="font-mono text-[13px] font-semibold text-[#0c5132] hover:underline">
                                  {tr.trackingNumber}
                                </a>
                              ) : (
                                <span className="select-all font-mono text-[13px] font-semibold text-[#0c5132]">{tr.trackingNumber}</span>
                              )}
                              {tr.carrier && <span className="text-[11px] text-[#0c5132]/80">{tr.carrier}</span>}
                            </span>
                          ))}
                          {item.tracking.some((tr) => !tr.trackingNumber) && <span className="adm-badge adm-badge-warning">{t(locale, "tracking.shippedNoNumber")}</span>}
                          {item.tracking.length === 0 && !fullyRefunded && <span className="adm-badge">{t(locale, "tracking.none")}</span>}
                          {fullyRefunded && <span className="adm-badge">{t(locale, "tracking.refunded")}</span>}
                        </div>

                        {!fullyRefunded && !o.blocked && (
                          <input
                            type="text"
                            value={value}
                            onChange={(e) => setValues((v) => ({ ...v, [item.id]: e.target.value }))}
                            placeholder={withNumber.length ? t(locale, "tracking.changeNumber") : t(locale, "tracking.newNumber")}
                            aria-label={`${t(locale, "tracking.newNumber")}: ${item.title}`}
                            autoCapitalize="characters"
                            autoComplete="off"
                            spellCheck={false}
                            className="adm-input mt-2 w-full max-w-sm font-mono uppercase"
                          />
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
      )}

      {entries.length > 0 && (
        <div className="fixed inset-x-0 bottom-0 z-40 flex justify-center px-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] lg:pl-[var(--adm-sidebar-w,15rem)]">
          <div role="toolbar" className="flex w-full max-w-2xl flex-wrap items-center gap-2 rounded-xl bg-[#1a1a1a] p-2 pl-3 text-[13px] text-white shadow-2xl">
            <span className="mr-auto font-medium">
              {entries.length} {t(locale, "tracking.toSave")}
            </span>
            <button
              type="button"
              className="adm-btn adm-btn-sm"
              onClick={() => {
                setValues({});
                setFilled(new Set());
              }}
            >
              {t(locale, "tracking.clear")}
            </button>
            <button type="button" className="adm-btn adm-btn-sm adm-btn-primary" onClick={check} disabled={checking}>
              {checking ? t(locale, "tracking.checking") : t(locale, "tracking.save")}
            </button>
          </div>
        </div>
      )}

      <Dialog
        open={!!review}
        onClose={() => !saving && setReview(null)}
        title={t(locale, "tracking.reviewTitle")}
        size="lg"
        footer={
          <>
            <button type="button" className="adm-btn" onClick={() => setReview(null)} disabled={saving}>
              {t(locale, "tracking.cancel")}
            </button>
            <button type="button" className="adm-btn adm-btn-primary" onClick={save} disabled={saving || savable === 0}>
              {saving ? t(locale, "tracking.saving") : `${t(locale, "tracking.confirm")} (${savable})`}
            </button>
          </>
        }
      >
        {review && (
          <div className="space-y-3">
            <div className="adm-banner adm-banner-info text-[13px]">{t(locale, "tracking.emailNote")}</div>
            {savable === 0 && <div className="text-[13px] text-[#8e1f0b]">{t(locale, "tracking.nothingToSave")}</div>}
            <StepList steps={review} locale={locale} saved={false} />
          </div>
        )}
      </Dialog>
    </div>
  );
}
