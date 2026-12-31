-- Asesor de InsForge (13/11/2026) · YA APLICADO A MANO EN PRODUCCIÓN desde el Editor SQL.
-- Este archivo solo alinea el repo con producción; es idempotente.
-- No cambia el acceso efectivo: estas tablas ya no tenían grants para anon/authenticated
-- (sin política = denegado). Las políticas solo hacen explícita esa intención.
-- Las funciones SECURITY DEFINER acceden como dueñas (sin FORCE RLS) y no se ven afectadas.
-- NO se revocó EXECUTE de fx_insert_rate a authenticated: el cron la llama con ese rol.

drop policy if exists deny_all_clients on public.kosmos_security_profiles;
create policy deny_all_clients on public.kosmos_security_profiles
  as restrictive for all to anon, authenticated using (false) with check (false);

drop policy if exists deny_all_clients on public.request_log;
create policy deny_all_clients on public.request_log
  as restrictive for all to anon, authenticated using (false) with check (false);

drop policy if exists deny_all_clients on public.kosmos_sessions;
create policy deny_all_clients on public.kosmos_sessions
  as restrictive for all to anon, authenticated using (false) with check (false);

drop policy if exists deny_all_clients on public.fx_sync_identity;
create policy deny_all_clients on public.fx_sync_identity
  as restrictive for all to anon, authenticated using (false) with check (false);

drop policy if exists deny_all_clients on public.kosmos_trusted_devices;
create policy deny_all_clients on public.kosmos_trusted_devices
  as restrictive for all to anon, authenticated using (false) with check (false);

-- Ya eran TO authenticated en sus migraciones; se reafirma.
alter policy fx_rates_select on public.fx_rates to authenticated;
alter policy fx_rate_corrections_select on public.fx_rate_corrections to authenticated;

-- FK sin índice. En producción se creó con CONCURRENTLY.
create index if not exists transactions_rate_fx_rate_id_idx
  on public.transactions (rate_fx_rate_id);
