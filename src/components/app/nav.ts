import { CalendarClock, LayoutDashboard, Package, Receipt, Settings, ShoppingCart } from "lucide-react";
import type { RoleKey } from "@/lib/types";

export const NAV_ITEMS = [
  { href: "/pos", label: "Cashier", icon: ShoppingCart, roles: ["admin", "cashier"] as RoleKey[] },
  { href: "/reservations", label: "Reservations", icon: CalendarClock, roles: ["admin", "cashier"] as RoleKey[] },
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard, roles: ["admin"] as RoleKey[] },
  { href: "/products", label: "Products", icon: Package, roles: ["admin"] as RoleKey[] },
  { href: "/sales", label: "Sales", icon: Receipt, roles: ["admin", "cashier"] as RoleKey[] },
  { href: "/settings", label: "Settings", icon: Settings, roles: ["admin"] as RoleKey[] },
];
