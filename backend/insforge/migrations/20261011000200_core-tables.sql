-- Fase 02.1 · 0002 · Entidades simples (CRUD directo con RLS).
-- Importes: bigint en unidades menores, acotados a ±10^12 (MAX_MINOR del dominio). Sin saldos derivados.
-- PK (user_id, id): un UUID repetido entre usuarios no revela nada y permite FK compuestas que impiden referencias cruzadas.

create table public.accounts (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id uuid not null,
  name text not null check (name = btrim(name) and char_length(name) between 1 and 60),
  type text not null check (type in ('cash', 'bank', 'wallet', 'savings')),
  currency text not null check (currency in ('USD', 'VES', 'USDT')),
  opening_balance bigint not null check (opening_balance between -1000000000000 and 1000000000000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  row_version bigint not null default 1,
  primary key (user_id, id)
);

create table public.categories (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id uuid not null,
  name text not null check (name = btrim(name) and char_length(name) between 1 and 60),
  kind text not null check (kind in ('income', 'expense')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  row_version bigint not null default 1,
  primary key (user_id, id)
);
-- Regla del dominio «Esa categoría ya existe» (mismo tipo, nombre sin distinguir mayúsculas).
create unique index categories_name_uq on public.categories (user_id, kind, lower(name));

create table public.investments (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id uuid not null,
  name text not null check (name = btrim(name) and char_length(name) between 1 and 60),
  kind text not null check (kind in ('stock', 'etf', 'crypto', 'other')),
  currency text not null check (currency in ('USD', 'VES', 'USDT')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  row_version bigint not null default 1,
  primary key (user_id, id)
  -- Sin current_value: se deriva de la última valoración.
);

create table public.budgets (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id uuid not null,
  category_id uuid not null,
  currency text not null check (currency in ('USD', 'VES', 'USDT')),
  "limit" bigint not null check ("limit" between 1 and 1000000000000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  row_version bigint not null default 1,
  primary key (user_id, id),
  unique (user_id, category_id, currency),
  foreign key (user_id, category_id) references public.categories (user_id, id) on delete restrict
);

create table public.user_settings (
  user_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  main_currency text not null default 'USD' check (main_currency in ('USD', 'VES', 'USDT')),
  hide_amounts boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
