-- «Borrar mis datos»: vacía los datos financieros del usuario que llama y deja la cuenta como nueva.
-- No toca el acceso (auth.users, sesiones, PIN, dispositivos) ni las tasas de cambio compartidas.
-- DEFINER porque el libro mayor no admite escritura directa; _require_user exige la sesión de Kosmos.
create function public.reset_my_data() returns void
language plpgsql security definer set search_path = pg_catalog, public, pg_temp set lock_timeout = '5s' as $$
declare uid uuid := public._require_user();
begin
  -- Orden: primero lo que referencia, luego lo referenciado (varias FK son RESTRICT).
  delete from public.estimated_expenses where user_id = uid;
  delete from public.pending_income_payments where user_id = uid;
  delete from public.pending_income where user_id = uid;
  delete from public.account_balance_adjustments where user_id = uid;
  delete from public.valuation_transactions where user_id = uid;
  delete from public.valuations where user_id = uid;
  delete from public.transactions where user_id = uid;
  delete from public.ledger_revisions where user_id = uid;
  delete from public.request_log where user_id = uid;
  delete from public.budgets where user_id = uid;
  delete from public.investments where user_id = uid;
  delete from public.accounts where user_id = uid;
  delete from public.categories where user_id = uid;
  delete from public.user_settings where user_id = uid;
end;
$$;
revoke all on function public.reset_my_data() from public, anon, authenticated;
grant execute on function public.reset_my_data() to authenticated;
