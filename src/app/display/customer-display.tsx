"use client";

import { useEffect, useState } from "react";
import { formatBHD } from "@/lib/money";
import { openDisplayChannel, type DisplayState } from "@/lib/customer-display";

export function CustomerDisplay({ userId, businessName }: { userId: string; businessName: string }) {
  const [state, setState] = useState<DisplayState>({ status: "idle" });
  const [connected, setConnected] = useState(false);

  useEffect(() => {
    const ch = openDisplayChannel(userId);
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
      void ch.unsubscribe();
      void lock?.release();
    };
  }, [userId]);

  // Return to the welcome screen a while after a sale.
  useEffect(() => {
    if (state.status !== "paid") return;
    const t = setTimeout(() => setState({ status: "idle" }), 12000);
    return () => clearTimeout(t);
  }, [state]);

  return (
    <main className="flex h-dvh flex-col bg-background">
      <header className="flex items-center justify-between border-b px-8 py-5">
        <p className="font-semibold tracking-tight text-3xl">{businessName}</p>
        <span className={connected ? "size-2.5 rounded-full bg-success" : "size-2.5 animate-pulse rounded-full bg-muted-foreground/40"} title={connected ? "Connected to the till" : "Connecting…"} />
      </header>

      {state.status === "idle" && (
        <div className="flex flex-1 flex-col items-center justify-center gap-4 text-center">
          <p className="text-xs font-medium uppercase tracking-[0.4em] text-muted-foreground">Welcome to</p>
          <h1 className="text-7xl">{businessName}</h1>
          <div className="h-px w-16 bg-gold" />
          <p className="text-muted-foreground">Your order will appear here.</p>
        </div>
      )}

      {state.status === "cart" && (
        <div className="grid min-h-0 flex-1 grid-cols-1 md:grid-cols-[1fr_minmax(320px,40%)]">
          <ul className="min-h-0 divide-y overflow-y-auto px-8 py-4">
            {state.lines.map((l, i) => (
              <li key={i} className="flex items-baseline justify-between gap-6 py-4 text-xl">
                <span><span className="tabular mr-3 text-muted-foreground">{l.quantity} ×</span>{l.name}</span>
                <span className="tabular font-medium">{formatBHD(l.lineTotal)}</span>
              </li>
            ))}
          </ul>
          <aside className="flex flex-col justify-end gap-3 border-l bg-card p-8">
            {state.studentName && <p className="text-lg text-muted-foreground">For <span className="text-foreground">{state.studentName}</span></p>}
            <div className="flex justify-between text-lg text-muted-foreground"><span>Subtotal</span><span className="tabular">{formatBHD(state.subtotal)}</span></div>
            {state.discount > 0 && <div className="flex justify-between text-lg text-muted-foreground"><span>Discount</span><span className="tabular">-{formatBHD(state.discount)}</span></div>}
            <div className="mt-4 border-t pt-6">
              <p className="text-xs font-medium uppercase tracking-[0.3em] text-muted-foreground">Total</p>
              <p className="font-semibold tracking-tight text-7xl text-primary">{formatBHD(state.total)}</p>
            </div>
          </aside>
        </div>
      )}

      {state.status === "paid" && (
        <div className="flex flex-1 flex-col items-center justify-center gap-6 text-center">
          <p className="text-xs font-medium uppercase tracking-[0.4em] text-muted-foreground">Thank you</p>
          <div className="grid grid-cols-3 gap-10 text-left">
            <div><p className="text-sm text-muted-foreground">Total</p><p className="tabular text-3xl">{formatBHD(state.total)}</p></div>
            <div><p className="text-sm text-muted-foreground">Paid</p><p className="tabular text-3xl">{formatBHD(state.received)}</p></div>
            <div><p className="text-sm text-muted-foreground">Change</p><p className="font-semibold tracking-tight text-5xl text-primary">{formatBHD(state.change)}</p></div>
          </div>
          <div className="h-px w-16 bg-gold" />
          <p className="font-semibold tracking-tight text-3xl">See you again!</p>
        </div>
      )}
    </main>
  );
}
