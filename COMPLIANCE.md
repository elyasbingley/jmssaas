# Compliance: insurances, licences, tickets and due dates

## What it does
- **One place for everything that expires:**
  - **Company:** public liability, workers comp, professional indemnity, contract works, tools insurance, commercial vehicle insurance, contractor licence, ABN / business name, WHS policy.
  - **Staff:** each person's trade licence, White Card, working at heights, first aid, asbestos, confined space, EWP, backflow, driver's licence, Working with Children Check, police check.
  - **Vehicles:** rego, CTP, insurance, pink slip, service due (grouped by vehicle).
  - **Equipment:** test and tag, harness and ladder inspections, gas detector calibration, fire extinguishers, calibration, service due (grouped by item).
  - Anything else goes in as **Other** with its own name.
- **Alerts** at 60, 30 and 7 days before something expires, and once it has expired. They go to every admin and, for a staff ticket, to that person: in the app (bell and push) and in one email listing everything due. Alerts go out between 8am and 6pm Sydney time, each one once. Changing the expiry date (or renewing) starts them again.
- **Renew** keeps the history: the new certificate becomes the current one, and the old one moves to *Show renewed and archived*.
- **Send to a builder or client:** tick documents, press **Send**, and they're emailed with the certificates attached, from your company name, with replies going to you. The **Sent** tab records who got what and when.
- **Tickets on staff phones:** **More → Compliance** on the phone works without signal.
  - **Everyone sees:** their own tickets, plus the company, vehicle and equipment documents (to show the certificate of currency or the ute's rego on site).
  - **Admins also see:** everyone's tickets.
  - **Staff can:** add, edit and renew their own tickets, with a photo of the card.
- **Dispatch warning:** when you book or move a job onto someone with an expired ticket, Dispatch warns you (the booking still goes ahead). A banner at the top lists anyone with an expired ticket.

## Where
- **Desktop:** More → **Compliance**. It has these tabs: Needs attention, Company, Staff, Vehicles, Equipment and Sent.
- **Phone:** More → **Compliance**.
- **Subcontractors** keep their own documents under Subcontractors → Compliance, as before.

## Files
- `supabase/migrations/20261203000100_compliance.sql`:
  - tables: `compliance_documents`, `compliance_files`, `compliance_shares`;
  - who can see and change what;
  - storage rules;
  - `compliance_alerts_claim()`.
- `supabase/functions/_shared/compliance.ts`: the alerts (run by `process-follow-ups` every 5 minutes).
- `supabase/functions/compliance-send/index.ts`: emails documents to a builder or client.
- `packages/shared/src/compliance.ts`: document types, status, and the Dispatch check (tests in `packages/shared/test/compliance.test.mjs`).
- `apps/desktop/src/pages/Compliance.tsx`, plus the Dispatch banner and warning in `apps/desktop/src/pages/dispatch/`.
- `apps/mobile/app/compliance/`: the list, a document, and add / edit / renew.
- `powersync/sync-rules.yaml`: three new buckets (`compliance_shared`, `compliance_own_tickets`, `compliance_admin_staff`).

Certificates are stored in the private `job-files` bucket under `<company>/compliance-<document>/`. Staff can only open their own tickets and the company's shared documents.

## Setup
1. **Database:**
   ```bash
   git pull
   npx supabase db push --remote
   ```
2. **Functions:**
   ```bash
   npx supabase functions deploy compliance-send
   npx supabase functions deploy process-follow-ups --no-verify-jwt
   ```
   They use the email settings you already have (`RESEND_API_KEY`, `RESEND_FROM_EMAIL`). There are no new secrets, and the alerts run on the existing 5-minute schedule.
3. **PowerSync:** in the PowerSync dashboard, open **Sync Rules**, paste the whole of `powersync/sync-rules.yaml`, then **Validate** and **Deploy**. Until this is done, the phone screen stays empty.
4. **Phone:**
   ```bash
   cd apps/mobile
   npx eas-cli update --channel preview --platform android --message "Compliance"
   ```
5. **Add your documents** on the desktop (More → Compliance → **+ Add document**). Ask the team to add their own tickets from the phone.
