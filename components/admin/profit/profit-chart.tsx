"use client";

import { ComposedChart, Area, Bar, Cell, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid, ReferenceLine } from "recharts";
import type { Bucket } from "@/lib/profit/calc";
import { sek } from "@/lib/profit/format";

const GREEN = "#0c7a43";
const RED = "#c70a24";
const INK = "#303030";

function label(date: string, bucket: Bucket, long = false) {
  const d = new Date(`${date}T12:00:00Z`);
  if (bucket === "month") return d.toLocaleDateString("sv-SE", { month: long ? "long" : "short", year: "numeric", timeZone: "UTC" });
  const s = d.toLocaleDateString("sv-SE", { day: "numeric", month: "short", timeZone: "UTC" });
  return bucket === "week" && long ? `Veckan från ${s}` : s;
}

function compact(v: number) {
  if (Math.abs(v) >= 1000) return `${(v / 1000).toLocaleString("sv-SE", { maximumFractionDigits: 1 })} tkr`;
  return `${Math.round(v)} kr`;
}

type Point = { date: string; revenue: number; profit: number; costs: number };

function TooltipBox({ active, payload, bucket }: { active?: boolean; payload?: { payload: Point }[]; bucket: Bucket }) {
  if (!active || !payload?.length) return null;
  const p = payload[0].payload;
  return (
    <div className="rounded-lg border border-gray-200 bg-white px-3 py-2 text-xs shadow-lg">
      <div className="mb-1 font-semibold text-gray-900">{label(p.date, bucket, true)}</div>
      <div className="flex justify-between gap-6 text-gray-600">
        Omsättning <span className="tabular-nums text-gray-900">{sek(p.revenue)}</span>
      </div>
      <div className="flex justify-between gap-6 text-gray-600">
        Kostnader <span className="tabular-nums text-gray-900">−{sek(p.costs)}</span>
      </div>
      <div className="mt-1 flex justify-between gap-6 border-t border-gray-100 pt-1 font-semibold text-gray-900">
        Vinst <span className="tabular-nums">{sek(p.profit)}</span>
      </div>
    </div>
  );
}

export function ProfitChart({ data, bucket }: { data: Point[]; bucket: Bucket }) {
  if (data.every((d) => d.revenue === 0 && d.costs === 0)) {
    return <div className="flex h-56 items-center justify-center text-[13px] text-gray-500">Ingen försäljning under perioden.</div>;
  }
  return (
    <div>
      <div className="mb-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-gray-600" aria-hidden>
        <span className="flex items-center gap-1.5">
          <span className="inline-block h-0.5 w-4 rounded" style={{ background: INK }} /> Omsättning
        </span>
        <span className="flex items-center gap-1.5">
          <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: GREEN }} /> Vinst
        </span>
        <span className="flex items-center gap-1.5">
          <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: RED }} /> Förlust
        </span>
        <span className="ml-auto text-gray-500">per {bucket === "day" ? "dag" : bucket === "week" ? "vecka" : "månad"}</span>
      </div>
      <ResponsiveContainer width="100%" height={260}>
        <ComposedChart data={data} margin={{ top: 8, right: 4, bottom: 0, left: 0 }} barCategoryGap="22%">
          <defs>
            <linearGradient id="revFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={INK} stopOpacity={0.1} />
              <stop offset="100%" stopColor={INK} stopOpacity={0} />
            </linearGradient>
          </defs>
          <CartesianGrid vertical={false} stroke="#ebebeb" />
          <XAxis dataKey="date" tickFormatter={(d) => label(d, bucket)} tick={{ fontSize: 11, fill: "#616161" }} axisLine={false} tickLine={false} minTickGap={16} />
          <YAxis tickFormatter={compact} tick={{ fontSize: 11, fill: "#616161" }} axisLine={false} tickLine={false} width={58} />
          <ReferenceLine y={0} stroke="#b5b5b5" />
          <Tooltip content={<TooltipBox bucket={bucket} />} cursor={{ fill: "rgba(0,0,0,0.04)" }} />
          <Bar dataKey="profit" radius={[3, 3, 3, 3]} maxBarSize={28} isAnimationActive={false}>
            {data.map((d) => (
              <Cell key={d.date} fill={d.profit >= 0 ? GREEN : RED} />
            ))}
          </Bar>
          <Area type="monotone" dataKey="revenue" stroke={INK} strokeWidth={2} fill="url(#revFill)" dot={false} activeDot={{ r: 4 }} isAnimationActive={false} />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}
