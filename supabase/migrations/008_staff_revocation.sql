create or replace function public.cadence_manage_admin(p_email text, p_grant boolean)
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
    where lower(u.email)=lower(trim(p_email)) and u.deleted_at is null and (not p_grant or (u.email_confirmed_at is not null and (u.banned_until is null or u.banned_until < now())))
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


