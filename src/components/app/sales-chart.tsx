"use client";
import { useState } from "react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { formatBHD } from "@/lib/money";
import { cn } from "@/lib/utils";

export interface Bucket { bucket: string; total_fils: number; transactions: number }

const LABEL: Record<string, (d: Date) => string> = {
  daily: (d) => d.toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" }),
  weekly: (d) => `Wk ${d.toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" })}`,
  monthly: (d) => d.toLocaleDateString("en-GB", { month: "short", year: "2-digit", timeZone: "UTC" }),
};

/** Single-series sales bar chart. Values are fils; axis shows BD. */
export function SalesChart({ series }: { series: Partial<Record<"daily" | "weekly" | "monthly", Bucket[]>> }) {
  const keys = (Object.keys(series) as ("daily" | "weekly" | "monthly")[]).filter((k) => series[k]);
  const [view, setView] = useState(keys[0]);
  const data = (series[view] ?? []).map((b) => ({ ...b, label: LABEL[view](new Date(`${b.bucket.slice(0, 10)}T00:00:00Z`)), total: Number(b.total_fils) }));
  const hasData = data.some((d) => d.total > 0);

  return (
    <div className="space-y-3">
      {keys.length > 1 && (
        <div className="flex w-fit rounded-lg border p-0.5" role="tablist">
          {keys.map((k) => (
            <button key={k} role="tab" aria-selected={view === k} onClick={() => setView(k)}
              className={cn("rounded-md px-3 py-1 text-sm capitalize", view === k ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground")}>
              {k}
            </button>
          ))}
        </div>
      )}
      <div className="h-64 w-full">
        {hasData ? (
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data} margin={{ top: 8, right: 4, left: 4, bottom: 0 }} barCategoryGap={2}>
              <CartesianGrid vertical={false} stroke="var(--border)" />
              <XAxis dataKey="label" tickLine={false} axisLine={false} fontSize={11} interval="preserveStartEnd" minTickGap={16} stroke="var(--muted-foreground)" />
              <YAxis tickLine={false} axisLine={false} fontSize={11} width={56} stroke="var(--muted-foreground)"
                tickFormatter={(v: number) => formatBHD(Math.round(v), { prefix: false }).replace(/\.000$/, "")} />
              <Tooltip
                cursor={{ fill: "var(--muted)", opacity: 0.6 }}
                content={({ active, payload }) => {
                  if (!active || !payload?.length) return null;
                  const p = payload[0].payload as (typeof data)[number];
                  return (
                    <div className="rounded-lg border bg-popover px-3 py-2 text-sm shadow-md">
                      <p className="font-medium">{p.label}</p>
                      <p className="tabular">{formatBHD(p.total)}</p>
                      <p className="text-xs text-muted-foreground">{p.transactions} sales</p>
                    </div>
                  );
                }}
              />
              <Bar dataKey="total" fill="var(--chart-1)" radius={[4, 4, 0, 0]} maxBarSize={36} />
            </BarChart>
          </ResponsiveContainer>
        ) : (
          <div className="flex h-full items-center justify-center rounded-lg border border-dashed text-sm text-muted-foreground">No sales in this period yet.</div>
        )}
      </div>
    </div>
  );
}
