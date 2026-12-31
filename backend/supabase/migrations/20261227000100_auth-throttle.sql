-- K6: límite propio de intentos en acceso y recuperación (contraseña, códigos por correo y envíos de correo).
-- Cada «cubo» (clave HMAC calculada por la app: IP, cuenta o par cuenta+IP) cuenta intentos en una ventana fija; al pasar
-- el máximo se bloquea con retroceso exponencial (block_s·2^strikes, con tope cap_s). Los límites viven en la app
-- (src/lib/auth-throttle.ts): ajustarlos no exige migración. Solo service_role puede usar la tabla y la función.
-- ORDEN DE DESPLIEGUE: aplicar esta migración ANTES de desplegar el código; sin ella el acceso falla cerrado.
create table public.kosmos_auth_throttle (
  key text primary key check (char_length(key) between 1 and 200),
  hits integer not null default 0,
  window_start timestamptz not null,
  strikes integer not null default 0,
  blocked_until timestamptz,
  updated_at timestamptz not null default now()
);
create index kosmos_auth_throttle_updated on public.kosmos_auth_throttle(updated_at);
alter table public.kosmos_auth_throttle enable row level security;
revoke all on public.kosmos_auth_throttle from public, anon, authenticated;
grant all on public.kosmos_auth_throttle to service_role;
create policy deny_all_clients on public.kosmos_auth_throttle
  as restrictive for all to anon, authenticated using (false) with check (false);

-- operation = 'hit'     payload {buckets:[{key,max,window_s,block_s,cap_s}]} -> {blocked: boolean}
-- operation = 'reset'   payload {keys:[text], force?:boolean}  borra solo cubos NO bloqueados (un acierto no levanta un bloqueo
--                       recién puesto); con force=true borra también los bloqueados: solo tras demostrar control del correo.
-- operation = 'cleanup' borra por lotes los cubos inactivos desde hace más de un día.
-- Sin SECURITY DEFINER, como kosmos_security: solo quien ya tiene permiso sobre la tabla puede ejecutarla.
create function public.kosmos_auth_gate(operation text, subject uuid default null, payload jsonb default '{}')
returns jsonb language plpgsql set search_path = pg_catalog, public, pg_temp as $$
declare
  t timestamptz := clock_timestamp(); -- estrictamente creciente aun dentro de una misma transacción
  b record;
  r public.kosmos_auth_throttle;
  denied boolean := false;
  removed integer;
begin
  if operation = 'hit' then
    if jsonb_typeof(payload->'buckets') is distinct from 'array' or jsonb_array_length(payload->'buckets') not between 1 and 6 then
      raise exception 'Invalid buckets';
    end if;
    for b in select e->>'key' as key, (e->>'max')::integer as max, (e->>'window_s')::integer as window_s,
        (e->>'block_s')::integer as block_s, (e->>'cap_s')::integer as cap_s from jsonb_array_elements(payload->'buckets') e loop
      if not coalesce(char_length(b.key) between 1 and 200 and b.max between 1 and 1000 and b.window_s between 1 and 86400
        and b.block_s between 1 and 86400 and b.cap_s between b.block_s and 86400, false) then raise exception 'Invalid bucket'; end if;
    end loop;
    if (select count(distinct e->>'key') from jsonb_array_elements(payload->'buckets') e) <> jsonb_array_length(payload->'buckets') then
      raise exception 'Duplicate bucket';
    end if;
    -- Un cubo bloqueado se rechaza sin crear filas ni incrementar los demás: bloquear una IP no hace crecer la tabla.
    if exists (select 1 from public.kosmos_auth_throttle
      where blocked_until > t and key in (select e->>'key' from jsonb_array_elements(payload->'buckets') e)) then
      return '{"blocked": true}'::jsonb;
    end if;
    -- Se bloquean las filas siempre en orden de clave (no de llegada): dos transacciones nunca se esperan en círculo.
    for b in select e->>'key' as key from jsonb_array_elements(payload->'buckets') e order by 1 loop
      loop
        insert into public.kosmos_auth_throttle(key, window_start, updated_at) values (b.key, t, t) on conflict do nothing;
        select * into r from public.kosmos_auth_throttle where key = b.key for update;
        exit when found; -- si otro proceso la borró entre medias, se vuelve a crear
      end loop;
      if r.blocked_until > t then return '{"blocked": true}'::jsonb; end if; -- otro intento concurrente la bloqueó justo ahora
    end loop;
    for b in select e->>'key' as key, (e->>'max')::integer as max, (e->>'window_s')::integer as window_s,
        (e->>'block_s')::integer as block_s, (e->>'cap_s')::integer as cap_s from jsonb_array_elements(payload->'buckets') e loop
      select * into r from public.kosmos_auth_throttle where key = b.key;
      if r.updated_at < t - interval '24 hours' then r.strikes := 0; end if;
      if t >= r.window_start + make_interval(secs => b.window_s) then r.hits := 0; r.window_start := t; end if;
      r.hits := r.hits + 1;
      if r.hits > b.max then -- el intento max+1 ya queda bloqueado
        denied := true;
        r.blocked_until := t + make_interval(secs => least(b.block_s * power(2, least(r.strikes, 20)), b.cap_s));
        r.strikes := r.strikes + 1; r.hits := 0; r.window_start := t;
      end if;
      update public.kosmos_auth_throttle set hits = r.hits, window_start = r.window_start, strikes = r.strikes,
        blocked_until = r.blocked_until, updated_at = t where key = b.key;
    end loop;
    if random() < 0.01 then perform public.kosmos_auth_gate('cleanup'); end if;
    return jsonb_build_object('blocked', denied);
  elsif operation = 'reset' then
    if jsonb_typeof(payload->'keys') is distinct from 'array' or jsonb_array_length(payload->'keys') > 6 then raise exception 'Invalid keys'; end if;
    delete from public.kosmos_auth_throttle
      where key = any(array(select jsonb_array_elements_text(payload->'keys')))
        and (blocked_until is null or blocked_until <= t or coalesce((payload->>'force')::boolean, false));
    return 'true'::jsonb;
  elsif operation = 'cleanup' then
    delete from public.kosmos_auth_throttle where key in (
      select key from public.kosmos_auth_throttle
      where updated_at < t - interval '1 day' and (blocked_until is null or blocked_until < t) limit 100 for update skip locked);
    get diagnostics removed = row_count;
    return to_jsonb(removed);
  end if;
  raise exception 'Unknown auth gate operation';
end;
$$;
revoke all on function public.kosmos_auth_gate(text, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.kosmos_auth_gate(text, uuid, jsonb) to service_role;
