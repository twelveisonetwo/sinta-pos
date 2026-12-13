import type { Cell, SheetsApi } from "@/lib/sheets/types";

/** In-memory spreadsheet that behaves like the parts of the Sheets API we use. */
export class FakeSheets implements SheetsApi {
  tabs = new Map<string, Cell[][]>();
  failNext = 0;
  calls = 0;

  private maybeFail() {
    this.calls++;
    if (this.failNext > 0) {
      this.failNext--;
      throw new Error("Google Sheets API error 503: The service is currently unavailable.");
    }
  }
  private tabName(range: string) {
    const m = /^'?(.*?)'?!/.exec(range);
    return m ? m[1] : range;
  }
  async getSheets() {
    this.maybeFail();
    return { title: "Test", sheets: [...this.tabs.keys()].map((title, i) => ({ sheetId: i + 1, title })) };
  }
  async batchUpdate(requests: object[]) {
    this.maybeFail();
    for (const r of requests as { addSheet?: { properties: { title: string } } }[]) {
      if (r.addSheet) this.tabs.set(r.addSheet.properties.title, []);
    }
  }
  async getColumn(range: string) {
    this.maybeFail();
    const rows = this.tabs.get(this.tabName(range)) ?? [];
    return rows.slice(1).map((r) => String(r[r.length - 1] ?? ""));
  }
  async append(range: string, rows: Cell[][]) {
    this.maybeFail();
    this.tabs.get(this.tabName(range))!.push(...rows);
  }
  async replace(tab: string, rows: Cell[][]) {
    this.maybeFail();
    this.tabs.set(tab, rows.map((r) => [...r]));
  }
  rows(tab: string) {
    return (this.tabs.get(tab) ?? []).slice(1);
  }
}
