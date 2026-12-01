# Suppliers, price lists and supplier bills

## What it does

### Suppliers and price lists (Price Book → Suppliers & price lists)
- **Add each supplier** with:
  - your account number with them, their ABN and email;
  - the addresses their bills come from;
  - optionally, the Xero account their bills go to.

  This is the same supplier list Inventory uses.
- **Upload their price list:**
  - **CSV or Excel (.xlsx):** pick which columns are the product code, description, unit and your price (nett/trade, not RRP), and whether prices include GST. JMS guesses the columns and remembers them for that supplier.
  - **PDF:** Claude reads it. This suits shorter lists; ask for CSV or Excel for a full range.
- **Before anything is saved** you see what changes:
  - new products;
  - price rises and drops, biggest first, with the %;
  - products no longer on the list.

  Untick "whole range" for a partial list, so the missing products aren't marked discontinued.
- **Link price book items to products** (Products tab → **+ Link**):
  - a simple item's material cost, an itemised item's material line, or a new material line;
  - with a conversion, e.g. **6** when they sell per metre and your item is a 6m length.

  From then on, uploading a new price list updates those costs. Your markup stays the same, so the sell price moves with the cost.
- **Every upload is kept** (Price lists tab) with its file and what it changed.

### Supplier bills (More → Supplier Bills)
- **Bills come in four ways:**
  1. **Upload** PDFs or photos on the desktop, or drag them onto the page.
  2. **Snap a bill** on a job on the phone (job → Diary → Supplier bill). It's costed to that job.
  3. **Email** them to your bills address: your Inbox address with `-bills` added, e.g. `bingley-bills@<your inbox domain>`. It's shown on the Bills page. Ask suppliers to send bills there, or forward them yourself.
  4. **Type one in.**
- **Claude reads each bill:**
  - supplier (matched by ABN, the email it came from, or name);
  - bill number, dates, order reference;
  - lines ex GST, GST and total.

  It matches the job from the order reference (put the job number, e.g. "J012", as your order number at the counter). It links lines to the supplier's products by code.
- **It warns you about:**
  - totals that don't add up;
  - a bill already entered;
  - a supplier you haven't added yet;
  - anything it couldn't read.
- **Check it beside the bill:**
  - fix anything;
  - put each line on a job, or no job for stock and overheads;
  - then **Approve**.

  Approved bills count as the job's actual material cost:
  - **Job page:** the "Supplier bills" panel.
  - **Job Costing:** materials marked ● are actual spend.
- **Send to Xero:**
  - It goes as a bill against the supplier (created in Xero if needed), with the PDF attached.
  - The bill number, dates and reference come across, and each line notes its job number.
  - Lines go to account 300, or the supplier's own account, as GST on Expenses or GST Free.
  - **Status in Xero:** draft, awaiting approval or awaiting payment, set in Settings.
  - **While it's a draft or awaiting approval in Xero,** "Update in Xero" sends changes.
  - **When Xero marks it paid,** JMS shows Paid after the next sync.

## Files
- `supabase/migrations/20261204000100_suppliers_and_bills.sql`:
  - supplier details;
  - `supplier_items`, `supplier_price_lists` and `supplier_price_list_apply()`;
  - price book links;
  - `supplier_bills` and `supplier_bill_lines`;
  - Xero bill settings;
  - admin-only access and storage rules.
- `supabase/functions/_shared/supplier-read.ts`: Claude reads bills and PDF price lists.
- `supabase/functions/supplier-bill-read/`: stores and reads a bill (desktop upload, phone, email, read again).
- `supabase/functions/supplier-price-list-read/`: reads a PDF price list.
- `supabase/functions/resend-inbound-webhook/`: the `-bills` email address.
- `supabase/functions/xero-sync/bills.ts`: Send to Xero, and paid status on each sync.
- `packages/shared/src/suppliers.ts`: CSV reading, column guessing, the before/after comparison, job matching and totals checks (tests in `packages/shared/test/suppliers.test.mjs`).
- **Desktop:**
  - `apps/desktop/src/pages/suppliers/` and `apps/desktop/src/pages/bills/`;
  - `components/JobSupplierBills.tsx`;
  - Job Costing and Settings.
- **Phone:** `apps/mobile/components/SnapSupplierBill.tsx` (in the job Diary).

## Setup
1. **Database and code:**
   ```bash
   git pull
   pnpm install                      # adds read-excel-file for Excel price lists
   npx supabase db push --linked
   ```
2. **Functions** (Claude uses the `ANTHROPIC_API_KEY` you already have):
   ```bash
   npx supabase functions deploy supplier-bill-read
   npx supabase functions deploy supplier-price-list-read
   npx supabase functions deploy xero-sync
   npx supabase functions deploy resend-inbound-webhook --no-verify-jwt
   ```
3. **Xero settings:** in Settings → Company Details → Xero, set:
   - **Xero account for supplier bills** (300 is Xero's "Purchases");
   - **Supplier bills arrive in Xero as** (draft is safest to start).

   Then press **Save changes**.
4. **Attach the PDF in Xero (optional).** Xero needs its attachments permission for this:
   1. In the Xero developer portal, under your app's **Configuration → Scopes**, tick `accounting.attachments`.
   2. Set the scopes secret:
      ```bash
      npx supabase secrets set XERO_SCOPES="offline_access accounting.contacts accounting.invoices accounting.payments accounting.settings.read accounting.attachments"
      npx supabase functions deploy xero-oauth-start
      ```
   3. In Settings, **reconnect Xero**.

   4. Redeploy `xero-sync` (`npx supabase functions deploy xero-sync`).
   5. On a bill whose PDF didn't attach, press **Update in Xero**. It attaches the PDF while the bill is still a draft or awaiting approval in Xero.

   Without it, bills still go to Xero, and JMS says the PDF isn't attached.
5. **Emailed bills:** nothing to set up if your Inbox already receives email. Every address at your inbox domain already comes to JMS, and the `-bills` one is shown on the Bills page.
6. **Phone:**
   ```bash
   cd apps/mobile
   npx eas-cli update --channel preview --platform android --message "Supplier bills"
   ```

## Tips
- **Give suppliers your job number** (J012) as the order number at the counter. Bills then land on the right job by themselves.
- **Check price lists before applying.** A big rise in the preview usually means the wrong price column was picked.
- **Credit notes** are read as negative amounts and go to Xero as a credit.
