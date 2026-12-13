import type { SaleStatus } from "@/lib/types";

export const SALES_TABS = [
  { href: "/sales", label: "Transactions" },
  { href: "/sales/reports", label: "Reports" },
];

export const STATUS_STYLE: Record<SaleStatus, string> = {
  completed: "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300",
  partially_refunded: "bg-amber-500/12 text-amber-700 dark:text-amber-300",
  refunded: "bg-orange-500/12 text-orange-700 dark:text-orange-300",
  voided: "bg-muted text-muted-foreground line-through",
};
