begin;
do $$
declare
  ids uuid[];
  club uuid := gen_random_uuid();
  match_id uuid := gen_random_uuid();
  unique_match_id uuid := gen_random_uuid();
  original jsonb;
  updated jsonb;
  before_a uuid[];
  before_b uuid[];
  after_a uuid[];
  after_b uuid[];
begin
  select array_agg(gen_random_uuid()) into ids from generate_series(1, 4);
  insert into auth.users(id) select unnest(ids);
  insert into public.organizations(id, name, invite_code, created_by)
  values (club, 'Regeneration test', club::text, ids[1]);
  insert into public.organization_members(organization_id, user_id, display_name, role)
  select club, ids[i], 'Player ' || i, case when i = 1 then 'owner' else 'member' end
  from generate_series(1, 4) i;
  insert into public.match_slots(id, organization_id, match_date, match_time, venue, max_players, created_by)
  values (match_id, club, current_date + 1, '12:00', 'Test field', 4, ids[1]);
  insert into public.match_slot_attendees(match_slot_id, user_id, account_user_id)
  select match_id, id, id from unnest(ids) id;
  set constraints all immediate;
  set constraints all deferred;
  perform set_config('request.jwt.claim.sub', ids[1]::text, true);
  original := public.get_match_composition(match_id);
  assert (original->>'canRegenerate')::boolean, 'Equal scores still allow different teammate groups';
  before_a := array(select jsonb_array_elements_text(original->'teams'->0)::uuid);
  before_b := array(select jsonb_array_elements_text(original->'teams'->1)::uuid);
  updated := public.regenerate_match_composition(match_id, before_a, before_b);
  after_a := array(select jsonb_array_elements_text(updated->'teams'->0)::uuid);
  after_b := array(select jsonb_array_elements_text(updated->'teams'->1)::uuid);
  assert not before_a @> after_a and not before_a @> after_b,
    'Regeneration must not return the same teams or just reverse colors';
  assert public.get_match_composition(match_id)->'teams' = updated->'teams',
    'The new composition must be persisted';
  begin
    perform public.regenerate_match_composition(match_id, before_a, before_b);
    raise exception 'A stale browser overwrote another composition';
  exception when raise_exception then
    if sqlerrm <> 'La composition a changé. Rechargez-la avant de régénérer.' then raise; end if;
  end;
  perform set_config('request.jwt.claim.sub', gen_random_uuid()::text, true);
  begin
    perform public.regenerate_match_composition(match_id, after_a, after_b);
    raise exception 'An outsider regenerated a composition';
  exception when raise_exception then
    if sqlerrm <> 'Organization membership required' then raise; end if;
  end;
  perform set_config('request.jwt.claim.sub', ids[1]::text, true);
  perform public.start_match(match_id, after_a, after_b);
  assert not (public.get_match_composition(match_id)->>'canRegenerate')::boolean;
  begin
    perform public.regenerate_match_composition(match_id, after_a, after_b);
    raise exception 'An active match was recomposed';
  exception when raise_exception then
    if sqlerrm <> 'Seul un match programmé peut être recomposé.' then raise; end if;
  end;

  update public.players p set overall_rating = (array[51,60,80,99])[array_position(ids, p.user_id)]
  where organization_id = club;
  insert into public.match_slots(id, organization_id, match_date, match_time, venue, max_players, created_by)
  values (unique_match_id, club, current_date + 1, '12:00', 'Unique field', 4, ids[1]);
  insert into public.match_slot_attendees(match_slot_id, user_id, account_user_id)
  select unique_match_id, id, id from unnest(ids) id;
  set constraints all immediate;
  set constraints all deferred;
  original := public.get_match_composition(unique_match_id);
  assert not (original->>'canRegenerate')::boolean, 'A unique optimum must hide regeneration';
  before_a := array(select jsonb_array_elements_text(original->'teams'->0)::uuid);
  before_b := array(select jsonb_array_elements_text(original->'teams'->1)::uuid);
  begin
    perform public.regenerate_match_composition(unique_match_id, before_a, before_b);
    raise exception 'A unique optimum was replaced';
  exception when raise_exception then
    if sqlerrm <> 'Aucune autre composition aussi équilibrée n’est disponible.' then raise; end if;
  end;
  assert public.get_match_composition(unique_match_id)->'teams' = original->'teams';
  perform public.save_scheduled_match_teams(unique_match_id, ids[1:2], ids[3:4]);
  assert (public.get_match_composition(unique_match_id)->>'canRegenerate')::boolean,
    'Manual changes must immediately update alternative availability';
  updated := public.regenerate_match_composition(unique_match_id, ids[1:2], ids[3:4]);
  assert not (updated->>'canRegenerate')::boolean,
    'Returning to the unique optimum must hide the button again';

  assert not has_function_privilege('anon', 'public.regenerate_match_composition(uuid,uuid[],uuid[])', 'execute');
  assert not has_function_privilege('authenticated', 'public.alternative_match_composition(uuid[],integer[],uuid[])', 'execute');
end;
$$;
rollback;
