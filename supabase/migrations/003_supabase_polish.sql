-- Cadence Supabase Polish Migration (003)
-- Safe to run on existing databases after 001_cadence_schema.sql and 002_atomic_workspace_sync.sql.

-- 1. Save full profile metadata (display_name, role_title, bio) immediately on signup
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, display_name, role_title, bio)
  values (
    new.id,
    coalesce(nullif(new.raw_user_meta_data->>'name', ''), nullif(new.raw_user_meta_data->>'display_name', ''), split_part(new.email, '@', 1), 'Owner'),
    coalesce(nullif(new.raw_user_meta_data->>'role', ''), nullif(new.raw_user_meta_data->>'role_title', ''), 'Independent'),
    coalesce(new.raw_user_meta_data->>'bio', '')
  )
  on conflict (id) do update set
    display_name = case
      when public.profiles.display_name in ('', 'Owner') then excluded.display_name
      else public.profiles.display_name
    end,
    role_title = case
      when public.profiles.role_title in ('', 'Independent') then excluded.role_title
      else public.profiles.role_title
    end,
    bio = case
      when public.profiles.bio = '' then excluded.bio
      else public.profiles.bio
    end;
  return new;
end;
$$;

-- 2. Allow authenticated users to read their own activity_events
drop policy if exists "events_owner_read" on public.activity_events;
create policy "events_owner_read" on public.activity_events
  for select using (auth.uid() = user_id);

-- 3. Add missing user_id indexes used by pullStateFromCloud()
create index if not exists idx_tasks_user on public.tasks(user_id);
create index if not exists idx_rewards_user on public.segment_rewards(user_id);

-- 4. Maintain updated_at automatically on core tables
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_profiles_updated_at on public.profiles;
create trigger trg_profiles_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();

drop trigger if exists trg_tracks_updated_at on public.tracks;
create trigger trg_tracks_updated_at
  before update on public.tracks
  for each row execute function public.set_updated_at();

drop trigger if exists trg_tasks_updated_at on public.tasks;
create trigger trg_tasks_updated_at
  before update on public.tasks
  for each row execute function public.set_updated_at();

drop trigger if exists trg_streak_days_updated_at on public.streak_days;
create trigger trg_streak_days_updated_at
  before update on public.streak_days
  for each row execute function public.set_updated_at();

-- 5. Safely link profiles.active_track_id -> tracks(id) with ON DELETE SET NULL
update public.profiles p
set active_track_id = null
where active_track_id is not null
  and not exists (select 1 from public.tracks t where t.id = p.active_track_id);

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'profiles_active_track_fk'
  ) then
    alter table public.profiles
      add constraint profiles_active_track_fk
      foreign key (active_track_id)
      references public.tracks(id)
      on delete set null;
  end if;
end $$;
