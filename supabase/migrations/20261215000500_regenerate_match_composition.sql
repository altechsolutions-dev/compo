create function public.alternative_match_composition(
  p_ids uuid[], p_scores integer[], p_current_team uuid[]
)
returns jsonb language plpgsql immutable set search_path = ''
as $$
declare
  n integer := cardinality(p_ids);
  k integer;
  half_size integer;
  total integer;
  best_gap integer;
  current_mask bigint;
  next_mask bigint;
  optimal jsonb;
begin
  optimal := public.balanced_match_proposals(p_ids, p_scores)->0;
  k := (n + 1) / 2;
  half_size := n / 2;
  select sum(score) into total from unnest(p_scores) score;
  select abs(sum(p_scores[array_position(p_ids, id::uuid)]) * n - total * k)::integer
  into best_gap from jsonb_array_elements_text(optimal->0) id;
  select coalesce(sum(1::bigint << (i - 1)), 0) into current_mask
  from generate_subscripts(p_ids, 1) i where p_ids[i] = any(p_current_team);

  -- Overlap keeps alternatives with identical scores from being compressed away.
  with left_states as materialized (
    select * from public.composition_half_states(
      p_scores, 0, half_size, current_mask, n % 2 = 0)
  ), right_states as materialized (
    select * from public.composition_half_states(
      p_scores, half_size, n - half_size, current_mask, false)
  ), targets as (
    select score from generate_series(0, total) score
    where abs(score * n - total * k) = best_gap
  )
  select l.mask | r.mask into next_mask
  from targets t
  cross join left_states l
  join right_states r on r.size = k - l.size and r.score = t.score - l.score
  where (l.mask | r.mask) <> current_mask
    and (l.mask | r.mask) <> (((1::bigint << n) - 1) # current_mask)
  order by least(
    bit_count(((l.mask | r.mask) # current_mask)::bit(30)),
    n - bit_count(((l.mask | r.mask) # current_mask)::bit(30))
  ) desc, l.mask | r.mask
  limit 1;
  if next_mask is null then return null; end if;
  return jsonb_build_array(
    (select jsonb_agg(p_ids[i] order by i)
     from generate_series(1, n) i where (next_mask & (1::bigint << (i - 1))) <> 0),
    (select jsonb_agg(p_ids[i] order by i)
     from generate_series(1, n) i where (next_mask & (1::bigint << (i - 1))) = 0)
  );
end;
$$;

create or replace function public.get_match_composition(p_match_id uuid)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  slot public.match_slots;
  ids uuid[];
  ratings integer[];
  can_regenerate boolean := false;
begin
  select * into slot from public.match_slots where id = p_match_id;
  if not exists (
    select 1 from public.organization_members member
    where member.organization_id = slot.organization_id and member.user_id = auth.uid()
  ) then raise exception 'Organization membership required'; end if;
  if slot.team_a is null or slot.team_b is null then return null; end if;
  if slot.status = 'scheduled' then
    select array_agg(a.user_id order by a.user_id),
      array_agg(coalesce(p.overall_rating, 51) order by a.user_id)
    into ids, ratings
    from public.match_slot_attendees a
    left join public.players p on p.organization_id = slot.organization_id and p.user_id = a.user_id
    where a.match_slot_id = p_match_id;
    if cardinality(ids) = slot.max_players then
      can_regenerate := public.alternative_match_composition(ids, ratings, slot.team_a) is not null;
    end if;
  end if;
  return jsonb_build_object(
    'teams', jsonb_build_array(slot.team_a, slot.team_b),
    'canRegenerate', can_regenerate,
    'names', (select jsonb_object_agg(a.user_id::text,
      coalesce(a.guest_name, member.display_name, 'Joueur'))
      from public.match_slot_attendees a
      left join public.organization_members member
        on member.organization_id = slot.organization_id and member.user_id = a.user_id
      where a.match_slot_id = p_match_id)
  );
end;
$$;

create function public.regenerate_match_composition(
  p_match_id uuid, p_team_a uuid[], p_team_b uuid[]
)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  slot public.match_slots;
  ids uuid[];
  ratings integer[];
  alternative jsonb;
begin
  select * into slot from public.match_slots where id = p_match_id for update;
  if not exists (
    select 1 from public.organization_members member
    where member.organization_id = slot.organization_id and member.user_id = auth.uid()
  ) then raise exception 'Organization membership required'; end if;
  if slot.status <> 'scheduled' then
    raise exception 'Seul un match programmé peut être recomposé.';
  end if;
  if slot.team_a is distinct from p_team_a or slot.team_b is distinct from p_team_b then
    raise exception 'La composition a changé. Rechargez-la avant de régénérer.';
  end if;
  select array_agg(a.user_id order by a.user_id),
    array_agg(coalesce(p.overall_rating, 51) order by a.user_id)
  into ids, ratings
  from public.match_slot_attendees a
  left join public.players p on p.organization_id = slot.organization_id and p.user_id = a.user_id
  where a.match_slot_id = p_match_id;
  if coalesce(cardinality(ids), 0) <> slot.max_players then
    raise exception 'Le match doit être complet pour régénérer sa composition.';
  end if;
  alternative := public.alternative_match_composition(ids, ratings, slot.team_a);
  if alternative is null then
    raise exception 'Aucune autre composition aussi équilibrée n’est disponible.';
  end if;
  update public.match_slots
  set team_a = array(select jsonb_array_elements_text(alternative->0)::uuid),
      team_b = array(select jsonb_array_elements_text(alternative->1)::uuid)
  where id = p_match_id;
  return public.get_match_composition(p_match_id);
end;
$$;
revoke all on function public.alternative_match_composition(uuid[], integer[], uuid[]),
  public.regenerate_match_composition(uuid, uuid[], uuid[]) from public, anon, authenticated;
grant execute on function public.regenerate_match_composition(uuid, uuid[], uuid[]) to authenticated;
notify pgrst, 'reload schema';
