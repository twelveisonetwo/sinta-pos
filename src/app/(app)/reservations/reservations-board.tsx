"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CalendarClock, Check, Clock, CreditCard, Plus, TimerReset, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { formatBHD } from "@/lib/money";
import { formatDate, formatTime } from "@/lib/format";
import type { GradeLevel } from "@/lib/types";
import { createReservation, updateReservation } from "./actions";

export interface ReservationRow {
  id: string;
  code: string;
  product_id: string;
  product_name: string;
  image_url: string | null;
  quantity: number;
  price_fils: number;
  customer_name: string;
  customer_grade: string | null;
  customer_section: string | null;
  scheduled_at: string | null;
  hold_until: string;
  status: "reserved" | "paid" | "done" | "cancelled";
  effective_status: "reserved" | "expired" | "paid" | "done" | "cancelled";
  receipt_number: string | null;
  notes: string | null;
  cancel_reason: string | null;
  created_at: string;
  created_by_name: string | null;
}

interface ProductOption { id: string; name: string; price_fils: number; eligible_levels: string[] }

const STATUS: Record<ReservationRow["effective_status"], { label: string; cls: string }> = {
  reserved: { label: "Waiting for payment", cls: "border-gold/60 text-foreground" },
  expired: { label: "Expired", cls: "border-destructive/40 text-destructive" },
  paid: { label: "Paid", cls: "border-success/50 text-success" },
  done: { label: "Done", cls: "border-border text-muted-foreground" },
  cancelled: { label: "Cancelled", cls: "border-border text-muted-foreground line-through" },
};

const HOLDS = [
  { label: "15 min", minutes: 15 },
  { label: "30 min", minutes: 30 },
  { label: "1 hour", minutes: 60 },
  { label: "3 hours", minutes: 180 },
  { label: "1 day", minutes: 1440 },
  { label: "3 days", minutes: 4320 },
];

type Tab = "active" | "done" | "closed";

function useNow(intervalMs = 30_000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(t);
  }, [intervalMs]);
  return now;
}

function timeLeft(untilIso: string, now: number): string {
  const ms = new Date(untilIso).getTime() - now;
  if (ms <= 0) return "time is up";
  const m = Math.round(ms / 60000);
  if (m < 60) return `${m} min left`;
  const h = Math.floor(m / 60);
  if (h < 48) return `${h} h ${m % 60} min left`;
  return `${Math.floor(h / 24)} days left`;
}

export function ReservationsBoard({ rows, products, grades }: { rows: ReservationRow[]; products: ProductOption[]; grades: GradeLevel[] }) {
  const router = useRouter();
  const now = useNow();
  const [tab, setTab] = useState<Tab>("active");
  const [creating, setCreating] = useState(false);
  const [cancelling, setCancelling] = useState<ReservationRow | null>(null);
  const [pending, start] = useTransition();

  // Expiry is computed live on the device too, so a card flips to "Expired" without reloading.
  const live = useMemo(
    () => rows.map((r) => (r.status === "reserved" && new Date(r.hold_until).getTime() < now ? { ...r, effective_status: "expired" as const } : r)),
    [rows, now],
  );
  const groups = {
    active: live.filter((r) => r.status === "reserved" || r.status === "paid"),
    done: live.filter((r) => r.status === "done"),
    closed: live.filter((r) => r.status === "cancelled"),
  };
  const list = groups[tab];

  function act(r: ReservationRow, action: "done" | "extend", extraMinutes?: number) {
    start(async () => {
      const res = await updateReservation({ id: r.id, action, extraMinutes });
      if (!res.ok) return void toast.error(res.error);
      toast.success(action === "done" ? `${r.customer_name}: marked done` : `${r.customer_name}: hold extended`);
      router.refresh();
    });
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex rounded-md border p-0.5">
          {([["active", "Active"], ["done", "Done"], ["closed", "Cancelled"]] as [Tab, string][]).map(([key, label]) => (
            <button
              key={key}
              onClick={() => setTab(key)}
              className={cn("rounded px-4 py-2 text-sm font-medium", tab === key ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground")}
            >
              {label} <span className="opacity-70">{groups[key].length}</span>
            </button>
          ))}
        </div>
        <Button className="h-11 px-5" onClick={() => setCreating(true)}><Plus /> New reservation</Button>
      </div>

      {list.length === 0 ? (
        <div className="flex flex-col items-center gap-2 rounded-lg border border-dashed py-16 text-muted-foreground">
          <CalendarClock className="size-8" />
          <p>{tab === "active" ? "No open reservations." : "Nothing here yet."}</p>
        </div>
      ) : (
        <ul className="grid gap-3 md:grid-cols-2 2xl:grid-cols-3">
          {list.map((r) => {
            const s = STATUS[r.effective_status];
            return (
              <li key={r.id} className={cn("flex flex-col gap-3 rounded-lg border bg-card p-4", r.effective_status === "expired" && "bg-destructive/[0.03]")}>
                <div className="flex items-start gap-3">
                  <div className="size-14 shrink-0 overflow-hidden rounded-md bg-muted">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    {r.image_url && <img src={r.image_url} alt="" className="size-full object-cover" />}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <p className="truncate font-medium">{r.customer_name}</p>
                      <span className={cn("shrink-0 rounded-sm border px-2 py-0.5 text-xs font-medium", s.cls)}>{s.label}</span>
                    </div>
                    <p className="text-sm text-muted-foreground">
                      {[r.customer_grade, r.customer_section].filter(Boolean).join(" · ") || "No grade"} · {r.code}
                    </p>
                    <p className="mt-1 text-sm">
                      {r.quantity > 1 ? `${r.quantity} × ` : ""}{r.product_name} · <span className="tabular font-semibold">{formatBHD(r.price_fils)}</span>
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
                  {r.scheduled_at && (
                    <span className="flex items-center gap-1.5"><CalendarClock className="size-4 text-muted-foreground" />{formatDate(r.scheduled_at)}, {formatTime(r.scheduled_at)}</span>
                  )}
                  {r.status === "reserved" && (
                    <span className={cn("flex items-center gap-1.5", r.effective_status === "expired" ? "text-destructive" : "text-muted-foreground")}>
                      <Clock className="size-4" /> Pay by {formatTime(r.hold_until)} ({timeLeft(r.hold_until, now)})
                    </span>
                  )}
                  {r.receipt_number && <span className="text-muted-foreground">Receipt {r.receipt_number}</span>}
                </div>
                {r.notes && <p className="text-sm text-muted-foreground">“{r.notes}”</p>}
                {r.cancel_reason && <p className="text-sm text-muted-foreground">Reason: {r.cancel_reason}</p>}
                {(r.status === "reserved" || r.status === "paid") && (
                  <div className="mt-auto flex flex-wrap gap-2 border-t pt-3">
                    {r.status === "reserved" && (
                      <>
                        <Button size="sm" onClick={() => router.push(`/pos?reservation=${r.id}`)}><CreditCard /> Take payment</Button>
                        <Button size="sm" variant="outline" disabled={pending} onClick={() => act(r, "extend", 30)}><TimerReset /> +30 min</Button>
                        <Button size="sm" variant="ghost" className="ml-auto text-muted-foreground" onClick={() => setCancelling(r)}><X /> Cancel</Button>
                      </>
                    )}
                    {r.status === "paid" && (
                      <Button size="sm" variant="outline" disabled={pending} onClick={() => act(r, "done")}><Check /> Mark done</Button>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      <Dialog open={creating} onOpenChange={setCreating}>
        <DialogContent className="sm:max-w-lg">
          {creating && <NewReservation products={products} grades={grades} onDone={() => { setCreating(false); router.refresh(); }} />}
        </DialogContent>
      </Dialog>
      <Dialog open={cancelling !== null} onOpenChange={(o) => !o && setCancelling(null)}>
        <DialogContent className="sm:max-w-sm">
          {cancelling && <CancelBody r={cancelling} onDone={() => { setCancelling(null); router.refresh(); }} />}
        </DialogContent>
      </Dialog>
    </div>
  );
}

function NewReservation({ products, grades, onDone }: { products: ProductOption[]; grades: GradeLevel[]; onDone: () => void }) {
  const [f, setF] = useState({ productId: "", quantity: "1", name: "", grade: "", section: "", when: "", hold: 30, notes: "" });
  const [pending, start] = useTransition();
  const level = grades.find((g) => g.grade === f.grade)?.level;
  const options = products.filter((p) => !level || p.eligible_levels.includes(level));
  const chosen = products.find((p) => p.id === f.productId);

  function save() {
    start(async () => {
      const r = await createReservation({
        productId: f.productId, quantity: f.quantity, name: f.name, grade: f.grade || null, section: f.section || null,
        scheduledAt: f.when ? new Date(f.when).toISOString() : null, holdMinutes: f.hold, notes: f.notes || null,
      });
      if (!r.ok) return void toast.error(r.error);
      toast.success(`Reserved for ${f.name}`);
      onDone();
    });
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>New reservation</DialogTitle>
        <DialogDescription>If it isn&apos;t paid before the hold time runs out, it expires.</DialogDescription>
      </DialogHeader>
      <div className="grid gap-4">
        <div className="grid gap-1.5">
          <Label>Student name</Label>
          <Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} className="h-11" maxLength={120} />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div className="grid gap-1.5">
            <Label>Grade</Label>
            <Select value={f.grade} onValueChange={(v) => setF({ ...f, grade: v, productId: "" })}>
              <SelectTrigger className="h-11 w-full"><SelectValue placeholder="Grade" /></SelectTrigger>
              <SelectContent>{grades.map((g) => <SelectItem key={g.grade} value={g.grade}>{g.grade}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div className="grid gap-1.5">
            <Label>Section</Label>
            <Input value={f.section} onChange={(e) => setF({ ...f, section: e.target.value })} className="h-11" maxLength={40} />
          </div>
        </div>
        <div className="grid grid-cols-[1fr_88px] gap-3">
          <div className="grid gap-1.5">
            <Label>Service / item</Label>
            <Select value={f.productId} onValueChange={(v) => setF({ ...f, productId: v })}>
              <SelectTrigger className="h-11 w-full"><SelectValue placeholder="Choose" /></SelectTrigger>
              <SelectContent>
                {options.map((p) => <SelectItem key={p.id} value={p.id}>{p.name} · {formatBHD(p.price_fils)}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className="grid gap-1.5">
            <Label>Qty</Label>
            <Input value={f.quantity} inputMode="numeric" onChange={(e) => setF({ ...f, quantity: e.target.value.replace(/\D/g, "").slice(0, 2) })} className="h-11 text-center" />
          </div>
        </div>
        <div className="grid gap-1.5">
          <Label>Appointment time (optional)</Label>
          <Input type="datetime-local" value={f.when} onChange={(e) => setF({ ...f, when: e.target.value })} className="h-11" />
        </div>
        <div className="grid gap-1.5">
          <Label>Hold for (must be paid within)</Label>
          <div className="flex flex-wrap gap-2">
            {HOLDS.map((h) => (
              <button
                key={h.minutes}
                type="button"
                onClick={() => setF({ ...f, hold: h.minutes })}
                className={cn("h-10 rounded-md border px-3 text-sm", f.hold === h.minutes ? "border-primary bg-primary text-primary-foreground" : "hover:border-primary/40")}
              >
                {h.label}
              </button>
            ))}
          </div>
        </div>
        <div className="grid gap-1.5">
          <Label>Notes (optional)</Label>
          <Textarea value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} rows={2} maxLength={500} placeholder="e.g. colour, design, pickup" />
        </div>
      </div>
      <DialogFooter className="items-center sm:justify-between">
        <span className="tabular text-sm text-muted-foreground">
          {chosen ? `Total ${formatBHD(chosen.price_fils * Math.max(1, Number(f.quantity) || 1))}` : ""}
        </span>
        <Button className="h-11 px-6" onClick={save} disabled={pending || !f.name.trim() || !f.productId}>
          {pending ? "Saving…" : "Reserve"}
        </Button>
      </DialogFooter>
    </>
  );
}

function CancelBody({ r, onDone }: { r: ReservationRow; onDone: () => void }) {
  const [reason, setReason] = useState("");
  const [pending, start] = useTransition();
  return (
    <>
      <DialogHeader>
        <DialogTitle>Cancel {r.customer_name}&apos;s reservation?</DialogTitle>
        <DialogDescription>{r.product_name} · {r.code}</DialogDescription>
      </DialogHeader>
      <Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Reason (optional)" className="h-11" maxLength={300} />
      <DialogFooter>
        <Button
          variant="destructive"
          disabled={pending}
          onClick={() => start(async () => {
            const res = await updateReservation({ id: r.id, action: "cancel", reason });
            if (!res.ok) return void toast.error(res.error);
            toast.success("Reservation cancelled");
            onDone();
          })}
        >
          Cancel reservation
        </Button>
      </DialogFooter>
    </>
  );
}
