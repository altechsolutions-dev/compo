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
  first_mask bigint;
  second_mask bigint;
  first_score integer;
  second_score integer;
  expected_gap integer;
  expected_distance integer;
  actual_distance integer;
  proposal_index integer;
begin
  for n in 2..12 loop
    for sample in 0..4 loop
      select array_agg(('00000000-0000-0000-0000-' || lpad(i::text, 12, '0'))::uuid),
        array_agg(case when sample = 0 then 51 else 51 + ((i * 17 + sample * i * i) % 49) end)
      into ids, ratings from generate_series(1, n) i;
      k := (n + 1) / 2;
      select sum(score) into total from unnest(ratings) score;
      result := public.balanced_match_proposals(ids, ratings);
      assert result = public.balanced_match_proposals(ids, ratings), 'Search must be deterministic';
      assert jsonb_array_length(result->0->0) = k;
      assert jsonb_array_length(result->0->1) = n - k;
      select sum(1::bigint << (array_position(ids, value::uuid) - 1)),
        sum(ratings[array_position(ids, value::uuid)])
      into first_mask, first_score from jsonb_array_elements_text(result->0->0);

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

      with candidates as (
        select bits, count(*)::integer as size, sum(ratings[i + 1])::integer as score
        from generate_series(1, (1 << n) - 1) bits
        join generate_series(0, n - 1) i on (bits & (1 << i)) <> 0
        where n % 2 = 1 or (bits & 1) = 1
        group by bits
      )
      select max(least(bit_count((bits::bigint # first_mask)::bit(30)),
        n - bit_count((bits::bigint # first_mask)::bit(30))))
      into expected_distance
      from candidates
      where size = k and abs(score * n - total * k) = expected_gap and bits <> first_mask;

      if expected_distance is null then
        assert jsonb_array_length(result) = 1, 'A unique optimum must have one proposal';
      else
        assert jsonb_array_length(result) = 2, 'An alternative optimum was omitted';
        select sum(1::bigint << (array_position(ids, value::uuid) - 1)),
          sum(ratings[array_position(ids, value::uuid)])
        into second_mask, second_score from jsonb_array_elements_text(result->1->0);
        assert abs(second_score * n - total * k) = expected_gap, 'Second proposal is not optimal';
        actual_distance := least(bit_count((second_mask # first_mask)::bit(30)),
          n - bit_count((second_mask # first_mask)::bit(30)));
        assert actual_distance = expected_distance, 'Second proposal does not maximize diversity';
      end if;
      for proposal_index in 0..jsonb_array_length(result) - 1 loop
        assert (select count(distinct value) from (
          select value from jsonb_array_elements_text(result->proposal_index->0)
          union all select value from jsonb_array_elements_text(result->proposal_index->1)
        ) players) = n, 'A player was lost or duplicated';
      end loop;
    end loop;
  end loop;
end;
$$;
rollback;
