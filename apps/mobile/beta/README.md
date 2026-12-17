# JMS Beta · Pixel trial

Use this branch only for internal Android trials. Never merge its replacement entry, package settings, signing profile or app config into main. Port reviewed components separately. The normal app remains au.bingley.jmssaas. This branch uses au.bingley.jmssaas.beta, the beta-only database pixel-trial-v1.sqlite and no network or over-the-air updates. No customer data belongs in test notes.

## UI development and phone builds

Keep UI changes on `codex/jms-ui-beta`. A push there does not sign an APK.

1. Review the UI commit and run `node --test beta/check.cjs` from `apps/mobile` with Node 24.
2. When a phone build is requested, fetch both branches. Confirm the current `codex/pixel-jms-beta` head is an ancestor of the reviewed UI commit. Stop and reconcile any divergence on the UI branch. Never force-push.
3. Fast-forward `codex/pixel-jms-beta` to the exact reviewed SHA. This branch is reserved for signing. The JMS Beta Android workflow runs on changes to the mobile app, shared package, workspace or lockfile, or the workflow itself.
4. Match the Actions run to that SHA and confirm both build and signing succeeded. Use only the artifact ending in `-install`. Record the SHA and version code with phone feedback.

## Test and rollback

1. Verify the package name before installation. If Android offers to replace the everyday app, cancel. Leave the everyday app installed and signed in.
2. In airplane mode, open JMS Beta and save a fictional note on B02. Switch to B01 and B03. Confirm the note stays on B02. Close and reopen Beta, then check B02 again.
3. For a future update, use the same beta signing identity and a higher version code. Confirm B02 and its practice note survive. Test camera queues and real sync later in isolated staging before approving them for everyday use.
4. To stop the trial, close JMS Beta and open the ordinary JMS icon. Never clear ordinary app data. Preserve the beta if trial notes are needed. To revert beta code, rebuild the last passing beta revision with the same signing identity and a higher version code.
5. The pre-trial main commit was f79609920c086666427e7a0a91e22dba100bbb6d. The Android preview baseline was 62628349f84b02d0e477338787ae0bfad4a5613a. No production deployment or database restore is part of trial rollback.

Run node --test beta/check.cjs from apps/mobile using Node 22.13 or later. The manual workflow builds only the beta profile. Verify Android permissions and storage on hardware before wider trials. Before any production migration, verify database and file restores in an isolated target and confirm all phones have synced pending changes.

## 1.2.0 (3) · Pixel photo review

Android arm64 only. Update the existing JMS Beta installation in place. Keep the original JMS app installed. The beta still has no network or microphone permission. Camera access is optional. Test with non-sensitive samples.

- Before updating, save a practice note and photo on B02. After updating check both are present. If missing, stop and preserve app storage.
- Try Import with camera permission declined, then allow camera access and take a batch. Choose Review and swipe between images. Mark Keep and Delete, revisit a choice and change it.
- Exit partially reviewed, switch jobs, close the app and reopen. Verify the batch and decisions are present only on B02. Confirm deletion only for unwanted practice shots. Check originals in the phone gallery and earlier job photos remain intact.
- Compare memory use on the Pixel with several large batches. The beta uses Expo SQLite against the original Android files directory, displays resized images and keeps only file paths and decisions in SQLite. It does not test production PowerSync.
