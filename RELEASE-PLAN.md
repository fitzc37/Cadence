# Cadence release plan

## Chosen starting point

- Web host — Netlify Free, using its included HTTPS address.
- Proposed site name — cadence-planner-africa. The address will be
  https://cadence-planner-africa.netlify.app if available and successfully
  assigned in Netlify. Choose a close alternative if it is taken.
- Backend — the existing Supabase project on Free if the organization is on
  that plan. Check billing and quotas in the dashboard before launch.
- Audience — African adults first, in English. Start with a small Ghana pilot after checking
  local obligations. Ghana is a proposed starting market, subject to local
  legal review and the operator’s circumstances.
  This is a product assumption, not an age-verification or country restriction.
- Support — cakoth609@gmail.com. This address is public on the support page.
- Distribution — web and installable web app first, then Google Play and
  Apple App Store after packaging, testing and completing store requirements.

## Costs and limits

Netlify and Supabase offer free tiers with usage limits. Check current plans
and usage dashboards. Netlify Free has a credit allowance and sites may pause
when it is exhausted. Supabase may pause low-activity free projects. Free
hosting is suitable for a small pilot and needs monitoring.

Google Play normally charges a one-time US$25 registration fee. Apple Developer
Program normally costs US$99 per year or local equivalent. Eligible fee waivers
may exist. Taxes, devices, connectivity and other services can add costs.
Store membership does not guarantee approval.

## Web deployment

1. Complete LAUNCH-CHECKLIST.md and verify the database target and backups.
   Configure Google using GOOGLE-SETUP.md. Keep secrets out of Git.
2. Commit the reviewed repository changes and push to GitHub.
3. Sign in to Netlify, choose Add new project and import the GitHub repository.
   Use npm run build and publish directory dist. The repository includes
   netlify.toml. Select the proposed site name if available.
4. Once Netlify assigns the HTTPS URL, set Supabase Authentication Site URL to
   that origin and add its exact /index.html URL to allowed redirects. Google
   Cloud's authorized redirect remains the Supabase callback shown in
   GOOGLE-SETUP.md. Test Google sign-in and staff access with test accounts.
5. Check /privacy.html, the support email and deletion request workflow.
   Review the notice with your actual legal identity, data retention periods,
   processors and transfer arrangements before opening public access.
6. Test on low-bandwidth Android and iPhone connections, including offline
   edits, sync recovery and keyboard navigation. Monitor usage and errors.
   Publish only after the security and privacy checks pass.

## Africa-first preparation

Africa has many jurisdictions and languages. For the proposed Ghana pilot, seek
local advice and check data-controller registration, cross-border transfers,
children's rules and privacy obligations there. For example, Ghana's Data
Protection Commission publishes the Data Protection Act and registration
guidance. Verify applicability before launching there. Repeat the review for
each additional country. Test local time zones, affordable data usage,
low-memory phones and accessibility with pilot users. Consider French,
Arabic, Portuguese and local languages based on pilot feedback.

## Account deletion operations

The public support page accepts email requests. Before launch, assign someone
to monitor the inbox and test the process on a disposable account. Verify
ownership through a secure process, locate associated records across Auth,
profiles, workspaces, activity, staff access and any external services. Remove
data using approved server-side administration, respecting documented legal
retention and backup schedules. Confirm completion to the requester and keep
only necessary audit records. Never ask for passwords or sign-in codes.
Provide a clear response timeframe after defining a realistic policy.

## Store release

For Android, evaluate a Trusted Web Activity package with verified domain
ownership or a native wrapper with meaningful app functionality. For iOS,
prepare an iOS build with meaningful native value and test on real devices.
A website alone is not a store submission. Configure signing, current target
SDKs, screenshots, age ratings, privacy and support URLs, account deletion,
review access and accurate data disclosures. Confirm current requirements
in each store console before submitting.

New personal Play accounts may need at least 12 testers continuously opted
in for 14 days and device verification before applying for production access.
Apple reviews apps under its App Review Guidelines, including account deletion
for apps that support account creation. Test in-app deletion end to end.

## Official references

- https://www.netlify.com/pricing/
- https://supabase.com/pricing
- https://supabase.com/docs/guides/platform/free-project-pausing
- https://support.google.com/googleplay/android-developer/answer/6112435
- https://support.google.com/googleplay/android-developer/answer/14151465
- https://support.google.com/googleplay/android-developer/answer/13327111
- https://developer.apple.com/help/account/membership/program-enrollment/
- https://developer.apple.com/app-store/review/guidelines/
- https://dataprotection.org.gh/
