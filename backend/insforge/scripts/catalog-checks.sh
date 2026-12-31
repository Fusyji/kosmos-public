#!/usr/bin/env bash
# Comprobaciones de catálogo de SOLO LECTURA tras aplicar las migraciones (local o remoto).
# Verifica privilegios SQL por separado de RLS. La conducta en ejecución se prueba aparte con sesiones reales.
# Uso: backend/insforge/scripts/catalog-checks.sh <directorio-vinculado>
set -euo pipefail
cd "${1:?directorio vinculado}"

SQL="
with app_tables(t) as (values ('accounts'),('categories'),('investments'),('budgets'),('user_settings'),('transactions'),
  ('valuations'),('valuation_transactions'),('ledger_revisions'),('request_log')),
app_funcs as (select p.* from pg_proc p where p.pronamespace = 'public'::regnamespace
  and not exists (select 1 from pg_depend d where d.classid = 'pg_proc'::regclass and d.objid = p.oid and d.deptype = 'e'))
select
  (select count(*) from pg_tables where schemaname = 'public' and tablename in (select t from app_tables)) as tablas,
  (select count(*) from pg_class c where c.relnamespace = 'public'::regnamespace and c.relname in (select t from app_tables) and c.relrowsecurity) as tablas_con_rls,
  (select count(*) from pg_policy p join pg_class c on c.oid = p.polrelid where c.relnamespace = 'public'::regnamespace) as politicas,
  (select count(*) from pg_policy p join pg_class c on c.oid = p.polrelid where c.relnamespace = 'public'::regnamespace
     and (p.polcmd = '*' or pg_get_expr(p.polqual, p.polrelid) = 'true' or pg_get_expr(p.polwithcheck, p.polrelid) = 'true'
          or p.polroles <> array['authenticated'::regrole::oid])) as politicas_peligrosas,
  (select count(*) from information_schema.role_table_grants where table_schema = 'public' and grantee in ('anon', 'PUBLIC')
     and table_name in (select t from app_tables)) as privilegios_anon_tablas,
  (select count(*) from information_schema.column_privileges where table_schema = 'public' and grantee = 'authenticated'
     and column_name = 'user_id' and privilege_type in ('INSERT', 'UPDATE')) as user_id_escribible,
  (select count(*) from information_schema.role_table_grants where table_schema = 'public' and grantee = 'authenticated'
     and table_name in ('transactions','valuations','valuation_transactions','ledger_revisions','request_log')
     and privilege_type in ('INSERT','UPDATE','DELETE')) as dml_directo_libro_mayor,
  (select count(*) from app_funcs f where has_function_privilege('anon', f.oid, 'EXECUTE')) as funciones_app_anon,
  (select count(*) from app_funcs f where f.prosecdef
     and coalesce(array_to_string(f.proconfig, ','), '') not like '%search_path=pg_catalog, public, pg_temp%') as definer_sin_search_path,
  (select string_agg(f.proname, ',' order by f.proname) from app_funcs f where has_function_privilege('authenticated', f.oid, 'EXECUTE')) as ejecutables_authenticated
"

npx -y @insforge/cli db query "$SQL" --json | python3 -c "
import json, sys
r = json.load(sys.stdin)['rows'][0]
expected = {
  'tablas': 10, 'tablas_con_rls': 10, 'politicas': 23, 'politicas_peligrosas': 0, 'privilegios_anon_tablas': 0,
  'user_id_escribible': 0, 'dml_directo_libro_mayor': 0, 'funciones_app_anon': 0, 'definer_sin_search_path': 0,
  'ejecutables_authenticated': '_tx_json,_valuation_json,add_valuation,app_bootstrap,delete_transaction,get_snapshot,save_transaction',
}
ok = True
for k, v in expected.items():
    got = r.get(k)
    got = int(got) if isinstance(got, str) and got.isdigit() else got
    good = got == v
    ok &= good
    print(('OK   ' if good else 'FALLO') + f' {k} = {got}' + ('' if good else f' (esperado {v})'))
sys.exit(0 if ok else 1)
"
