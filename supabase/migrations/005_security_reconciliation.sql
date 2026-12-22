-- Reconcile security and index changes already applied to production.
alter function public.set_updated_at() set search_path = pg_catalog, public;
revoke execute on function public.handle_new_user() from public, anon, authenticated;
alter policy profiles_owner on public.profiles using ((select auth.uid()) = id) with check ((select auth.uid()) = id);
alter policy tracks_owner on public.tracks using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
alter policy tasks_owner on public.tasks using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
alter policy rewards_owner on public.segment_rewards using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
alter policy streak_owner on public.streak_days using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
alter policy events_owner_read on public.activity_events using ((select auth.uid()) = user_id);
create index if not exists idx_events_user on public.activity_events(user_id);
create index if not exists idx_profiles_active_track on public.profiles(active_track_id);

