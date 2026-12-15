drop function public.guest_match_composition(text, uuid, integer);
drop function public.create_composition_guest_link(uuid, uuid, text);
drop table public.match_composition_guest_links;

create function public.composition_voters(p_match_id uuid)
returns table (user_id uuid)
language sql stable security definer set search_path = ''
as $$
  select attendee.user_id
  from public.match_slot_attendees attendee
  join public.match_slots slot on slot.id = attendee.match_slot_id
  join public.organization_members member
    on member.organization_id = slot.organization_id
    and member.user_id = attendee.user_id
    and member.user_id = attendee.account_user_id
    and member.is_player
  where attendee.match_slot_id = p_match_id
$$;

create function public.match_composition_selection(p_match_id uuid)
returns integer
language sql stable security definer set search_path = ''
as $$
  select case when (
    select count(*) from public.match_composition_votes vote
    join public.composition_voters(p_match_id) voter on voter.user_id = vote.voter_id
    where vote.match_slot_id = p_match_id and vote.choice = 1
  ) * 2 > (select count(*) from public.composition_voters(p_match_id))
  then 1 else 0 end
$$;

create or replace function public.composition_poll_payload(p_match_id uuid, p_voter_id uuid)
returns jsonb language sql stable security definer set search_path = ''
as $$
  with voters as materialized (
    select user_id from public.composition_voters(p_match_id)
  ), votes as materialized (
    select vote.voter_id, vote.choice from public.match_composition_votes vote
    join voters on voters.user_id = vote.voter_id
    where vote.match_slot_id = p_match_id
  )
  select jsonb_build_object(
    'revision', poll.revision, 'proposals', poll.proposals, 'scores', poll.scores,
    'manual', poll.manual, 'closed', slot.status <> 'scheduled' or poll.manual,
    'eligible', (select count(*) from voters),
    'myVote', (select choice from votes where voter_id = p_voter_id),
    'counts', jsonb_build_array(
      (select count(*) from votes where choice = 0),
      (select count(*) from votes where choice = 1)),
    'selected', case when poll.manual then 0 else public.match_composition_selection(p_match_id) end,
    'teams', case when poll.manual then jsonb_build_array(slot.team_a, slot.team_b)
      else poll.proposals->public.match_composition_selection(p_match_id) end,
    'venue', slot.venue,
    'canVote', exists (select 1 from voters where user_id = p_voter_id),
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

create or replace function public.cast_composition_vote(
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
  if auth.uid() is distinct from p_voter_id or not exists (
    select 1 from public.composition_voters(p_match_id) where user_id = p_voter_id
  ) then raise exception 'Registered club player required'; end if;
  insert into public.match_composition_votes values (p_match_id, p_voter_id, p_choice)
  on conflict (match_slot_id, voter_id) do update set choice = excluded.choice;
  selected := public.match_composition_selection(p_match_id);
  update public.match_slots
  set team_a = array(select jsonb_array_elements_text(poll.proposals->selected->0)::uuid),
      team_b = array(select jsonb_array_elements_text(poll.proposals->selected->1)::uuid)
  where id = p_match_id;
  return public.composition_poll_payload(p_match_id, p_voter_id);
end;
$$;

create or replace function public.start_match(p_match_id uuid, p_team_a uuid[], p_team_b uuid[])
returns table (status text, started_at timestamptz, team_a uuid[], team_b uuid[])
language plpgsql security definer set search_path = ''
as $$
declare
  slot public.match_slots;
  poll public.match_composition_polls;
  selected integer;
begin
  select * into slot from public.match_slots where id = p_match_id for update;
  select * into poll from public.match_composition_polls where match_slot_id = p_match_id;
  if found then
    if poll.manual then
      p_team_a := slot.team_a;
      p_team_b := slot.team_b;
    else
      selected := public.match_composition_selection(p_match_id);
      p_team_a := array(select jsonb_array_elements_text(poll.proposals->selected->0)::uuid);
      p_team_b := array(select jsonb_array_elements_text(poll.proposals->selected->1)::uuid);
    end if;
  end if;
  return query select * from public.start_match_before_composition(p_match_id, p_team_a, p_team_b);
end;
$$;

revoke all on function public.composition_voters(uuid), public.match_composition_selection(uuid)
from public, anon, authenticated;

delete from public.match_composition_votes vote
where not exists (
  select 1 from public.composition_voters(vote.match_slot_id) voter
  where voter.user_id = vote.voter_id
);

do $$
declare
  match_id uuid;
  selected integer;
  proposals jsonb;
begin
  for match_id, proposals in
    select slot.id, poll.proposals from public.match_slots slot
    join public.match_composition_polls poll on poll.match_slot_id = slot.id
    where slot.status = 'scheduled' and not poll.manual
    for update of slot
  loop
    selected := public.match_composition_selection(match_id);
    update public.match_slots
    set team_a = array(select jsonb_array_elements_text(proposals->selected->0)::uuid),
        team_b = array(select jsonb_array_elements_text(proposals->selected->1)::uuid)
    where id = match_id;
  end loop;
end;
$$;
notify pgrst, 'reload schema';
