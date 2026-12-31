-- También se exige la sesión de Kosmos en Postgres: un JWT obtenido solo con
-- contraseña en la API nativa de InsForge no puede saltarse MFA ni una revocación.
create function public.kosmos_session_allowed() returns boolean
language sql stable security definer set search_path = pg_catalog, public, pg_temp as $$
  select
    -- Las cuentas anteriores adoptan la protección al completar su primer acceso seguro.
    not exists (select 1 from public.kosmos_security_profiles p where p.user_id = auth.uid())
    or exists (
      select 1 from public.kosmos_sessions s
      where s.user_id = auth.uid() and s.revoked_at is null and s.expires_at > now()
        and s.token_hash = encode(sha256(convert_to(
          coalesce(nullif(current_setting('request.headers', true), '')::jsonb->>'x-kosmos-session', ''), 'UTF8')), 'hex')
    );
$$;
revoke all on function public.kosmos_session_allowed() from public, anon, authenticated;
grant execute on function public.kosmos_session_allowed() to authenticated;

do $$
declare table_name text;
begin
  foreach table_name in array array['accounts', 'categories', 'investments', 'budgets', 'user_settings',
    'transactions', 'valuations', 'valuation_transactions', 'ledger_revisions'] loop
    execute format('create policy kosmos_session_required on public.%I as restrictive for all to authenticated
      using ((select public.kosmos_session_allowed())) with check ((select public.kosmos_session_allowed()))', table_name);
  end loop;
end;
$$;

-- Las tres RPC de escritura SECURITY DEFINER ya llaman a este control común.
create or replace function public._require_user() returns uuid
language plpgsql stable security definer set search_path = pg_catalog, public, pg_temp as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null or not exists (select 1 from auth.users u where u.id = v_uid and not u.is_anonymous)
    or not public.kosmos_session_allowed() then
    raise exception using errcode = '42501', message = 'not_authenticated';
  end if;
  return v_uid;
end;
$$;
revoke all on function public._require_user() from public, anon, authenticated;
