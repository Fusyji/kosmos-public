-- Ejecutar SOLO en una base PostgreSQL nueva y desechable, con psql -v ON_ERROR_STOP=1.
create role anon;
create role authenticated;
create role postgres bypassrls createrole; create role service_role bypassrls;
create schema extensions; create extension pgcrypto schema extensions;
grant usage on schema extensions to postgres, service_role, anon, authenticated;
create schema auth;
create table auth.users(id uuid primary key, is_anonymous boolean not null default false, encrypted_password text);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
grant usage on schema auth to authenticated;
grant select on auth.users to postgres;
grant usage on schema auth to service_role; grant select, update on auth.users to service_role; -- el test simula el cambio de contraseña del servicio de autenticación
grant usage on schema auth to postgres;
grant references, trigger, update on auth.users to postgres;
grant create, usage on schema public to postgres;
insert into auth.users(id) values ('00000000-0000-4000-8000-000000000001'), ('00000000-0000-4000-8000-000000000002');
set role postgres;
\ir ../migrations/20261028000100_kosmos-security.sql
do $$ declare t text; begin
  foreach t in array array['accounts', 'categories', 'investments', 'budgets', 'user_settings',
    'transactions', 'valuations', 'valuation_transactions', 'ledger_revisions'] loop
    execute format('create table public.%I(user_id uuid)', t);
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy own_rows on public.%I for all to authenticated using(user_id = auth.uid())', t);
    execute format('grant select on public.%I to authenticated', t);
  end loop;
end $$;
alter table public.categories add column id uuid, add column kind text, add unique (user_id, id);
alter table public.accounts add column id uuid, add column currency text;
grant update(kind) on public.categories to authenticated;
\ir ../migrations/20261028000200_security-database-gates.sql
\ir ../migrations/20261028000300_pending-income.sql
create function public.save_transaction(uuid, jsonb, text, uuid[], boolean) returns jsonb language sql as $$ select $2 $$;
\ir ../migrations/20261028000400_estimated-expenses.sql
\ir ../migrations/20261028000600_trusted-devices.sql
\ir ../migrations/20261028000700_inactivity-pin.sql
select public.kosmos_security('create_session', '00000000-0000-4000-8000-000000000001', '{"token_hash":"before-security-update","user_agent":"browser"}');
\ir ../migrations/20261028000800_require-kosmos-session.sql
\ir ../migrations/20261114000100_pin-lock-5-minutes.sql
\ir ../migrations/20261119000100_login-trusted-devices.sql
\ir ../migrations/20261120000100_login-devices-deny-all.sql

do $$
declare
  u uuid := '00000000-0000-4000-8000-000000000001';
  other_user uuid := '00000000-0000-4000-8000-000000000002';
  session_id text;
  response jsonb;
begin
  assert public.kosmos_security('validate_session', null, '{"token_hash":"before-security-update"}')->>'user_id' is null;
  assert not has_table_privilege('anon', 'public.kosmos_security_profiles', 'SELECT');
  assert not has_table_privilege('authenticated', 'public.kosmos_security_profiles', 'SELECT');
  assert not has_table_privilege('authenticated', 'public.kosmos_sessions', 'INSERT');
  assert not has_function_privilege('anon', 'public.kosmos_security(text,uuid,jsonb)', 'EXECUTE');
  assert not has_function_privilege('authenticated', 'public.kosmos_security(text,uuid,jsonb)', 'EXECUTE');
  perform set_config('request.jwt.claim.sub', u::text, true);
  assert not public.kosmos_session_allowed(); -- un JWT sin sesión de Kosmos nunca basta
  assert public.kosmos_security('create_session', u, '{"token_hash":"session-a","user_agent":"browser-a"}') = 'true';
  assert not public.kosmos_session_allowed(); -- un JWT por sí solo ya no permite acceder
  assert public.kosmos_security('create_session', u, '{"token_hash":"session-b","user_agent":"browser-b"}') = 'true';
  assert public.kosmos_security('validate_session', null, '{"token_hash":"session-a"}')->>'user_id' = u::text;
  response := public.kosmos_security('sessions', u, '{"current_hash":"session-a"}');
  assert jsonb_array_length(response) = 2;
  assert not (response->0 ? 'token_hash');
  session_id := (select id::text from public.kosmos_sessions where token_hash = 'session-b');
  perform public.kosmos_security('revoke', other_user, jsonb_build_object('id', session_id));
  assert public.kosmos_security('validate_session', null, '{"token_hash":"session-b"}')->>'user_id' = u::text;
  perform public.kosmos_security('revoke', u, jsonb_build_object('id', session_id));
  assert public.kosmos_security('validate_session', null, '{"token_hash":"session-b"}')->>'user_id' is null;
  perform public.kosmos_security('setup', u, '{"secret":"encrypted-secret"}');
  assert public.kosmos_security('enable', u, '{"secret":"wrong","step":99,"recovery_hashes":[],"current_hash":"session-a"}') = 'false';
  assert public.kosmos_security('enable', u, '{"secret":"encrypted-secret","step":99,"recovery_hashes":["recovery-hash"],"current_hash":"session-a"}') = 'true';
  assert public.kosmos_security('create_session', u, '{"token_hash":"bypass","user_agent":"attacker"}') = 'false';
  assert public.kosmos_security('consume', u, '{"secret":"encrypted-secret","step":99}') = 'false';
  assert public.kosmos_security('consume', u, '{"secret":"encrypted-secret","step":100}') = 'true';
  assert public.kosmos_security('consume', u, '{"secret":"encrypted-secret","step":100}') = 'false';
  assert public.kosmos_security('consume', u, '{"secret":"encrypted-secret","recovery_hash":"recovery-hash"}') = 'true';
  assert public.kosmos_security('consume', u, '{"secret":"encrypted-secret","recovery_hash":"recovery-hash"}') = 'false';
  for i in 1..8 loop
    response := public.kosmos_security('attempt', u);
    assert response->>'blocked' = 'false';
  end loop;
  assert public.kosmos_security('attempt', u)->>'blocked' = 'true';
  update public.kosmos_security_profiles set locked_until = now() - interval '1 minute' where user_id = u;
  assert public.kosmos_security('attempt', u)->>'blocked' = 'false';
  assert public.kosmos_security('create_session', u, '{"token_hash":"session-c","user_agent":"browser-c","factor_secret":"encrypted-secret"}') = 'true';
  perform public.kosmos_security('revoke', u, '{"others":true,"current_hash":"session-a"}');
  assert public.kosmos_security('validate_session', null, '{"token_hash":"session-c"}')->>'user_id' is null;
  assert public.kosmos_security('validate_session', null, '{"token_hash":"session-a"}')->>'user_id' = u::text;
  assert not has_function_privilege('authenticated', 'public.kosmos_device(text,uuid,jsonb)', 'EXECUTE');
  assert not has_table_privilege('authenticated', 'public.kosmos_trusted_devices', 'SELECT');
  assert public.kosmos_device('enroll', u, jsonb_build_object('token_hash', repeat('a',64), 'factor_secret', 'wrong')) = 'false';
  assert public.kosmos_device('enroll', u, jsonb_build_object('token_hash', repeat('a',64), 'factor_secret', 'encrypted-secret', 'user_agent', 'browser', 'ip', '127.0.0.1')) = 'true';
  assert public.kosmos_device('login', other_user, jsonb_build_object('token_hash', repeat('a',64), 'factor_secret', 'encrypted-secret', 'session_hash', repeat('b',64))) = 'false';
  assert public.kosmos_device('login', u, jsonb_build_object('token_hash', repeat('a',64), 'factor_secret', 'encrypted-secret', 'session_hash', repeat('b',64), 'user_agent', 'browser')) = 'true';
  assert public.kosmos_security('validate_session', null, jsonb_build_object('token_hash', repeat('b',64)))->>'user_id' = u::text;
  assert not (public.kosmos_device('list', u, jsonb_build_object('token_hash', repeat('a',64)))->0 ? 'token_hash');
  session_id := (public.kosmos_device('list', u, '{}')->0->>'id');
  perform public.kosmos_device('revoke', other_user, jsonb_build_object('id', session_id));
  assert jsonb_array_length(public.kosmos_device('list', u, '{}')) = 1;
  perform public.kosmos_device('revoke', u, jsonb_build_object('id', session_id));
  assert public.kosmos_device('login', u, jsonb_build_object('token_hash', repeat('a',64), 'factor_secret', 'encrypted-secret', 'session_hash', repeat('c',64))) = 'false';
  assert public.kosmos_device('enroll', u, jsonb_build_object('token_hash', repeat('d',64), 'factor_secret', 'encrypted-secret', 'user_agent', 'browser')) = 'true';
  update public.kosmos_security_profiles set secret = 'new-secret' where user_id = u;
  assert jsonb_array_length(public.kosmos_device('list', u, '{}')) = 0;
  update public.kosmos_security_profiles set secret = 'encrypted-secret' where user_id = u;
  assert not has_function_privilege('authenticated', 'public.kosmos_pin(text,uuid,jsonb)', 'EXECUTE');
  assert public.kosmos_security('create_session', u, jsonb_build_object('token_hash', encode(sha256(convert_to('pin-proof', 'UTF8')), 'hex'), 'factor_secret', 'encrypted-secret', 'user_agent', 'pin-browser')) = 'true';
  assert (public.kosmos_pin('enable', u, jsonb_build_object('token_hash', encode(sha256(convert_to('pin-proof', 'UTF8')), 'hex'), 'pin', '123456'))->>'valid')::boolean;
  assert (select pin_hash <> '123456' and pin_hash like '$2%' from public.kosmos_security_profiles where user_id = u);
  update public.kosmos_sessions set pin_last_activity = now() - interval '11 minutes' where token_hash = encode(sha256(convert_to('pin-proof', 'UTF8')), 'hex');
  assert (public.kosmos_pin('status', null, jsonb_build_object('token_hash', encode(sha256(convert_to('pin-proof', 'UTF8')), 'hex')))->>'locked')::boolean;
  assert (public.kosmos_pin('activity', u, jsonb_build_object('token_hash', encode(sha256(convert_to('pin-proof', 'UTF8')), 'hex')))->>'locked')::boolean;
  perform set_config('request.headers', '{"x-kosmos-session":"pin-proof"}', true);
  assert not public.kosmos_session_allowed();
  assert not (public.kosmos_pin('unlock', other_user, jsonb_build_object('token_hash', encode(sha256(convert_to('pin-proof', 'UTF8')), 'hex'), 'pin', '123456'))->>'valid')::boolean;
  for i in 1..5 loop
    assert not (public.kosmos_pin('unlock', u, jsonb_build_object('token_hash', encode(sha256(convert_to('pin-proof', 'UTF8')), 'hex'), 'pin', '000000'))->>'valid')::boolean;
  end loop;
  assert (public.kosmos_pin('unlock', u, jsonb_build_object('token_hash', encode(sha256(convert_to('pin-proof', 'UTF8')), 'hex'), 'pin', '123456'))->>'blocked')::boolean;
  update public.kosmos_security_profiles set pin_blocked_until = now() - interval '1 second' where user_id = u;
  assert (public.kosmos_pin('unlock', u, jsonb_build_object('token_hash', encode(sha256(convert_to('pin-proof', 'UTF8')), 'hex'), 'pin', '123456'))->>'valid')::boolean;
  assert public.kosmos_session_allowed();
  assert (public.kosmos_pin('lock', u, jsonb_build_object('token_hash', encode(sha256(convert_to('pin-proof', 'UTF8')), 'hex')))->>'valid')::boolean;
  assert not public.kosmos_session_allowed();
  assert (public.kosmos_pin('status', null, jsonb_build_object('token_hash', encode(sha256(convert_to('pin-proof', 'UTF8')), 'hex')))->>'locked')::boolean;
  assert (public.kosmos_pin('unlock', u, jsonb_build_object('token_hash', encode(sha256(convert_to('pin-proof', 'UTF8')), 'hex'), 'pin', '123456'))->>'valid')::boolean;
  assert public.kosmos_session_allowed();
  assert (public.kosmos_pin('disable', u, jsonb_build_object('token_hash', encode(sha256(convert_to('pin-proof', 'UTF8')), 'hex')))->>'valid')::boolean;
  update public.kosmos_sessions set expires_at = now() - interval '1 second' where token_hash = 'session-a';
  assert public.kosmos_security('validate_session', null, '{"token_hash":"session-a"}')->>'user_id' is null;
end;
$$;

-- Prueba real de RLS y del control de las RPC SECURITY DEFINER.
insert into public.accounts(user_id, id, currency) values ('00000000-0000-4000-8000-000000000001', '70000000-0000-4000-8000-000000000001', 'USD');
insert into public.categories(user_id, id, kind) values ('00000000-0000-4000-8000-000000000001', '50000000-0000-4000-8000-000000000001', 'expense');
select public.kosmos_security('create_session', '00000000-0000-4000-8000-000000000001', jsonb_build_object(
  'factor_secret', 'encrypted-secret', 'token_hash', encode(sha256(convert_to('browser-proof', 'UTF8')), 'hex'), 'user_agent', 'browser'));
reset role;
grant authenticated to postgres;
set role postgres;
create function public.test_definer_gate() returns uuid language sql security definer as $$ select public._require_user() $$;
grant execute on function public.test_definer_gate() to authenticated;
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000001', false);
do $$ begin
  assert (select count(*) from public.accounts) = 0;
  begin
    perform public.test_definer_gate();
    raise exception 'SECURITY DEFINER gate bypassed';
  exception when insufficient_privilege then null;
  end;
end $$;
select set_config('request.headers', '{"x-kosmos-session":"browser-proof"}', false);
do $$ begin
  assert (select count(*) from public.accounts) = 1;
  assert public.test_definer_gate() = '00000000-0000-4000-8000-000000000001'::uuid;
end $$;
insert into public.pending_income(id, name, currency, amount)
  values ('10000000-0000-4000-8000-000000000001', 'Préstamo', 'USD', 10000);
insert into public.pending_income_payments(id, pending_income_id, date, amount)
  values ('20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', '2026-11-05', 4000);
do $$ begin
  begin
    insert into public.pending_income_payments(id, pending_income_id, date, amount)
      values ('20000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000001', '2026-11-05', 6001);
    raise exception 'Abono superior al saldo aceptado';
  exception when check_violation then null;
  end;
  assert (select count(*) from public.pending_income_payments) = 1;
  assert jsonb_array_length(public.pending_income_snapshot()->'incomes') = 1;
  assert jsonb_array_length(public.pending_income_snapshot()->'payments') = 1;
end $$;
insert into public.estimated_expenses(id, name, kind, month, day, amount, currency, category_id)
  values ('60000000-0000-4000-8000-000000000001', 'Internet', 'fixed', '2026-11', 31, 1000, 'USD', '50000000-0000-4000-8000-000000000001');
do $$ begin
  assert public.pay_estimated_expense('60000000-0000-4000-8000-000000000001', '2026-11', '70000000-0000-4000-8000-000000000001', '2026-11-05', '1000', '80000000-0000-4000-8000-000000000001')->>'id' = 'eca00988-7e67-599b-b46f-219c8b9c1133';
  begin
    perform public.pay_estimated_expense('60000000-0000-4000-8000-000000000001', '2026-10', '70000000-0000-4000-8000-000000000001', '2026-11-05', '1000', '80000000-0000-4000-8000-000000000002');
    raise exception 'Pago de un mes anterior aceptado';
  exception when raise_exception then
    if sqlerrm <> 'validation' then raise; end if;
  end;
  begin
    update public.categories set kind = 'income' where id = '50000000-0000-4000-8000-000000000001';
    raise exception 'Cambio de tipo de categoría en uso aceptado';
  exception when check_violation then null;
  end;
end $$;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000002', false);
do $$ begin
  assert (select count(*) from public.accounts) = 0;
  assert (select count(*) from public.pending_income) = 0;
  assert (select count(*) from public.pending_income_payments) = 0;
  assert (select count(*) from public.estimated_expenses) = 0;
  assert jsonb_array_length(public.pending_income_snapshot()->'incomes') = 0;
end $$;
reset role;
update public.kosmos_sessions set revoked_at = now() where user_agent = 'browser';
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000001', false);
do $$ begin
  assert (select count(*) from public.accounts) = 0;
  begin
    perform public.test_definer_gate();
    raise exception 'Revocation bypassed';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;
set role service_role;
-- «Confiar en este dispositivo» (30 días, solo omite el código de correo).
do $$
declare
  u uuid := '00000000-0000-4000-8000-000000000001';
  other_user uuid := '00000000-0000-4000-8000-000000000002';
  device_id text;
begin
  assert not has_table_privilege('anon', 'public.kosmos_login_devices', 'SELECT');
  assert not has_table_privilege('authenticated', 'public.kosmos_login_devices', 'SELECT');
  assert exists (select 1 from pg_policies where tablename = 'kosmos_login_devices' and policyname = 'deny_all_clients');
  assert not has_function_privilege('authenticated', 'public.kosmos_login_device(text,uuid,jsonb)', 'EXECUTE');
  assert not has_function_privilege('anon', 'public.kosmos_login_device(text,uuid,jsonb)', 'EXECUTE');
  assert public.kosmos_login_device('enroll', u, '{"token_hash":"corto"}') = 'false';
  assert public.kosmos_login_device('verify', u, jsonb_build_object('token_hash', repeat('a',64))) = 'false'; -- desconocido
  assert public.kosmos_login_device('enroll', u, jsonb_build_object('token_hash', repeat('a',64), 'user_agent', 'browser', 'ip', '127.0.0.1')) = 'true';
  assert public.kosmos_login_device('verify', u, jsonb_build_object('token_hash', repeat('a',64), 'ip', '10.0.0.9')) = 'true';
  assert public.kosmos_login_device('verify', other_user, jsonb_build_object('token_hash', repeat('a',64))) = 'false'; -- no sirve para otra cuenta
  assert (select expires_at - created_at from public.kosmos_login_devices where user_id = u) = interval '30 days';
  assert (select last_ip from public.kosmos_login_devices where user_id = u) = '10.0.0.9';
  assert not (public.kosmos_login_device('list', u, jsonb_build_object('token_hash', repeat('a',64)))->0 ? 'token_hash');
  assert (public.kosmos_login_device('list', u, jsonb_build_object('token_hash', repeat('a',64)))->0->>'current') = 'true';
  -- Reemplazo del registro anterior del mismo navegador.
  assert public.kosmos_login_device('enroll', u, jsonb_build_object('token_hash', repeat('b',64), 'replace_hash', repeat('a',64))) = 'true';
  assert public.kosmos_login_device('verify', u, jsonb_build_object('token_hash', repeat('a',64))) = 'false';
  assert public.kosmos_login_device('verify', u, jsonb_build_object('token_hash', repeat('b',64))) = 'true';
  -- Caducado: deja de valer.
  update public.kosmos_login_devices set expires_at = now() - interval '1 second' where token_hash = repeat('b',64);
  assert public.kosmos_login_device('verify', u, jsonb_build_object('token_hash', repeat('b',64))) = 'false';
  assert jsonb_array_length(public.kosmos_login_device('list', u, '{}')) = 0;
  -- Máximo 10 por cuenta.
  for i in 1..12 loop
    perform public.kosmos_login_device('enroll', u, jsonb_build_object('token_hash', lpad(i::text, 64, '0')));
  end loop;
  assert (select count(*) from public.kosmos_login_devices where user_id = u) = 10;
  assert public.kosmos_login_device('verify', u, jsonb_build_object('token_hash', lpad('1', 64, '0'))) = 'false';
  assert public.kosmos_login_device('verify', u, jsonb_build_object('token_hash', lpad('12', 64, '0'))) = 'true';
  -- Revocar: solo la cuenta propietaria.
  device_id := (public.kosmos_login_device('list', u, '{}')->0->>'id');
  perform public.kosmos_login_device('revoke', other_user, jsonb_build_object('id', device_id));
  assert jsonb_array_length(public.kosmos_login_device('list', u, '{}')) = 10;
  perform public.kosmos_login_device('revoke', u, jsonb_build_object('id', device_id));
  assert jsonb_array_length(public.kosmos_login_device('list', u, '{}')) = 9;
  -- Cambiar la contraseña los elimina todos; otro cambio de la cuenta no.
  update auth.users set is_anonymous = false where id = u;
  assert (select count(*) from public.kosmos_login_devices where user_id = u) = 9;
  insert into public.kosmos_login_devices(user_id, token_hash, user_agent) values (other_user, repeat('c',64), 'otro');
  update auth.users set encrypted_password = 'nuevo-hash' where id = u;
  assert (select count(*) from public.kosmos_login_devices where user_id = u) = 0;
  assert (select count(*) from public.kosmos_login_devices where user_id = other_user) = 1;
end $$;
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000001', false);
select 'Security SQL checks passed' as result;
