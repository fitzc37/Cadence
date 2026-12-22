-- Presence contains only the authenticated ID and timestamps. No client-supplied IDs.
begin;
create index if not exists cadence_activity_created_idx on public.activity_events(created_at);
create index if not exists cadence_tasks_user_idx on public.tasks(user_id);
create table public.cadence_visits (
  user_id uuid primary key references auth.users(id) on delete cascade,
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);
alter table public.cadence_visits enable row level security;
revoke all on public.cadence_visits from public, anon, authenticated;
create index cadence_visits_last_seen_idx on public.cadence_visits(last_seen_at desc);

create function public.cadence_record_visit()
returns void language plpgsql security definer set search_path = pg_catalog
as $$
begin
  if auth.uid() is null then raise exception using errcode='42501', message='Sign-in required'; end if;
  insert into public.cadence_visits(user_id) values(auth.uid())
  on conflict (user_id) do update set last_seen_at=now()
    where public.cadence_visits.last_seen_at < now()-interval '1 minute';
end $$;

create function public.cadence_staff_presence()
returns jsonb language plpgsql stable security definer set search_path = pg_catalog
as $$
begin
  if not public.cadence_google_staff_session() then
    raise exception using errcode='42501', message='Staff access required';
  end if;
  return jsonb_build_object(
    'guests',(select count(*) from auth.users where deleted_at is null and is_anonymous is true),
    'active_15m',(select count(*) from public.cadence_visits where last_seen_at >= now()-interval '15 minutes'),
    'visitors_30d',(select count(*) from public.cadence_visits where last_seen_at >= now()-interval '30 days')
  );
end $$;

-- The existing directory enforces developer access before returning any accounts.
create function public.cadence_user_directory_v2(p_search text default '', p_offset integer default 0, p_limit integer default 25)
returns jsonb language plpgsql stable security definer set search_path = pg_catalog
as $$
declare result jsonb;
begin
  result := public.cadence_user_directory(p_search,p_offset,p_limit);
  return jsonb_set(result,'{users}',coalesce((
    select jsonb_agg(item || jsonb_build_object(
      'is_anonymous',coalesce(u.is_anonymous,false),
      'last_seen_at',v.last_seen_at
    ) order by ord)
    from jsonb_array_elements(result->'users') with ordinality as entries(item,ord)
    join auth.users u on u.id=(item->>'id')::uuid
    left join public.cadence_visits v on v.user_id=u.id
  ),'[]'::jsonb));
end $$;
-- Aggregate each source once for the activity chart.
create or replace function public.cadence_admin_analytics()
returns jsonb language plpgsql stable security definer set search_path = pg_catalog
as $$
declare today timestamp := date_trunc('day',now() at time zone 'UTC');
begin
  if not public.cadence_google_staff_session() then
    raise exception using errcode='42501', message='Staff access required';
  end if;
  return (
    with days as (
      select today - n*interval '1 day' as day from generate_series(0,29) n
    ), signups as (
      select date_trunc('day',created_at at time zone 'UTC') as day,count(*) as n
      from auth.users where deleted_at is null and created_at >= ((today-interval '29 days') at time zone 'UTC')
      group by 1
    ), events as (
      select date_trunc('day',created_at at time zone 'UTC') as day,count(*) as n
      from public.activity_events where created_at >= ((today-interval '29 days') at time zone 'UTC')
      group by 1
    )
    select jsonb_build_object(
      'active_30d',(select count(*) from public.cadence_visits where last_seen_at >= now()-interval '30 days'),
      'new_30d',(select count(*) from auth.users where deleted_at is null and created_at >= now()-interval '30 days'),
      'events_30d',(select count(*) from public.activity_events where created_at >= now()-interval '30 days'),
      'focus_minutes_30d',(select coalesce(sum(focus_minutes),0) from public.activity_events where created_at >= now()-interval '30 days'),
      'days',(select jsonb_agg(jsonb_build_object('day',d.day at time zone 'UTC',
        'signups',coalesce(s.n,0),'events',coalesce(e.n,0)) order by d.day)
        from days d left join signups s on s.day=d.day left join events e on e.day=d.day)
    )
  );
end $$;
revoke all on function public.cadence_record_visit(),public.cadence_staff_presence(),
  public.cadence_user_directory_v2(text,integer,integer) from public,anon,authenticated;
grant execute on function public.cadence_record_visit(),public.cadence_staff_presence(),
  public.cadence_user_directory_v2(text,integer,integer) to authenticated;
commit;
