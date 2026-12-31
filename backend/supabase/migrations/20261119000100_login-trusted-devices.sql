-- «Confiar en este dispositivo»: omite el código de correo (no la contraseña ni el TOTP) durante 30 días.
-- El dispositivo se identifica por una credencial aleatoria HttpOnly (solo se guarda su hash); la IP y el
-- navegador son informativos, porque las IP móviles cambian y exigirlas anularía el propósito.
create table public.kosmos_login_devices (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  token_hash text not null unique check (token_hash ~ '^[a-f0-9]{64}$'),
  user_agent text not null,
  last_ip text,
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '30 days'
);
create index kosmos_login_devices_user on public.kosmos_login_devices(user_id);
alter table public.kosmos_login_devices enable row level security;
revoke all on public.kosmos_login_devices from public, anon, authenticated;
grant all on public.kosmos_login_devices to service_role;

create function public.kosmos_login_device(operation text, subject uuid, payload jsonb default '{}')
returns jsonb language plpgsql set search_path = pg_catalog, public, pg_temp as $$
declare
  token text := payload->>'token_hash';
  result jsonb;
  started timestamptz := clock_timestamp(); -- estrictamente creciente aun dentro de una misma transacción
begin
  if subject is null then raise exception 'Missing subject'; end if;
  if operation = 'enroll' then
    if token is null or token !~ '^[a-f0-9]{64}$' then return 'false'::jsonb; end if;
    delete from public.kosmos_login_devices
      where user_id = subject and (expires_at <= now() or token_hash = payload->>'replace_hash');
    insert into public.kosmos_login_devices(user_id, token_hash, user_agent, last_ip, created_at, last_seen_at, expires_at)
      values (subject, token, left(coalesce(payload->>'user_agent', 'Navegador desconocido'), 512), nullif(left(payload->>'ip', 64), ''),
        started, started, started + interval '30 days');
    -- Máximo 10 dispositivos por cuenta: se descartan los más antiguos.
    delete from public.kosmos_login_devices where id in (
      select id from public.kosmos_login_devices where user_id = subject order by created_at desc offset 10);
    return 'true'::jsonb;
  elsif operation = 'verify' then
    update public.kosmos_login_devices set last_seen_at = now(), last_ip = nullif(left(payload->>'ip', 64), '')
      where user_id = subject and token_hash = token and expires_at > now();
    return to_jsonb(found);
  elsif operation = 'list' then
    select coalesce(jsonb_agg(jsonb_build_object('id', id, 'user_agent', user_agent, 'last_ip', last_ip,
      'created_at', created_at, 'last_seen_at', last_seen_at, 'expires_at', expires_at, 'current', token_hash = token)
      order by last_seen_at desc), '[]') into result
      from public.kosmos_login_devices where user_id = subject and expires_at > now();
    return result;
  elsif operation = 'revoke' then
    delete from public.kosmos_login_devices where user_id = subject and id = (payload->>'id')::uuid;
    return 'true'::jsonb;
  end if;
  raise exception 'Unknown login device operation';
end;
$$;
revoke all on function public.kosmos_login_device(text, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.kosmos_login_device(text, uuid, jsonb) to service_role;

-- Cambiar la contraseña invalida todos los dispositivos de confianza. SECURITY DEFINER porque quien actualiza
-- auth.users es el servicio de autenticación; si el borrado fallara nunca debe impedir el cambio de contraseña.
create function public.clear_login_devices_on_password_change() returns trigger
language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
begin
  if new.encrypted_password is distinct from old.encrypted_password then
    begin
      delete from public.kosmos_login_devices where user_id = new.id;
    exception when others then
      raise warning 'No se pudieron borrar los dispositivos de confianza: %', sqlerrm;
    end;
  end if;
  return new;
end;
$$;
revoke all on function public.clear_login_devices_on_password_change() from public, anon, authenticated;
create trigger clear_login_devices_on_password_change after update of encrypted_password on auth.users
  for each row execute function public.clear_login_devices_on_password_change();
