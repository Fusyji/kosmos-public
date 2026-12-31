-- Fase BCV 02.1 · Auditoria de correcciones de tasas.
-- SOLO LOCAL en esta fase: no aplicar en InsForge Cloud sin autorizacion.
-- Una correccion NUNCA sobrescribe sin dejar rastro: el procedimiento del
-- operador inserta aqui el valor anterior junto al nuevo (quien, cuando,
-- por que). La fila viva de fx_rates conserva recorded_at original.
-- Sin grants para anon/authenticated: solo el operador (via procedimiento
-- privado) escribe; los usuarios solo leen fx_rates.

create table public.fx_rate_corrections (
  id uuid not null primary key,
  rate_id uuid not null references public.fx_rates (id) on delete cascade,
  base_currency text not null,
  quote_currency text not null,
  effective_date date not null,
  old_rate numeric(30, 12) not null check (old_rate > 0),
  new_rate numeric(30, 12) not null check (new_rate > 0),
  corrected_at timestamptz not null default now(),
  corrected_by uuid,
  note text not null check (char_length(note) between 1 and 500)
);
create index fx_rate_corrections_rate_idx on public.fx_rate_corrections (rate_id, corrected_at);

alter table public.fx_rate_corrections enable row level security;

revoke all on table public.fx_rate_corrections from public, anon, authenticated;
grant select on public.fx_rate_corrections to authenticated;
create policy fx_rate_corrections_select on public.fx_rate_corrections
  for select to authenticated using (true);
