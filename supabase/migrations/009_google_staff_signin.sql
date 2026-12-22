-- Staff access requires a Google OAuth session tied to the account's verified Google identity.
create function public.cadence_google_staff_session()
returns boolean language sql stable security definer set search_path = pg_catalog
as $$
  select auth.uid() is not null
    and public.cadence_staff_role() is not null
    and exists (select 1 from jsonb_array_elements(coalesce(auth.jwt()->'amr','[]'::jsonb)) m
      where m->>'method'='oauth')
    and exists (select 1 from auth.identities i where i.user_id=auth.uid() and i.provider='google'
      and lower(i.identity_data->>'email')=lower(auth.jwt()->>'email')
      and i.identity_data->>'email_verified'='true')
    and not exists (select 1 from auth.identities i where i.user_id=auth.uid()
      and i.provider not in ('google','email','phone'))
$$;
revoke all on function public.cadence_google_staff_session() from public,anon,authenticated;
grant execute on function public.cadence_google_staff_session() to authenticated;

-- Replace the MFA gate in each staff endpoint with the Google session gate.
do $$
declare f record; definition text; old_gate text := 'coalesce(auth.jwt()->>''aal'','''') <> ''aal2''';
begin
  for f in select p.oid,p.proname from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='public' and p.proname in (
      'cadence_staff_overview','cadence_staff_list','cadence_manage_admin',
      'cadence_staff_audit','cadence_admin_analytics','cadence_user_directory')
  loop
    definition := pg_get_functiondef(f.oid);
    if strpos(definition,old_gate)=0 then raise exception 'Unexpected guard in %',f.proname; end if;
    definition := replace(definition,old_gate,'not public.cadence_google_staff_session()');
    definition := replace(definition,'with MFA required','with Google sign-in required');
    execute definition;
  end loop;
end $$;
