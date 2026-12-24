-- Aucune table du schéma public ne doit être lisible sans règle d'accès.
begin;

create extension if not exists pgtap with schema extensions;

select plan(1);

select is_empty(
  $$
    select c.relname
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public'
      and c.relkind in ('r', 'p')
      and not c.relrowsecurity
  $$,
  'toutes les tables du schéma public ont la RLS activée'
);

select * from finish();

rollback;
