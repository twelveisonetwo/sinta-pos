import type { DailyRow, InventoryRow, MonthlyRow, ProductRow, SaleLineRow } from "./layout";

export interface SyncJob {
  id: string;
  event_type: string;
  entity_id: string | null;
  attempts: number;
  max_attempts: number;
}

export interface SheetConnection {
  id: string;
  spreadsheet_id: string;
}

/** Database operations the sync worker needs. Implemented with the Supabase service role. */
export interface SyncStore {
  activeConnection(): Promise<SheetConnection | null>;
  acquireLock(seconds: number): Promise<string | null>;
  releaseLock(connectionId: string): Promise<void>;
  claimJobs(limit: number): Promise<SyncJob[]>;
  productRows(): Promise<ProductRow[]>;
  inventoryRows(): Promise<InventoryRow[]>;
  saleLines(saleIds: string[] | null, refundIds: string[] | null): Promise<SaleLineRow[]>;
  dailyRows(): Promise<DailyRow[]>;
  monthlyRows(): Promise<MonthlyRow[]>;
  markSucceeded(jobIds: string[]): Promise<void>;
  markFailed(jobs: { id: string; status: "failed" | "dead"; nextAttemptAt: Date; error: string }[]): Promise<void>;
  updateConnection(id: string, patch: Record<string, unknown>): Promise<void>;
  log(level: "info" | "warn" | "error", message: string, details?: object, jobId?: string | null): Promise<void>;
}
