-- Run against a local database with all migrations applied. Fixtures are rolled back.
begin;

do $$
declare
  ids uuid[];
  ratings integer[] := array[71,76,63,75,80,67,72,74,72,84];
  club uuid := gen_random_uuid();
  match_id uuid := gen_random_uuid();
  mixed_match_id uuid := gen_random_uuid();
  revision uuid;
  payload jsonb;
  selected_a uuid[];
  selected_b uuid[];
  started record;
  voter_index integer;
begin
  select array_agg(gen_random_uuid()) into ids from generate_series(1, 11);
  insert into auth.users(id) select unnest(ids[1:9] || ids[11:11]);
  insert into public.organizations(id, name, invite_code, created_by)
  values (club, 'Composition test', club::text, ids[1]);
  insert into public.organization_members(organization_id, user_id, display_name, role)
  select club, ids[i], 'Player ' || i, case when i = 1 then 'owner' else 'member' end
  from generate_series(1, 11) i where i <> 10;
  insert into public.players(organization_id, user_id, display_name, is_guest)
  values (club, ids[10], 'Guest', true);
  update public.players p set overall_rating = ratings[array_position(ids, p.user_id)]
  where organization_id = club and user_id = any(ids[1:10]);
  insert into public.match_slots(id, organization_id, match_date, match_time, venue, max_players, created_by)
  values (match_id, club, current_date + 1, '12:00', 'Test field', 10, ids[1]);
  insert into public.match_slot_attendees(match_slot_id, user_id, account_user_id, guest_name)
  select match_id, ids[i], case when i <> 10 then ids[i] end,
    case when i = 10 then 'Guest' end from generate_series(1, 10) i;
  set constraints all immediate;
  set constraints all deferred;

  perform set_config('request.jwt.claim.sub', ids[1]::text, true);
  payload := public.get_match_composition(match_id);
  revision := (payload->>'revision')::uuid;
  assert payload->>'selected' = '0', 'First proposal must be the default';
  assert payload->'counts' = '[0,0]'::jsonb, 'Default selection must not cast a vote';
  assert jsonb_array_length(payload->'proposals') = 2, 'Expected two proposals';
  update public.players set overall_rating = 99
  where organization_id = club and user_id = ids[1];
  assert public.get_match_composition(match_id)->'scores' = payload->'scores',
    'Updating player ratings must not silently change a published proposal';
  assert payload->>'eligible' = '9', 'Guests must not count towards the majority';
  for voter_index in 1..4 loop
    perform set_config('request.jwt.claim.sub', ids[voter_index]::text, true);
    payload := public.vote_match_composition(match_id, revision, 1);
  end loop;
  assert payload->>'selected' = '0', 'Four votes out of nine are not a majority';

  perform set_config('request.jwt.claim.sub', ids[11]::text, true);
  begin
    perform public.vote_match_composition(match_id, revision, 1);
    raise exception 'A non-attendee was allowed to vote';
  exception when raise_exception then
    if sqlerrm <> 'Registered club player required' then raise; end if;
  end;
  perform set_config('request.jwt.claim.sub', ids[10]::text, true);
  begin
    perform public.cast_composition_vote(match_id, ids[10], revision, 1);
    raise exception 'A guest was allowed to vote';
  exception when raise_exception then
    if sqlerrm <> 'Registered club player required' then raise; end if;
  end;
  assert to_regprocedure('public.guest_match_composition(text,uuid,integer)') is null;
  assert to_regprocedure('public.create_composition_guest_link(uuid,uuid,text)') is null;
  assert to_regclass('public.match_composition_guest_links') is null;

  perform set_config('request.jwt.claim.sub', ids[5]::text, true);
  payload := public.vote_match_composition(match_id, revision, 1);
  assert payload->>'selected' = '1', 'Five votes out of nine must select the alternative';
  payload := public.vote_match_composition(match_id, revision, 1);
  assert payload->'counts' = '[0,5]'::jsonb, 'Repeated votes must not count twice';
  payload := public.vote_match_composition(match_id, revision, 0);
  assert payload->>'selected' = '0', 'Changing a vote must restore the default below five';
  payload := public.vote_match_composition(match_id, revision, 1);

  perform set_config('request.jwt.claim.sub', ids[1]::text, true);
  selected_a := array(select jsonb_array_elements_text(payload->'teams'->0)::uuid);
  selected_b := array(select jsonb_array_elements_text(payload->'teams'->1)::uuid);
  select * into started from public.start_match(match_id, ids[1:5], ids[6:10]);
  assert started.team_a = selected_a and started.team_b = selected_b,
    'Starting from a stale browser must use the server-selected composition';
  begin
    perform public.vote_match_composition(match_id, revision, 0);
    raise exception 'Voting remained open after kickoff';
  exception when raise_exception then
    if sqlerrm <> 'Le vote est clos.' then raise; end if;
  end;

  perform public.reset_live_match(match_id);
  perform public.save_scheduled_match_teams(match_id, ids[1:5], ids[6:10]);
  payload := public.get_match_composition(match_id);
  assert (payload->>'manual')::boolean and (payload->>'closed')::boolean,
    'Manual edits must close voting';
  assert payload->'teams'->0 = to_jsonb(ids[1:5]), 'Manual edit must be retained';

  delete from public.match_slot_attendees where match_slot_id = match_id and user_id = ids[10];
  assert public.get_match_composition(match_id) is null, 'Roster changes must invalidate the poll';
  insert into public.match_slot_attendees(match_slot_id, user_id, account_user_id, guest_name)
  values (match_id, ids[10], null, 'Guest');
  set constraints all immediate;
  payload := public.get_match_composition(match_id);
  assert (payload->>'revision')::uuid <> revision, 'A full roster must create a new revision';
  assert payload->'counts' = '[0,0]'::jsonb, 'New proposals must reset all votes';
  begin
    perform public.vote_match_composition(match_id, revision, 1);
    raise exception 'A stale proposal revision was accepted';
  exception when raise_exception then
    if sqlerrm <> 'La composition a changé. Rechargez les propositions.' then raise; end if;
  end;

  assert not has_function_privilege('anon', 'public.cast_composition_vote(uuid,uuid,uuid,integer)', 'execute');
  assert not has_function_privilege('authenticated', 'public.cast_composition_vote(uuid,uuid,uuid,integer)', 'execute');
  assert not has_function_privilege('authenticated', 'public.composition_poll_payload(uuid,uuid)', 'execute');
  assert not has_function_privilege('authenticated', 'public.composition_voters(uuid)', 'execute');
  assert not has_function_privilege('authenticated', 'public.match_composition_selection(uuid)', 'execute');

  perform public.update_match_slot(match_id, current_date + 1, '12:00', 'Test field', 11);
  set constraints all immediate;
  assert public.get_match_composition(match_id) is null,
    'Increasing capacity must invalidate the now-incomplete match';
  assert (select team_a is null and team_b is null from public.match_slots where id = match_id);

  update public.organization_members set is_player = false
  where organization_id = club and user_id = ids[11];
  update public.players set overall_rating = 51
  where organization_id = club and user_id = any(array[ids[1], ids[2], ids[10]]);
  set constraints all deferred;
  insert into public.match_slots(id, organization_id, match_date, match_time, venue, max_players, created_by)
  values (mixed_match_id, club, current_date + 1, '12:00', 'Mixed field', 4, ids[1]);
  insert into public.match_slot_attendees(match_slot_id, user_id, account_user_id, guest_name)
  select mixed_match_id, ids[i], case when i <> 10 then ids[i] end,
    case when i = 10 then 'Guest' end from unnest(array[1,2,10,11]) i;
  set constraints all immediate;
  perform set_config('request.jwt.claim.sub', ids[11]::text, true);
  payload := public.get_match_composition(mixed_match_id);
  revision := (payload->>'revision')::uuid;
  assert payload->>'eligible' = '2', 'Only registered club players should be eligible';
  assert not (payload->>'canVote')::boolean, 'Non-player members must not be allowed to vote';
  begin
    perform public.vote_match_composition(mixed_match_id, revision, 1);
    raise exception 'A registered non-player member was allowed to vote';
  exception when raise_exception then
    if sqlerrm <> 'Registered club player required' then raise; end if;
  end;
  perform set_config('request.jwt.claim.sub', ids[1]::text, true);
  perform public.vote_match_composition(mixed_match_id, revision, 0);
  perform set_config('request.jwt.claim.sub', ids[2]::text, true);
  payload := public.vote_match_composition(mixed_match_id, revision, 1);
  assert payload->>'selected' = '0', 'A tie between eligible players must retain the first proposal';
  update public.organization_members set is_player = false
  where organization_id = club and user_id = ids[1];
  payload := public.get_match_composition(mixed_match_id);
  assert payload->>'eligible' = '1' and payload->'counts' = '[0,1]'::jsonb,
    'Membership changes must remove ineligible voters from the count';
  select * into started from public.start_match(mixed_match_id, ids[1:2], array[ids[10], ids[11]]);
  assert to_jsonb(started.team_a) = payload->'proposals'->1->0,
    'Kickoff must recompute the majority for the current eligible club players';
end;
$$;

rollback;
