import type { DiscountImpact } from "@/lib/admin/discount-guard";

export function DiscountImpactWarning({ impact }: { impact: DiscountImpact }) {
  if (impact.length === 0) return null;
  return (
    <div className="adm-banner adm-banner-warning">
      <div className="font-medium">Påverkar aktiva rabatter</div>
      <ul className="mt-1 list-inside list-disc">
        {Array.from(new Map(impact.map((d) => [d.id, d])).values()).map((d) => (
          <li key={d.id}>{d.title}</li>
        ))}
      </ul>
      <p className="mt-1 text-xs text-[#8a6116]">
        Den här ändringen kan göra att rabatten slutar matcha den här varan eller kollektionen, utan felmeddelande.
      </p>
    </div>
  );
}
