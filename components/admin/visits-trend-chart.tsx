"use client";

import { AreaChart, Area, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid } from "recharts";

function formatDateLabel(iso: string) {
  return new Date(`${iso}T00:00:00`).toLocaleDateString("sv-SE", { month: "short", day: "numeric" });
}

export function VisitsTrendChart({ data }: { data: { date: string; visits: number }[] }) {
  if (data.length === 0) {
    return <div className="flex h-64 items-center justify-center text-sm text-gray-400">Inga besök under perioden.</div>;
  }

  return (
    <ResponsiveContainer width="100%" height={260}>
      <AreaChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
        <defs>
          <linearGradient id="visitsFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#303030" stopOpacity={0.18} />
            <stop offset="100%" stopColor="#303030" stopOpacity={0} />
          </linearGradient>
        </defs>
        <CartesianGrid vertical={false} stroke="#ebebeb" />
        <XAxis dataKey="date" tickFormatter={formatDateLabel} tick={{ fontSize: 11, fill: "#616161" }} axisLine={false} tickLine={false} />
        <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: "#616161" }} axisLine={false} tickLine={false} width={40} />
        <Tooltip
          formatter={((value: number) => [value.toLocaleString("sv-SE"), "Besök"]) as any}
          labelFormatter={((label: string) => formatDateLabel(label)) as any}
          contentStyle={{ borderRadius: 8, border: "1px solid #e5e7eb", fontSize: 12 }}
        />
        <Area type="monotone" dataKey="visits" stroke="#303030" strokeWidth={2} fill="url(#visitsFill)" isAnimationActive={false} />
      </AreaChart>
    </ResponsiveContainer>
  );
}
