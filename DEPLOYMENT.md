# Deployment notes

1. Enable Anonymous Sign-Ins in the Supabase Auth settings. Configure CAPTCHA and rate limits for public guest access as appropriate.
2. Apply `supabase/migrations/010_guest_presence.sql` after migrations 001–009. Studio's guest directory, presence and optimized activity summary use this migration.
3. Enable email/password and Google providers if those entry methods are wanted. Add the deployed app's index URL to Supabase Auth's allowed redirect URLs and configure the site URL for email links.
4. Run `npm test` and `npm run build`, then deploy the generated `dist/` directory.

Guests receive a Supabase user ID without an email. Their workspace can sync while the browser retains its session. Link an email in Settings before signing out or changing devices. Studio refreshes presence every 30 seconds and its summary every two minutes while visible. Staff access remains restricted to verified Google staff sessions.

## Update notifications

For each release, increment the cache name in `sw.js` so browsers detect the new worker. Open Cadence tabs check for updates on return and hourly. Users can apply a ready update from the in-app banner. Devices with Cadence notifications enabled also receive a notification while the app is open. Background delivery to closed apps requires Web Push subscriptions and a server-side sender.
