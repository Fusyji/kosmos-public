-- Seguridad del BFF: ningún cliente anon/authenticated puede leer claves ni crear sesiones.
create table public.kosmos_security_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  secret text,
  pending_secret text,
  pending_expires_at timestamptz,
  recovery_hashes text[] not null default '{}',
  last_step bigint not null default -1,
  attempts integer not null default 0,
  locked_until timestamptz
);
create table public.kosmos_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  token_hash text not null unique,
  user_agent text not null,
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '30 days',
  revoked_at timestamptz
);
create index kosmos_sessions_user on public.kosmos_sessions(user_id);
alter table public.kosmos_security_profiles enable row level security;
alter table public.kosmos_sessions enable row level security;
revoke all on public.kosmos_security_profiles, public.kosmos_sessions from public, anon, authenticated;
grant all on public.kosmos_security_profiles, public.kosmos_sessions to project_admin;

create function public.kosmos_security(operation text, subject uuid, payload jsonb default '{}')
returns jsonb language plpgsql set search_path = pg_catalog, public, pg_temp as $$
declare
  profile public.kosmos_security_profiles;
  session_row public.kosmos_sessions;
  result jsonb;
begin
  if operation = 'validate_session' then
    select * into session_row from public.kosmos_sessions
      where token_hash = payload->>'token_hash' and revoked_at is null and expires_at > now();
    if found and session_row.last_seen_at < now() - interval '5 minutes' then
      update public.kosmos_sessions set last_seen_at = now() where id = session_row.id;
    end if;
    return jsonb_build_object('user_id', session_row.user_id);
  end if;
  if subject is null then raise exception 'Missing subject'; end if;
  insert into public.kosmos_security_profiles(user_id) values(subject) on conflict do nothing;
  select * into strict profile from public.kosmos_security_profiles where user_id = subject for update;

  if operation = 'profile' then return to_jsonb(profile); end if;
  if operation = 'attempt' then
    if profile.locked_until > now() then return jsonb_build_object('blocked', true); end if;
    update public.kosmos_security_profiles set
      attempts = case when locked_until is not null then 1 else attempts + 1 end,
      locked_until = case when locked_until is null and attempts >= 7 then now() + interval '15 minutes' else null end
      where user_id = subject;
    return to_jsonb(profile) || jsonb_build_object('blocked', false);
  end if;
  if operation = 'consume' then
    if profile.secret is null or profile.secret is distinct from payload->>'secret' then return 'false'::jsonb; end if;
    if payload ? 'step' then
      if (payload->>'step')::bigint <= profile.last_step then return 'false'::jsonb; end if;
      update public.kosmos_security_profiles set last_step = (payload->>'step')::bigint where user_id = subject;
    elsif (payload->>'recovery_hash') = any(profile.recovery_hashes) then
      update public.kosmos_security_profiles set recovery_hashes = array_remove(recovery_hashes, payload->>'recovery_hash') where user_id = subject;
    else return 'false'::jsonb;
    end if;
    update public.kosmos_security_profiles set attempts = 0, locked_until = null where user_id = subject;
    return 'true'::jsonb;
  end if;
  if operation = 'setup' then
    if profile.secret is not null then return 'false'::jsonb; end if;
    update public.kosmos_security_profiles set pending_secret = payload->>'secret', pending_expires_at = now() + interval '10 minutes' where user_id = subject;
    return 'true'::jsonb;
  end if;
  if operation = 'enable' then
    if profile.secret is not null or profile.pending_secret is null or profile.pending_expires_at <= now()
      or profile.pending_secret is distinct from payload->>'secret' then return 'false'::jsonb; end if;
    update public.kosmos_security_profiles set secret = pending_secret, pending_secret = null, pending_expires_at = null,
      recovery_hashes = array(select jsonb_array_elements_text(payload->'recovery_hashes')),
      last_step = (payload->>'step')::bigint, attempts = 0, locked_until = null where user_id = subject;
    update public.kosmos_sessions set revoked_at = now() where user_id = subject and token_hash <> payload->>'current_hash' and revoked_at is null;
    return 'true'::jsonb;
  end if;
  if operation = 'disable' then
    if profile.secret is distinct from payload->>'secret' then return 'false'::jsonb; end if;
    update public.kosmos_security_profiles set secret = null, pending_secret = null, pending_expires_at = null,
      recovery_hashes = '{}', last_step = -1 where user_id = subject;
    return 'true'::jsonb;
  end if;
  if operation = 'create_session' then
    -- Impide completar sin MFA un acceso que empezó antes de activar/cambiar el factor.
    if profile.secret is distinct from payload->>'factor_secret' then return 'false'::jsonb; end if;
    delete from public.kosmos_sessions where user_id = subject and (expires_at < now() or revoked_at < now() - interval '30 days');
    insert into public.kosmos_sessions(user_id, token_hash, user_agent)
      values(subject, payload->>'token_hash', left(payload->>'user_agent', 512));
    return 'true'::jsonb;
  end if;
  if operation = 'sessions' then
    select coalesce(jsonb_agg(jsonb_build_object('id', id, 'user_agent', user_agent, 'created_at', created_at,
      'last_seen_at', last_seen_at, 'expires_at', expires_at, 'current', token_hash = payload->>'current_hash') order by created_at desc), '[]')
      into result from public.kosmos_sessions where user_id = subject and revoked_at is null and expires_at > now();
    return result;
  end if;
  if operation = 'revoke' then
    update public.kosmos_sessions set revoked_at = now() where user_id = subject and revoked_at is null
      and ((payload->>'id' is not null and id = (payload->>'id')::uuid)
        or (payload->>'others' = 'true' and token_hash <> payload->>'current_hash'));
    return 'true'::jsonb;
  end if;
  raise exception 'Unknown security operation';
end;
$$;
revoke all on function public.kosmos_security(text, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.kosmos_security(text, uuid, jsonb) to project_admin;
