# JMS mobile roadmap

## Stage 3 – Personalised home and navigation

These checkboxes track the offline beta only. Production still needs authenticated roles, company-level settings, access checks and synchronisation.

Option D combines the day’s schedule, a business overview and configurable widgets. Use role-based defaults. Owners who work on site need both views. The role switcher is for offline beta previews only. In production derive the view from the authenticated user and enforce company permissions on data access. Technicians cannot select Owner or retrieve owner-only figures.

- [x] 3.1 Agree bottom navigation and screen transitions. Preserve job context and unsaved work when switching tabs.
- [x] 3.2 Build the home screen with today’s jobs, next visit and configurable widgets. Include quotes, outstanding invoices and revenue for authorised users.
- [x] 3.3 Open Jobs to a searchable, filterable list modelled on live JMS. Open a job card only after selection. Remove the beta job tabs above the card and return to the same list position and filters on Back.
- [x] 3.4 Calendar and scheduling.
- [x] 3.5 Settings and personalisation. More contains phone preferences and Owner-preview completion rules. The preview selector is for testing only. Leave the completion checklist on the job.
- [ ] Fix clipped Required and Remind labels. Verify the final wording on Pixel with large text. Keep the existing stored rules.

## Production source for all remaining stages

Check the Vercel production revision against main before each change. Use the actual mobile screens, shared components, permissions, calculations and persistence paths from that revision. Keep display changes separate from business logic. Record discrepancies for review. Never merge the offline entry point, build configuration, practice adapters or SQLite workflows into production.

The 1.12 preview renders the production LineItemEditor, AddLineItemBar, UnitPicker and LineItemSummary. Its document shell and storage are still offline. Review the complete live quote options, templates, referral sources, notifications, permissions, conversion and payment flows before claiming live parity. Earlier beta screens remain interaction previews.

## After Stage 3 – Return to job cards

Before moving on, compare the current JMS mobile and desktop job cards with the beta again. Plan and test each missing workflow. The practice card covers only part of JMS.

- [x] 4.1 Owner preview can create, view and edit job-linked practice quotes and invoices and convert a saved quote once.
- [ ] Before live billing, verify permissions, templates and price book, document numbering, approval and delivery, payments, financial reporting and sync. Keep practice documents isolated.
- [ ] Communication log, client notifications and On the Way ETA by SMS or email.
- [ ] Costing including labour, materials, charges and margins.
- [ ] Job edits, contacts, category, lifecycle stage, technician assignment and tasks.
- [ ] Agency work orders, spending limits and key pickup, van and return tracking.
- [ ] Roof measurements, reports and safety, subcontractor assignments and requests.
- [ ] Case study approval, drafting and review.
- [ ] Retain photo capture, review, swipe gallery, markup, folders, diary history and completion checks.
- [ ] Verify roles, offline behaviour, retries and mobile–desktop sync before production rollout. Test upgrades without losing existing work.

Reference files in the main app are apps/mobile/app/(tabs)/sales/jobs/[id].tsx and apps/desktop/src/pages/JobDetail.tsx. Recheck the live version at integration time.
