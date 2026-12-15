-- Compare the half-roster search with exhaustive enumeration on small rosters.
begin;
do $$
declare
  n integer;
  sample integer;
  ids uuid[];
  ratings integer[];
  result jsonb;
  total integer;
  k integer;
  first_score integer;
  expected_gap integer;
  current_team uuid[];
  current_mask bigint;
  alternative jsonb;
  has_alternative boolean;
begin
  for n in 2..12 loop
    for sample in 0..4 loop
      select array_agg(('00000000-0000-0000-0000-' || lpad(i::text, 12, '0'))::uuid),
        array_agg(case when sample = 0 then 51 else 51 + ((i * 17 + sample * i * i) % 49) end)
      into ids, ratings from generate_series(1, n) i;
      k := (n + 1) / 2;
      select sum(score) into total from unnest(ratings) score;
      result := public.balanced_match_proposals(ids, ratings);
      assert jsonb_array_length(result) = 1, 'Exactly one composition must be proposed';
      assert result = public.balanced_match_proposals(ids, ratings), 'Search must be deterministic';
      assert jsonb_array_length(result->0->0) = k;
      assert jsonb_array_length(result->0->1) = n - k;
      select sum(ratings[array_position(ids, value::uuid)])
      into first_score from jsonb_array_elements_text(result->0->0);

      with candidates as (
        select bits, count(*)::integer as size, sum(ratings[i + 1])::integer as score
        from generate_series(1, (1 << n) - 1) bits
        join generate_series(0, n - 1) i on (bits & (1 << i)) <> 0
        where n % 2 = 1 or (bits & 1) = 1
        group by bits
      )
      select min(abs(score * n - total * k)) into expected_gap
      from candidates where size = k;
      assert abs(first_score * n - total * k) = expected_gap, 'First proposal is not optimal';

      assert (select count(distinct value) from (
        select value from jsonb_array_elements_text(result->0->0)
        union all select value from jsonb_array_elements_text(result->0->1)
      ) players) = n, 'A player was lost or duplicated';
      current_team := array(select jsonb_array_elements_text(result->0->0)::uuid);
      select sum(1::bigint << (array_position(ids, id) - 1))
      into current_mask from unnest(current_team) id;
      with candidates as (
        select bits, count(*)::integer as size, sum(ratings[i + 1])::integer as score
        from generate_series(1, (1 << n) - 1) bits
        join generate_series(0, n - 1) i on (bits & (1 << i)) <> 0
        where n % 2 = 1 or (bits & 1) = 1
        group by bits
      )
      select exists (
        select 1 from candidates where size = k
          and abs(score * n - total * k) = expected_gap
          and bits <> current_mask and bits <> (((1 << n) - 1) # current_mask)
      ) into has_alternative;
      alternative := public.alternative_match_composition(ids, ratings, current_team);
      assert (alternative is not null) = has_alternative,
        'Availability must match exhaustive enumeration, including equal-score players';
      assert (public.alternative_match_composition(ids, ratings,
        array(select jsonb_array_elements_text(result->0->1)::uuid)) is not null) = has_alternative,
        'Reversing colors must not create another composition';
      if alternative is not null then
        assert jsonb_array_length(alternative->0) = k and jsonb_array_length(alternative->1) = n - k;
        select sum(ratings[array_position(ids, value::uuid)])
        into first_score from jsonb_array_elements_text(alternative->0);
        assert abs(first_score * n - total * k) = expected_gap,
          'Regeneration must preserve the optimal balance';
        assert not (
          current_team @> array(select jsonb_array_elements_text(alternative->0)::uuid)
          and current_team <@ array(select jsonb_array_elements_text(alternative->0)::uuid)
        );
        assert not (
          current_team @> array(select jsonb_array_elements_text(alternative->1)::uuid)
          and current_team <@ array(select jsonb_array_elements_text(alternative->1)::uuid)
        );
      end if;
    end loop;
    select array_agg(gen_random_uuid()), array_agg(51 + ((i * 17) % 49))
    into ids, ratings from generate_series(1, 30) i;
    result := public.balanced_match_proposals(ids, ratings);
    assert jsonb_array_length(result) = 1;
    assert jsonb_array_length(result->0->0) = 15 and jsonb_array_length(result->0->1) = 15;
    perform public.alternative_match_composition(ids, ratings,
      array(select jsonb_array_elements_text(result->0->0)::uuid));
  end loop;
end;
$$;
rollback;
