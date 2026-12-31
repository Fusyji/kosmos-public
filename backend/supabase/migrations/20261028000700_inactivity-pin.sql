-- PIN individual: bcrypt en PostgreSQL y control por sesión, sin almacenar el PIN en el navegador.
alter table public.kosmos_security_profiles add column pin_hash text;
alter table public.kosmos_security_profiles add column pin_attempts integer not null default 0;
alter table public.kosmos_security_profiles add column pin_blocked_until timestamptz;
alter table public.kosmos_sessions add column pin_last_activity timestamptz not null default now();

create function public.kosmos_pin(operation text, subject uuid, payload jsonb default '{}')
returns jsonb language plpgsql set search_path = pg_catalog, public, pg_temp as $$
declare
  profile public.kosmos_security_profiles;
  sess public.kosmos_sessions;
  pin text := payload->>'pin';
  token text := payload->>'token_hash';
  is_locked boolean;
begin
  if token is null or token !~ '^[a-f0-9]{64}$' then return jsonb_build_object('valid', false); end if;
  select * into sess from public.kosmos_sessions where token_hash = token and revoked_at is null and expires_at > now();
  if not found or (subject is not null and sess.user_id <> subject) then return jsonb_build_object('valid', false); end if;
  if operation = 'status' then
    select * into profile from public.kosmos_security_profiles where user_id = sess.user_id;
    if not found then return jsonb_build_object('valid', false); end if;
    if sess.last_seen_at < now() - interval '5 minutes' then
      update public.kosmos_sessions set last_seen_at = now() where id = sess.id and last_seen_at < now() - interval '5 minutes';
    end if;
    return jsonb_build_object('valid', true, 'user_id', sess.user_id, 'enabled', profile.pin_hash is not null,
      'locked', profile.pin_hash is not null and sess.pin_last_activity <= now() - interval '10 minutes',
      'remaining_ms', greatest(0, floor(extract(epoch from (sess.pin_last_activity + interval '10 minutes' - now())) * 1000))::integer);
  end if;
  select * into profile from public.kosmos_security_profiles where user_id = sess.user_id for update;
  if not found then return jsonb_build_object('valid', false); end if;
  select * into sess from public.kosmos_sessions where id = sess.id and revoked_at is null and expires_at > now() for update;
  if not found then return jsonb_build_object('valid', false); end if;
  is_locked := profile.pin_hash is not null and sess.pin_last_activity <= now() - interval '10 minutes';
  if operation = 'activity' then
    if not is_locked and profile.pin_hash is not null then update public.kosmos_sessions set pin_last_activity = now() where id = sess.id; end if;
    return jsonb_build_object('valid', true, 'enabled', profile.pin_hash is not null, 'locked', is_locked);
  elsif operation = 'enable' then
    if is_locked or pin is null or pin !~ '^[0-9]{6}$' then return jsonb_build_object('valid', false); end if;
    update public.kosmos_security_profiles set pin_hash = extensions.crypt(pin, extensions.gen_salt('bf', 10)), pin_attempts = 0, pin_blocked_until = null where user_id = sess.user_id;
    update public.kosmos_sessions set pin_last_activity = now() where user_id = sess.user_id and revoked_at is null;
    return jsonb_build_object('valid', true);
  elsif operation = 'disable' then
    if is_locked then return jsonb_build_object('valid', false); end if;
    update public.kosmos_security_profiles set pin_hash = null, pin_attempts = 0, pin_blocked_until = null where user_id = sess.user_id;
    return jsonb_build_object('valid', true);
  elsif operation = 'unlock' then
    if profile.pin_hash is null or pin is null or pin !~ '^[0-9]{6}$' then return jsonb_build_object('valid', false); end if;
    if profile.pin_blocked_until > now() then return jsonb_build_object('valid', false, 'blocked', true); end if;
    if extensions.crypt(pin, profile.pin_hash) <> profile.pin_hash then
      update public.kosmos_security_profiles set pin_attempts = case when pin_blocked_until is not null then 1 else pin_attempts + 1 end,
        pin_blocked_until = case when pin_blocked_until is null and pin_attempts >= 4 then now() + interval '15 minutes' else null end
        where user_id = sess.user_id;
      return jsonb_build_object('valid', false);
    end if;
    update public.kosmos_security_profiles set pin_attempts = 0, pin_blocked_until = null where user_id = sess.user_id;
    update public.kosmos_sessions set pin_last_activity = now() where id = sess.id;
    return jsonb_build_object('valid', true);
  end if;
  raise exception 'Unknown PIN operation';
end;
$$;
revoke all on function public.kosmos_pin(text, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.kosmos_pin(text, uuid, jsonb) to service_role;

-- Conserva la compatibilidad de cuentas antiguas hasta desplegar la migración que elimina esa excepción.
create or replace function public.kosmos_session_allowed() returns boolean
language sql stable security definer set search_path = pg_catalog, public, pg_temp as $$
  select not exists (select 1 from public.kosmos_security_profiles p where p.user_id = auth.uid())
    or exists (
      select 1 from public.kosmos_sessions s join public.kosmos_security_profiles p on p.user_id = s.user_id
      where s.user_id = auth.uid() and s.revoked_at is null and s.expires_at > now()
        and (p.pin_hash is null or s.pin_last_activity > now() - interval '10 minutes')
        and s.token_hash = encode(sha256(convert_to(
          coalesce(nullif(current_setting('request.headers', true), '')::jsonb->>'x-kosmos-session', ''), 'UTF8')), 'hex')
    );
$$;
