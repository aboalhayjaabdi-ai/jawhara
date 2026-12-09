"use client";

import { AreaChart, Area, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid } from "recharts";

function formatSek(amount: number) {
  return `${Math.round(amount).toLocaleString("sv-SE")} kr`;
}

function formatDateLabel(iso: string) {
  return new Date(iso).toLocaleDateString("sv-SE", { month: "short", day: "numeric" });
}

export function SalesTrendChart({ data }: { data: { date: string; total: number }[] }) {
  if (data.length === 0) {
    return <div className="flex h-64 items-center justify-center text-[13px] text-gray-500">Ingen försäljning under perioden.</div>;
  }

  return (
    <ResponsiveContainer width="100%" height={260}>
      <AreaChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
        <defs>
          <linearGradient id="salesFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#303030" stopOpacity={0.12} />
            <stop offset="100%" stopColor="#303030" stopOpacity={0} />
          </linearGradient>
        </defs>
        <CartesianGrid vertical={false} stroke="#ebebeb" />
        <XAxis
          dataKey="date"
          tickFormatter={formatDateLabel}
          tick={{ fontSize: 11, fill: "#616161" }}
          axisLine={false}
          tickLine={false}
        />
        <YAxis tickFormatter={(v) => formatSek(v)} tick={{ fontSize: 11, fill: "#616161" }} axisLine={false} tickLine={false} width={70} />
        <Tooltip
          formatter={((value: number) => [formatSek(value), "Försäljning"]) as any}
          labelFormatter={((label: string) => formatDateLabel(label)) as any}
          contentStyle={{ borderRadius: 8, border: "1px solid #e3e3e3", fontSize: 12, boxShadow: "0 4px 12px rgba(0,0,0,0.08)" }}
        />
        <Area type="monotone" dataKey="total" stroke="#303030" strokeWidth={2} fill="url(#salesFill)" isAnimationActive={false} />
      </AreaChart>
    </ResponsiveContainer>
  );
}
