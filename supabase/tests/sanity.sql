-- Manual SQL sanity checks. Run in the Supabase SQL editor (read-only; safe).
-- Every row should show ok = true.
select 'RLS enabled on all public tables' as check,
       coalesce(bool_and(c.relrowsecurity), true) as ok
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relkind = 'r';

select 'No SECURITY DEFINER function without a pinned search_path' as check,
       count(*) = 0 as ok
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and p.prosecdef
  and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) cfg where cfg like 'search_path=%');

select 'register_and_match RPC exists' as check,
       exists (select 1 from pg_proc where proname = 'register_and_match') as ok;

select 'No auth users missing a public.users row' as check,
       count(*) = 0 as ok
from auth.users u where not exists (select 1 from public.users x where x.id = u.id);
