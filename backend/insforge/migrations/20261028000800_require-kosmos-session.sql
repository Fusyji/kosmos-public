-- El acceso directo con contraseña tampoco debe evitar el OTP en cuentas nuevas.
create or replace function public.kosmos_session_allowed() returns boolean
language sql stable security definer set search_path = pg_catalog, public, pg_temp as $$
  select exists (
    select 1 from public.kosmos_sessions s join public.kosmos_security_profiles p on p.user_id = s.user_id
    where s.user_id = auth.uid() and s.revoked_at is null and s.expires_at > now()
      and (p.pin_hash is null or s.pin_last_activity > now() - interval '10 minutes')
      and s.token_hash = encode(sha256(convert_to(
        coalesce(nullif(current_setting('request.headers', true), '')::jsonb->>'x-kosmos-session', ''), 'UTF8')), 'hex')
  );
$$;

-- El cierre de las sesiones existentes fue solicitado antes de activar esta protección.
update public.kosmos_sessions set revoked_at = now()
where revoked_at is null and expires_at > now();
