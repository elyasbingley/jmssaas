# JMS case study review

Both apps use the same online approval. An admin can approve a closed job from Photos on mobile or above Photos on desktop. A custom closed stage counts as complete. Reopening the job or withdrawing approval deletes the private draft. Neither action removes files already sent to GitHub. Close the website PR and remove the review branch separately if consent changes. For published work also remove the post, card and photos from the website.

## Enable in staging first

1. Apply the case_study_approvals migration using the normal Supabase migration process. Reload the apps after deploying the JMS changes. This table is online only and needs no PowerSync publication.
2. Set CASE_STUDY_TENANT_ID to the one business allowed to submit to the Bingley website. In the Supabase Edge Function secrets dashboard set CASE_STUDY_GITHUB_TOKEN to a fine-grained GitHub token restricted to elyasbingley/bingley-growth-plan with Contents and Pull requests read/write. Keep it out of the apps, Git and logs. Protect the website main branch and require review before merge.
3. Deploy with `supabase functions deploy case-study-preview` to the same project. Keep JWT verification enabled. Missing configuration disables sending. Private saves work independently.
4. Use a synthetic closed job with a sent invoice, a private note and two small JPEGs. Check a technician cannot access approvals, another tenant cannot see them and an open job cannot be approved. Verify the mobile switch persists after reconnecting. Confirm removing approval invalidates an open editor and reopening clears approval.
5. On desktop review the suburb, enquiry type and suggestions. Only fixed topic labels are inferred from invoice descriptions (sent, overdue or paid) and notes. Add the actual findings, repairs and verified result yourself. Remove all identifying information. Check photo permission, select 1–4 JPEGs up to 5 MP and 6 MB each and write descriptive alt text. Re-export larger photos upright first. Avoid editing from two devices at once as the last draft save wins.
6. Sending creates a GitHub branch and draft PR against website main. Treat this as external disclosure, including any Vercel preview. Check all text, images, orientation and links before merging. No automatic merge. Existing slugs are rejected. If sending fails, check the website branches and PRs before retrying. A branch may have been created before the PR failed. Never use real customer records for smoke tests.

Run the suggestion tests with Node 24 using `node --test tests/case-study.mjs`. Run `pnpm typecheck` and exercise the function in staging before production.
