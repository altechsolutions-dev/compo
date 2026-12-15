-- Run against a local database with all migrations applied. Fixtures are rolled back.
begin;

do $$
declare
  ids uuid[];
  ratings integer[] := array[71,76,63,75,80,67,72,74,72,84];
  club uuid := gen_random_uuid();
  match_id uuid := gen_random_uuid();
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
  for voter_index in 1..5 loop
    perform set_config('request.jwt.claim.sub', ids[voter_index]::text, true);
    payload := public.vote_match_composition(match_id, revision, 1);
  end loop;
  assert payload->>'selected' = '0', 'Five votes out of ten are not a majority';

  perform set_config('request.jwt.claim.sub', ids[11]::text, true);
  begin
    perform public.vote_match_composition(match_id, revision, 1);
    raise exception 'A non-attendee was allowed to vote';
  exception when raise_exception then
    if sqlerrm <> 'Match attendee required' then raise; end if;
  end;
  perform set_config('request.jwt.claim.sub', ids[1]::text, true);
  perform public.create_composition_guest_link(match_id, ids[10], repeat('a', 64));
  perform set_config('request.jwt.claim.sub', '', true);
  payload := public.guest_match_composition(repeat('a', 64), revision, 1);
  assert payload->>'selected' = '1', 'Six votes must select the alternative';
  assert payload->>'myVote' = '1', 'Guest vote must belong to that guest';
  payload := public.guest_match_composition(repeat('a', 64), revision, 1);
  assert payload->'counts' = '[0,6]'::jsonb, 'Repeated votes must not count twice';
  payload := public.guest_match_composition(repeat('a', 64), revision, 0);
  assert payload->>'selected' = '0', 'Changing a vote must restore the default below six';
  payload := public.guest_match_composition(repeat('a', 64), revision, 1);

  perform set_config('request.jwt.claim.sub', ids[1]::text, true);
  perform public.create_composition_guest_link(match_id, ids[10], repeat('b', 64));
  begin
    perform public.guest_match_composition(repeat('a', 64));
    raise exception 'An old guest token was accepted';
  exception when raise_exception then
    if sqlerrm <> 'Invalid vote link' then raise; end if;
  end;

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
  begin
    perform public.guest_match_composition(repeat('b', 64));
    raise exception 'Guest link survived a roster change';
  exception when raise_exception then
    if sqlerrm <> 'Invalid vote link' then raise; end if;
  end;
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
  assert not has_table_privilege('anon', 'public.match_composition_guest_links', 'select');

  perform public.update_match_slot(match_id, current_date + 1, '12:00', 'Test field', 11);
  set constraints all immediate;
  assert public.get_match_composition(match_id) is null,
    'Increasing capacity must invalidate the now-incomplete match';
  assert (select team_a is null and team_b is null from public.match_slots where id = match_id);
end;
$$;

rollback;
