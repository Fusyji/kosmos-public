-- Ejecutar SOLO en una base PostgreSQL nueva y desechable, con psql -v ON_ERROR_STOP=1.
-- La ráfaga concurrente real (20 sesiones psql) está en auth-throttle-concurrency.sh y la lanza run-sql-tests.sh después de este archivo.
create role anon;
create role authenticated;
create role postgres bypassrls createrole; create role service_role bypassrls;
grant create, usage on schema public to postgres;
grant usage on schema public to anon, authenticated, service_role;
set role postgres;
-- Supabase concede por defecto todos los privilegios de lo que crea postgres a anon, authenticated y service_role:
-- se simula para que la migración tenga que revocarlos de verdad (sin REVOKE, esta prueba falla).
alter default privileges for role postgres in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges for role postgres in schema public grant execute on functions to anon, authenticated, service_role;
\ir ../migrations/20261227000100_auth-throttle.sql
set role service_role;

-- Cubo de prueba: 5 intentos, ventana 900 s, bloqueo 900 s con tope 3600 s.
create function pg_temp.hit(k text, m int default 5, w int default 900, bs int default 900, cap int default 3600) returns boolean
language sql as $$ select (public.kosmos_auth_gate('hit', null, jsonb_build_object('buckets', jsonb_build_array(
  jsonb_build_object('key', k, 'max', m, 'window_s', w, 'block_s', bs, 'cap_s', cap))))->>'blocked')::boolean $$;

do $$
declare i int; denied boolean; row_ public.kosmos_auth_throttle; k text; failed boolean;
begin
  -- Positiva: los intentos 1..5 pasan; el 6 queda bloqueado y los siguientes también.
  for i in 1..5 loop assert not pg_temp.hit('t:basic'), 'intento ' || i || ' debía pasar'; end loop;
  assert pg_temp.hit('t:basic'), 'el intento 6 debía bloquearse';
  assert pg_temp.hit('t:basic'), 'bloqueado hasta que caduque';
  select * into row_ from public.kosmos_auth_throttle where key = 't:basic';
  assert row_.hits = 0 and row_.strikes = 1 and row_.blocked_until > now() + interval '14 minutes' and row_.blocked_until <= clock_timestamp() + interval '15 minutes';

  -- Un cubo bloqueado no incrementa ni crea los demás (anti-DoS y anti-crecimiento). La clave bloqueada ordena DESPUÉS de la
  -- nueva: sin el chequeo previo, la nueva se crearía antes de llegar a la bloqueada.
  assert (public.kosmos_auth_gate('hit', null, jsonb_build_object('buckets', jsonb_build_array(
    jsonb_build_object('key','t:a-nueva','max',5,'window_s',900,'block_s',900,'cap_s',3600),
    jsonb_build_object('key','t:basic','max',5,'window_s',900,'block_s',900,'cap_s',3600))))->>'blocked')::boolean;
  assert not exists (select 1 from public.kosmos_auth_throttle where key = 't:a-nueva'), 'un bloqueo no debe crear filas';

  -- Un par bloqueado no afecta a otro par ni a la cuenta de otra IP (el bloqueo principal es por par).
  for i in 1..6 loop denied := pg_temp.hit('t:pair:atacante'); end loop;
  assert denied and not pg_temp.hit('t:pair:victima'), 'otro par no debía verse afectado';

  -- Retroceso exponencial con tope: tras N strikes, blocked_until - now() <= cap.
  for i in 1..8 loop
    update public.kosmos_auth_throttle set blocked_until = null where key = 't:cap';
    perform pg_temp.hit('t:cap', 1, 900, 900, 3600); perform pg_temp.hit('t:cap', 1, 900, 900, 3600);
    select * into row_ from public.kosmos_auth_throttle where key = 't:cap';
    assert row_.blocked_until <= clock_timestamp() + interval '3600 seconds', 'el bloqueo superó el tope en la vuelta ' || i;
    assert row_.blocked_until > clock_timestamp() + interval '14 minutes';
  end loop;
  select * into row_ from public.kosmos_auth_throttle where key = 't:cap';
  assert row_.strikes >= 8 and row_.blocked_until > clock_timestamp() + interval '59 minutes', 'con muchos strikes queda en el tope';
  -- Un cubo recién bloqueado por segunda vez dobla el tiempo (900 -> 1800).
  insert into public.kosmos_auth_throttle(key, window_start, strikes) values ('t:double', now(), 1);
  perform pg_temp.hit('t:double', 1); perform pg_temp.hit('t:double', 1);
  select * into row_ from public.kosmos_auth_throttle where key = 't:double';
  assert row_.blocked_until > clock_timestamp() + interval '29 minutes' and row_.blocked_until <= clock_timestamp() + interval '30 minutes';

  -- Pasada la ventana (1 s) vuelve a contar desde cero; pasado el bloqueo (1 s) vuelve a permitir.
  for i in 1..3 loop assert not pg_temp.hit('t:win', 3, 1, 1, 1); end loop;
  perform pg_sleep(1.2);
  for i in 1..3 loop assert not pg_temp.hit('t:win', 3, 1, 1, 1), 'la ventana debía reiniciarse'; end loop;
  assert pg_temp.hit('t:win', 3, 1, 1, 1);
  perform pg_sleep(1.2);
  assert not pg_temp.hit('t:win', 3, 1, 1, 1), 'el bloqueo debía caducar';

  -- reset: borra cubos no bloqueados y respeta los bloqueos (un acierto concurrente no levanta un bloqueo nuevo).
  perform pg_temp.hit('t:rs1'); perform pg_temp.hit('t:rs1');
  for i in 1..6 loop perform pg_temp.hit('t:rs2'); end loop; -- bloqueado
  perform public.kosmos_auth_gate('reset', null, '{"keys":["t:rs1","t:rs2"]}');
  assert not exists (select 1 from public.kosmos_auth_throttle where key = 't:rs1');
  assert exists (select 1 from public.kosmos_auth_throttle where key = 't:rs2' and blocked_until > now());
  assert pg_temp.hit('t:rs2'), 'sigue bloqueado tras el reset';

  -- Los strikes se anulan tras 24 h de inactividad.
  insert into public.kosmos_auth_throttle(key, window_start, strikes, updated_at) values ('t:decay', now() - interval '2 days', 5, now() - interval '2 days');
  perform pg_temp.hit('t:decay', 1); perform pg_temp.hit('t:decay', 1);
  select * into row_ from public.kosmos_auth_throttle where key = 't:decay';
  assert row_.strikes = 1 and row_.blocked_until <= clock_timestamp() + interval '15 minutes', 'strikes antiguos no cuentan';

  -- Limpieza: borra inactivos (>1 día) y conserva activos y bloqueados.
  insert into public.kosmos_auth_throttle(key, window_start, updated_at) values ('t:old', now() - interval '3 days', now() - interval '3 days');
  insert into public.kosmos_auth_throttle(key, window_start, updated_at, blocked_until) values ('t:old-blocked', now() - interval '3 days', now() - interval '3 days', now() + interval '1 hour');
  perform public.kosmos_auth_gate('cleanup');
  assert not exists (select 1 from public.kosmos_auth_throttle where key = 't:old');
  assert exists (select 1 from public.kosmos_auth_throttle where key = 't:old-blocked'), 'la limpieza no debe borrar bloqueados';
  assert exists (select 1 from public.kosmos_auth_throttle where key = 't:basic');
  -- reset con force (solo tras demostrar control del correo) sí levanta un bloqueo vigente.
  perform public.kosmos_auth_gate('reset', null, '{"keys":["t:old-blocked"],"force":true}');
  assert not exists (select 1 from public.kosmos_auth_throttle where key = 't:old-blocked');
  perform public.kosmos_auth_gate('reset', null, '{"keys":["t:basic"],"force":false}');
  assert exists (select 1 from public.kosmos_auth_throttle where key = 't:basic'), 'force=false respeta el bloqueo';

  -- La limpieza solo borra lo inactivo desde hace más de un día: una fila de hace 2 horas sobrevive.
  insert into public.kosmos_auth_throttle(key, window_start, updated_at) values ('t:reciente', now() - interval '2 hours', now() - interval '2 hours');
  perform public.kosmos_auth_gate('cleanup');
  assert exists (select 1 from public.kosmos_auth_throttle where key = 't:reciente'), 'la limpieza borró una fila reciente';

  -- Limpieza oportunista: 300 filas viejas y 1500 intentos con claves nuevas (probabilidad de no limpiar nunca: 0,99^1500 ≈ 3e-7).
  insert into public.kosmos_auth_throttle(key, window_start, updated_at)
    select 't:viejo:' || g, now() - interval '3 days', now() - interval '3 days' from generate_series(1, 300) g;
  for i in 1..1500 loop perform pg_temp.hit('t:op:' || i); end loop;
  assert (select count(*) from public.kosmos_auth_throttle where key like 't:viejo:%') < 300, 'la limpieza oportunista no corre';

  -- Varios cubos a la vez: se incrementan todos y cualquiera que se pase bloquea la llamada.
  for i in 1..3 loop
    assert not (public.kosmos_auth_gate('hit', null, jsonb_build_object('buckets', jsonb_build_array(
      jsonb_build_object('key','t:m:ip','max',20,'window_s',900,'block_s',900,'cap_s',3600),
      jsonb_build_object('key','t:m:acct','max',20,'window_s',3600,'block_s',900,'cap_s',3600),
      jsonb_build_object('key','t:m:pair','max',3,'window_s',900,'block_s',900,'cap_s',3600))))->>'blocked')::boolean;
  end loop;
  assert (public.kosmos_auth_gate('hit', null, jsonb_build_object('buckets', jsonb_build_array(
      jsonb_build_object('key','t:m:ip','max',20,'window_s',900,'block_s',900,'cap_s',3600),
      jsonb_build_object('key','t:m:pair','max',3,'window_s',900,'block_s',900,'cap_s',3600))))->>'blocked')::boolean;
  assert (select hits from public.kosmos_auth_throttle where key = 't:m:ip') = 4;

  assert not pg_temp.hit('t:limites', 1000, 86400, 86400, 86400), 'los límites máximos válidos deben aceptarse';
  -- Negativa: entradas inválidas fallan (la app falla cerrado), no devuelven «permitido».
  foreach k in array array['{}', '{"buckets":[]}', '{"buckets":"x"}',
    '{"buckets":[{"key":"a","max":0,"window_s":1,"block_s":1,"cap_s":1}]}',
    '{"buckets":[{"key":"a","max":1,"window_s":1,"block_s":5,"cap_s":1}]}',
    '{"buckets":[{"key":"a","max":1,"window_s":1,"block_s":1,"cap_s":999999}]}',
    '{"buckets":[{"max":1,"window_s":1,"block_s":1,"cap_s":1}]}',
    '{"buckets":[{"key":"a","max":1001,"window_s":1,"block_s":1,"cap_s":1}]}',
    '{"buckets":[{"key":"a","max":1,"window_s":86401,"block_s":1,"cap_s":1}]}',
    '{"buckets":[{"key":"a","max":1,"window_s":1,"block_s":86401,"cap_s":86401}]}',
    '{"buckets":[{"key":"b1","max":1,"window_s":1,"block_s":1,"cap_s":1},{"key":"b2","max":1,"window_s":1,"block_s":1,"cap_s":1},{"key":"b3","max":1,"window_s":1,"block_s":1,"cap_s":1},{"key":"b4","max":1,"window_s":1,"block_s":1,"cap_s":1},{"key":"b5","max":1,"window_s":1,"block_s":1,"cap_s":1},{"key":"b6","max":1,"window_s":1,"block_s":1,"cap_s":1},{"key":"b7","max":1,"window_s":1,"block_s":1,"cap_s":1}]}',
    '{"buckets":[{"key":"a","max":1,"window_s":1,"block_s":1,"cap_s":1},{"key":"a","max":1,"window_s":1,"block_s":1,"cap_s":1}]}'] loop
    failed := false;
    begin perform public.kosmos_auth_gate('hit', null, k::jsonb); exception when others then failed := true; end;
    assert failed, 'debía fallar: ' || k;
  end loop;
  failed := false;
  begin perform public.kosmos_auth_gate('nada'); exception when others then failed := true; end;
  assert failed, 'operación desconocida debía fallar';
end $$;

-- anon y authenticated no pueden tocar la tabla ni la función (permission denied).
reset role; set role postgres; -- salir de service_role para cambiar a los roles de cliente
do $$
declare r text;
begin
  assert not has_table_privilege('anon', 'public.kosmos_auth_throttle', 'SELECT');
  assert not has_table_privilege('authenticated', 'public.kosmos_auth_throttle', 'INSERT');
  assert not has_function_privilege('anon', 'public.kosmos_auth_gate(text,uuid,jsonb)', 'EXECUTE');
  assert not has_function_privilege('authenticated', 'public.kosmos_auth_gate(text,uuid,jsonb)', 'EXECUTE');
  assert has_function_privilege('service_role', 'public.kosmos_auth_gate(text,uuid,jsonb)', 'EXECUTE');
  assert not has_table_privilege('anon', 'public.kosmos_auth_throttle', 'INSERT, UPDATE, DELETE');
  assert not has_table_privilege('authenticated', 'public.kosmos_auth_throttle', 'SELECT, INSERT, UPDATE, DELETE');
  -- Catálogo: RLS activa, política restrictiva, función sin SECURITY DEFINER y con search_path fijo.
  assert (select relrowsecurity from pg_class where oid = 'public.kosmos_auth_throttle'::regclass), 'falta RLS';
  assert exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'kosmos_auth_throttle'
    and policyname = 'deny_all_clients' and permissive = 'RESTRICTIVE' and qual = 'false'), 'falta la política restrictiva';
  assert not (select prosecdef from pg_proc where oid = 'public.kosmos_auth_gate(text,uuid,jsonb)'::regprocedure), 'SECURITY DEFINER';
  assert exists (select 1 from pg_proc where oid = 'public.kosmos_auth_gate(text,uuid,jsonb)'::regprocedure
    and proconfig::text like '%search_path=pg_catalog, public, pg_temp%'), 'falta search_path';
  -- Aun con un GRANT por error, RLS deja a los clientes sin filas (la tabla ya tiene filas de las pruebas anteriores).
  assert (select count(*) from public.kosmos_auth_throttle) > 0;
  grant select, insert, update, delete on public.kosmos_auth_throttle to anon, authenticated;
  foreach r in array array['anon', 'authenticated'] loop
    execute format('set local role %I', r);
    assert (select count(*) from public.kosmos_auth_throttle) = 0, 'RLS no oculta filas a ' || r;
    begin insert into public.kosmos_auth_throttle(key, window_start) values ('x:' || r, now()); assert false, r || ' pudo insertar';
    exception when insufficient_privilege or check_violation then null; end;
    reset role; set local role postgres;
  end loop;
  revoke all on public.kosmos_auth_throttle from anon, authenticated;
  foreach r in array array['anon', 'authenticated'] loop
    execute format('set local role %I', r);
    begin perform count(*) from public.kosmos_auth_throttle; assert false, 'tabla legible por ' || r;
    exception when insufficient_privilege then null; end;
    begin perform public.kosmos_auth_gate('hit', null, '{"buckets":[{"key":"x","max":1,"window_s":1,"block_s":1,"cap_s":1}]}');
      assert false, 'función ejecutable por ' || r;
    exception when insufficient_privilege then null; end;
    reset role; set local role postgres;
  end loop;
end $$;
