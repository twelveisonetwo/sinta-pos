export type Cell = string | number | boolean | null;

/** The small part of the Google Sheets API the sync worker needs (easy to fake in tests). */
export interface SheetsApi {
  getSheets(): Promise<{ title: string; sheets: { sheetId: number; title: string }[] }>;
  batchUpdate(requests: object[]): Promise<void>;
  /** Values of one column range, e.g. "'Sales Transactions'!X2:X". */
  getColumn(range: string): Promise<string[]>;
  append(range: string, rows: Cell[][]): Promise<void>;
  /** Clear a tab and write rows starting at A1 (row 1 = headers). */
  replace(tab: string, rows: Cell[][]): Promise<void>;
}
