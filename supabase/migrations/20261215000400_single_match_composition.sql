drop function public.vote_match_composition(uuid, uuid, integer);
drop function public.cast_composition_vote(uuid, uuid, uuid, integer);
drop function public.composition_poll_payload(uuid, uuid);
drop function public.match_composition_selection(uuid);
drop function public.composition_voters(uuid);
drop table public.match_composition_votes;
drop table public.match_composition_polls;

create or replace function public.balanced_match_proposals(p_ids uuid[], p_scores integer[])
returns jsonb
language plpgsql immutable set search_path = ''
as $$
declare
  n integer := cardinality(p_ids);
  k integer;
  half_size integer;
  total integer;
  best_mask bigint;
begin
  if n is null or n < 2 or n > 30 or cardinality(p_scores) is distinct from n
    or array_position(p_ids, null) is not null
    or array_position(p_scores, null) is not null
    or (select count(distinct id) from unnest(p_ids) id) <> n
    or exists (select 1 from unnest(p_scores) score where score not between 51 and 99)
  then
    raise exception 'Expected 2 to 30 unique players with scores between 51 and 99';
  end if;
  k := (n + 1) / 2;
  half_size := n / 2;
  select sum(score) into total from unnest(p_scores) score;

  select l.mask | r.mask into best_mask
  from public.composition_half_states(p_scores, 0, half_size, 0, n % 2 = 0) l
  join public.composition_half_states(p_scores, half_size, n - half_size, 0, false) r
    on l.size + r.size = k
  order by abs((l.score + r.score) * n - total * k), l.mask | r.mask
  limit 1;

  return jsonb_build_array(jsonb_build_array(
    (select jsonb_agg(p_ids[i] order by i)
     from generate_series(1, n) i where (best_mask & (1::bigint << (i - 1))) <> 0),
    (select jsonb_agg(p_ids[i] order by i)
     from generate_series(1, n) i where (best_mask & (1::bigint << (i - 1))) = 0)
  ));
end;
$$;

create or replace function public.refresh_match_composition(p_match_id uuid)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  slot public.match_slots;
  ids uuid[];
  ratings integer[];
  composition jsonb;
begin
  select * into slot from public.match_slots where id = p_match_id for update;
  if not found or slot.status <> 'scheduled' then return; end if;
  select array_agg(a.user_id order by a.user_id),
    array_agg(coalesce(p.overall_rating, 51) order by a.user_id)
  into ids, ratings
  from public.match_slot_attendees a
  left join public.players p on p.organization_id = slot.organization_id and p.user_id = a.user_id
  where a.match_slot_id = p_match_id;
  if coalesce(cardinality(ids), 0) <> slot.max_players then
    update public.match_slots set team_a = null, team_b = null where id = p_match_id;
    return;
  end if;
  if slot.team_a is not null and slot.team_b is not null then return; end if;
  composition := public.balanced_match_proposals(ids, ratings)->0;
  update public.match_slots
  set team_a = array(select jsonb_array_elements_text(composition->0)::uuid),
      team_b = array(select jsonb_array_elements_text(composition->1)::uuid)
  where id = p_match_id;
end;
$$;

create or replace function public.invalidate_match_composition()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  match_id uuid := case when tg_op = 'DELETE' then old.match_slot_id else new.match_slot_id end;
begin
  perform 1 from public.match_slots where id = match_id for update;
  update public.match_slots set team_a = null, team_b = null
  where id = match_id and status = 'scheduled';
  return null;
end;
$$;

create or replace function public.get_match_composition(p_match_id uuid)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  slot public.match_slots;
begin
  select * into slot from public.match_slots where id = p_match_id;
  if not exists (
    select 1 from public.organization_members member
    where member.organization_id = slot.organization_id and member.user_id = auth.uid()
  ) then raise exception 'Organization membership required'; end if;
  if slot.team_a is null or slot.team_b is null then return null; end if;
  return jsonb_build_object(
    'teams', jsonb_build_array(slot.team_a, slot.team_b),
    'names', (select jsonb_object_agg(a.user_id::text,
      coalesce(a.guest_name, member.display_name, 'Joueur'))
      from public.match_slot_attendees a
      left join public.organization_members member
        on member.organization_id = slot.organization_id and member.user_id = a.user_id
      where a.match_slot_id = p_match_id)
  );
end;
$$;

drop function public.save_scheduled_match_teams(uuid, uuid[], uuid[]);
alter function public.save_teams_before_composition(uuid, uuid[], uuid[])
  rename to save_scheduled_match_teams;
grant execute on function public.save_scheduled_match_teams(uuid, uuid[], uuid[]) to authenticated;

create or replace function public.start_match(p_match_id uuid, p_team_a uuid[], p_team_b uuid[])
returns table (status text, started_at timestamptz, team_a uuid[], team_b uuid[])
language plpgsql security definer set search_path = ''
as $$
declare
  slot public.match_slots;
begin
  select * into slot from public.match_slots where id = p_match_id for update;
  if slot.team_a is not null and slot.team_b is not null then
    p_team_a := slot.team_a;
    p_team_b := slot.team_b;
  end if;
  return query select * from public.start_match_before_composition(p_match_id, p_team_a, p_team_b);
end;
$$;

do $$
declare slot_id uuid;
begin
  for slot_id in select id from public.match_slots where status = 'scheduled' loop
    perform public.refresh_match_composition(slot_id);
  end loop;
end;
$$;
notify pgrst, 'reload schema';
