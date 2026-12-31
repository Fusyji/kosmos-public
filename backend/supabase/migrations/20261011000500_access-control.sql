-- Fase 02.1 · 0005 · Privilegios SQL (qué operación/columna) + RLS (qué filas).
-- anon: NINGÚN privilegio. authenticated: solo sus filas; el libro mayor es de solo lectura directa.
-- user_id nunca entra en los GRANT de INSERT/UPDATE: lo fija DEFAULT auth.uid() y lo protege el trigger de inmutables.

revoke all on table public.accounts, public.categories, public.investments, public.budgets, public.user_settings,
  public.transactions, public.valuations, public.valuation_transactions, public.ledger_revisions, public.request_log
  from public, anon, authenticated;
revoke all on sequence public.ledger_revisions_id_seq from public, anon, authenticated;

-- ---------- Entidades simples: CRUD directo ----------
grant select, delete on public.accounts to authenticated;
grant insert (id, name, type, currency, opening_balance) on public.accounts to authenticated;
grant update (name, type, currency, opening_balance) on public.accounts to authenticated;

grant select, delete on public.categories to authenticated;
grant insert (id, name, kind) on public.categories to authenticated;
grant update (name, kind) on public.categories to authenticated;

grant select, delete on public.investments to authenticated;
grant insert (id, name, kind, currency) on public.investments to authenticated;
grant update (name, kind, currency) on public.investments to authenticated;

grant select, delete on public.budgets to authenticated;
grant insert (id, category_id, currency, "limit") on public.budgets to authenticated;
grant update ("limit") on public.budgets to authenticated;

grant select on public.user_settings to authenticated; -- sin DELETE
grant insert (main_currency, hide_amounts) on public.user_settings to authenticated;
grant update (main_currency, hide_amounts) on public.user_settings to authenticated;

-- ---------- Libro mayor: solo SELECT de lo propio; escritura exclusiva de las RPC ----------
grant select on public.transactions, public.valuations, public.valuation_transactions, public.ledger_revisions to authenticated;
-- request_log: ningún privilegio para clientes.

-- ---------- RLS ----------
alter table public.accounts enable row level security;
alter table public.categories enable row level security;
alter table public.investments enable row level security;
alter table public.budgets enable row level security;
alter table public.user_settings enable row level security;
alter table public.transactions enable row level security;
alter table public.valuations enable row level security;
alter table public.valuation_transactions enable row level security;
alter table public.ledger_revisions enable row level security;
alter table public.request_log enable row level security; -- sin políticas: denegado para todo rol sin BYPASSRLS

-- Una política por operación, solo para authenticated, con (select auth.uid()) evaluado una vez.
create policy accounts_select on public.accounts for select to authenticated using (user_id = (select auth.uid()));
create policy accounts_insert on public.accounts for insert to authenticated with check (user_id = (select auth.uid()));
create policy accounts_update on public.accounts for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy accounts_delete on public.accounts for delete to authenticated using (user_id = (select auth.uid()));

create policy categories_select on public.categories for select to authenticated using (user_id = (select auth.uid()));
create policy categories_insert on public.categories for insert to authenticated with check (user_id = (select auth.uid()));
create policy categories_update on public.categories for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy categories_delete on public.categories for delete to authenticated using (user_id = (select auth.uid()));

create policy investments_select on public.investments for select to authenticated using (user_id = (select auth.uid()));
create policy investments_insert on public.investments for insert to authenticated with check (user_id = (select auth.uid()));
create policy investments_update on public.investments for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy investments_delete on public.investments for delete to authenticated using (user_id = (select auth.uid()));

create policy budgets_select on public.budgets for select to authenticated using (user_id = (select auth.uid()));
create policy budgets_insert on public.budgets for insert to authenticated with check (user_id = (select auth.uid()));
create policy budgets_update on public.budgets for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy budgets_delete on public.budgets for delete to authenticated using (user_id = (select auth.uid()));

create policy user_settings_select on public.user_settings for select to authenticated using (user_id = (select auth.uid()));
create policy user_settings_insert on public.user_settings for insert to authenticated with check (user_id = (select auth.uid()));
create policy user_settings_update on public.user_settings for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

create policy transactions_select on public.transactions for select to authenticated using (user_id = (select auth.uid()));
create policy valuations_select on public.valuations for select to authenticated using (user_id = (select auth.uid()));
create policy valuation_transactions_select on public.valuation_transactions for select to authenticated using (user_id = (select auth.uid()));
create policy ledger_revisions_select on public.ledger_revisions for select to authenticated using (user_id = (select auth.uid()));
