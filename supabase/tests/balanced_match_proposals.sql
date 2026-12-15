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
    end loop;
    select array_agg(gen_random_uuid()), array_agg(51 + ((i * 17) % 49))
    into ids, ratings from generate_series(1, 30) i;
    result := public.balanced_match_proposals(ids, ratings);
    assert jsonb_array_length(result) = 1;
    assert jsonb_array_length(result->0->0) = 15 and jsonb_array_length(result->0->1) = 15;
  end loop;
end;
$$;
rollback;
