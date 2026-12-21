begin;
do $$
declare
  ids uuid[];
  club uuid := gen_random_uuid();
  other_club uuid := gen_random_uuid();
  match_id uuid := gen_random_uuid();
  guest_id uuid := gen_random_uuid();
  token text := repeat('a', 64);
  rating_count integer;
begin
  select array_agg(gen_random_uuid()) into ids from generate_series(1, 3);
  insert into auth.users(id) select unnest(ids);
  insert into public.organizations(id, name, invite_code, created_by)
  values
    (club, club::text, club::text, ids[1]),
    (other_club, other_club::text, other_club::text, ids[1]);
  insert into public.organization_members(organization_id, user_id, display_name, role)
  select club, ids[i], 'Player ' || i, case when i = 1 then 'owner' else 'member' end
  from generate_series(1, 3) i;
  insert into public.organization_members(organization_id, user_id, display_name, role)
  values (other_club, ids[1], 'Other club player', 'owner');
  update public.players set matches_played = 1 where organization_id = club and user_id = ids[1];
  update public.players set overall_rating = 82 where organization_id = club and user_id = ids[1];
  update public.players set overall_rating = 63 where organization_id = other_club and user_id = ids[1];
  insert into public.players(organization_id, user_id, display_name, is_guest, overall_rating)
  values (club, guest_id, 'Guest player', true, 74);

  insert into public.match_slots(id, organization_id, match_date, match_time, venue, max_players, created_by)
  values (match_id, club, current_date, '12:00', 'Ratings test', 2, ids[1]);
  insert into public.match_slot_attendees(match_slot_id, user_id, account_user_id)
  values (match_id, ids[1], ids[1]);
  insert into public.match_slot_attendees(match_slot_id, user_id, guest_name)
  values (match_id, guest_id, 'Guest player');
  set constraints all immediate;
  set constraints all deferred;
  insert into public.match_slot_guest_motm_links(match_slot_id, token_hash)
  values (match_id, extensions.digest(convert_to(token, 'UTF8'), 'sha256'));

  begin
    perform public.get_guest_match_player_ratings(token);
    raise exception 'An unstarted match exposed its notes';
  exception when raise_exception then
    if sqlerrm <> 'Match must be finished' then raise; end if;
  end;
  update public.match_slots set status = 'finished' where id = match_id;
  select count(*) into rating_count from public.get_guest_match_player_ratings(token);
  assert rating_count = 2, 'Only the two participants should be returned';
  assert (select overall_rating from public.get_guest_match_player_ratings(token) where user_id = ids[1]) = 82,
    'Notes must come from the match club, not another club';
  assert not exists (select 1 from public.get_guest_match_player_ratings(token) where user_id = ids[3]),
    'A non-participant must not be exposed';
  assert (select overall_rating from public.get_guest_match_player_ratings(token) where user_id = guest_id) is null,
    'Persistent guests with no recorded match must not expose the base rating';
  delete from public.players where organization_id = club and user_id = guest_id;
  assert exists (
    select 1 from public.get_guest_match_player_ratings(token)
    where user_id = guest_id and overall_rating is null
  ), 'A missing player record must return a missing rating, not a fictional score';

  begin
    perform public.get_guest_match_player_ratings(repeat('b', 64));
    raise exception 'An invalid token exposed notes';
  exception when raise_exception then
    if sqlerrm <> 'Invalid vote link' then raise; end if;
  end;
  assert has_function_privilege('anon', 'public.get_guest_match_player_ratings(text)', 'execute');
  assert not has_function_privilege('anon', 'public.resolve_guest_match_motm_token(text)', 'execute');
end;
$$;
rollback;
