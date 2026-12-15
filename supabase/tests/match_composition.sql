-- Run against a local database with all migrations applied. Fixtures are rolled back.
begin;
do $$
declare
  ids uuid[];
  ratings integer[] := array[71,76,63,75,80,67,72,74,72,84];
  club uuid := gen_random_uuid();
  match_id uuid := gen_random_uuid();
  composition jsonb;
  expected jsonb;
  team_a uuid[];
  team_b uuid[];
  started record;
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
  insert into public.match_slot_attendees(match_slot_id, user_id, account_user_id)
  select match_id, ids[i], ids[i] from generate_series(1, 9) i;
  set constraints all immediate;
  set constraints all deferred;
  perform set_config('request.jwt.claim.sub', ids[1]::text, true);
  assert public.get_match_composition(match_id) is null, 'Incomplete matches must not have a composition';
  perform public.add_player_to_match(match_id, ids[10]);
  set constraints all immediate;
  set constraints all deferred;

  composition := public.get_match_composition(match_id);
  assert (select count(*) from jsonb_object_keys(composition)) = 2, 'Only teams and names must be exposed';
  assert jsonb_array_length(composition->'teams') = 2;
  assert jsonb_array_length(composition->'teams'->0) = 5;
  assert jsonb_array_length(composition->'teams'->1) = 5;
  assert composition->'names'->>ids[10]::text = 'Guest', 'Guests must participate in the composition';
  team_a := array(select jsonb_array_elements_text(composition->'teams'->0)::uuid);
  team_b := array(select jsonb_array_elements_text(composition->'teams'->1)::uuid);
  assert (select sum(ratings[array_position(ids, id)]) from unnest(team_a) id) = 367;
  assert (select sum(ratings[array_position(ids, id)]) from unnest(team_b) id) = 367;
  assert (select count(distinct id) from unnest(team_a || team_b) id) = 10;

  update public.players set overall_rating = 99
  where organization_id = club and user_id = ids[1];
  perform public.refresh_match_composition(match_id);
  assert public.get_match_composition(match_id) = composition,
    'Updating ratings must not silently change a published composition';
  perform public.save_scheduled_match_teams(match_id, team_b, team_a);
  perform public.refresh_match_composition(match_id);
  assert public.get_match_composition(match_id)->'teams'->0 = to_jsonb(team_b),
    'Manual edits must not be overwritten';
  select * into started from public.start_match(match_id, team_a, team_b);
  assert started.team_a = team_b and started.team_b = team_a,
    'Kickoff must use the saved composition, not stale browser data';

  perform public.reset_live_match(match_id);
  perform public.remove_match_attendee(match_id, ids[10]);
  assert public.get_match_composition(match_id) is null, 'Roster changes must clear the composition';
  perform public.add_player_to_match(match_id, ids[10]);
  set constraints all immediate;
  set constraints all deferred;
  select public.balanced_match_proposals(
    array_agg(a.user_id order by a.user_id), array_agg(p.overall_rating order by a.user_id)
  )->0 into expected
  from public.match_slot_attendees a
  join public.players p on p.organization_id = club and p.user_id = a.user_id
  where a.match_slot_id = match_id;
  assert public.get_match_composition(match_id)->'teams' = expected,
    'The last registration must regenerate one optimal composition from current ratings';
  perform public.update_match_slot(match_id, current_date + 1, '12:00', 'Test field', 11);
  set constraints all immediate;
  assert public.get_match_composition(match_id) is null, 'Increasing capacity must clear the composition';

  perform set_config('request.jwt.claim.sub', gen_random_uuid()::text, true);
  begin
    perform public.get_match_composition(match_id);
    raise exception 'An outsider accessed the composition';
  exception when raise_exception then
    if sqlerrm <> 'Organization membership required' then raise; end if;
  end;
  assert to_regprocedure('public.vote_match_composition(uuid,uuid,integer)') is null;
  assert to_regprocedure('public.guest_match_composition(text,uuid,integer)') is null;
  assert to_regclass('public.match_composition_polls') is null;
  assert to_regclass('public.match_composition_votes') is null;
  assert not has_function_privilege('anon', 'public.get_match_composition(uuid)', 'execute');
  assert has_function_privilege('authenticated', 'public.save_scheduled_match_teams(uuid,uuid[],uuid[])', 'execute');
end;
$$;
rollback;
