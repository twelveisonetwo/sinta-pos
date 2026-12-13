"use client";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { divRound, filsToDecimalString, formatBHD, parseBHD } from "@/lib/money";

interface Props {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  subtotal: number;
  value: number;
  onApply: (fils: number) => void;
}

export function DiscountDialog(props: Props) {
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent className="sm:max-w-sm">
        <DiscountBody {...props} />
      </DialogContent>
    </Dialog>
  );
}

function DiscountBody({ onOpenChange, subtotal, value, onApply }: Props) {
  const [mode, setMode] = useState<"amount" | "percent">("amount");
  const [text, setText] = useState(value ? filsToDecimalString(value) : "");

  let fils: number | null = null;
  if (mode === "amount") fils = parseBHD(text);
  else if (/^\d{1,3}$/.test(text.trim()) && Number(text) <= 100) fils = divRound(subtotal * Number(text), 100);
  const valid = fils !== null && fils >= 0 && fils <= subtotal;

  return (
    <>
        <DialogHeader>
          <DialogTitle>Discount</DialogTitle>
          <DialogDescription>Subtotal {formatBHD(subtotal)}</DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-2 gap-2">
          <Button variant={mode === "amount" ? "default" : "outline"} onClick={() => { setMode("amount"); setText(""); }}>
            Amount (BD)
          </Button>
          <Button variant={mode === "percent" ? "default" : "outline"} onClick={() => { setMode("percent"); setText(""); }}>
            Percent (%)
          </Button>
        </div>
        <div className="space-y-2">
          <Label htmlFor="discount">{mode === "amount" ? "Discount in BD (e.g. 0.500)" : "Whole percent (e.g. 10)"}</Label>
          <Input id="discount" inputMode="decimal" value={text} onChange={(e) => setText(e.target.value)} className="h-12 text-lg" autoFocus />
          {text && !valid && <p className="text-sm text-destructive">Enter an amount between 0 and the subtotal.</p>}
          {valid && fils !== null && <p className="text-sm text-muted-foreground">Discount: {formatBHD(fils)}</p>}
        </div>
        <DialogFooter className="gap-2">
          {value > 0 && (
            <Button variant="outline" onClick={() => { onApply(0); onOpenChange(false); }}>
              Remove discount
            </Button>
          )}
          <Button disabled={!valid} onClick={() => { onApply(fils!); onOpenChange(false); }}>
            Apply
          </Button>
        </DialogFooter>
    </>
  );
}
