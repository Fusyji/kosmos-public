-- Fase 02.1 · 0003 · Libro mayor (solo lectura directa; escritura únicamente por RPC).
-- Cantidades de activo: bigint en unidades atómicas de 10^-8, máximo 10^15 (MAX_QTY del dominio), nunca numeric/float.

create table public.transactions (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id uuid not null, -- UUID v4 generado en el cliente (newId): también es clave de idempotencia
  type text not null check (type in ('income', 'expense', 'transfer', 'investment', 'divestment')),
  date date not null,
  amount bigint not null check (amount between 1 and 1000000000000),
  account_id uuid not null,
  to_account_id uuid,
  to_amount bigint check (to_amount between 1 and 1000000000000),
  category_id uuid,
  investment_id uuid,
  quantity bigint check (quantity between 1 and 1000000000000000),
  closes_position boolean not null default false,
  description text check (description is null or char_length(description) between 1 and 200),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  row_version bigint not null default 1,
  primary key (user_id, id),
  foreign key (user_id, account_id) references public.accounts (user_id, id) on delete restrict,
  foreign key (user_id, to_account_id) references public.accounts (user_id, id) on delete restrict, -- MATCH SIMPLE: NULL no se comprueba
  foreign key (user_id, category_id) references public.categories (user_id, id) on delete restrict,
  foreign key (user_id, investment_id) references public.investments (user_id, id) on delete restrict,
  -- Réplica exacta de transactionSchema.superRefine (forma por tipo).
  constraint transactions_shape check (
    (type = 'transfer' and to_account_id is not null and to_account_id <> account_id and to_amount is not null
      and category_id is null and investment_id is null and quantity is null and not closes_position)
    or (type in ('investment', 'divestment') and investment_id is not null and category_id is null
      and to_account_id is null and to_amount is null and (type = 'divestment' or not closes_position))
    or (type in ('income', 'expense') and category_id is not null and investment_id is null and quantity is null
      and to_account_id is null and to_amount is null and not closes_position)
  )
);
-- Listados, periodos y orden «último registrado primero» (created_at desempata el mismo día).
create index transactions_list_idx on public.transactions (user_id, date, created_at, id);
-- Reproducción de posiciones y bloqueo/validación por inversión.
create index transactions_inv_idx on public.transactions (user_id, investment_id, date) where investment_id is not null;
-- FK RESTRICT al borrar cuentas/categorías y guardas «tiene movimientos».
create index transactions_acct_idx on public.transactions (user_id, account_id);
create index transactions_to_acct_idx on public.transactions (user_id, to_account_id) where to_account_id is not null;
create index transactions_cat_idx on public.transactions (user_id, category_id) where category_id is not null;

create table public.valuations (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id uuid not null default gen_random_uuid(),
  investment_id uuid not null,
  date date not null,
  value bigint not null check (value between 0 and 1000000000000), -- valor ABSOLUTO de la posición en `date`
  recorded_at timestamptz not null default now(), -- auditoría: NO decide la inclusión
  review_needed_at timestamptz, -- lo fija la RPC al confirmar una edición histórica
  primary key (user_id, id),
  unique (user_id, investment_id, date), -- una por día; la del mismo día sustituye
  foreign key (user_id, investment_id) references public.investments (user_id, id) on delete cascade
);

-- Instantánea explícita: equivale a Valuation.includedTxIds del dominio.
create table public.valuation_transactions (
  user_id uuid not null,
  valuation_id uuid not null,
  transaction_id uuid not null,
  primary key (user_id, valuation_id, transaction_id),
  foreign key (user_id, valuation_id) references public.valuations (user_id, id) on delete cascade,
  foreign key (user_id, transaction_id) references public.transactions (user_id, id) on delete cascade
);
create index valuation_transactions_tx_idx on public.valuation_transactions (user_id, transaction_id);

-- Historial append-only de movimientos y valoraciones (incluye la valoración sustituida el mismo día).
create table public.ledger_revisions (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  entity text not null check (entity in ('transaction', 'valuation')),
  entity_id uuid not null, -- sin FK: sobrevive al borrado
  action text not null check (action in ('create', 'update', 'delete', 'replace')),
  before jsonb,
  after jsonb, -- importes como texto
  affected_valuation_ids uuid[] not null default '{}',
  request_id uuid,
  recorded_at timestamptz not null default now()
);
create index ledger_revisions_entity_idx on public.ledger_revisions (user_id, entity, entity_id, id);

-- Idempotencia de las RPC. `fingerprint` detecta la reutilización de un request_id con otra petición.
create table public.request_log (
  user_id uuid not null references auth.users (id) on delete cascade,
  request_id uuid not null,
  op text not null,
  fingerprint text not null,
  result jsonb not null,
  created_at timestamptz not null default now(),
  primary key (user_id, request_id)
);
create index request_log_age_idx on public.request_log (created_at);
