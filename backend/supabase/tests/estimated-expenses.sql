-- Solo PostgreSQL desechable: ejercita el pago contra el libro mayor real.
create role anon;
create role authenticated;
create role postgres bypassrls createrole; create role service_role bypassrls;
create schema extensions; create extension pgcrypto schema extensions;
grant usage on schema extensions to postgres, service_role, anon, authenticated;
create schema auth;
create table auth.users(id uuid primary key, is_anonymous boolean not null default false);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
grant usage on schema auth to authenticated, postgres;
grant select, references on auth.users to postgres;
grant create, usage on schema public to postgres;
insert into auth.users(id) values ('00000000-0000-4000-8000-000000000001'), ('00000000-0000-4000-8000-000000000002');
set role postgres;
\ir ../migrations/20261011000100_harden-default-privileges.sql
\ir ../migrations/20261011000200_core-tables.sql
\ir ../migrations/20261011000300_ledger-tables.sql
\ir ../migrations/20261011000400_integrity-triggers.sql
\ir ../migrations/20261011000500_access-control.sql
\ir ../migrations/20261011000600_rpc-functions.sql
\ir ../migrations/20261012000100_fx-rates.sql
\ir ../migrations/20261012000200_fx-corrections.sql
\ir ../migrations/20261013000100_fx-provider-tercero.sql
\ir ../migrations/20261013000200_fx-insert-rate-rpc.sql
\ir ../migrations/20261014000100_transactions-rate-traceability.sql
\ir ../migrations/20261015000100_transactions-rate-fx-reference.sql
\ir ../migrations/20261015165500_transactions-transfer-fee.sql
\ir ../migrations/20261028000100_kosmos-security.sql
\ir ../migrations/20261028000200_security-database-gates.sql
\ir ../migrations/20261028000300_pending-income.sql
\ir ../migrations/20261028000400_estimated-expenses.sql
\ir ../migrations/20261028000500_account-balance-adjustments.sql
\ir ../migrations/20261126000100_reset-my-data.sql

insert into public.accounts(user_id,id,name,type,currency,opening_balance)
values ('00000000-0000-4000-8000-000000000001','70000000-0000-4000-8000-000000000001','Banco','bank','USD',10000);
insert into public.accounts(user_id,id,name,type,currency,opening_balance)
values ('00000000-0000-4000-8000-000000000001','70000000-0000-4000-8000-000000000002','Banco VES','bank','VES',10000);
insert into public.categories(user_id,id,name,kind)
values ('00000000-0000-4000-8000-000000000001','50000000-0000-4000-8000-000000000001','Servicios','expense');
select public.kosmos_security('create_session', '00000000-0000-4000-8000-000000000001', jsonb_build_object(
  'token_hash', encode(sha256(convert_to('browser-proof', 'UTF8')), 'hex'), 'user_agent', 'test'));
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000001', false);
select set_config('request.headers', '{"x-kosmos-session":"browser-proof"}', false);
insert into public.estimated_expenses(id,name,kind,month,day,amount,currency,category_id)
values ('60000000-0000-4000-8000-000000000001','Internet','fixed','2026-10',31,1000,'USD','50000000-0000-4000-8000-000000000001');
do $$ begin
  perform public.pay_estimated_expense('60000000-0000-4000-8000-000000000001','2026-11','70000000-0000-4000-8000-000000000001',current_date::text,'1000','80000000-0000-4000-8000-000000000001');
  perform public.pay_estimated_expense('60000000-0000-4000-8000-000000000001','2026-11','70000000-0000-4000-8000-000000000001',current_date::text,'1000','80000000-0000-4000-8000-000000000002');
  assert (select count(*) from public.transactions) = 1;
  assert (select id from public.transactions) = 'eca00988-7e67-599b-b46f-219c8b9c1133';
  assert (select amount from public.transactions) = 1000;
  begin
    perform public.pay_estimated_expense('60000000-0000-4000-8000-000000000001','2026-12','70000000-0000-4000-8000-000000000002',current_date::text,'1000','80000000-0000-4000-8000-000000000004');
    raise exception 'Pago con moneda incompatible aceptado';
  exception when raise_exception then
    if sqlerrm <> 'validation' then raise; end if;
  end;
  assert (select count(*) from public.transactions) = 1;
  perform public.set_account_balance('70000000-0000-4000-8000-000000000001','5000','90000000-0000-4000-8000-000000000001');
  perform public.set_account_balance('70000000-0000-4000-8000-000000000001','5000','90000000-0000-4000-8000-000000000001');
  assert (select count(*) from public.account_balance_adjustments) = 1;
  assert (select amount from public.account_balance_adjustments) = -4000;
  assert (public.get_snapshot()->'balanceAdjustments'->0->>'target') = '5000';
end $$;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000002', false);
do $$ begin
  assert (select count(*) from public.estimated_expenses) = 0;
  begin
    perform public.pay_estimated_expense('60000000-0000-4000-8000-000000000001','2026-11','70000000-0000-4000-8000-000000000001',current_date::text,'1000','80000000-0000-4000-8000-000000000003');
    raise exception 'Pago de otro usuario aceptado';
  exception when raise_exception then
    if sqlerrm <> 'not_found' then raise; end if;
  end;
end $$;
-- Borrar mis datos: otro usuario no afecta al primero; el propio queda vacío.
set role service_role;
select public.kosmos_security('create_session', '00000000-0000-4000-8000-000000000002', jsonb_build_object(
  'token_hash', encode(sha256(convert_to('browser-proof-2', 'UTF8')), 'hex'), 'user_agent', 'test'));
set role authenticated;
select set_config('request.headers', '{"x-kosmos-session":"browser-proof-2"}', false);
select public.reset_my_data();
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000001', false);
do $$ begin
  begin
    perform public.reset_my_data(); -- sesión de Kosmos de otro usuario
    raise exception 'Borrado sin sesión propia aceptado';
  exception when insufficient_privilege then null;
  end;
end $$;
select set_config('request.headers', '{"x-kosmos-session":"browser-proof"}', false);
do $$ begin
  assert (select count(*) from public.transactions) = 1;
  assert (select count(*) from public.accounts) = 2;
  perform public.reset_my_data();
  assert (select count(*) from public.transactions) = 0;
  assert (select count(*) from public.accounts) = 0;
  assert (select count(*) from public.categories) = 0;
  assert (select count(*) from public.estimated_expenses) = 0;
  assert (select count(*) from public.account_balance_adjustments) = 0;
  assert (select count(*) from public.ledger_revisions) = 0;
end $$;
select 'Estimated expense integration checks passed' as result;
