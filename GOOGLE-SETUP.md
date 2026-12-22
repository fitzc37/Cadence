# Cadence Google sign-in setup

The Cadence entry page accepts an email and continues to Google. After Google
sign-in, existing staff accounts open staff.html automatically. Staff access
requires a verified Google identity and a Google OAuth session on the server.

## Configure Google

1. Create a Google OAuth Web application in Google Cloud Console.
2. Add the Supabase callback URL as an authorized redirect URI
   https://nruptsyqxthlfdaajubi.supabase.co/auth/v1/callback
3. In Supabase Dashboard → Authentication → Providers → Google, enable Google
   and enter the Google client ID and client secret. Keep the secret in Supabase.
4. In Authentication → URL Configuration, set your Site URL and add your
   Cadence callback page to Redirect URLs. For local testing add
   http://localhost:8080/index.html . Add your production HTTPS index.html
   URL when you publish.
5. After configuring Google, run the pending 009 migration from the linked
   Cadence project
   npx.cmd supabase db push --remote
   Review the target and migration before confirming. This changes staff
   authentication to Google-only. Keep dashboard access available for recovery.
6. Serve the frontend locally with
   npx.cmd --yes http-server . -p 8080
   Open http://localhost:8080/index.html and choose Continue with Google.

Use the same Google email as the existing developer account. Supabase may link
a verified Google identity to the existing account. Confirm the user ID and
staff role if Studio does not open. Never grant roles based on typed email alone.

Google controls its verification prompts. Enable 2-Step Verification on the
Google accounts for additional protection. Google OAuth does not guarantee
Supabase AAL2. The staff gate checks OAuth and a verified Google identity.

The live Google provider was disabled when this package was prepared.
The 009 migration is staged until Google is configured. The frontend and
OAuth flow need an end-to-end test after configuration.
