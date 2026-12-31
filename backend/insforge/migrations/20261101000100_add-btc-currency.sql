-- MULTIMONEDA BTC 01 · admite BTC (8 decimales: 1 BTC = 100.000.000 unidades menores) en los catálogos.
-- Cambio aditivo, igual que ARS: no reescribe filas, no altera RLS/RPC/privilegios ni agrega tasas FX.
-- Los importes caben en el tope existente (10^12 unidades menores = 10.000 BTC por importe).

alter table public.accounts drop constraint if exists accounts_currency_check;
alter table public.accounts add constraint accounts_currency_check
  check (currency in ('USD', 'VES', 'USDT', 'ARS', 'BTC'));

alter table public.investments drop constraint if exists investments_currency_check;
alter table public.investments add constraint investments_currency_check
  check (currency in ('USD', 'VES', 'USDT', 'ARS', 'BTC'));

alter table public.budgets drop constraint if exists budgets_currency_check;
alter table public.budgets add constraint budgets_currency_check
  check (currency in ('USD', 'VES', 'USDT', 'ARS', 'BTC'));

alter table public.user_settings drop constraint if exists user_settings_main_currency_check;
alter table public.user_settings add constraint user_settings_main_currency_check
  check (main_currency in ('USD', 'VES', 'USDT', 'ARS', 'BTC'));
