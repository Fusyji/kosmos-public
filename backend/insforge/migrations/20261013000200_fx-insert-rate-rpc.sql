-- BCV 02.4.2 · RPC de insercion FX para identidad tecnica de minimo privilegio.
-- SOLO LOCAL: no aplicar en InsForge Cloud sin autorizacion del propietario.
--
-- Problema: hoy la unica via de escritura automatica es INSFORGE_API_KEY
-- (rol project_admin, BYPASSRLS): credencial de administracion general.
-- Solucion: la escritura la ejecuta esta funcion SECURITY DEFINER, invocada
-- por una IDENTIDAD TECNICA (usuario autenticado normal, sujeto a RLS) cuyo
-- JWT verificamos contra la lista public.fx_sync_identity.
--
-- La funcion hereda privilegios de project_admin (como todas las SECURITY
-- DEFINER del proyecto: ver 000006), por eso:
--   * solo escribe en public.fx_rates; nunca en cuentas, movimientos ni nada mas;
--   * la identidad sale SIEMPRE del JWT (auth.uid()), nunca de un parametro;
--   * validaciones de formato/duplicado/atraso dentro de la propia funcion;
--   * search_path fijo y referencias calificadas: sin SQL dinamico;
--   * una sola sentencia de escritura: la transaccion es atomica por diseno.
-- Los permisos los impone PostgreSQL (grants + identidad JWT), no nuestro TS.

-- -------- Lista de identidades autorizadas (la mantiene el operador/admin) ----
create table if not exists public.fx_sync_identity (
  sub uuid primary key,
  etiqueta text not null check (char_length(btrim(etiqueta)) between 1 and 60),
  created_at timestamptz not null default now()
);

comment on table public.fx_sync_identity is
  'Identidades técnicas autorizadas a invocar fx_insert_rate. Sin grants para clientes: solo herramientas administrativas la mantienen.';

alter table public.fx_sync_identity enable row level security;
-- Sin politicas: denegada a todo rol sin BYPASSRLS (anon/authenticated incluidos).
revoke all on table public.fx_sync_identity from public, anon, authenticated;

-- -------- Insercion FX restringida -------------------------------------------------
create function public.fx_insert_rate(
  p_rate_text text,
  p_effective_date text,
  p_source text,
  p_source_url text default null
) returns text
language plpgsql volatile security definer set search_path = pg_catalog, public, pg_temp as $$
declare
  v_uid uuid := auth.uid();
  v_rate numeric(30, 12);
  v_date date;
  v_existing_id uuid;
  v_existing_rate numeric(30, 12);
begin
  -- 1) Identidad autenticada real (JWT verificado), usuario existente, no anonimo
  --    y presente en la lista autorizada. Nunca se confia en un id del cliente.
  if v_uid is null
     or not exists (select 1 from auth.users u where u.id = v_uid and not u.is_anonymous)
     or not exists (select 1 from public.fx_sync_identity i where i.sub = v_uid) then
    raise exception using errcode = '42501', message = 'no_autorizado';
  end if;

  -- 2) Tasa: texto decimal (nunca numero JSON), positiva, dentro de NUMERIC(30,12).
  if p_rate_text is null or p_rate_text !~ '^\d{1,18}(\.\d{1,12})?$' then
    perform public._fail('tasa_invalida', 'la tasa debe ser texto decimal positivo');
  end if;
  v_rate := p_rate_text::numeric(30, 12);
  if v_rate <= 0 then
    perform public._fail('tasa_invalida', 'la tasa debe ser positiva');
  end if;

  -- 3) Fecha valor: AAAA-MM-DD valida.
  if p_effective_date is null or p_effective_date !~ '^\d{4}-\d{2}-\d{2}$' then
    perform public._fail('fecha_invalida', 'formato AAAA-MM-DD');
  end if;
  v_date := p_effective_date::date;

  -- 4) Fuente obligatoria (1..120) y URL acotada.
  if p_source is null or char_length(btrim(p_source)) not between 1 and 120 then
    perform public._fail('fuente_invalida', 'source entre 1 y 120 caracteres');
  end if;
  if p_source_url is not null and char_length(btrim(p_source_url)) > 500 then
    perform public._fail('fuente_invalida', 'source_url demasiado larga');
  end if;

  -- 5) Duplicados: mismo valor => idempotencia; distinto valor => discrepancia
  --    (JAMAS se sobrescribe una tasa historica).
  select r.id, r.rate into v_existing_id, v_existing_rate
  from public.fx_rates r
  where r.base_currency = 'USD' and r.quote_currency = 'VES' and r.effective_date = v_date
  limit 1;
  if v_existing_id is not null then
    if v_existing_rate = v_rate then
      return 'sin-cambios';
    end if;
    perform public._fail('discrepancia', 'la fecha valor ya tiene otra tasa registrada');
  end if;

  -- 6) Anti-atraso: rechaza fechas anteriores a la ultima registrada del par.
  if exists (
    select 1 from public.fx_rates r
    where r.base_currency = 'USD' and r.quote_currency = 'VES' and r.effective_date > v_date
  ) then
    perform public._fail('fecha_atrasada', 'fecha valor anterior a la ultima registrada');
  end if;

  -- 7) Unica escritura: solo fx_rates, con la fila de procedencia automatico-tercero.
  insert into public.fx_rates (id, base_currency, quote_currency, rate, effective_date, source, source_url, verification_method)
  values (gen_random_uuid(), 'USD', 'VES', v_rate, v_date, btrim(p_source), nullif(btrim(p_source_url), ''), 'automatico-tercero');

  return 'insertada';
end $$;

revoke all on function public.fx_insert_rate(text, text, text, text) from public, anon;
grant execute on function public.fx_insert_rate(text, text, text, text) to authenticated;
-- Nota: PostgREST solo expone los roles anon/authenticated, por eso EXECUTE se
-- concede a authenticated y el filtro por identidad se hace DENTRO de la funcion
-- (comprobacion interna verificable contra auth.uid()).
