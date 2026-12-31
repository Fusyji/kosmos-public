-- MULTIMONEDA ARS 01 · admite ARS en los catálogos ya existentes.
-- Cambio aditivo: no reescribe filas, no altera RLS/RPC/privilegios ni agrega tasas FX.
-- Aplicar únicamente en PostgreSQL local hasta autorización explícita del propietario.

alter table public.accounts drop constraint if exists accounts_currency_check;
alter table public.accounts add constraint accounts_currency_check
  check (currency in ('USD', 'VES', 'USDT', 'ARS'));

alter table public.investments drop constraint if exists investments_currency_check;
alter table public.investments add constraint investments_currency_check
  check (currency in ('USD', 'VES', 'USDT', 'ARS'));

alter table public.budgets drop constraint if exists budgets_currency_check;
alter table public.budgets add constraint budgets_currency_check
  check (currency in ('USD', 'VES', 'USDT', 'ARS'));

alter table public.user_settings drop constraint if exists user_settings_main_currency_check;
alter table public.user_settings add constraint user_settings_main_currency_check
  check (main_currency in ('USD', 'VES', 'USDT', 'ARS'));
