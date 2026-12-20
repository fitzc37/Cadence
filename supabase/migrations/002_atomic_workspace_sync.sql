-- Safe, transactional full-workspace sync for Cadence.
-- Apply after 001_cadence_schema.sql. Existing installations only need this migration.

-- 7. Atomic workspace sync. All data changes run in one transaction so a failed
-- request cannot erase a user's previous cloud backup.
create or replace function public.sync_cadence_workspace(p_payload jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
  v_profile jsonb := coalesce(p_payload->'profile', '{}'::jsonb);
  v_streak jsonb := coalesce(p_payload->'streak', '{}'::jsonb);
  v_track jsonb;
  v_task jsonb;
  v_reward record;
  v_day record;
  v_activity jsonb;
  v_track_id uuid;
  v_task_id uuid;
  v_position integer;
  v_tracks_count integer := 0;
  v_tasks_count integer := 0;
  v_rewards_count integer := 0;
  v_days_count integer := 0;
  v_day_key date;
  v_day_text text;
  v_active_track_id uuid;
begin
  if v_user_id is null then
    raise exception using errcode = '42501', message = 'Authentication required';
  end if;

  if jsonb_typeof(coalesce(p_payload->'tracks', '[]'::jsonb)) <> 'array' then
    raise exception using errcode = '22023', message = 'Workspace tracks must be an array';
  end if;

  if nullif(p_payload->>'activeTrackId', '') is not null then
    v_active_track_id := (p_payload->>'activeTrackId')::uuid;
  end if;

  insert into public.profiles (
    id, display_name, role_title, bio, theme, active_track_id,
    shields_left, best_streak, updated_at
  ) values (
    v_user_id,
    coalesce(nullif(v_profile->>'name', ''), 'Owner'),
    coalesce(nullif(v_profile->>'role', ''), 'Independent'),
    coalesce(v_profile->>'bio', ''),
    case when p_payload->>'theme' = 'dark' then 'dark' else 'light' end,
    v_active_track_id,
    greatest(0, coalesce((v_streak->>'shieldsLeft')::integer, 2)),
    greatest(0, coalesce((v_streak->>'bestStreak')::integer, 0)),
    now()
  )
  on conflict (id) do update set
    display_name = excluded.display_name,
    role_title = excluded.role_title,
    bio = excluded.bio,
    theme = excluded.theme,
    active_track_id = excluded.active_track_id,
    shields_left = excluded.shields_left,
    best_streak = excluded.best_streak,
    updated_at = now();

  -- Deleting these rows is safe because everything is recreated below inside
  -- this same transaction; any error rolls the entire operation back.
  delete from public.tracks where user_id = v_user_id;
  delete from public.streak_days where user_id = v_user_id;

  for v_track in select value from jsonb_array_elements(coalesce(p_payload->'tracks', '[]'::jsonb)) loop
    v_track_id := (v_track->>'id')::uuid;

    insert into public.tracks (
      id, user_id, focus_id, title, start_date, duration_weeks,
      segment_weeks, hours_per_week, reward_every
    ) values (
      v_track_id,
      v_user_id,
      coalesce(nullif(v_track->>'focusId', ''), 'custom'),
      coalesce(nullif(v_track->>'title', ''), 'Untitled Track'),
      coalesce(nullif(v_track->>'startDate', '')::date, current_date),
      greatest(1, coalesce((v_track->>'durationWeeks')::integer, 8)),
      greatest(1, coalesce((v_track->>'segmentWeeks')::integer, 2)),
      greatest(1, coalesce((v_track->>'hoursPerWeek')::integer, 6)),
      coalesce((v_track->>'rewardEvery')::integer, 1)
    );
    v_tracks_count := v_tracks_count + 1;
    v_position := 0;

    for v_task in select value from jsonb_array_elements(coalesce(v_track->'tasks', '[]'::jsonb)) loop
      v_task_id := (v_task->>'id')::uuid;
      insert into public.tasks (
        id, track_id, user_id, title, task_type, segment_num, done, position
      ) values (
        v_task_id,
        v_track_id,
        v_user_id,
        coalesce(nullif(v_task->>'title', ''), 'Untitled task'),
        case when v_task->>'type' in ('core', 'practice', 'milestone') then v_task->>'type' else 'core' end,
        greatest(1, coalesce((v_task->>'segment')::integer, 1)),
        coalesce((v_task->>'done')::boolean, false),
        v_position
      );
      v_position := v_position + 1;
      v_tasks_count := v_tasks_count + 1;
    end loop;

    for v_reward in
      select key, value from jsonb_each(coalesce(v_track->'rewards', '{}'::jsonb))
    loop
      insert into public.segment_rewards (
        track_id, user_id, segment_num, reward_text, claimed
      ) values (
        v_track_id,
        v_user_id,
        greatest(1, v_reward.key::integer),
        coalesce(v_reward.value #>> '{}', ''),
        coalesce((v_track->'claimed'->>v_reward.key)::boolean, false)
      );
      v_rewards_count := v_rewards_count + 1;
    end loop;
  end loop;

  for v_day in
    select day_key from (
      select key as day_key from jsonb_each(coalesce(v_streak->'activity', '{}'::jsonb))
      union
      select key as day_key from jsonb_each(coalesce(v_streak->'shields', '{}'::jsonb))
    ) as all_days
  loop
    v_day_text := v_day.day_key;
    v_day_key := v_day_text::date;
    v_activity := coalesce(v_streak->'activity'->v_day_text, '{}'::jsonb);
    insert into public.streak_days (
      user_id, day_key, tasks_done, focus_minutes, shielded, note
    ) values (
      v_user_id,
      v_day_key,
      greatest(0, coalesce((v_activity->>'tasks')::integer, 0)),
      greatest(0, coalesce((v_activity->>'focusMin')::integer, 0)),
      coalesce(((v_streak->'shields') ? v_day_text), false),
      coalesce(v_activity->>'note', '')
    );
    v_days_count := v_days_count + 1;
  end loop;

  return jsonb_build_object(
    'ok', true,
    'tracks', v_tracks_count,
    'tasks', v_tasks_count,
    'rewards', v_rewards_count,
    'streak_days', v_days_count
  );
end;
$$;

revoke all on function public.sync_cadence_workspace(jsonb) from public, anon;
grant execute on function public.sync_cadence_workspace(jsonb) to authenticated;

