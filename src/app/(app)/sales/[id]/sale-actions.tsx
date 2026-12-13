"use client";
import { useState, useTransition } from "react";
import { Ban, Loader2, Minus, Plus, Undo2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { formatBHD } from "@/lib/money";
import type { SaleStatus } from "@/lib/types";
import { refundSale, voidSale } from "../actions";

interface Item { id: string; name: string; unitPrice: number; quantity: number; refunded: number }

export function SaleActions({ saleId, status, items }: { saleId: string; status: SaleStatus; items: Item[] }) {
  const [mode, setMode] = useState<"refund" | "void" | null>(null);
  const [qty, setQty] = useState<Record<string, number>>({});
  const [reason, setReason] = useState("");
  const [restock, setRestock] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  if (status === "voided" || status === "refunded") return null;

  const open = (m: "refund" | "void") => { setMode(m); setQty({}); setReason(""); setRestock(true); setError(null); };
  const selected = Object.entries(qty).filter(([, q]) => q > 0);
  const gross = selected.reduce((s, [id, q]) => s + (items.find((i) => i.id === id)!.unitPrice * q), 0);

  function submit() {
    setError(null);
    startTransition(async () => {
      if (mode === "refund") {
        const r = await refundSale({ saleId, items: selected.map(([sale_item_id, quantity]) => ({ sale_item_id, quantity })), reason, restock });
        if (r.ok) { toast.success(`Refund ${r.data.refundNumber}: give back ${formatBHD(r.data.amountFils)}`); setMode(null); }
        else setError(r.error);
      } else {
        const r = await voidSale(saleId, reason);
        if (r.ok) { toast.success("Sale cancelled and stock returned"); setMode(null); }
        else setError(r.error);
      }
    });
  }

  return (
    <>
      <Button variant="outline" onClick={() => open("refund")}><Undo2 /> Refund</Button>
      {status === "completed" && <Button variant="outline" className="text-destructive hover:text-destructive" onClick={() => open("void")}><Ban /> Cancel sale</Button>}

      <Dialog open={mode !== null} onOpenChange={(o) => !o && !pending && setMode(null)}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{mode === "refund" ? "Refund items" : "Cancel this sale"}</DialogTitle>
            <DialogDescription>
              {mode === "refund"
                ? "Choose what is being returned. The refund amount includes any discount or tax share."
                : "The sale stays in the records, marked cancelled, and all stock is returned. Use this for mistakes."}
            </DialogDescription>
          </DialogHeader>
          {mode === "refund" && (
            <div className="space-y-2">
              {items.map((i) => {
                const max = i.quantity - i.refunded;
                const v = qty[i.id] ?? 0;
                return (
                  <div key={i.id} className="flex items-center justify-between gap-2 rounded-lg border p-2">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium">{i.name}</p>
                      <p className="text-xs text-muted-foreground">{formatBHD(i.unitPrice)} · {max} of {i.quantity} refundable</p>
                    </div>
                    <div className="flex items-center gap-1">
                      <Button size="icon" variant="outline" disabled={v <= 0} onClick={() => setQty({ ...qty, [i.id]: v - 1 })} aria-label="Less"><Minus /></Button>
                      <span className="tabular w-8 text-center">{v}</span>
                      <Button size="icon" variant="outline" disabled={v >= max} onClick={() => setQty({ ...qty, [i.id]: v + 1 })} aria-label="More"><Plus /></Button>
                    </div>
                  </div>
                );
              })}
              <label className="flex items-center justify-between pt-1 text-sm">Put returned items back into stock <Switch checked={restock} onCheckedChange={setRestock} /></label>
              {gross > 0 && <p className="text-sm text-muted-foreground">Items value: {formatBHD(gross)}</p>}
            </div>
          )}
          <div className="space-y-1.5">
            <Label htmlFor="why">Reason</Label>
            <Input id="why" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} placeholder={mode === "refund" ? "e.g. Broken bracelet" : "e.g. Rang up by mistake"} />
          </div>
          {error && <p role="alert" className="rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">{error}</p>}
          <DialogFooter>
            <Button variant="outline" onClick={() => setMode(null)} disabled={pending}>Back</Button>
            <Button
              className={mode === "void" ? "bg-destructive text-white hover:bg-destructive/90" : ""}
              disabled={pending || reason.trim().length < 3 || (mode === "refund" && selected.length === 0)}
              onClick={submit}
            >
              {pending && <Loader2 className="animate-spin" />} {mode === "refund" ? "Record refund" : "Cancel sale"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
