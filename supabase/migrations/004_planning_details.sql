-- Apply after 001–003. The existing workspace RPC runs in the same transaction.
alter table public.tasks add column if not exists cadence_details jsonb not null default '{}'::jsonb;
alter table public.profiles add column if not exists cadence_revision bigint not null default 0;
alter table public.profiles add column if not exists cadence_preferences jsonb not null default '{}'::jsonb;

-- Existing workspaces must be pulled before the first upload from this version.
update public.profiles set cadence_revision = 1 where cadence_revision = 0;

create or replace function public.sync_cadence_workspace_v2(p_payload jsonb)
returns jsonb language plpgsql security invoker set search_path = public as $$
declare
  result jsonb;
  track jsonb;
  task jsonb;
  revision bigint;
begin
  if auth.uid() is null then
    raise exception using errcode = '42501', message = 'Authentication required';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text, 0));
  select cadence_revision into revision from public.profiles where id = auth.uid() for update;
  revision := coalesce(revision, 0);
  if not coalesce((p_payload->>'forceSync')::boolean, false)
     and revision <> coalesce((p_payload->>'expectedRevision')::bigint, 0) then
    raise exception using errcode = '40001', message = 'Cloud workspace changed. Export a backup and pull the latest workspace before syncing.';
  end if;
  result := public.sync_cadence_workspace(p_payload);
  for track in select value from jsonb_array_elements(coalesce(p_payload->'tracks', '[]'::jsonb)) loop
    for task in select value from jsonb_array_elements(coalesce(track->'tasks', '[]'::jsonb)) loop
      update public.tasks set cadence_details = coalesce(task->'details', '{}'::jsonb)
      where id = (task->>'id')::uuid and user_id = auth.uid();
    end loop;
  end loop;
  update public.profiles set cadence_preferences = jsonb_build_object(
    'focusHistory', coalesce(p_payload->'focusHistory', '[]'::jsonb),
    'habits', coalesce(p_payload->'habits', '[]'::jsonb)
  ), cadence_revision = revision + 1 where id = auth.uid();
  return result || jsonb_build_object('revision', revision + 1);
end;
$$;
revoke all on function public.sync_cadence_workspace_v2(jsonb) from public, anon;
grant execute on function public.sync_cadence_workspace_v2(jsonb) to authenticated;
