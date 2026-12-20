-- Cadence Supabase Backend Schema (PostgreSQL + RLS)
create extension if not exists "pgcrypto";

-- 1. Profiles (1-to-1 with auth.users)
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null default 'Owner',
  role_title text not null default 'Independent',
  bio text not null default '',
  theme text not null default 'light',
  active_track_id uuid,
  shields_left int not null default 2,
  best_streak int not null default 0,
  updated_at timestamptz not null default now()
);

-- 2. Tracks
create table if not exists public.tracks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  focus_id text not null default 'custom',
  title text not null,
  start_date date not null default current_date,
  duration_weeks int not null default 8,
  segment_weeks int not null default 2,
  hours_per_week int not null default 6,
  reward_every int not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 3. Tasks
create table if not exists public.tasks (
  id uuid primary key default gen_random_uuid(),
  track_id uuid not null references public.tracks(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null,
  task_type text not null default 'core' check (task_type in ('core', 'practice', 'milestone')),
  segment_num int not null default 1,
  done boolean not null default false,
  position int not null default 0,
  updated_at timestamptz not null default now()
);

-- 4. Segment Rewards
create table if not exists public.segment_rewards (
  id uuid primary key default gen_random_uuid(),
  track_id uuid not null references public.tracks(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  segment_num int not null,
  reward_text text not null default '',
  claimed boolean not null default false,
  unique (track_id, segment_num)
);

-- 5. Daily Streak & Activity Log
create table if not exists public.streak_days (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  day_key date not null,
  tasks_done int not null default 0,
  focus_minutes int not null default 0,
  shielded boolean not null default false,
  note text not null default '',
  updated_at timestamptz not null default now(),
  unique (user_id, day_key)
);

-- 6. Telemetry / Activity Events (ingested by cadence-track Edge Function)
create table if not exists public.activity_events (
  id uuid primary key default gen_random_uuid(),
  client_user_id text not null,
  user_id uuid references auth.users(id) on delete set null,
  event_name text not null,
  meta jsonb not null default '{}'::jsonb,
  sessions int not null default 0,
  focus_minutes int not null default 0,
  created_at timestamptz not null default now()
);

-- Indexes
create index if not exists idx_tracks_user on public.tracks(user_id);
create index if not exists idx_tasks_track on public.tasks(track_id);
create index if not exists idx_streak_user_day on public.streak_days(user_id, day_key);
create index if not exists idx_events_client on public.activity_events(client_user_id, created_at desc);

-- Enable Row Level Security
alter table public.profiles enable row level security;
alter table public.tracks enable row level security;
alter table public.tasks enable row level security;
alter table public.segment_rewards enable row level security;
alter table public.streak_days enable row level security;
alter table public.activity_events enable row level security;

-- Policies: users can only read/write their own rows
drop policy if exists "profiles_owner" on public.profiles;
create policy "profiles_owner" on public.profiles
  for all using (auth.uid() = id) with check (auth.uid() = id);

drop policy if exists "tracks_owner" on public.tracks;
create policy "tracks_owner" on public.tracks
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "tasks_owner" on public.tasks;
create policy "tasks_owner" on public.tasks
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "rewards_owner" on public.segment_rewards;
create policy "rewards_owner" on public.segment_rewards
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "streak_owner" on public.streak_days;
create policy "streak_owner" on public.streak_days
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- Auto-create profile row when a new user signs up
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, display_name)
  values (new.id, coalesce(new.raw_user_meta_data->>'name', split_part(new.email, '@', 1), 'Owner'))
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();
