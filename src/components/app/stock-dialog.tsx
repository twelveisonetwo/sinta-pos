"use client";

import { useState, useTransition } from "react";
import { Minus, Plus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { setStockCount, stopCountingStock } from "@/app/(app)/products/actions";

export interface StockTarget {
  id: string;
  name: string;
  stock: number;
  track_inventory: boolean;
}

/** Big, touch-friendly "how many do we have?" dialog. */
export function StockDialog({ product, onClose, onSaved }: { product: StockTarget | null; onClose: () => void; onSaved?: (qty: number) => void }) {
  return (
    <Dialog open={product !== null} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-sm">
        {product && <StockBody key={product.id} product={product} onClose={onClose} onSaved={onSaved} />}
      </DialogContent>
    </Dialog>
  );
}

function StockBody({ product, onClose, onSaved }: { product: StockTarget; onClose: () => void; onSaved?: (qty: number) => void }) {
  const [count, setCount] = useState(product.track_inventory ? Math.max(0, product.stock) : 0);
  const [pending, start] = useTransition();
  const quick = [1, 5, 10];

  function save() {
    start(async () => {
      const r = await setStockCount({ product_id: product.id, count });
      if (!r.ok) return void toast.error(r.error);
      toast.success(`${product.name}: ${r.data.quantity} in stock`);
      onSaved?.(r.data.quantity);
      onClose();
    });
  }

  function makeService() {
    start(async () => {
      const r = await stopCountingStock(product.id);
      if (!r.ok) return void toast.error(r.error);
      toast.success(`${product.name} no longer counts stock`);
      onClose();
    });
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>{product.name}</DialogTitle>
        <DialogDescription>
          {product.track_inventory
            ? `Now: ${product.stock} in stock. Set how many you have. Every sale takes one off automatically.`
            : "This item doesn't count stock yet (unlimited). Enter how many you have to start counting."}
        </DialogDescription>
      </DialogHeader>
      <div className="flex items-center justify-center gap-3 py-2">
        <Button variant="outline" size="icon" className="size-14 rounded-full" onClick={() => setCount((c) => Math.max(0, c - 1))} aria-label="One less">
          <Minus className="size-6" />
        </Button>
        <Input
          value={count}
          inputMode="numeric"
          onChange={(e) => {
            const n = parseInt(e.target.value.replace(/\D/g, "") || "0", 10);
            setCount(Math.min(1_000_000, n));
          }}
          onFocus={(e) => e.target.select()}
          className="tabular h-16 w-28 text-center text-3xl font-semibold"
          aria-label="Stock count"
        />
        <Button variant="outline" size="icon" className="size-14 rounded-full" onClick={() => setCount((c) => c + 1)} aria-label="One more">
          <Plus className="size-6" />
        </Button>
      </div>
      <div className="flex justify-center gap-2">
        {quick.map((n) => (
          <Button key={n} variant="secondary" onClick={() => setCount((c) => c + n)}>+{n}</Button>
        ))}
        <Button variant="secondary" onClick={() => setCount(0)}>0</Button>
      </div>
      <DialogFooter className="gap-2 sm:justify-between">
        {product.track_inventory ? (
          <Button variant="ghost" className="text-muted-foreground" onClick={makeService} disabled={pending}>
            Don&apos;t count stock
          </Button>
        ) : <span />}
        <Button className="h-12 px-6 text-base" onClick={save} disabled={pending}>
          {pending ? "Saving…" : "Save"}
        </Button>
      </DialogFooter>
    </>
  );
}
