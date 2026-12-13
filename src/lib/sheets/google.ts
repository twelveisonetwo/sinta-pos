import "server-only";
import { JWT } from "google-auth-library";
import { googleCredentials } from "@/lib/env";
import type { SheetsApi } from "./types";

const API = "https://sheets.googleapis.com/v4/spreadsheets";
const SCOPES = ["https://www.googleapis.com/auth/spreadsheets"];

export class SheetsHttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

let cachedClient: JWT | null = null;

function authClient(): JWT {
  const creds = googleCredentials();
  if (!creds) {
    throw new Error(
      "Google credentials are not configured. Set GOOGLE_SERVICE_ACCOUNT_EMAIL and GOOGLE_PRIVATE_KEY on the server (see Settings > Google Sheets for steps).",
    );
  }
  if (!cachedClient) cachedClient = new JWT({ email: creds.email, key: creds.privateKey, scopes: SCOPES });
  return cachedClient;
}

async function request<T>(url: string, init: RequestInit = {}, attempt = 0): Promise<T> {
  const { token } = await authClient().getAccessToken();
  const res = await fetch(url, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", ...(init.headers ?? {}) },
    signal: AbortSignal.timeout(20_000),
    cache: "no-store",
  });
  if ((res.status === 429 || res.status >= 500) && attempt < 2) {
    await new Promise((r) => setTimeout(r, 800 * 2 ** attempt));
    return request<T>(url, init, attempt + 1);
  }
  if (!res.ok) {
    let message = `Google Sheets API error ${res.status}`;
    try {
      const body = await res.json();
      message = body?.error?.message ? `${message}: ${body.error.message}` : message;
    } catch {
      /* ignore */
    }
    if (res.status === 403) message += ". Share the spreadsheet with the service account as Editor.";
    if (res.status === 404) message += ". Check the spreadsheet ID.";
    throw new SheetsHttpError(res.status, message);
  }
  return (await res.json()) as T;
}

const enc = encodeURIComponent;

/** Real Google Sheets API client using a service account. */
export function googleSheetsApi(spreadsheetId: string): SheetsApi {
  const base = `${API}/${enc(spreadsheetId)}`;
  return {
    async getSheets() {
      const r = await request<{ properties: { title: string }; sheets: { properties: { sheetId: number; title: string } }[] }>(
        `${base}?fields=properties.title,sheets.properties(sheetId,title)`,
      );
      return { title: r.properties.title, sheets: r.sheets.map((s) => s.properties) };
    },
    async batchUpdate(requests) {
      if (requests.length === 0) return;
      await request(`${base}:batchUpdate`, { method: "POST", body: JSON.stringify({ requests }) });
    },
    async getColumn(range) {
      const r = await request<{ values?: string[][] }>(`${base}/values/${enc(range)}?majorDimension=COLUMNS`);
      return r.values?.[0] ?? [];
    },
    async append(range, rows) {
      if (rows.length === 0) return;
      await request(`${base}/values/${enc(range)}:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`, {
        method: "POST",
        body: JSON.stringify({ values: rows }),
      });
    },
    async replace(tab, rows) {
      await request(`${base}/values/${enc(`'${tab}'!A:ZZ`)}:clear`, { method: "POST", body: "{}" });
      await request(`${base}/values/${enc(`'${tab}'!A1`)}?valueInputOption=USER_ENTERED`, {
        method: "PUT",
        body: JSON.stringify({ values: rows }),
      });
    },
  };
}

export function serviceAccountEmail(): string | null {
  return googleCredentials()?.email ?? null;
}
