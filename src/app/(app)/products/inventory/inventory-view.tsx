"use client";
import { useState, useTransition } from "react";
import { AlertTriangle, History, Loader2, PackagePlus, Search, SlidersHorizontal } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { formatDateTime } from "@/lib/format";
import { adjustStock } from "../actions";

export interface StockRow { id: string; name: string; sku: string | null; min_stock: number; status: string; quantity: number; updated_at: string | null }
export interface MovementRow { id: string; movement_type: string; quantity_change: number; quantity_after: number; reason: string | null; created_at: string; product: string; by: string }

type Mode = "restock" | "adjustment" | "correction";
const MODE_TEXT: Record<Mode, { title: string; label: string; help: string }> = {
  restock: { title: "Add stock", label: "Quantity received", help: "Adds to the current stock (for example a new delivery)." },
  adjustment: { title: "Adjust stock", label: "Change (+ or -)", help: "Use a negative number for damaged or lost items, positive for found items." },
  correction: { title: "Set counted stock", label: "Counted quantity", help: "Replaces the stock with what you counted. The difference is recorded." },
};

const TYPE_LABEL: Record<string, string> = {
  opening: "Opening", restock: "Restock", sale: "Sale", adjustment: "Adjustment", correction: "Correction", refund: "Refund", void: "Cancelled sale",
};

export function InventoryView({ rows, history, allowNegative }: { rows: StockRow[]; history: MovementRow[]; allowNegative: boolean }) {
  const [q, setQ] = useState("");
  const [dialog, setDialog] = useState<{ mode: Mode; row: StockRow } | null>(null);
  const [qty, setQty] = useState("");
  const [reason, setReason] = useState("");
  const [pending, startTransition] = useTransition();
  const low = rows.filter((r) => r.quantity <= r.min_stock);
  const shown = rows.filter((r) => !q || r.name.toLowerCase().includes(q.toLowerCase()) || (r.sku ?? "").toLowerCase().includes(q.toLowerCase()));

  function openDialog(mode: Mode, row: StockRow) {
    setDialog({ mode, row });
    setQty(mode === "correction" ? String(row.quantity) : "");
    setReason(mode === "restock" ? "Delivery" : "");
  }

  const qtyNum = /^-?\d+$/.test(qty.trim()) ? Number(qty) : null;
  const valid = qtyNum !== null && reason.trim().length >= 2 && (dialog?.mode !== "restock" || qtyNum > 0) && (dialog?.mode !== "adjustment" || qtyNum !== 0);
  const preview = dialog && qtyNum !== null ? (dialog.mode === "correction" ? qtyNum : dialog.row.quantity + qtyNum) : null;

  function submit() {
    if (!dialog || qtyNum === null) return;
    startTransition(async () => {
      const r = await adjustStock({ product_id: dialog.row.id, type: dialog.mode, quantity: qtyNum, reason });
      if (r.ok) { toast.success(`${dialog.row.name}: stock is now ${r.data.quantity}`); setDialog(null); }
      else toast.error(r.error);
    });
  }

  return (
    <div className="space-y-6">
      {low.length > 0 && (
        <Card className="border-amber-500/40 bg-amber-500/5 py-4">
          <CardContent className="flex items-start gap-3 px-4">
            <AlertTriangle className="mt-0.5 size-5 text-amber-600" />
            <div className="text-sm">
              <p className="font-medium">Low stock: {low.length} product{low.length > 1 ? "s" : ""}</p>
              <p className="text-muted-foreground">{low.map((r) => `${r.name} (${r.quantity})`).join(", ")}</p>
            </div>
          </CardContent>
        </Card>
      )}

      <div className="relative max-w-sm">
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search stock" className="h-10 pl-9" />
      </div>

      <Card className="overflow-hidden p-0">
        <Table>
          <TableHeader>
            <TableRow className="bg-muted/50">
              <TableHead className="pl-4">Product</TableHead>
              <TableHead className="text-right">In stock</TableHead>
              <TableHead className="text-right">Alert at</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="text-right pr-4">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {shown.length === 0 && <TableRow><TableCell colSpan={5} className="py-10 text-center text-muted-foreground">No stock-tracked products. Services such as hairstyles don&apos;t track stock.</TableCell></TableRow>}
            {shown.map((r) => (
              <TableRow key={r.id}>
                <TableCell className="pl-4"><p className="font-medium">{r.name}</p><p className="text-xs text-muted-foreground">{r.sku ?? ""}</p></TableCell>
                <TableCell className={cn("tabular text-right text-base font-semibold", r.quantity <= 0 && "text-destructive")}>{r.quantity}</TableCell>
                <TableCell className="tabular text-right text-muted-foreground">{r.min_stock}</TableCell>
                <TableCell>
                  {r.quantity <= 0 ? <Badge variant="destructive">Out of stock</Badge> : r.quantity <= r.min_stock ? <Badge className="bg-amber-500 text-white">Low</Badge> : <Badge variant="secondary">OK</Badge>}
                </TableCell>
                <TableCell className="pr-4">
                  <div className="flex justify-end gap-1">
                    <Button size="sm" onClick={() => openDialog("restock", r)}><PackagePlus /> Add</Button>
                    <Button size="sm" variant="outline" onClick={() => openDialog("adjustment", r)}><SlidersHorizontal /> Adjust</Button>
                    <Button size="sm" variant="outline" onClick={() => openDialog("correction", r)}>Count</Button>
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Card>

      <Card className="p-0">
        <CardHeader className="px-4 pt-4"><CardTitle className="flex items-center gap-2 text-base"><History className="size-4" /> Stock history (latest 200)</CardTitle></CardHeader>
        <Table>
          <TableHeader>
            <TableRow className="bg-muted/50">
              <TableHead className="pl-4">When</TableHead><TableHead>Product</TableHead><TableHead>Type</TableHead>
              <TableHead className="text-right">Change</TableHead><TableHead className="text-right">After</TableHead><TableHead>Reason</TableHead><TableHead>By</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {history.length === 0 && <TableRow><TableCell colSpan={7} className="py-8 text-center text-muted-foreground">No stock changes yet.</TableCell></TableRow>}
            {history.map((m) => (
              <TableRow key={m.id}>
                <TableCell className="pl-4 text-xs text-muted-foreground">{formatDateTime(m.created_at)}</TableCell>
                <TableCell>{m.product}</TableCell>
                <TableCell><Badge variant="outline">{TYPE_LABEL[m.movement_type] ?? m.movement_type}</Badge></TableCell>
                <TableCell className={cn("tabular text-right font-medium", m.quantity_change < 0 ? "text-destructive" : "text-emerald-600")}>{m.quantity_change > 0 ? `+${m.quantity_change}` : m.quantity_change}</TableCell>
                <TableCell className="tabular text-right">{m.quantity_after}</TableCell>
                <TableCell className="max-w-56 truncate text-sm text-muted-foreground">{m.reason}</TableCell>
                <TableCell className="text-sm">{m.by}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Card>

      <Dialog open={dialog !== null} onOpenChange={(o) => !o && setDialog(null)}>
        <DialogContent className="sm:max-w-md">
          {dialog && (
            <>
              <DialogHeader>
                <DialogTitle>{MODE_TEXT[dialog.mode].title}: {dialog.row.name}</DialogTitle>
                <DialogDescription>{MODE_TEXT[dialog.mode].help} Current stock: {dialog.row.quantity}.</DialogDescription>
              </DialogHeader>
              <div className="space-y-3">
                <div className="space-y-1.5">
                  <Label htmlFor="qty">{MODE_TEXT[dialog.mode].label}</Label>
                  <Input id="qty" inputMode="numeric" value={qty} onChange={(e) => setQty(e.target.value)} className="h-11 text-lg" autoFocus />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="reason">Reason</Label>
                  <Input id="reason" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} placeholder="e.g. Delivery, damaged, stock take" />
                </div>
                {preview !== null && (
                  <p className={cn("text-sm", preview < 0 && !allowNegative ? "text-destructive" : "text-muted-foreground")}>
                    New stock will be <strong>{preview}</strong>{preview < 0 && !allowNegative ? " (not allowed: negative stock is turned off in Settings)" : ""}
                  </p>
                )}
              </div>
              <DialogFooter>
                <Button variant="outline" onClick={() => setDialog(null)}>Cancel</Button>
                <Button onClick={submit} disabled={!valid || pending || (preview !== null && preview < 0 && !allowNegative)}>
                  {pending && <Loader2 className="animate-spin" />} Save
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
