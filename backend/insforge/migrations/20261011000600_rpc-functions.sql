-- Fase 02.1 · 0006 · Funciones RPC.
-- Las funciones SECURITY DEFINER pertenecen a project_admin, que tiene BYPASSRLS: dentro de ellas RLS NO protege nada.
-- Por eso TODA sentencia filtra por user_id = v_uid (identidad de la sesión), el search_path está fijado y las
-- referencias van calificadas. Importes, cantidades y versiones viajan como TEXTO decimal entero (nunca número JSON).
-- Errores: SQLSTATE P0001 con `message` = código estable (validation, not_found, conflict, id_conflict, position_invalid,
-- request_reused, retryable, internal_error) y `detail` sin datos de otros usuarios; 42501 = not_authenticated.

-- ======================= Auxiliares internas (sin EXECUTE para clientes) =======================

create function public._fail(p_code text, p_detail text default null) returns void
language plpgsql set search_path = pg_catalog, public, pg_temp as $$
begin
  raise exception using errcode = 'P0001', message = p_code, detail = coalesce(p_detail, '');
end $$;

-- Identidad: sesión con `sub`, usuario existente y no anónimo.
create function public._require_user() returns uuid
language plpgsql stable security definer set search_path = pg_catalog, public, pg_temp as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null or not exists (select 1 from auth.users u where u.id = v_uid and not u.is_anonymous) then
    raise exception using errcode = '42501', message = 'not_authenticated';
  end if;
  return v_uid;
end $$;

-- Enteros transportados como texto: ^-?[0-9]{1,16}$ y rango del dominio. Un número JSON se rechaza.
create function public._wire_int(p jsonb, p_key text, p_min bigint, p_max bigint, p_required boolean) returns bigint
language plpgsql set search_path = pg_catalog, public, pg_temp as $$
declare
  v jsonb := p -> p_key;
  s text;
begin
  if v is null or jsonb_typeof(v) = 'null' then
    if p_required then perform public._fail('validation', p_key || ' es obligatorio'); end if;
    return null;
  end if;
  if jsonb_typeof(v) <> 'string' then
    perform public._fail('validation', p_key || ' debe ser un entero en texto');
  end if;
  return public._text_int(v #>> '{}', p_min, p_max, p_key);
end $$;

create function public._text_int(s text, p_min bigint, p_max bigint, p_key text) returns bigint
language plpgsql set search_path = pg_catalog, public, pg_temp as $$
declare
  n bigint;
begin
  if s is null then return null; end if;
  if s !~ '^-?[0-9]{1,16}$' then
    perform public._fail('validation', p_key || ' no es un entero válido');
  end if;
  n := s::bigint;
  if n < p_min or n > p_max then
    perform public._fail('validation', p_key || ' fuera de rango');
  end if;
  return n;
end $$;

create function public._wire_uuid(p jsonb, p_key text, p_required boolean) returns uuid
language plpgsql set search_path = pg_catalog, public, pg_temp as $$
declare
  v jsonb := p -> p_key;
begin
  if v is null or jsonb_typeof(v) = 'null' then
    if p_required then perform public._fail('validation', p_key || ' es obligatorio'); end if;
    return null;
  end if;
  if jsonb_typeof(v) <> 'string' or (v #>> '{}') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    perform public._fail('validation', p_key || ' no es un identificador válido');
  end if;
  return (v #>> '{}')::uuid;
end $$;

create function public._wire_date(p jsonb, p_key text) returns date
language plpgsql set search_path = pg_catalog, public, pg_temp as $$
declare
  s text := p ->> p_key;
  d date;
begin
  if jsonb_typeof(p -> p_key) is distinct from 'string' or s !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then
    perform public._fail('validation', p_key || ' no es una fecha YYYY-MM-DD');
  end if;
  begin
    d := s::date;
  exception when others then
    perform public._fail('validation', p_key || ' no es una fecha real');
  end;
  return d;
end $$;

-- Payload → fila de transactions (sin insertar). Lista blanca de claves: user_id nunca puede venir del cliente.
create function public._parse_tx(p_uid uuid, p jsonb) returns public.transactions
language plpgsql set search_path = pg_catalog, public, pg_temp as $$
declare
  r public.transactions;
  k text;
  v_desc text;
begin
  if p is null or jsonb_typeof(p) <> 'object' then
    perform public._fail('validation', 'tx debe ser un objeto');
  end if;
  for k in select jsonb_object_keys(p) loop
    if k <> all (array['id', 'type', 'date', 'amount', 'accountId', 'toAccountId', 'toAmount', 'categoryId',
                       'investmentId', 'quantity', 'closesPosition', 'description']) then
      perform public._fail('validation', 'Campo no permitido: ' || left(k, 40));
    end if;
  end loop;
  r.user_id := p_uid;
  r.id := public._wire_uuid(p, 'id', true);
  r.type := p ->> 'type';
  if jsonb_typeof(p -> 'type') is distinct from 'string'
     or r.type not in ('income', 'expense', 'transfer', 'investment', 'divestment') then
    perform public._fail('validation', 'type no válido');
  end if;
  r.date := public._wire_date(p, 'date');
  r.amount := public._wire_int(p, 'amount', 1, 1000000000000, true);
  r.account_id := public._wire_uuid(p, 'accountId', true);
  r.to_account_id := public._wire_uuid(p, 'toAccountId', false);
  r.to_amount := public._wire_int(p, 'toAmount', 1, 1000000000000, false);
  r.category_id := public._wire_uuid(p, 'categoryId', false);
  r.investment_id := public._wire_uuid(p, 'investmentId', false);
  r.quantity := public._wire_int(p, 'quantity', 1, 1000000000000000, false);
  r.closes_position := false;
  if p ? 'closesPosition' then
    if jsonb_typeof(p -> 'closesPosition') <> 'boolean' then
      perform public._fail('validation', 'closesPosition debe ser booleano');
    end if;
    r.closes_position := (p ->> 'closesPosition')::boolean;
  end if;
  if p ? 'description' and jsonb_typeof(p -> 'description') <> 'null' then
    if jsonb_typeof(p -> 'description') <> 'string' then
      perform public._fail('validation', 'description debe ser texto');
    end if;
    v_desc := btrim(p ->> 'description');
    if char_length(v_desc) > 200 then
      perform public._fail('validation', 'description supera 200 caracteres');
    end if;
    r.description := nullif(v_desc, '');
  end if;
  return r;
end $$;

-- Forma de dominio (camelCase, opcionales omitidos, enteros como texto).
create function public._tx_json(t public.transactions) returns jsonb
language sql stable set search_path = pg_catalog, public, pg_temp as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'id', t.id, 'type', t.type, 'date', to_char(t.date, 'YYYY-MM-DD'), 'amount', t.amount::text,
    'accountId', t.account_id, 'toAccountId', t.to_account_id, 'toAmount', t.to_amount::text,
    'categoryId', t.category_id, 'investmentId', t.investment_id, 'quantity', t.quantity::text,
    'closesPosition', case when t.closes_position then true end, 'description', t.description,
    'rowVersion', t.row_version::text))
$$;

-- includedTxIds ordenados como en newValuation (orden de texto).
create function public._valuation_json(v public.valuations) returns jsonb
language sql stable set search_path = pg_catalog, public, pg_temp as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'id', v.id, 'date', to_char(v.date, 'YYYY-MM-DD'), 'value', v.value::text,
    'includedTxIds', coalesce((select jsonb_agg(vt.transaction_id order by vt.transaction_id::text)
                               from public.valuation_transactions vt
                               where vt.user_id = v.user_id and vt.valuation_id = v.id), '[]'::jsonb),
    'recordedAt', v.recorded_at, 'reviewNeededAt', v.review_needed_at))
$$;

-- Réplica de las invariantes de cantidad de positionOf (src/domain/investments.ts):
-- orden (fecha, compras → ventas parciales → venta total, id); cantidad desconocida = NULL hasta una venta total.
create function public._check_position(p_uid uuid, p_inv uuid) returns void
language plpgsql set search_path = pg_catalog, public, pg_temp as $$
declare
  r record;
  v_qty bigint := 0;
begin
  for r in
    select t.date, t.type, t.quantity, t.closes_position
    from public.transactions t
    where t.user_id = p_uid and t.investment_id = p_inv
    order by t.date, case when t.type = 'investment' then 0 when t.closes_position then 2 else 1 end, t.id
  loop
    if r.type = 'investment' then
      v_qty := case when v_qty is not null and r.quantity is not null then v_qty + r.quantity end;
    elsif r.closes_position then
      if v_qty is not null and r.quantity is not null and r.quantity <> v_qty then
        perform public._fail('position_invalid', 'La venta total del ' || to_char(r.date, 'YYYY-MM-DD') || ' no coincide con la cantidad en cartera');
      end if;
      v_qty := 0;
    else
      if r.quantity is not null and v_qty is not null and r.quantity > v_qty then
        perform public._fail('position_invalid', 'La venta del ' || to_char(r.date, 'YYYY-MM-DD') || ' supera la cantidad en cartera');
      end if;
      v_qty := case when r.quantity is not null and v_qty is not null then greatest(0, v_qty - r.quantity) end;
    end if;
  end loop;
end $$;

-- Valoraciones afectadas por un cambio financiero: las que incluyen el movimiento (antes o después del cambio).
-- Incluido = está en la instantánea, o tiene fecha anterior a la valoración (regla de la Fase 01.2).
create function public._affected_valuations(p_uid uuid, p_old public.transactions, p_has_old boolean,
                                            p_new public.transactions, p_same_day boolean) returns uuid[]
language plpgsql stable set search_path = pg_catalog, public, pg_temp as $$
begin
  if p_has_old and p_new.id is not null
     and p_old.type is not distinct from p_new.type and p_old.date is not distinct from p_new.date
     and p_old.amount is not distinct from p_new.amount and p_old.investment_id is not distinct from p_new.investment_id
     and p_old.quantity is not distinct from p_new.quantity and p_old.closes_position is not distinct from p_new.closes_position then
    return '{}'; -- solo cambian campos no financieros (descripción, cuenta, categoría)
  end if;
  return array(
    select v.id from public.valuations v
    where v.user_id = p_uid and (
      (p_has_old and p_old.investment_id is not null and v.investment_id = p_old.investment_id
        and (p_old.date < v.date or exists (
          select 1 from public.valuation_transactions vt
          where vt.user_id = p_uid and vt.valuation_id = v.id and vt.transaction_id = p_old.id)))
      or (p_new.investment_id is not null and v.investment_id = p_new.investment_id
        and (p_new.date < v.date or (coalesce(p_same_day, false) and p_new.date = v.date))))
    order by v.id);
end $$;

-- Idempotencia: serializa peticiones con el mismo request_id y devuelve el resultado ya guardado.
create function public._begin_request(p_uid uuid, p_request_id uuid, p_op text, p_fp text) returns jsonb
language plpgsql set search_path = pg_catalog, public, pg_temp as $$
declare
  r record;
begin
  if p_request_id is null then perform public._fail('validation', 'requestId es obligatorio'); end if;
  perform pg_advisory_xact_lock(hashtextextended(p_uid::text || ':' || p_request_id::text, 0));
  select l.op, l.fingerprint, l.result into r from public.request_log l where l.user_id = p_uid and l.request_id = p_request_id;
  if found then
    if r.op <> p_op or r.fingerprint <> p_fp then
      perform public._fail('request_reused', 'requestId ya usado con otra petición');
    end if;
    return r.result || jsonb_build_object('replayed', true);
  end if;
  return null;
end $$;

create function public._finish_request(p_uid uuid, p_request_id uuid, p_op text, p_fp text, p_result jsonb) returns jsonb
language sql set search_path = pg_catalog, public, pg_temp as $$
  insert into public.request_log (user_id, request_id, op, fingerprint, result) values (p_uid, p_request_id, p_op, p_fp, p_result);
  select p_result;
$$;

create function public._confirmation(p_uid uuid, p_ids uuid[]) returns jsonb
language sql stable set search_path = pg_catalog, public, pg_temp as $$
  select jsonb_build_object('status', 'needs_confirmation', 'affectedValuations', coalesce(jsonb_agg(jsonb_build_object(
    'id', v.id, 'investmentId', v.investment_id, 'date', to_char(v.date, 'YYYY-MM-DD'), 'value', v.value::text) order by v.date, v.id), '[]'::jsonb))
  from public.valuations v where v.user_id = p_uid and v.id = any (p_ids);
$$;

-- Traducción de errores inesperados a códigos estables (sin filtrar SQL ni datos).
create function public._map_error(p_state text, p_message text, p_detail text) returns void
language plpgsql set search_path = pg_catalog, public, pg_temp as $$
begin
  if p_state in ('P0001', '42501') then
    raise exception using errcode = p_state, message = p_message, detail = coalesce(p_detail, '');
  elsif p_state = '23503' then perform public._fail('not_found', 'Referencia inexistente');
  elsif p_state = '23505' then perform public._fail('conflict', 'Registro duplicado');
  elsif p_state in ('23514', '23502', '22003', '22P02', '22007', '22008') then perform public._fail('validation', 'Restricción de integridad');
  elsif p_state in ('55P03', '40P01', '40001') then perform public._fail('retryable', 'Operación concurrente; reintenta');
  else
    raise log 'finanzas rpc internal error % %', p_state, p_message;
    perform public._fail('internal_error', 'Error interno');
  end if;
end $$;

-- ======================= RPC públicas =======================

-- Lectura completa del estado del usuario. INVOCADOR: RLS activa además del filtro explícito.
create function public.get_snapshot() returns jsonb
language plpgsql stable security invoker set search_path = pg_catalog, public, pg_temp as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception using errcode = '42501', message = 'not_authenticated';
  end if;
  return jsonb_build_object(
    'accounts', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'name', a.name, 'type', a.type, 'currency', a.currency,
        'openingBalance', a.opening_balance::text, 'rowVersion', a.row_version::text) order by a.created_at, a.id)
      from public.accounts a where a.user_id = v_uid), '[]'::jsonb),
    'categories', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'kind', c.kind,
        'rowVersion', c.row_version::text) order by c.created_at, c.id)
      from public.categories c where c.user_id = v_uid), '[]'::jsonb),
    -- Orden de registro (created_at): el dominio (sortTransactions) desempata «último registrado primero» por posición.
    'transactions', coalesce((select jsonb_agg(public._tx_json(t) order by t.created_at, t.id)
      from public.transactions t where t.user_id = v_uid), '[]'::jsonb),
    'investments', coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'name', i.name, 'kind', i.kind, 'currency', i.currency,
        'rowVersion', i.row_version::text,
        'currentValue', coalesce((select v.value::text from public.valuations v
                                  where v.user_id = v_uid and v.investment_id = i.id order by v.date desc limit 1), '0'),
        'valuations', coalesce((select jsonb_agg(public._valuation_json(v) order by v.date)
                                from public.valuations v where v.user_id = v_uid and v.investment_id = i.id), '[]'::jsonb))
        order by i.created_at, i.id)
      from public.investments i where i.user_id = v_uid), '[]'::jsonb),
    'budgets', coalesce((select jsonb_agg(jsonb_build_object('id', b.id, 'categoryId', b.category_id, 'currency', b.currency,
        'limit', b."limit"::text, 'rowVersion', b.row_version::text) order by b.created_at, b.id)
      from public.budgets b where b.user_id = v_uid), '[]'::jsonb),
    'settings', coalesce((select jsonb_build_object('mainCurrency', s.main_currency, 'hideAmounts', s.hide_amounts)
      from public.user_settings s where s.user_id = v_uid), jsonb_build_object('mainCurrency', 'USD', 'hideAmounts', false)));
end $$;

-- Inicialización idempotente de los ajustes del usuario. INVOCADOR (usa su propio GRANT/RLS).
create function public.app_bootstrap() returns jsonb
language plpgsql security invoker set search_path = pg_catalog, public, pg_temp as $$
begin
  if auth.uid() is null then
    raise exception using errcode = '42501', message = 'not_authenticated';
  end if;
  insert into public.user_settings (main_currency) values ('USD') on conflict (user_id) do nothing;
  return (select jsonb_build_object('mainCurrency', s.main_currency, 'hideAmounts', s.hide_amounts)
          from public.user_settings s where s.user_id = auth.uid());
end $$;

-- Alta o edición de cualquier movimiento (ingreso, gasto, transferencia, compra, venta parcial/total; retroactivo o no).
create function public.save_transaction(p_request_id uuid, p_tx jsonb, p_expected_version text default null,
                                        p_ack uuid[] default '{}', p_same_day_included boolean default false) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, pg_temp set lock_timeout = '5s' as $$
declare
  v_uid uuid;
  v_fp text;
  v_prev jsonb;
  v_new public.transactions;
  v_old public.transactions;
  v_locked public.transactions;
  v_found boolean;
  v_expected bigint;
  v_invs uuid[];
  v_inv uuid;
  v_affected uuid[];
  v_sdv uuid;
  v_result jsonb;
  v_state text;
  v_msg text;
  v_det text;
begin
  v_uid := public._require_user();
  v_fp := md5(jsonb_build_object('tx', p_tx, 'v', p_expected_version, 'sd', coalesce(p_same_day_included, false))::text);
  v_prev := public._begin_request(v_uid, p_request_id, 'save_transaction', v_fp);
  if v_prev is not null then return v_prev; end if;

  v_new := public._parse_tx(v_uid, p_tx);
  v_expected := public._text_int(p_expected_version, 1, 9007199254740991, 'expectedVersion');

  -- Lectura previa sin bloqueo para saber qué inversiones bloquear; después, bloqueo en orden de id (sin deadlocks).
  select * into v_old from public.transactions t where t.user_id = v_uid and t.id = v_new.id;
  v_found := found;
  v_invs := array(select distinct x from unnest(array[v_old.investment_id, v_new.investment_id]) x where x is not null order by x);
  perform 1 from public.investments i where i.user_id = v_uid and i.id = any (v_invs) order by i.id for update;

  if v_found then
    select * into v_locked from public.transactions t where t.user_id = v_uid and t.id = v_new.id for update;
    if not found or v_locked.investment_id is distinct from v_old.investment_id then
      perform public._fail('retryable', 'El movimiento cambió durante la operación');
    end if;
    v_old := v_locked;
    if v_expected is null then
      -- Reenvío de un alta con el mismo id (doble envío): idempotente si es idéntica.
      if v_old.type is not distinct from v_new.type and v_old.date is not distinct from v_new.date
         and v_old.amount is not distinct from v_new.amount and v_old.account_id is not distinct from v_new.account_id
         and v_old.to_account_id is not distinct from v_new.to_account_id and v_old.to_amount is not distinct from v_new.to_amount
         and v_old.category_id is not distinct from v_new.category_id and v_old.investment_id is not distinct from v_new.investment_id
         and v_old.quantity is not distinct from v_new.quantity and v_old.closes_position is not distinct from v_new.closes_position
         and v_old.description is not distinct from v_new.description then
        v_result := jsonb_build_object('status', 'ok', 'transaction', public._tx_json(v_old), 'duplicate', true);
        return public._finish_request(v_uid, p_request_id, 'save_transaction', v_fp, v_result);
      end if;
      perform public._fail('id_conflict', 'Ya existe un movimiento con ese id');
    end if;
    if v_old.row_version <> v_expected then
      perform public._fail('conflict', 'El movimiento cambió en otro dispositivo');
    end if;
    if v_new.date <> v_old.date and v_new.date > current_date + 1 then
      perform public._fail('validation', 'La fecha no puede ser futura');
    end if;
  else
    if v_expected is not null then
      perform public._fail('not_found', 'El movimiento no existe');
    end if;
    if v_new.date > current_date + 1 then
      perform public._fail('validation', 'La fecha no puede ser futura');
    end if;
  end if;

  -- Aviso histórico: nada se escribe hasta que el cliente reconozca TODAS las valoraciones afectadas.
  v_affected := public._affected_valuations(v_uid, v_old, v_found, v_new, p_same_day_included);
  if cardinality(v_affected) > 0 and not (v_affected <@ coalesce(p_ack, '{}')) then
    return public._confirmation(v_uid, v_affected);
  end if;

  if v_found then
    update public.transactions t set type = v_new.type, date = v_new.date, amount = v_new.amount,
      account_id = v_new.account_id, to_account_id = v_new.to_account_id, to_amount = v_new.to_amount,
      category_id = v_new.category_id, investment_id = v_new.investment_id, quantity = v_new.quantity,
      closes_position = v_new.closes_position, description = v_new.description
    where t.user_id = v_uid and t.id = v_new.id and t.row_version = v_expected
    returning * into v_new;
    if not found then perform public._fail('conflict', 'El movimiento cambió en otro dispositivo'); end if;
  else
    insert into public.transactions (user_id, id, type, date, amount, account_id, to_account_id, to_amount,
      category_id, investment_id, quantity, closes_position, description)
    values (v_uid, v_new.id, v_new.type, v_new.date, v_new.amount, v_new.account_id, v_new.to_account_id, v_new.to_amount,
      v_new.category_id, v_new.investment_id, v_new.quantity, v_new.closes_position, v_new.description)
    returning * into v_new;
  end if;

  -- «Ocurrió antes de la valoración de hoy»: se añade a la instantánea de esa valoración.
  if coalesce(p_same_day_included, false) then
    select v.id into v_sdv from public.valuations v
    where v.user_id = v_uid and v.investment_id = v_new.investment_id and v.date = v_new.date;
    if v_sdv is null then
      perform public._fail('validation', 'No hay una valoración ese día para esta inversión');
    end if;
    insert into public.valuation_transactions (user_id, valuation_id, transaction_id)
    values (v_uid, v_sdv, v_new.id) on conflict do nothing;
  end if;

  foreach v_inv in array v_invs loop
    perform public._check_position(v_uid, v_inv);
  end loop;

  update public.valuations v set review_needed_at = now() where v.user_id = v_uid and v.id = any (v_affected);
  insert into public.ledger_revisions (user_id, entity, entity_id, action, before, after, affected_valuation_ids, request_id)
  values (v_uid, 'transaction', v_new.id, case when v_found then 'update' else 'create' end,
          case when v_found then public._tx_json(v_old) end, public._tx_json(v_new), v_affected, p_request_id);

  v_result := jsonb_build_object('status', 'ok', 'transaction', public._tx_json(v_new),
                                 'affectedValuations', to_jsonb(v_affected));
  return public._finish_request(v_uid, p_request_id, 'save_transaction', v_fp, v_result);
exception when others then
  get stacked diagnostics v_state = returned_sqlstate, v_msg = message_text, v_det = pg_exception_detail;
  perform public._map_error(v_state, v_msg, v_det);
  return null;
end $$;

create function public.delete_transaction(p_request_id uuid, p_id uuid, p_expected_version text,
                                          p_ack uuid[] default '{}') returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, pg_temp set lock_timeout = '5s' as $$
declare
  v_uid uuid;
  v_fp text;
  v_prev jsonb;
  v_old public.transactions;
  v_locked public.transactions;
  v_expected bigint;
  v_affected uuid[];
  v_result jsonb;
  v_state text;
  v_msg text;
  v_det text;
begin
  v_uid := public._require_user();
  v_fp := md5(jsonb_build_object('id', p_id, 'v', p_expected_version)::text);
  v_prev := public._begin_request(v_uid, p_request_id, 'delete_transaction', v_fp);
  if v_prev is not null then return v_prev; end if;
  if p_id is null then perform public._fail('validation', 'id es obligatorio'); end if;
  v_expected := public._text_int(p_expected_version, 1, 9007199254740991, 'expectedVersion');
  if v_expected is null then perform public._fail('validation', 'expectedVersion es obligatorio'); end if;

  select * into v_old from public.transactions t where t.user_id = v_uid and t.id = p_id;
  if not found then perform public._fail('not_found', 'El movimiento no existe'); end if;
  perform 1 from public.investments i where i.user_id = v_uid and i.id = v_old.investment_id for update;
  select * into v_locked from public.transactions t where t.user_id = v_uid and t.id = p_id for update;
  if not found then perform public._fail('not_found', 'El movimiento no existe'); end if;
  if v_locked.investment_id is distinct from v_old.investment_id then
    perform public._fail('retryable', 'El movimiento cambió durante la operación');
  end if;
  v_old := v_locked;
  if v_old.row_version <> v_expected then
    perform public._fail('conflict', 'El movimiento cambió en otro dispositivo');
  end if;

  v_affected := public._affected_valuations(v_uid, v_old, true, null::public.transactions, false);
  if cardinality(v_affected) > 0 and not (v_affected <@ coalesce(p_ack, '{}')) then
    return public._confirmation(v_uid, v_affected);
  end if;

  delete from public.transactions t where t.user_id = v_uid and t.id = p_id;
  if v_old.investment_id is not null then
    perform public._check_position(v_uid, v_old.investment_id); -- borrar una compra puede dejar en descubierto una venta
  end if;
  update public.valuations v set review_needed_at = now() where v.user_id = v_uid and v.id = any (v_affected);
  insert into public.ledger_revisions (user_id, entity, entity_id, action, before, after, affected_valuation_ids, request_id)
  values (v_uid, 'transaction', p_id, 'delete', public._tx_json(v_old), null, v_affected, p_request_id);

  v_result := jsonb_build_object('status', 'ok', 'deletedId', p_id, 'affectedValuations', to_jsonb(v_affected));
  return public._finish_request(v_uid, p_request_id, 'delete_transaction', v_fp, v_result);
exception when others then
  get stacked diagnostics v_state = returned_sqlstate, v_msg = message_text, v_det = pg_exception_detail;
  perform public._map_error(v_state, v_msg, v_det);
  return null;
end $$;

-- Valoración manual ABSOLUTA + instantánea de movimientos incluidos, en la misma transacción y bajo el mismo bloqueo.
create function public.add_valuation(p_request_id uuid, p_investment_id uuid, p_date date, p_value text) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, pg_temp set lock_timeout = '5s' as $$
declare
  v_uid uuid;
  v_fp text;
  v_prev jsonb;
  v_value bigint;
  v_old public.valuations;
  v_val public.valuations;
  v_had_old boolean;
  v_result jsonb;
  v_state text;
  v_msg text;
  v_det text;
begin
  v_uid := public._require_user();
  v_fp := md5(jsonb_build_object('inv', p_investment_id, 'date', p_date, 'value', p_value)::text);
  v_prev := public._begin_request(v_uid, p_request_id, 'add_valuation', v_fp);
  if v_prev is not null then return v_prev; end if;
  if p_investment_id is null or p_date is null then perform public._fail('validation', 'investmentId y date son obligatorios'); end if;
  v_value := public._text_int(p_value, 0, 1000000000000, 'value');
  if v_value is null then perform public._fail('validation', 'value es obligatorio'); end if;
  if p_date < current_date - 1 or p_date > current_date + 1 then
    perform public._fail('validation', 'La valoración se registra con la fecha de hoy');
  end if;

  perform 1 from public.investments i where i.user_id = v_uid and i.id = p_investment_id for update;
  if not found then perform public._fail('not_found', 'La inversión no existe'); end if;

  select * into v_old from public.valuations v where v.user_id = v_uid and v.investment_id = p_investment_id and v.date = p_date;
  v_had_old := found;
  if v_had_old then
    v_prev := public._valuation_json(v_old); -- se guarda en el historial antes de sustituir
    update public.valuations v set value = v_value, recorded_at = now(), review_needed_at = null
    where v.user_id = v_uid and v.id = v_old.id returning * into v_val;
    delete from public.valuation_transactions vt where vt.user_id = v_uid and vt.valuation_id = v_val.id;
  else
    insert into public.valuations (user_id, investment_id, date, value) values (v_uid, p_investment_id, p_date, v_value)
    returning * into v_val;
  end if;
  -- Instantánea: todo lo registrado de esta inversión en este instante (como newValuation en el dominio).
  insert into public.valuation_transactions (user_id, valuation_id, transaction_id)
  select v_uid, v_val.id, t.id from public.transactions t where t.user_id = v_uid and t.investment_id = p_investment_id;

  insert into public.ledger_revisions (user_id, entity, entity_id, action, before, after, request_id)
  values (v_uid, 'valuation', v_val.id, case when v_had_old then 'replace' else 'create' end,
          case when v_had_old then v_prev end, public._valuation_json(v_val), p_request_id);

  v_result := jsonb_build_object('status', 'ok', 'valuation', public._valuation_json(v_val));
  return public._finish_request(v_uid, p_request_id, 'add_valuation', v_fp, v_result);
exception when others then
  get stacked diagnostics v_state = returned_sqlstate, v_msg = message_text, v_det = pg_exception_detail;
  perform public._map_error(v_state, v_msg, v_det);
  return null;
end $$;

-- ======================= Privilegios de ejecución =======================
revoke all on function
  public._fail(text, text), public._require_user(), public._wire_int(jsonb, text, bigint, bigint, boolean),
  public._text_int(text, bigint, bigint, text), public._wire_uuid(jsonb, text, boolean), public._wire_date(jsonb, text),
  public._parse_tx(uuid, jsonb), public._tx_json(public.transactions), public._valuation_json(public.valuations),
  public._check_position(uuid, uuid), public._affected_valuations(uuid, public.transactions, boolean, public.transactions, boolean),
  public._begin_request(uuid, uuid, text, text), public._finish_request(uuid, uuid, text, text, jsonb),
  public._confirmation(uuid, uuid[]), public._map_error(text, text, text),
  public.get_snapshot(), public.app_bootstrap(), public.save_transaction(uuid, jsonb, text, uuid[], boolean),
  public.delete_transaction(uuid, uuid, text, uuid[]), public.add_valuation(uuid, uuid, date, text)
from public, anon, authenticated;

grant execute on function public.get_snapshot(), public.app_bootstrap(),
  public.save_transaction(uuid, jsonb, text, uuid[], boolean), public.delete_transaction(uuid, uuid, text, uuid[]),
  public.add_valuation(uuid, uuid, date, text) to authenticated;
-- get_snapshot es de invocador y usa estos formateadores puros (no leen nada que RLS no permita al propio usuario).
grant execute on function public._tx_json(public.transactions), public._valuation_json(public.valuations) to authenticated;
