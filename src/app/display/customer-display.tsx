"use client";

import { useEffect, useRef, useState } from "react";
import type { RealtimeChannel } from "@supabase/supabase-js";
import { Check } from "lucide-react";
import { formatBHD } from "@/lib/money";
import { Button } from "@/components/ui/button";
import { Receipt } from "@/components/app/receipt";
import { cn } from "@/lib/utils";
import { openDisplayChannel, type CustomerPick, type DisplayState } from "@/lib/customer-display";

export interface MenuProduct {
  id: string;
  name: string;
  price_fils: number;
  image_url: string | null;
  category_id: string | null;
  soldOut: boolean;
}

interface Props {
  userId: string;
  businessName: string;
  products: MenuProduct[];
  categories: { id: string; name: string; color: string }[];
}

export function CustomerDisplay({ userId, businessName, products, categories }: Props) {
  const [state, setState] = useState<DisplayState>({ status: "idle" });
  const [connected, setConnected] = useState(false);
  const [category, setCategory] = useState("all");
  const [sent, setSent] = useState<Record<string, number>>({}); // productId -> time it was tapped
  const channelRef = useRef<RealtimeChannel | null>(null);

  useEffect(() => {
    const ch = openDisplayChannel(userId);
    channelRef.current = ch;
    ch.on("broadcast", { event: "state" }, ({ payload }) => setState(payload as DisplayState));
    ch.subscribe((status) => {
      setConnected(status === "SUBSCRIBED");
      if (status === "SUBSCRIBED") void ch.send({ type: "broadcast", event: "hello", payload: {} });
    });
    // Keep the iPad awake while it is the customer screen, where supported.
    let lock: { release: () => Promise<void> } | null = null;
    const nav = navigator as Navigator & { wakeLock?: { request: (t: "screen") => Promise<{ release: () => Promise<void> }> } };
    nav.wakeLock?.request("screen").then((l) => (lock = l)).catch(() => {});
    return () => {
      channelRef.current = null;
      void ch.unsubscribe();
      void lock?.release();
    };
  }, [userId]);

  // Return to the menu a while after a sale.
  useEffect(() => {
    if (state.status !== "paid") return;
    const t = setTimeout(() => setState({ status: "idle" }), 30000);
    return () => clearTimeout(t);
  }, [state]);

  // "Sent" ticks fade after a few seconds.
  useEffect(() => {
    if (Object.keys(sent).length === 0) return;
    const t = setTimeout(() => setSent({}), 2500);
    return () => clearTimeout(t);
  }, [sent]);

  function pick(p: MenuProduct) {
    if (p.soldOut || !channelRef.current) return;
    const payload: CustomerPick = { productId: p.id };
    void channelRef.current.send({ type: "broadcast", event: "pick", payload });
    setSent((s) => ({ ...s, [p.id]: Date.now() }));
  }

  if (state.status === "paid") {
    return (
      <main className="grid h-dvh bg-background md:grid-cols-2">
        <section className="flex flex-col items-center justify-center gap-6 p-8 text-center">
          <p className="text-xs font-medium uppercase tracking-[0.4em] text-muted-foreground">Thank you</p>
          <div className="grid grid-cols-3 gap-8 text-left">
            <div><p className="text-sm text-muted-foreground">Total</p><p className="tabular text-2xl">{formatBHD(state.total)}</p></div>
            <div><p className="text-sm text-muted-foreground">Paid</p><p className="tabular text-2xl">{formatBHD(state.received)}</p></div>
            <div><p className="text-sm text-muted-foreground">Change</p><p className="tabular text-4xl font-semibold tracking-tight text-primary">{formatBHD(state.change)}</p></div>
          </div>
          <div className="h-px w-16 bg-gold" />
          <p className="text-3xl font-semibold tracking-tight">See you again!</p>
          <Button variant="outline" className="h-12 px-8" onClick={() => setState({ status: "idle" })}>Done</Button>
        </section>
        {state.receipt && (
          <section className="min-h-0 overflow-y-auto border-t bg-muted/40 p-6 md:border-l md:border-t-0">
            <p className="mb-3 text-center text-xs font-medium uppercase tracking-[0.3em] text-muted-foreground">Your receipt</p>
            <Receipt data={state.receipt} />
          </section>
        )}
      </main>
    );
  }

  const shown = products.filter((p) => category === "all" || p.category_id === category);
  const inOrder = new Map<string, number>();
  if (state.status === "cart") for (const l of state.lines) if (l.productId) inOrder.set(l.productId, l.quantity);

  return (
    <main className="grid h-dvh grid-rows-[auto_1fr] bg-background md:grid-cols-[1fr_minmax(300px,34%)]">
      <header className="flex items-center justify-between gap-4 border-b px-6 py-4 md:col-span-2">
        <div>
          <p className="text-2xl font-semibold tracking-tight">{businessName}</p>
          <p className="text-sm text-muted-foreground">Tap what you&apos;d like. The cashier will add it to your order.</p>
        </div>
        <span className={connected ? "size-2.5 rounded-full bg-success" : "size-2.5 animate-pulse rounded-full bg-muted-foreground/40"} title={connected ? "Connected to the till" : "Connecting…"} />
      </header>

      {/* Menu */}
      <section className="flex min-h-0 flex-col">
        <div className="flex gap-2 overflow-x-auto border-b px-6 py-3">
          {[{ id: "all", name: "All", color: "" }, ...categories].map((c) => (
            <button
              key={c.id}
              onClick={() => setCategory(c.id)}
              className={cn(
                "shrink-0 rounded-md border px-4 py-2 text-sm font-medium transition",
                category === c.id ? "border-primary bg-primary text-primary-foreground" : "bg-card hover:border-gold",
              )}
            >
              {c.name}
            </button>
          ))}
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto p-6">
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-3">
            {shown.map((p) => {
              const cat = categories.find((c) => c.id === p.category_id);
              const justSent = sent[p.id] !== undefined;
              const qty = inOrder.get(p.id) ?? 0;
              return (
                <button
                  key={p.id}
                  onClick={() => pick(p)}
                  disabled={p.soldOut}
                  className={cn(
                    "relative flex flex-col overflow-hidden rounded-lg border bg-card text-left transition active:scale-[0.98]",
                    "disabled:opacity-45",
                    justSent && "border-gold ring-2 ring-gold/50",
                    qty > 0 && !justSent && "border-primary",
                  )}
                >
                  <div className="relative flex aspect-[4/3] items-center justify-center overflow-hidden" style={{ backgroundColor: `${cat?.color ?? "#7a1f2b"}1f` }}>
                    {p.image_url ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={p.image_url} alt="" className="size-full object-cover" loading="lazy" />
                    ) : (
                      <span className="text-3xl font-semibold" style={{ color: cat?.color ?? "#7a1f2b" }}>{p.name.slice(0, 1)}</span>
                    )}
                    {p.soldOut && <span className="absolute bottom-2 right-2 rounded-full bg-destructive px-2.5 py-1 text-xs font-semibold text-white">Sold out</span>}
                    {qty > 0 && (
                      <span className="absolute right-2 top-2 flex size-7 items-center justify-center rounded-full bg-primary text-sm font-semibold text-primary-foreground shadow">{qty}</span>
                    )}
                    {justSent && (
                      <div className="absolute inset-0 flex flex-col items-center justify-center gap-1 bg-background/80 text-sm font-medium">
                        <Check className="size-7 text-gold" />
                        Sent to the cashier
                      </div>
                    )}
                  </div>
                  <div className="flex flex-1 flex-col gap-1 p-3">
                    <p className="line-clamp-2 text-base font-medium leading-snug">{p.name}</p>
                    <p className="tabular mt-auto font-semibold text-primary">{formatBHD(p.price_fils)}</p>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* Their order, as the cashier builds it */}
      <aside className="flex min-h-0 flex-col border-t bg-card md:border-l md:border-t-0">
        <p className="px-6 pt-5 text-xs font-medium uppercase tracking-[0.3em] text-muted-foreground">Your order</p>
        {state.status === "cart" ? (
          <>
            {state.studentName && <p className="px-6 pt-1 text-muted-foreground">For <span className="text-foreground">{state.studentName}</span></p>}
            <ul className="min-h-0 flex-1 divide-y overflow-y-auto px-6 py-2">
              {state.lines.map((l, i) => (
                <li key={i} className="flex items-baseline justify-between gap-4 py-3 text-lg">
                  <span><span className="tabular mr-2 text-muted-foreground">{l.quantity} ×</span>{l.name}</span>
                  <span className="tabular font-medium">{formatBHD(l.lineTotal)}</span>
                </li>
              ))}
            </ul>
            <div className="space-y-1 border-t px-6 py-5">
              {state.discount > 0 && (
                <>
                  <div className="flex justify-between text-muted-foreground"><span>Subtotal</span><span className="tabular">{formatBHD(state.subtotal)}</span></div>
                  <div className="flex justify-between text-muted-foreground"><span>Discount</span><span className="tabular">-{formatBHD(state.discount)}</span></div>
                </>
              )}
              <div className="flex items-baseline justify-between pt-1">
                <span className="text-lg">Total</span>
                <span className="tabular text-5xl font-semibold tracking-tight text-primary">{formatBHD(state.total)}</span>
              </div>
            </div>
          </>
        ) : (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 px-6 py-10 text-center text-muted-foreground">
            <div className="h-px w-12 bg-gold" />
            <p>Nothing yet. Tap an item on the left and the cashier will add it here.</p>
          </div>
        )}
      </aside>
    </main>
  );
}
