create function public.cadence_admin_analytics()
returns jsonb language plpgsql stable security definer set search_path = pg_catalog
as $$
begin
  if public.cadence_staff_role() is null or coalesce(auth.jwt()->>'aal','') <> 'aal2' then
    raise exception using errcode='42501', message='Staff access with MFA required';
  end if;
  return jsonb_build_object(
    'active_30d',(select count(*) from auth.users where deleted_at is null and last_sign_in_at >= now()-interval '30 days'),
    'new_30d',(select count(*) from auth.users where deleted_at is null and created_at >= now()-interval '30 days'),
    'events_30d',(select count(*) from public.activity_events where created_at >= now()-interval '30 days'),
    'focus_minutes_30d',(select coalesce(sum(focus_minutes),0) from public.activity_events where created_at >= now()-interval '30 days'),
    'days',(select jsonb_agg(jsonb_build_object('day',d.day,'signups',
      (select count(*) from auth.users u where u.deleted_at is null and u.created_at >= d.day and u.created_at < d.day+interval '1 day'),
      'events',(select count(*) from public.activity_events e where e.created_at >= d.day and e.created_at < d.day+interval '1 day')) order by d.day)
      from (select (date_trunc('day',now() at time zone 'UTC') - n*interval '1 day') at time zone 'UTC' as day
      from generate_series(0,29) n) d)
  );
end $$;

create function public.cadence_user_directory(p_search text default '', p_offset integer default 0, p_limit integer default 25)
returns jsonb language plpgsql stable security definer set search_path = pg_catalog
as $$
declare needle text := lower(left(coalesce(p_search,''),200));
begin
  if public.cadence_staff_role() is distinct from 'developer' or coalesce(auth.jwt()->>'aal','') <> 'aal2' then
    raise exception using errcode='42501', message='Developer access with MFA required';
  end if;
  return jsonb_build_object(
    'total',(select count(*) from auth.users u left join public.profiles p on p.id=u.id
      where u.deleted_at is null and (strpos(lower(coalesce(u.email,'')),needle)>0 or strpos(lower(coalesce(p.display_name,'')),needle)>0)),
    'users',coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at desc,x.id) from (
      select u.id,u.email,p.display_name,u.created_at,u.last_sign_in_at,
        (u.email_confirmed_at is not null) as confirmed,
        (u.banned_until is not null and u.banned_until > now()) as banned,
        coalesce(s.role,'member') as role,
        (select count(*) from public.tracks t where t.user_id=u.id) as track_count,
        (select count(*) from public.tasks t where t.user_id=u.id) as task_count
      from auth.users u left join public.profiles p on p.id=u.id
      left join cadence_private.staff s on s.user_id=u.id
      where u.deleted_at is null and (strpos(lower(coalesce(u.email,'')),needle)>0 or strpos(lower(coalesce(p.display_name,'')),needle)>0)
      order by u.created_at desc,u.id
      limit greatest(1,least(coalesce(p_limit,25),100)) offset greatest(0,coalesce(p_offset,0))
    ) x),'[]'::jsonb)
  );
end $$;
revoke all on function public.cadence_admin_analytics(),public.cadence_user_directory(text,integer,integer) from public,anon,authenticated;
grant execute on function public.cadence_admin_analytics(),public.cadence_user_directory(text,integer,integer) to authenticated;
