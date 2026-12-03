do $$
declare r record; n_pass int := 0; n_fail int := 0;
begin
  for r in select * from t.results order by id loop
    if r.ok then n_pass := n_pass + 1; else n_fail := n_fail + 1;
      raise notice 'FAIL [%] % -- %', r.suite, r.name, coalesce(r.detail,''); end if;
  end loop;
  raise notice '----';
  for r in select suite, count(*) filter (where ok) p, count(*) filter (where not ok) f from t.results group by suite order by min(id) loop
    raise notice 'SUITE % : % pass / % fail', rpad(r.suite, 28), r.p, r.f;
  end loop;
  raise notice 'TOTAL: % pass, % fail', n_pass, n_fail;
  if n_fail > 0 then raise exception '% test(s) failed', n_fail; end if;
end $$;
