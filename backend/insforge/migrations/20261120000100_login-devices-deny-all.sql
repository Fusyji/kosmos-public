-- Asesor de Supabase (20/11/2026): kosmos_login_devices tenía RLS sin ninguna política. Ya estaba denegada (sin grants
-- para anon/authenticated); la política restrictiva solo hace explícita la intención, como en 20261113000100. Idempotente.
drop policy if exists deny_all_clients on public.kosmos_login_devices;
create policy deny_all_clients on public.kosmos_login_devices
  as restrictive for all to anon, authenticated using (false) with check (false);
