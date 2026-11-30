alter table public.match_slots
  add column goalkeeper_short_first_cycle boolean not null default false,
  add column goalkeeper_rotation_enabled boolean not null default true;

-- Keep existing active matches on their current schedule.
update public.match_slots
set goalkeeper_short_first_cycle = true
where status = 'scheduled' and goalkeeper_interval_seconds = 300;

alter table public.match_slots
  alter column goalkeeper_short_first_cycle set default true;

create or replace function public.set_match_goalkeeper_interval(
  p_match_id uuid,
  p_interval_seconds integer
)
returns table (
  goalkeeper_interval_seconds integer,
  goalkeeper_anchor_elapsed_seconds integer,
  goalkeeper_anchor_turn integer
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  match_row public.match_slots%rowtype;
  current_elapsed integer;
  phase_elapsed integer;
  first_cycle_turns integer;
  first_cycle_seconds integer;
  phase_interval integer;
  completed_turns integer;
  last_change_seconds integer;
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;
  if p_interval_seconds is null or p_interval_seconds < 60 or p_interval_seconds % 60 <> 0 then
    raise exception 'Interval must be a positive whole number of minutes';
  end if;

  select slot.* into match_row
  from public.match_slots as slot
  join public.organization_members as membership
    on membership.organization_id = slot.organization_id
   and membership.user_id = auth.uid()
  join public.match_slot_attendees as caller
    on caller.match_slot_id = slot.id and caller.user_id = auth.uid()
  where slot.id = p_match_id and slot.status in ('in_progress', 'paused')
  for update of slot;

  if not found then
    raise exception 'Active match attendee required';
  end if;

  current_elapsed := match_row.elapsed_seconds + case
    when match_row.status = 'in_progress' then
      greatest(0, floor(extract(epoch from (now() - match_row.started_at)))::integer)
    else 0
  end;
  phase_elapsed := greatest(0, current_elapsed - match_row.goalkeeper_anchor_elapsed_seconds);
  first_cycle_turns := case when match_row.goalkeeper_short_first_cycle then
    greatest(0, coalesce(cardinality(match_row.team_a), 0) - match_row.goalkeeper_anchor_turn)
    else 0 end;
  first_cycle_seconds := first_cycle_turns * 180;
  last_change_seconds := match_row.goalkeeper_anchor_elapsed_seconds;
  completed_turns := match_row.goalkeeper_anchor_turn;

  if phase_elapsed < first_cycle_seconds then
    phase_interval := 180;
  else
    phase_elapsed := phase_elapsed - first_cycle_seconds;
    last_change_seconds := last_change_seconds + first_cycle_seconds;
    completed_turns := completed_turns + first_cycle_turns;
    phase_interval := match_row.goalkeeper_interval_seconds;
  end if;
  completed_turns := completed_turns + phase_elapsed / phase_interval;
  last_change_seconds := last_change_seconds + (phase_elapsed / phase_interval) * phase_interval;

  return query
  update public.match_slots as slot
  set goalkeeper_interval_seconds = p_interval_seconds,
      goalkeeper_anchor_elapsed_seconds = last_change_seconds,
      goalkeeper_anchor_turn = completed_turns,
      goalkeeper_short_first_cycle = false
  where slot.id = p_match_id
  returning slot.goalkeeper_interval_seconds,
    slot.goalkeeper_anchor_elapsed_seconds, slot.goalkeeper_anchor_turn;
end;
$$;

create function public.set_match_goalkeeper_enabled(p_match_id uuid, p_enabled boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;
  if p_enabled is null then
    raise exception 'Enabled state required';
  end if;
  update public.match_slots as slot
  set goalkeeper_rotation_enabled = p_enabled
  where slot.id = p_match_id
    and slot.status in ('in_progress', 'paused')
    and exists (
      select 1 from public.organization_members as membership
      where membership.organization_id = slot.organization_id
        and membership.user_id = auth.uid()
    )
    and exists (
      select 1 from public.match_slot_attendees as attendee
      where attendee.match_slot_id = slot.id and attendee.user_id = auth.uid()
    );
  if not found then
    raise exception 'Active match attendee required';
  end if;
end;
$$;

drop function public.get_match_slots(uuid);
create function public.get_match_slots(p_organization_id uuid)
returns table (
  id uuid,
  match_date text,
  match_time text,
  venue text,
  max_players integer,
  attendees uuid[],
  status text,
  started_at timestamptz,
  elapsed_seconds integer,
  team_a uuid[],
  team_b uuid[],
  goals jsonb,
  attendee_names jsonb,
  created_by uuid,
  goalkeeper_interval_seconds integer,
  goalkeeper_anchor_elapsed_seconds integer,
  goalkeeper_anchor_turn integer,
  goalkeeper_short_first_cycle boolean,
  goalkeeper_rotation_enabled boolean
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or not exists (
    select 1 from public.organization_members as membership
    where membership.organization_id = p_organization_id
      and membership.user_id = auth.uid()
  ) then
    raise exception 'Organization membership required';
  end if;

  return query
  select slot.id, to_char(slot.match_date, 'YYYY-MM-DD'),
    to_char(slot.match_time, 'HH24:MI'), slot.venue, slot.max_players,
    coalesce((
      select array_agg(attendee.user_id order by attendee.registered_at)
      from public.match_slot_attendees as attendee
      where attendee.match_slot_id = slot.id
    ), array[]::uuid[]),
    slot.status, slot.started_at, slot.elapsed_seconds,
    slot.team_a, slot.team_b,
    coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', goal.id, 'scorer_id', goal.scorer_id, 'team', goal.team,
        'elapsed_seconds', goal.elapsed_seconds, 'created_at', goal.created_at,
        'undoable', goal.undoable
      ) order by goal.created_at, goal.id)
      from public.match_slot_goals as goal where goal.match_slot_id = slot.id
    ), '[]'::jsonb),
    coalesce((
      select jsonb_object_agg(attendee.user_id::text, attendee.guest_name)
      from public.match_slot_attendees as attendee
      where attendee.match_slot_id = slot.id and attendee.guest_name is not null
    ), '{}'::jsonb),
    slot.created_by, slot.goalkeeper_interval_seconds,
    slot.goalkeeper_anchor_elapsed_seconds, slot.goalkeeper_anchor_turn,
    slot.goalkeeper_short_first_cycle, slot.goalkeeper_rotation_enabled
  from public.match_slots as slot
  where slot.organization_id = p_organization_id
  order by slot.match_date, slot.match_time;
end;
$$;

revoke all on function public.set_match_goalkeeper_interval(uuid, integer) from public;
revoke all on function public.get_match_slots(uuid) from public;
revoke all on function public.set_match_goalkeeper_enabled(uuid, boolean) from public;
grant execute on function public.set_match_goalkeeper_interval(uuid, integer) to authenticated;
grant execute on function public.get_match_slots(uuid) to authenticated;
grant execute on function public.set_match_goalkeeper_enabled(uuid, boolean) to authenticated;

notify pgrst, 'reload schema';
