"use client";

import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { CheckCircle2, Delete, Loader2, Printer, X } from "lucide-react";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { filsToDecimalString, formatBHD, parseBHD } from "@/lib/money";
import { calculatePayment, quickCashOptions, type CartLine, type CartTotals, type SchoolLevel } from "@/lib/cart";
import type { AppSettings } from "@/lib/types";
import { completeSale, type CheckoutResult } from "./actions";
import type { StudentInfo } from "./pos-screen";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  lines: CartLine[];
  totals: CartTotals;
  student: StudentInfo;
  level: SchoolLevel | null;
  quickCash: number[];
  receiptSettings: AppSettings;
  cashierName: string;
  reservationId?: string | null;
  onCompleted: (result: { totalFils: number; changeFils: number; receivedFils: number; receiptNumber: string }) => void;
  onPriceChanged: () => void;
}

const MAX_INPUT_LENGTH = 10;

export function PaymentDialog(props: Props) {
  const { open, onOpenChange } = props;
  const [busy, setBusy] = useState(false);
  return (
    <Dialog open={open} onOpenChange={(o) => !busy && onOpenChange(o)}>
      <DialogContent
        showCloseButton={false}
        className="flex h-[100dvh] max-h-[100dvh] w-screen max-w-none flex-col gap-0 rounded-none p-0 sm:h-auto sm:max-h-[95dvh] sm:max-w-4xl sm:rounded-lg"
        onInteractOutside={(e) => e.preventDefault()}
        onEscapeKeyDown={(e) => busy && e.preventDefault()}
      >
        {/* Content unmounts when closed, so every opening starts fresh with a new idempotency key. */}
        <PaymentBody {...props} onBusy={setBusy} />
      </DialogContent>
    </Dialog>
  );
}

function PaymentBody(props: Props & { onBusy: (b: boolean) => void }) {
  const { open, onOpenChange, totals } = props;
  const [input, setInput] = useState("");
  const [result, setResult] = useState<CheckoutResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  // One idempotency key per payment attempt. Reused on retries so a network
  // hiccup can never create two sales for the same cart.
  const [initialKey] = useState(() => crypto.randomUUID());
  const keyRef = useRef<string>(initialKey);
  const submittingRef = useRef(false);

  const received = parseBHD(input);
  const payment = calculatePayment(totals.total, received ?? 0);

  const press = useCallback((key: string) => {
    setError(null);
    setInput((cur) => {
      if (key === "C") return "";
      if (key === "back") return cur.slice(0, -1);
      if (key === ".") return cur.includes(".") ? cur : (cur || "0") + ".";
      if (!/^\d$/.test(key)) return cur;
      const next = cur === "0" ? key : cur + key;
      const [, frac = ""] = next.split(".");
      if (frac.length > 3 || next.length > MAX_INPUT_LENGTH) return cur;
      return next;
    });
  }, []);

  const submit = useCallback(() => {
    if (submittingRef.current || result) return;
    if (!payment.sufficient) {
      setError(`Still need ${formatBHD(payment.remaining)}`);
      return;
    }
    submittingRef.current = true;
    props.onBusy(true);
    startTransition(async () => {
      const res = await completeSale({
        idempotencyKey: keyRef.current,
        items: props.lines.map((l) => ({ product_id: l.product.id, quantity: l.quantity })),
        amountReceivedFils: payment.received,
        discountFils: totals.discount,
        expectedTotalFils: totals.total,
        customerName: props.student.name || null,
        customerGrade: props.student.grade || null,
        customerSection: props.student.section || null,
        reservationId: props.reservationId ?? null,
      });
      if (res.ok) {
        setResult(res.data);
        props.onCompleted({ totalFils: res.data.totalFils, changeFils: res.data.changeFils, receivedFils: payment.received, receiptNumber: res.data.receiptNumber }); // cart is cleared only after the database confirmed the sale
        if (res.data.reservationWarning) toast.error(res.data.reservationWarning, { duration: 10000 });
        if (res.data.duplicate) toast.info("This sale was already saved. Showing the original receipt.");
      } else {
        setError(res.error);
        if ("code" in res && (res.code === "P0004" || res.code === "P0002")) {
          props.onPriceChanged();
          // The cart content will differ now, so a new attempt needs a new key.
          keyRef.current = crypto.randomUUID();
        }
      }
      submittingRef.current = false;
      props.onBusy(false);
    });
  }, [payment, props, result, totals]);

  // Physical keyboard support (laptop).
  useEffect(() => {
    if (!open || result) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (/^\d$/.test(e.key) || e.key === ".") press(e.key);
      else if (e.key === "Backspace") press("back");
      else if (e.key === "Delete" || e.key.toLowerCase() === "c") press("C");
      else if (e.key === "Enter") submit();
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, result, press, submit]);

  const options = quickCashOptions(totals.total, props.quickCash);

  return (
    <>
        <div className="flex items-center justify-between border-b px-5 py-3">
          <DialogTitle className="text-lg">{result ? "Payment complete" : "Cash payment"}</DialogTitle>
          <DialogDescription className="sr-only">Enter the cash received to calculate change</DialogDescription>
          <Button variant="ghost" size="icon" onClick={() => onOpenChange(false)} disabled={pending} aria-label="Close">
            <X className="size-5" />
          </Button>
        </div>

        {result ? (
          <SuccessView result={result} onNewSale={() => onOpenChange(false)} />
        ) : (
          <div className="grid min-h-0 flex-1 gap-0 overflow-y-auto md:grid-cols-[1fr_1.1fr]">
            {/* Left: amounts */}
            <div className="flex flex-col gap-4 border-b p-5 md:border-b-0 md:border-r">
              <div className="rounded-lg bg-muted/60 p-4 text-center">
                <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Total due</p>
                <p className="tabular mt-1 text-4xl font-bold tracking-tight lg:text-5xl">{formatBHD(totals.total)}</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {totals.itemCount} items{props.student.name ? ` · ${props.student.name}` : ""}
                  {props.student.grade ? ` · ${props.student.grade}${props.student.section ? ` ${props.student.section}` : ""}` : ""}
                </p>
              </div>

              <div>
                <p className="mb-1 text-sm font-medium text-muted-foreground">Cash received</p>
                <div
                  className={cn(
                    "tabular flex h-16 items-center justify-end rounded-lg border-2 bg-background px-4 text-3xl font-semibold",
                    input ? "border-primary" : "border-dashed text-muted-foreground",
                  )}
                  aria-live="polite"
                >
                  {input ? `BD ${input}` : "BD 0.000"}
                </div>
              </div>

              <div
                className={cn(
                  "rounded-lg p-4 text-center transition-colors",
                  !input
                    ? "bg-muted/60"
                    : payment.sufficient
                      ? "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300"
                      : "bg-destructive/10 text-destructive",
                )}
              >
                <p className="text-xs font-semibold uppercase tracking-wider opacity-80">
                  {!input || payment.sufficient ? "Change to give" : "Still needed"}
                </p>
                <p className="tabular mt-1 text-5xl font-bold tracking-tight lg:text-6xl">
                  {formatBHD(!input ? 0 : payment.sufficient ? payment.change : payment.remaining)}
                </p>
              </div>

              {error && (
                <p role="alert" className="rounded-lg bg-destructive/10 px-3 py-2 text-sm font-medium text-destructive">
                  {error}
                </p>
              )}
            </div>

            {/* Right: keypad */}
            <div className="flex flex-col gap-3 p-5">
              <div className="grid grid-cols-3 gap-2">
                {options.map((o) => (
                  <Button
                    key={o}
                    variant="secondary"
                    className="tabular h-12 text-base font-semibold"
                    onClick={() => {
                      setError(null);
                      setInput(filsToDecimalString(o));
                    }}
                  >
                    {o === totals.total ? "Exact" : formatBHD(o)}
                  </Button>
                ))}
              </div>
              <div className="grid flex-1 grid-cols-3 gap-2">
                {["1", "2", "3", "4", "5", "6", "7", "8", "9", ".", "0", "back"].map((k) => (
                  <Button
                    key={k}
                    variant="outline"
                    className="h-16 text-2xl font-semibold md:h-[4.5rem]"
                    onClick={() => press(k)}
                    aria-label={k === "back" ? "Backspace" : k}
                  >
                    {k === "back" ? <Delete className="size-6" /> : k}
                  </Button>
                ))}
              </div>
              <div className="grid grid-cols-[1fr_2fr] gap-2">
                <Button variant="outline" className="h-14 text-base" onClick={() => press("C")}>
                  Clear
                </Button>
                <Button className="h-14 text-lg font-semibold" disabled={!payment.sufficient || !input || pending} onClick={submit}>
                  {pending ? <Loader2 className="animate-spin" /> : null}
                  {pending ? "Saving…" : "Complete sale"}
                </Button>
              </div>
            </div>
          </div>
        )}
    </>
  );
}

function SuccessView({ result, onNewSale }: { result: CheckoutResult; onNewSale: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Enter") onNewSale();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onNewSale]);

  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-6 p-8 text-center">
      <CheckCircle2 className="size-16 text-emerald-500" />
      <div>
        <p className="text-sm text-muted-foreground">Receipt {result.receiptNumber}</p>
        <p className="mt-1 text-lg">
          Total <span className="tabular font-semibold">{formatBHD(result.totalFils)}</span>
        </p>
      </div>
      <div className="w-full max-w-md rounded-lg bg-emerald-500/12 p-6 text-emerald-700 dark:text-emerald-300">
        <p className="text-sm font-semibold uppercase tracking-wider">Give change</p>
        <p className="tabular text-6xl font-bold tracking-tight">{formatBHD(result.changeFils)}</p>
      </div>
      <div className="flex w-full max-w-md gap-3">
        <Button variant="outline" className="h-14 flex-1 text-base" asChild>
          <a href={`/sales/${result.saleId}?print=1`} target="_blank" rel="noopener">
            <Printer /> Print receipt
          </a>
        </Button>
        <Button className="h-14 flex-1 text-base" onClick={onNewSale} autoFocus>
          New sale
        </Button>
      </div>
    </div>
  );
}
