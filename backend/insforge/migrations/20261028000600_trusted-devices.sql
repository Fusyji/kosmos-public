-- Un dispositivo solo se considera conocido tras completar MFA; la IP es informativa.
create table public.kosmos_trusted_devices (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  token_hash text not null unique check (token_hash ~ '^[a-f0-9]{64}$'),
  factor_hash text not null,
  user_agent text not null,
  last_ip text,
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '90 days'
);
create index kosmos_trusted_devices_user on public.kosmos_trusted_devices(user_id);
alter table public.kosmos_trusted_devices enable row level security;
revoke all on public.kosmos_trusted_devices from public, anon, authenticated;
grant all on public.kosmos_trusted_devices to project_admin;

create function public.kosmos_device(operation text, subject uuid, payload jsonb default '{}')
returns jsonb language plpgsql set search_path = pg_catalog, public, pg_temp as $$
declare
  profile public.kosmos_security_profiles;
  device public.kosmos_trusted_devices;
  result jsonb;
  token text := payload->>'token_hash';
begin
  if subject is null then raise exception 'Missing subject'; end if;
  select * into profile from public.kosmos_security_profiles where user_id = subject for update;
  if not found then return 'false'::jsonb; end if;
  if operation = 'enroll' then
    if profile.secret is null or profile.secret is distinct from payload->>'factor_secret'
      or token is null or token !~ '^[a-f0-9]{64}$' then return 'false'::jsonb; end if;
    delete from public.kosmos_trusted_devices where user_id = subject and expires_at <= now();
    insert into public.kosmos_trusted_devices(user_id, token_hash, factor_hash, user_agent, last_ip)
      values (subject, token, encode(sha256(convert_to(profile.secret, 'UTF8')), 'hex'),
        left(coalesce(payload->>'user_agent', 'Navegador desconocido'), 512), nullif(left(payload->>'ip', 64), ''));
    return 'true'::jsonb;
  elsif operation = 'login' then
    if profile.secret is null or profile.secret is distinct from payload->>'factor_secret' or token is null then return 'false'::jsonb; end if;
    select * into device from public.kosmos_trusted_devices where user_id = subject and token_hash = token
      and factor_hash = encode(sha256(convert_to(profile.secret, 'UTF8')), 'hex') and expires_at > now() for update;
    if not found then return 'false'::jsonb; end if;
    result := public.kosmos_security('create_session', subject, jsonb_build_object(
      'factor_secret', profile.secret, 'token_hash', payload->>'session_hash', 'user_agent', payload->>'user_agent'));
    if result <> 'true'::jsonb then return 'false'::jsonb; end if;
    update public.kosmos_trusted_devices set last_seen_at = now(), last_ip = nullif(left(payload->>'ip', 64), '') where id = device.id;
    return 'true'::jsonb;
  elsif operation = 'list' then
    select coalesce(jsonb_agg(jsonb_build_object('id', id, 'user_agent', user_agent, 'last_ip', last_ip,
      'created_at', created_at, 'last_seen_at', last_seen_at, 'expires_at', expires_at, 'current', token_hash = token)
      order by last_seen_at desc), '[]') into result
      from public.kosmos_trusted_devices where user_id = subject and expires_at > now();
    return result;
  elsif operation = 'revoke' then
    delete from public.kosmos_trusted_devices where user_id = subject and id = (payload->>'id')::uuid;
    return 'true'::jsonb;
  end if;
  raise exception 'Unknown device operation';
end;
$$;
revoke all on function public.kosmos_device(text, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.kosmos_device(text, uuid, jsonb) to project_admin;

-- Cambiar o desactivar el autenticador invalida todos los dispositivos de confianza.
create function public.clear_trusted_devices_on_factor_change() returns trigger
language plpgsql set search_path = pg_catalog, public, pg_temp as $$
begin
  if new.secret is distinct from old.secret then
    delete from public.kosmos_trusted_devices where user_id = new.user_id;
  end if;
  return new;
end;
$$;
revoke all on function public.clear_trusted_devices_on_factor_change() from public, anon, authenticated;
create trigger clear_trusted_devices_on_factor_change after update of secret on public.kosmos_security_profiles
  for each row execute function public.clear_trusted_devices_on_factor_change();
