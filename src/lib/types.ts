import type { SchoolLevel } from "./cart";

export type RoleKey = "admin" | "cashier";

export interface CurrentUser {
  id: string;
  email: string | null;
  fullName: string;
  role: RoleKey;
}

export interface Category {
  id: string;
  name: string;
  description: string | null;
  color: string;
  sort_order: number;
  is_active: boolean;
}

export type ProductStatus = "active" | "inactive" | "archived";

export interface Product {
  id: string;
  name: string;
  sku: string | null;
  description: string | null;
  category_id: string | null;
  price_fils: number;
  image_path: string | null;
  status: ProductStatus;
  min_stock: number;
  track_inventory: boolean;
  eligible_levels: SchoolLevel[];
  created_at: string;
  updated_at: string;
  inventory_levels?: { quantity: number; opening_stock: number } | null;
  categories?: { name: string; color: string } | null;
}

export interface GradeLevel {
  grade: string;
  level: SchoolLevel;
}

export interface AppSettings {
  business: { name: string; address: string; phone: string; vat_number: string; receipt_footer: string };
  tax: { enabled: boolean; rate_bp: number; inclusive: boolean; label: string };
  inventory: { allow_negative_stock: boolean };
  pos: { quick_cash_fils: number[]; allow_cashier_discount: boolean; timezone: string };
  school: { require_student_info: boolean; grades: GradeLevel[] };
}

export const LEVEL_LABELS: Record<SchoolLevel, string> = {
  elementary: "Elementary",
  middle: "Middle school",
  high: "High school",
};

export type SaleStatus = "completed" | "partially_refunded" | "refunded" | "voided";

export const SALE_STATUS_LABELS: Record<SaleStatus, string> = {
  completed: "Paid",
  partially_refunded: "Part refunded",
  refunded: "Refunded",
  voided: "Cancelled",
};
