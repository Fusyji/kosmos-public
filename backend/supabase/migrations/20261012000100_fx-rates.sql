-- Fase BCV 02 · fx_rates: historico de tasas de referencia USD/VES.
-- SOLO LOCAL en esta fase: no aplicar en InsForge Cloud sin autorizacion.
-- Tasa exacta NUMERIC(30,12) (hasta 12 decimales; el dominio usa 8).
-- Jamas FLOAT/DOUBLE: la precision financiera no es negociable.
-- Correcciones oficiales: UPDATE de rate + correction_note + corrected_at
-- mediante procedimiento privado del operador (trazabilidad: recorded_at
-- original intacto). Nunca DELETE silencioso.
-- effective_date admite futuro legitimo (proxima vigencia publicada).

create table public.fx_rates (
  id uuid not null primary key,
  base_currency text not null check (base_currency in ('USD')),
  quote_currency text not null check (quote_currency in ('VES')),
  rate numeric(30, 12) not null check (rate > 0),
  effective_date date not null,
  published_at timestamptz,
  recorded_at timestamptz not null default now(),
  source text not null check (char_length(source) between 1 and 120),
  source_url text,
  verification_method text not null check (verification_method in ('manual-operador', 'automatico-verificado')),
  correction_note text,
  corrected_at timestamptz,
  unique (base_currency, quote_currency, effective_date)
);
create index fx_rates_pair_date_idx on public.fx_rates (base_currency, quote_currency, effective_date desc);

alter table public.fx_rates enable row level security;

-- Referencia publica compartida: lectura autenticada, NINGUNA escritura directa.
revoke all on table public.fx_rates from public, anon, authenticated;
grant select on public.fx_rates to authenticated;
create policy fx_rates_select on public.fx_rates
  for select to authenticated using (true);
