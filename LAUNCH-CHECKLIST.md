# Cadence launch checklist

This project is a browser app and installable web app. The checklist covers a
web launch first. Store submissions have additional requirements below.

## Before opening access

- [ ] Choose the public domain, intended audience, countries, age range and
  support contact. Review applicable privacy and consumer laws with a qualified
  adviser for those markets.
- [ ] Configure Google OAuth in Supabase using GOOGLE-SETUP.md. Add the exact
  HTTPS callback URL for the public app to Supabase's redirect allowlist.
  Use the public origin in Google Cloud. Keep OAuth secrets in Supabase.
- [ ] Apply pending migrations only after checking the target and backup.
  Migration 009 changes staff access from AAL2 to verified Google OAuth.
  Google sign-in alone does not guarantee Google 2-Step Verification.
  Enable 2-Step Verification on staff Google accounts and confirm recovery access.
- [ ] Test both existing developer accounts, a normal account and an admin.
  Verify Google links to the intended existing user IDs. Test role revocation,
  denied access, and cross-user isolation. Do not grant roles based on typed email.
- [ ] Check Supabase advisors and production security settings. Review all
  exposed RPCs, RLS policies and function grants. Rotate any leaked credentials.
  Use separate staging and production projects where possible.
- [ ] Confirm backups and a tested restore procedure, retention periods,
  monitoring, error reporting and an incident contact.
- [ ] Add a real privacy notice and support contact before launch. Describe
  account email, plans, notes, activity, device storage, optional notifications,
  retention, deletion, recipients and rights relevant to your users. Supabase,
  Google sign-in and Google Fonts receive data when used. Review actual
  integrations and hosting logs. Do not promise deletion or privacy features
  that have not been implemented.
- [ ] Provide and test an account-deletion request and fulfillment process.
  Resetting local data or signing out does not delete a cloud account.
  Decide how to handle backups, audit records and staff accounts.
- [ ] Confirm optional activity sharing is off unless explicitly chosen.
  Review any existing configured endpoints and their data retention.
- [ ] Check every permission request. Notifications are optional and require
  browser support and a secure context. No location, camera or microphone
  access is needed. Browser storage can be cleared by the browser or user.

## Test the release

- [ ] Run npm test and npm run build. Serve dist over HTTPS on a staging host.
- [ ] Test sign-in, cancellation, expired sessions, staff routing and sign-out.
- [ ] Test creating plans, completing tasks, editing, rewards, focus timers,
  habits, calendar, backup restore and sync across devices. Test conflicting
  edits and offline recovery with disposable accounts.
- [ ] Test mobile and desktop, keyboard-only navigation, visible focus,
  screen-reader labels, zoom to 200%, contrast, reduced motion and touch
  targets. Review WCAG 2.2 AA with real users.
- [ ] Test notification permission allowed, denied and dismissed. Do not
  promise background alerts while the app is closed without a push service.
- [ ] Test fresh installs, service worker updates and stale cached versions.
  Check links, empty states, errors, loading states and long text.
- [ ] Check security headers on the deployed host. The included _headers file
  is supported by Netlify and Cloudflare Pages. Configure equivalent headers
  on other hosts. Restrict connect-src further or update it for approved services.
- [ ] Make a release tag and keep a rollback plan for both frontend and database.
  Avoid rolling back migrations blindly.

## Publish the web app

1. Push reviewed changes to your Git repository.
2. Connect the repository to a static host such as Netlify or Cloudflare Pages.
3. Use npm run build as the build command and dist as the output directory.
   The build excludes Supabase files, local tooling and environment files.
4. Set the production domain and HTTPS. Update Google and Supabase redirect
   settings for that domain. Confirm the deployed app uses the correct project.
5. Test the public URL in a private browser window and on a phone. Monitor
   errors after release.

## If submitting to an app store

- [ ] Decide whether to package the web app for Google Play or build an iOS
  app. An installable website alone is not an App Store or Play Store submission.
- [ ] Review the current store rules, developer enrollment, signing, target
  platform requirements, age ratings, screenshots, support and privacy URLs.
- [ ] Complete Google Play Data safety or Apple privacy disclosures based on
  actual collection, sharing and third-party services.
- [ ] Implement and verify account deletion where required. Apple requires
  in-app deletion for apps supporting account creation; Google Play requires
  an in-app path and a web request resource for applicable apps.
- [ ] Provide reviewer access and accurate review instructions. Test on real
  devices and complete required testing tracks or review steps for your account.

## References

- https://supabase.com/docs/guides/security/production-checklist
- https://supabase.com/docs/guides/auth/social-sign-in/auth-google
- https://www.w3.org/WAI/WCAG22/quickref/
- https://developer.mozilla.org/en-US/docs/Web/API/Notifications_API/Using_the_Notifications_API
- https://developer.apple.com/app-store/review/guidelines/
- https://support.google.com/googleplay/android-developer/answer/9859455
- https://support.google.com/googleplay/android-developer/answer/13327111

This checklist is a planning aid. Requirements depend on where you operate,
your audience, your data practices and the store or hosting provider.

