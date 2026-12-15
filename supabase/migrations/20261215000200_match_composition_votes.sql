-- Half-rosters are compressed by size, score and overlap before pairing.
create function public.composition_half_states(
  p_scores integer[], p_offset integer, p_length integer,
  p_reference bigint, p_canonical boolean
)
returns table (mask bigint, size integer, score integer, overlap integer)
language sql immutable set search_path = ''
as $$
  select min(state.mask), state.size, state.score, state.overlap
  from (
    select bits::bigint << p_offset as mask,
      count(i)::integer as size,
      coalesce(sum(p_scores[i + p_offset + 1]), 0)::integer as score,
      count(i) filter (
        where (p_reference & (1::bigint << (i + p_offset))) <> 0
      )::integer as overlap
    from generate_series(0, (1 << p_length) - 1) bits
    left join generate_series(0, p_length - 1) i on (bits & (1 << i)) <> 0
    where not p_canonical or (bits & 1) = 1
    group by bits
  ) state
  group by state.size, state.score, state.overlap
$$;

create function public.balanced_match_proposals(p_ids uuid[], p_scores integer[])
returns jsonb
language plpgsql immutable set search_path = ''
as $$
declare
  n integer := cardinality(p_ids);
  k integer;
  half_size integer;
  total integer;
  first_mask bigint;
  second_mask bigint;
  best_gap integer;
  result jsonb;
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

  select l.mask | r.mask, abs((l.score + r.score) * n - total * k)
  into first_mask, best_gap
  from public.composition_half_states(p_scores, 0, half_size, 0, n % 2 = 0) l
  join public.composition_half_states(p_scores, half_size, n - half_size, 0, false) r
    on l.size + r.size = k
  order by abs((l.score + r.score) * n - total * k), l.mask | r.mask
  limit 1;

  with left_states as materialized (
    select * from public.composition_half_states(
      p_scores, 0, half_size, first_mask, n % 2 = 0)
  ), right_states as materialized (
    select * from public.composition_half_states(
      p_scores, half_size, n - half_size, first_mask, false)
  ), targets as (
    select score from generate_series(0, total) score
    where abs(score * n - total * k) = best_gap
  )
  select l.mask | r.mask into second_mask
  from targets t
  cross join left_states l
  join right_states r on r.size = k - l.size and r.score = t.score - l.score
  where (l.mask | r.mask) <> first_mask
  order by least(
    2 * (k - l.overlap - r.overlap),
    n - 2 * (k - l.overlap - r.overlap)
  ) desc, l.mask | r.mask
  limit 1;

  select jsonb_agg(jsonb_build_array(
    (select jsonb_agg(p_ids[i] order by i)
     from generate_series(1, n) i where (choice.mask & (1::bigint << (i - 1))) <> 0),
    (select jsonb_agg(p_ids[i] order by i)
     from generate_series(1, n) i where (choice.mask & (1::bigint << (i - 1))) = 0)
  ) order by choice.position)
  into result
  from (values (1, first_mask), (2, second_mask)) choice(position, mask)
  where choice.mask is not null;
  return result;
end;
$$;

create table public.match_composition_polls (
  match_slot_id uuid primary key references public.match_slots(id) on delete cascade,
  revision uuid not null default gen_random_uuid(),
  proposals jsonb not null,
  scores jsonb not null,
  manual boolean not null default false
);
create table public.match_composition_votes (
  match_slot_id uuid not null references public.match_composition_polls(match_slot_id) on delete cascade,
  voter_id uuid not null,
  choice integer not null check (choice in (0, 1)),
  primary key (match_slot_id, voter_id),
  foreign key (match_slot_id, voter_id)
    references public.match_slot_attendees(match_slot_id, user_id) on delete cascade
);
create table public.match_composition_guest_links (
  match_slot_id uuid not null,
  voter_id uuid not null,
  token_hash bytea not null unique,
  primary key (match_slot_id, voter_id),
  foreign key (match_slot_id, voter_id)
    references public.match_slot_attendees(match_slot_id, user_id) on delete cascade,
  foreign key (match_slot_id)
    references public.match_composition_polls(match_slot_id) on delete cascade
);
alter table public.match_composition_polls enable row level security;
alter table public.match_composition_votes enable row level security;
alter table public.match_composition_guest_links enable row level security;
revoke all on public.match_composition_polls, public.match_composition_votes,
  public.match_composition_guest_links from public, anon, authenticated;

create function public.refresh_match_composition(p_match_id uuid)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  slot public.match_slots;
  ids uuid[];
  ratings integer[];
  proposals jsonb;
  prior_teams boolean;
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
    delete from public.match_composition_polls where match_slot_id = p_match_id;
    update public.match_slots set team_a = null, team_b = null where id = p_match_id;
    return;
  end if;
  if exists (select 1 from public.match_composition_polls where match_slot_id = p_match_id) then
    return;
  end if;
  prior_teams := slot.team_a is not null and slot.team_b is not null;
  proposals := public.balanced_match_proposals(ids, ratings);
  insert into public.match_composition_polls(match_slot_id, proposals, scores, manual)
  select p_match_id, proposals, jsonb_object_agg(ids[i]::text, ratings[i]), prior_teams
  from generate_subscripts(ids, 1) i;
  if not prior_teams then
    update public.match_slots
    set team_a = array(select jsonb_array_elements_text(proposals->0->0)::uuid),
        team_b = array(select jsonb_array_elements_text(proposals->0->1)::uuid)
    where id = p_match_id;
  end if;
end;
$$;

create function public.invalidate_match_composition()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  match_id uuid := case when tg_op = 'DELETE' then old.match_slot_id else new.match_slot_id end;
begin
  perform 1 from public.match_slots where id = match_id for update;
  if exists (select 1 from public.match_slots where id = match_id and status = 'scheduled') then
    delete from public.match_composition_polls where match_slot_id = match_id;
    update public.match_slots set team_a = null, team_b = null where id = match_id;
  end if;
  return null;
end;
$$;
create trigger invalidate_match_composition
after insert or delete or update of user_id on public.match_slot_attendees
for each row execute function public.invalidate_match_composition();

create function public.generate_full_match_composition()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if tg_table_name = 'match_slots' then
    perform public.refresh_match_composition(new.id);
  else
    perform public.refresh_match_composition(
      case when tg_op = 'DELETE' then old.match_slot_id else new.match_slot_id end);
  end if;
  return null;
end;
$$;
create constraint trigger generate_full_match_composition
after insert or delete or update on public.match_slot_attendees
deferrable initially deferred for each row
execute function public.generate_full_match_composition();
create constraint trigger generate_resized_match_composition
after update on public.match_slots
deferrable initially deferred for each row
when (old.max_players is distinct from new.max_players)
execute function public.generate_full_match_composition();

create function public.composition_poll_payload(p_match_id uuid, p_voter_id uuid)
returns jsonb language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'revision', poll.revision, 'proposals', poll.proposals, 'scores', poll.scores,
    'manual', poll.manual, 'closed', slot.status <> 'scheduled' or poll.manual,
    'eligible', (select count(*) from public.match_slot_attendees where match_slot_id = p_match_id),
    'myVote', (select choice from public.match_composition_votes
      where match_slot_id = p_match_id and voter_id = p_voter_id),
    'counts', jsonb_build_array(
      (select count(*) from public.match_composition_votes where match_slot_id = p_match_id and choice = 0),
      (select count(*) from public.match_composition_votes where match_slot_id = p_match_id and choice = 1)),
    'selected', case when not poll.manual and
      (select count(*) from public.match_composition_votes where match_slot_id = p_match_id and choice = 1) * 2 >
      (select count(*) from public.match_slot_attendees where match_slot_id = p_match_id)
      then 1 else 0 end,
    'teams', jsonb_build_array(slot.team_a, slot.team_b),
    'venue', slot.venue,
    'canVote', exists (select 1 from public.match_slot_attendees
      where match_slot_id = p_match_id and user_id = p_voter_id),
    'names', (select jsonb_object_agg(a.user_id::text,
      coalesce(a.guest_name, member.display_name, 'Joueur'))
      from public.match_slot_attendees a
      left join public.organization_members member
        on member.organization_id = slot.organization_id and member.user_id = a.user_id
      where a.match_slot_id = p_match_id)
  )
  from public.match_composition_polls poll
  join public.match_slots slot on slot.id = poll.match_slot_id
  where poll.match_slot_id = p_match_id
$$;

create function public.get_match_composition(p_match_id uuid)
returns jsonb language plpgsql security definer set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.match_slots s join public.organization_members m
      on m.organization_id = s.organization_id and m.user_id = auth.uid()
    where s.id = p_match_id
  ) then raise exception 'Organization membership required'; end if;
  return public.composition_poll_payload(p_match_id, auth.uid());
end;
$$;

create function public.cast_composition_vote(
  p_match_id uuid, p_voter_id uuid, p_revision uuid, p_choice integer
)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  poll public.match_composition_polls;
  match_status text;
  selected integer;
begin
  select status into match_status from public.match_slots where id = p_match_id for update;
  select * into poll from public.match_composition_polls where match_slot_id = p_match_id;
  if poll.revision is distinct from p_revision then
    raise exception 'La composition a changé. Rechargez les propositions.';
  end if;
  if match_status <> 'scheduled' or poll.manual then raise exception 'Le vote est clos.'; end if;
  if p_choice is null or p_choice < 0 or p_choice >= jsonb_array_length(poll.proposals) then
    raise exception 'Invalid composition choice';
  end if;
  if not exists (select 1 from public.match_slot_attendees
    where match_slot_id = p_match_id and user_id = p_voter_id)
  then raise exception 'Match attendee required'; end if;
  insert into public.match_composition_votes values (p_match_id, p_voter_id, p_choice)
  on conflict (match_slot_id, voter_id) do update set choice = excluded.choice;
  select case when count(*) filter (where v.choice = 1) * 2 >
    (select count(*) from public.match_slot_attendees where match_slot_id = p_match_id)
    then 1 else 0 end into selected
  from public.match_composition_votes v where v.match_slot_id = p_match_id;
  update public.match_slots
  set team_a = array(select jsonb_array_elements_text(poll.proposals->selected->0)::uuid),
      team_b = array(select jsonb_array_elements_text(poll.proposals->selected->1)::uuid)
  where id = p_match_id;
  return public.composition_poll_payload(p_match_id, p_voter_id);
end;
$$;

create function public.vote_match_composition(p_match_id uuid, p_revision uuid, p_choice integer)
returns jsonb language plpgsql security definer set search_path = ''
as $$
begin
  perform public.get_match_composition(p_match_id);
  return public.cast_composition_vote(p_match_id, auth.uid(), p_revision, p_choice);
end;
$$;

create function public.create_composition_guest_link(p_match_id uuid, p_voter_id uuid, p_token text)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  perform 1 from public.match_slots s
  where s.id = p_match_id and s.status = 'scheduled'
    and exists (
      select 1 from public.organization_members m
      where m.organization_id = s.organization_id and m.user_id = auth.uid()
        and (s.created_by = auth.uid() or m.role = 'owner')
    ) for update;
  if not found then raise exception 'Scheduled match creator or owner required'; end if;
  if p_token is null or p_token !~ '^[0-9a-f]{64}$' then raise exception 'Invalid vote token'; end if;
  if not exists (select 1 from public.match_slot_attendees
    where match_slot_id = p_match_id and user_id = p_voter_id and account_user_id is null)
  then raise exception 'Guest attendee required'; end if;
  if not exists (select 1 from public.match_composition_polls
    where match_slot_id = p_match_id and not manual and jsonb_array_length(proposals) = 2)
  then raise exception 'Two open compositions required'; end if;
  insert into public.match_composition_guest_links values (
    p_match_id, p_voter_id, extensions.digest(convert_to(p_token, 'UTF8'), 'sha256'))
  on conflict (match_slot_id, voter_id) do update set token_hash = excluded.token_hash;
end;
$$;

create function public.guest_match_composition(
  p_token text, p_revision uuid default null, p_choice integer default null
)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  link public.match_composition_guest_links;
begin
  if p_token is null or p_token !~ '^[0-9a-f]{64}$' then raise exception 'Invalid vote link'; end if;
  select * into link from public.match_composition_guest_links
  where token_hash = extensions.digest(convert_to(p_token, 'UTF8'), 'sha256');
  if not found then raise exception 'Invalid vote link'; end if;
  perform 1 from public.match_slots where id = link.match_slot_id for update;
  if not exists (
    select 1 from public.match_composition_guest_links
    where match_slot_id = link.match_slot_id and voter_id = link.voter_id
      and token_hash = extensions.digest(convert_to(p_token, 'UTF8'), 'sha256')
  ) then raise exception 'Invalid vote link'; end if;
  if p_choice is not null then
    return public.cast_composition_vote(link.match_slot_id, link.voter_id, p_revision, p_choice);
  end if;
  return public.composition_poll_payload(link.match_slot_id, link.voter_id);
end;
$$;

alter function public.start_match(uuid, uuid[], uuid[]) rename to start_match_before_composition;
revoke all on function public.start_match_before_composition(uuid, uuid[], uuid[]) from public, anon, authenticated;
create function public.start_match(p_match_id uuid, p_team_a uuid[], p_team_b uuid[])
returns table (status text, started_at timestamptz, team_a uuid[], team_b uuid[])
language plpgsql security definer set search_path = ''
as $$
declare
  slot public.match_slots;
begin
  select * into slot from public.match_slots where id = p_match_id for update;
  if exists (select 1 from public.match_composition_polls where match_slot_id = p_match_id) then
    p_team_a := slot.team_a;
    p_team_b := slot.team_b;
  end if;
  return query select * from public.start_match_before_composition(p_match_id, p_team_a, p_team_b);
end;
$$;

alter function public.save_scheduled_match_teams(uuid, uuid[], uuid[]) rename to save_teams_before_composition;
revoke all on function public.save_teams_before_composition(uuid, uuid[], uuid[]) from public, anon, authenticated;
create function public.save_scheduled_match_teams(p_match_id uuid, p_team_a uuid[], p_team_b uuid[])
returns table (team_a uuid[], team_b uuid[])
language plpgsql security definer set search_path = ''
as $$
begin
  return query select * from public.save_teams_before_composition(p_match_id, p_team_a, p_team_b);
  update public.match_composition_polls set manual = true where match_slot_id = p_match_id;
end;
$$;

revoke all on function public.composition_half_states(integer[], integer, integer, bigint, boolean),
  public.balanced_match_proposals(uuid[], integer[]), public.refresh_match_composition(uuid),
  public.invalidate_match_composition(), public.generate_full_match_composition(),
  public.composition_poll_payload(uuid, uuid), public.cast_composition_vote(uuid, uuid, uuid, integer),
  public.get_match_composition(uuid), public.vote_match_composition(uuid, uuid, integer),
  public.create_composition_guest_link(uuid, uuid, text), public.guest_match_composition(text, uuid, integer),
  public.start_match(uuid, uuid[], uuid[]), public.save_scheduled_match_teams(uuid, uuid[], uuid[])
from public, anon, authenticated;
grant execute on function public.get_match_composition(uuid),
  public.vote_match_composition(uuid, uuid, integer), public.create_composition_guest_link(uuid, uuid, text),
  public.start_match(uuid, uuid[], uuid[]), public.save_scheduled_match_teams(uuid, uuid[], uuid[])
to authenticated;
grant execute on function public.guest_match_composition(text, uuid, integer) to anon, authenticated;

do $$
declare slot_id uuid;
begin
  for slot_id in select id from public.match_slots where status = 'scheduled' loop
    perform public.refresh_match_composition(slot_id);
  end loop;
end;
$$;
notify pgrst, 'reload schema';
