"use client";
import { useRouter, usePathname } from "next/navigation";
import { useState } from "react";
import { Search, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { SalesFilters } from "./query";

export function SalesFiltersBar({ filters }: { filters: SalesFilters }) {
  const router = useRouter();
  const pathname = usePathname();
  const [f, setF] = useState<SalesFilters>(filters);

  function apply(next: SalesFilters) {
    const qs = new URLSearchParams(Object.entries(next).filter(([, v]) => v) as [string, string][]);
    router.push(`${pathname}?${qs}`);
  }

  return (
    <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); apply(f); }}>
      <div className="relative min-w-56 flex-1">
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input value={f.q ?? ""} onChange={(e) => setF({ ...f, q: e.target.value })} placeholder="Receipt, student, grade or section" className="h-10 pl-9" />
      </div>
      <label className="text-xs text-muted-foreground">From<Input type="date" value={f.from ?? ""} onChange={(e) => setF({ ...f, from: e.target.value })} className="h-10" /></label>
      <label className="text-xs text-muted-foreground">To<Input type="date" value={f.to ?? ""} onChange={(e) => setF({ ...f, to: e.target.value })} className="h-10" /></label>
      <Select value={f.status ?? "all"} onValueChange={(v) => setF({ ...f, status: v === "all" ? undefined : v })}>
        <SelectTrigger className="h-10 w-40"><SelectValue /></SelectTrigger>
        <SelectContent>
          <SelectItem value="all">All statuses</SelectItem>
          <SelectItem value="completed">Paid</SelectItem>
          <SelectItem value="partially_refunded">Part refunded</SelectItem>
          <SelectItem value="refunded">Refunded</SelectItem>
          <SelectItem value="voided">Cancelled</SelectItem>
        </SelectContent>
      </Select>
      <Button type="submit" className="h-10">Filter</Button>
      {(filters.q || filters.from || filters.to || filters.status) && (
        <Button type="button" variant="ghost" className="h-10" onClick={() => { setF({}); apply({}); }}><X /> Reset</Button>
      )}
    </form>
  );
}
