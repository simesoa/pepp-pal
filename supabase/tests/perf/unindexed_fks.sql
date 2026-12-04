-- Foreign keys whose referencing column(s) are not the leading column of any index
-- (=> every delete/update of the referenced row seq-scans the child table).
select c.conrelid::regclass as child, c.conname, a.attname as column, c.confrelid::regclass as parent, c.confdeltype as on_delete,
       pg_size_pretty(pg_relation_size(c.conrelid)) as child_size, (select reltuples::bigint from pg_class where oid = c.conrelid) as est_rows
from pg_constraint c
join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
where c.contype = 'f' and c.connamespace = 'public'::regnamespace
  and not exists (select 1 from pg_index i where i.indrelid = c.conrelid and i.indkey[0] = c.conkey[1])
order by pg_relation_size(c.conrelid) desc, 1;
