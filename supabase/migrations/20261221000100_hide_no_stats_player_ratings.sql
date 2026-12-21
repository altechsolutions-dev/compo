create or replace function public.get_guest_match_player_ratings(p_token text)
returns table (user_id uuid, overall_rating integer)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  target_match uuid;
begin
  target_match := public.resolve_guest_match_motm_token(p_token);
  if target_match is null then
    raise exception 'Invalid vote link';
  end if;
  if not exists (
    select 1 from public.match_slots as slot
    where slot.id = target_match and slot.status = 'finished'
  ) then
    raise exception 'Match must be finished';
  end if;

  return query
    select attendee.user_id,
      case
        when player.matches_played > 0 then player.overall_rating
        else null
      end
    from public.match_slot_attendees as attendee
    join public.match_slots as slot on slot.id = attendee.match_slot_id
    left join public.players as player
      on player.user_id = attendee.user_id
      and player.organization_id = slot.organization_id
    where attendee.match_slot_id = target_match;
end;
$$;

revoke all on function public.get_guest_match_player_ratings(text) from public;
grant execute on function public.get_guest_match_player_ratings(text) to anon, authenticated;

notify pgrst, 'reload schema';
