# School POS

A cashier, inventory and sales app for a school stall, built for iPad and laptop.
Prices are in Bahraini Dinar with 3 decimals (`BD 2.500`). Every sale, refund and
stock change is mirrored automatically to a Google Sheet.

Stack: Next.js (App Router) · TypeScript · Tailwind · shadcn/ui · Supabase (Postgres, Auth, Storage) · Vercel · Google Sheets API.

## What it does

| Page | Who | What |
|---|---|---|
| Cashier (`/pos`) | everyone | Touch product grid, cart, student name / grade / section, cash keypad, quick cash, automatic change, receipt |
| Dashboard | admin | Today / week / month totals, charts, best sellers, low stock, recent sales |
| Products | admin | Add, edit, archive, images, CSV import/export, which school levels can buy each item. Tabs: Categories, Stock |
| Sales | admin (cashiers see their own) | Search and filter, receipt, refund, void (with reason). Tab: Reports |
| Staff | admin | Create cashier / admin logins, deactivate, reset password |
| Settings | admin | Stall name, receipt text, tax, stock rules, grades and levels. Tab: Google Sheets |

Rules the database enforces (not just the screen):

- **Money is whole fils** (`BIGINT`, 1 BD = 1000 fils). No floating point anywhere.
- **Checkout is atomic and duplicate-proof**: one database transaction, prices re-read on the server, an idempotency key per payment, row locks so two tills can't oversell.
- **No negative stock** unless an admin turns on "Allow negative stock".
- **Level rules**: a student in a high-school grade cannot be sold an elementary-only service.
- **Completed sales are never deleted**. Refunds and voids are separate records, with an audit log.
- **Roles**: admin vs cashier, enforced by Row Level Security and checked again in server actions. The first account created becomes the admin.

## Google Sheets sync

The app writes 5 tabs into your spreadsheet (other tabs are never touched):

| Tab | How it updates |
|---|---|
| Sales Transactions | One row per item sold (and one per refund / void line). Rows are appended and never rewritten, de-duplicated by the last column `Line Item ID` |
| Product Catalogue | Rewritten when products change |
| Inventory | Rewritten when stock changes |
| Daily Sales | Rewritten after each sale / refund |
| Monthly Reports | Rewritten after each sale / refund |

Don't edit those 5 tabs by hand: the app owns them. Build your own charts or notes in other tabs.

How it stays reliable: every sale, refund, void and stock change adds a job to a queue **in the same database transaction**, so nothing is lost if Google is down. The app processes the queue right after each action, and a scheduled job retries anything that failed (30 s, 1 min, 2 min ... up to 1 h between tries). Settings > Google Sheets shows the queue, errors, and "Retry" / "Sync everything now" buttons.

### Connect your spreadsheet (one-time, about 10 minutes)

1. Open [Google Cloud Console](https://console.cloud.google.com) and create a project (e.g. "School POS").
2. **APIs & Services > Library** → search **Google Sheets API** → **Enable**.
3. **IAM & Admin > Service Accounts > Create service account**. Name it `pos-sync`. No roles needed. Done.
4. Open the account → **Keys > Add key > Create new key > JSON**. A file downloads. Treat it like a password.
5. In Vercel (Project > Settings > Environment Variables) add:
   - `GOOGLE_SERVICE_ACCOUNT_EMAIL` = the `client_email` from the JSON
   - `GOOGLE_PRIVATE_KEY` = the `private_key` from the JSON, pasted exactly (including `-----BEGIN PRIVATE KEY-----` and the `\n` sequences)
   Then redeploy.
6. Open your Google Sheet → **Share** → paste the service account email → **Editor** → untick "Notify people" → Share.
7. In the app: **Settings > Google Sheets** → paste the sheet link → **Connect** → **Test connection** → **Sync everything now**.

The credentials are only read on the server (`src/lib/env.ts`, `src/lib/sheets/google.ts`). They are never sent to the browser and are not stored in the database.

## Setup

### 1. Supabase

1. Create a project at [supabase.com](https://supabase.com).
2. Apply the SQL in `supabase/migrations/` in filename order (SQL Editor, or `supabase db push` with the Supabase CLI). This creates the tables, security rules, functions, the `product-images` storage bucket and the starting price list.
3. **Authentication > Users > Add user > Create new user**: enter your email and a password, tick **Auto Confirm User**. This first account becomes the admin. Then under **Authentication > Sign In / Providers** turn **off** "Allow new users to sign up". All other staff accounts are created from the app's Staff page.
4. **Project Settings > API Keys**: copy the URL, the publishable key and a secret key for the environment variables below.

### 2. Environment variables

Copy `.env.example` to `.env.local` and fill it in. In Vercel, add the same names.

| Name | Where it comes from | Browser-safe? |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase > Project Settings > API | yes |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Supabase > Project Settings > API Keys (publishable) | yes |
| `SUPABASE_SECRET_KEY` | Supabase > Project Settings > API Keys (secret) | **no** |
| `GOOGLE_SERVICE_ACCOUNT_EMAIL` | Service account JSON `client_email` | **no** |
| `GOOGLE_PRIVATE_KEY` | Service account JSON `private_key` | **no** |
| `CRON_SECRET` | Any long random string (`openssl rand -hex 32`) | **no** |

### 3. Run locally

```bash
npm install
npm run dev          # http://localhost:3000
```

Sign in with the admin account you created in Supabase (step 1.3).

### 4. Deploy to Vercel

1. Import the GitHub repository in Vercel (framework: Next.js, defaults are fine).
2. Add the environment variables above (Production and Preview).
3. Deploy. `vercel.json` registers a daily cron for `/api/sync/cron`; Vercel sends `CRON_SECRET` automatically.

**Faster retries (recommended).** Vercel's free plan only runs crons once a day. Normal syncing does not depend on it (every sale triggers a sync immediately), but to retry failed jobs every minute, run this once in the Supabase SQL Editor (enable the `pg_cron` and `pg_net` extensions first under Database > Extensions), replacing the two placeholders:

```sql
select cron.schedule('pos-sheet-sync', '* * * * *', $$
  select net.http_post(
    url := 'https://YOUR-APP.vercel.app/api/sync/cron',
    headers := jsonb_build_object('Authorization', 'Bearer YOUR_CRON_SECRET')
  );
$$);
```

## Using it day to day

- **Cashier**: tap products → enter student name, grade, section → **Charge** → tap the cash received (or a quick-cash button) → the change is shown → **Complete**. A receipt opens and can be printed.
- **Before opening**: Products > Stock to enter bracelet counts (they start at 0 and the till won't sell below 0).
- **Refund / void**: Sales → open the receipt → Refund (pick items, optionally return to stock) or Void (whole sale, same day). A reason is required.
- **Backups**: Supabase keeps daily backups on paid plans. On the free plan, export Products and Sales CSVs from the app weekly; the Google Sheet is also a running copy of every transaction.

## Tests

```bash
npm run typecheck
npm run lint
npm run test:unit    # money, cart, sheet layout (no database needed)
npm run test:db      # needs a local PostgreSQL 16; see supabase/tests/
```

`test:db` builds a throwaway database from the migrations (with a small stand-in for Supabase's `auth` and `storage` schemas) and checks: roles and RLS, checkout totals, duplicate and concurrent checkout, oversell protection, level rules, refunds and voids, inventory, function privileges, and the Google Sheets worker against a fake sheet (de-duplication, retries, dead jobs, locking).

## Project layout

```
src/app/            pages and server actions (login, (app)/pos, products, sales, dashboard, staff, settings)
src/app/api/        CSV exports, sync cron endpoint
src/lib/money.ts    BHD formatting and parsing (integer fils)
src/lib/cart.ts     cart maths shared by the till and tests
src/lib/sheets/     Google Sheets client, tab layout, queue worker
supabase/migrations SQL schema, RLS, functions, seed price list
tests/              unit and database tests
```
