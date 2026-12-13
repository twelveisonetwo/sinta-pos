"use client";

import { useEffect, useRef } from "react";
import type { RealtimeChannel } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/client";
import type { ReceiptData } from "@/components/app/receipt";

/**
 * Customer-facing second screen. The cashier screen broadcasts the cart over a
 * Supabase Realtime channel; /display (open on a second device signed in with
 * the same account) shows it, plus a tappable menu. A tap there sends a "pick"
 * back to the cashier, who decides whether to add it. Nothing is stored.
 */
export interface DisplayLine {
  productId?: string;
  name: string;
  quantity: number;
  lineTotal: number;
}

export type DisplayState =
  | { status: "idle" }
  | { status: "cart"; lines: DisplayLine[]; subtotal: number; discount: number; total: number; studentName: string }
  | { status: "paid"; total: number; received: number; change: number; receipt?: ReceiptData };

/** A customer tapped a product on the second screen. */
export interface CustomerPick {
  productId: string;
}

export function displayChannelName(userId: string) {
  return `customer-display:${userId}`;
}

export function openDisplayChannel(userId: string): RealtimeChannel {
  return createClient().channel(displayChannelName(userId), { config: { broadcast: { self: false } } });
}

/** Used by the cashier screen: keeps the second screen in sync with `state`. */
export function useCustomerDisplayBroadcast(userId: string, state: DisplayState, onPick?: (pick: CustomerPick) => void) {
  const channelRef = useRef<RealtimeChannel | null>(null);
  const stateRef = useRef(state);
  const onPickRef = useRef(onPick);
  useEffect(() => {
    onPickRef.current = onPick;
  }, [onPick]);

  useEffect(() => {
    stateRef.current = state;
    const ch = channelRef.current;
    if (!ch) return;
    const t = setTimeout(() => void ch.send({ type: "broadcast", event: "state", payload: state }), 120);
    return () => clearTimeout(t);
  }, [state]);

  useEffect(() => {
    const ch = openDisplayChannel(userId);
    channelRef.current = ch;
    // A display that has just opened asks for the current state.
    ch.on("broadcast", { event: "hello" }, () => {
      void ch.send({ type: "broadcast", event: "state", payload: stateRef.current });
    });
    ch.on("broadcast", { event: "pick" }, ({ payload }) => {
      const id = (payload as Partial<CustomerPick> | null)?.productId;
      if (typeof id === "string") onPickRef.current?.({ productId: id });
    });
    ch.subscribe((status) => {
      if (status === "SUBSCRIBED") void ch.send({ type: "broadcast", event: "state", payload: stateRef.current });
    });
    return () => {
      channelRef.current = null;
      void ch.unsubscribe();
    };
  }, [userId]);
}
