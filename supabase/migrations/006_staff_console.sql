begin;
create schema if not exists cadence_private;
revoke all on schema cadence_private from public, anon, authenticated;
create table cadence_private.staff (
  user_id uuid primary key references auth.users(id) on delete cascade,
  role text not null check (role in ('developer','admin')),
  granted_at timestamptz not null default now(),
  granted_by uuid references auth.users(id) on delete set null
);
create table cadence_private.staff_audit (
  id bigint generated always as identity primary key,
  actor_id uuid,
  target_id uuid not null,
  action text not null check (action in ('grant_admin','revoke_admin','bootstrap_developer')),
  created_at timestamptz not null default now()
);
alter table cadence_private.staff enable row level security;
alter table cadence_private.staff_audit enable row level security;
revoke all on all tables in schema cadence_private from public, anon, authenticated;
revoke all on all sequences in schema cadence_private from public, anon, authenticated;

create function public.cadence_staff_role()
returns text language sql stable security definer set search_path = pg_catalog
as $$ select s.role from cadence_private.staff s where s.user_id = auth.uid() $$;

create function public.cadence_staff_overview()
returns jsonb language plpgsql stable security definer set search_path = pg_catalog
as $$
begin
  if public.cadence_staff_role() is null or coalesce(auth.jwt()->>'aal','') <> 'aal2' then
    raise exception using errcode='42501', message='Staff access with MFA required';
  end if;
  return jsonb_build_object(
    'users', (select count(*) from auth.users where deleted_at is null),
    'tracks', (select count(*) from public.tracks),
    'tasks', (select count(*) from public.tasks),
    'admins', (select count(*) from cadence_private.staff where role='admin')
  );
end $$;

create function public.cadence_staff_list()
returns table(user_id uuid, email text, role text, granted_at timestamptz)
language plpgsql stable security definer set search_path = pg_catalog
as $$
begin
  if public.cadence_staff_role() is null or coalesce(auth.jwt()->>'aal','') <> 'aal2' then
    raise exception using errcode='42501', message='Staff access with MFA required';
  end if;
  return query select s.user_id, u.email::text, s.role, s.granted_at
    from cadence_private.staff s join auth.users u on u.id=s.user_id order by s.granted_at;
end $$;

create function public.cadence_manage_admin(p_email text, p_grant boolean)
returns void language plpgsql security definer set search_path = pg_catalog
as $$
declare target uuid; target_role text;
begin
  if public.cadence_staff_role() is distinct from 'developer'
     or coalesce(auth.jwt()->>'aal','') <> 'aal2' then
    raise exception using errcode='42501', message='Developer access with MFA required';
  end if;
  if p_grant is null or p_email is null then
    raise exception using errcode='22023', message='Email and action required';
  end if;
  select u.id into target from auth.users u
    where lower(u.email)=lower(trim(p_email)) and u.email_confirmed_at is not null
      and u.deleted_at is null and (u.banned_until is null or u.banned_until < now())
    for update;
  if target is null then
    raise exception using errcode='22023', message='A confirmed active account was not found';
  end if;
  if target=auth.uid() then
    raise exception using errcode='42501', message='Cannot change your own role';
  end if;
  select s.role into target_role from cadence_private.staff s where s.user_id=target;
  if target_role='developer' then
    raise exception using errcode='42501', message='Developer roles cannot be changed here';
  end if;
  if p_grant then
    if target_role='admin' then return; end if;
    insert into cadence_private.staff(user_id,role,granted_by) values(target,'admin',auth.uid());
    insert into cadence_private.staff_audit(actor_id,target_id,action) values(auth.uid(),target,'grant_admin');
  else
    if target_role is distinct from 'admin' then return; end if;
    delete from cadence_private.staff where user_id=target and role='admin';
    insert into cadence_private.staff_audit(actor_id,target_id,action) values(auth.uid(),target,'revoke_admin');
  end if;
end $$;

create function public.cadence_staff_audit()
returns table(action text, target_id uuid, actor_id uuid, created_at timestamptz)
language plpgsql stable security definer set search_path = pg_catalog
as $$
begin
  if public.cadence_staff_role() is distinct from 'developer'
     or coalesce(auth.jwt()->>'aal','') <> 'aal2' then
    raise exception using errcode='42501', message='Developer access with MFA required';
  end if;
  return query select a.action,a.target_id,a.actor_id,a.created_at
    from cadence_private.staff_audit a order by a.id desc limit 100;
end $$;
revoke all on function public.cadence_staff_role(), public.cadence_staff_overview(),
 public.cadence_staff_list(), public.cadence_manage_admin(text,boolean), public.cadence_staff_audit()
 from public, anon, authenticated;
grant execute on function public.cadence_staff_role(), public.cadence_staff_overview(),
 public.cadence_staff_list(), public.cadence_manage_admin(text,boolean), public.cadence_staff_audit()
 to authenticated;
commit;
