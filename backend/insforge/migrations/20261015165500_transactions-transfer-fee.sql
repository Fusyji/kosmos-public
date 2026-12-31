-- MULTIMONEDA 02 · Comisión opcional en transferencias entre cuentas.
-- SOLO LOCAL: no aplicar en InsForge Cloud sin autorización del propietario.
--
-- POR QUÉ ES NECESARIA (única razón):
-- Una transferencia puede conllevar una comisión cobrada por el origen (p. ej.
-- exchange o intermediario). La comisión se debita de la cuenta de origen ADEMÁS
-- del importe principal y se expresa en la moneda de esa cuenta. Sin columna
-- propia no sería posible registrarla, ni auditarla en exportaciones, ni
-- debitar exactamente principal + comisión en los saldos derivados del dominio.
--
-- REGLAS DEL DOMINIO (MULTIMONEDA 02):
--  * Comisión OPCIONAL; ausente = cero = comportamiento idéntico a 01A/01B.
--  * El importe principal (`amount`) permanece SEPARADO de la comisión.
--  * Débito de origen = principal + comisión; crédito de destino = to_amount
--    (nunca se modifica por la comisión).
--  * La comisión NUNCA entra en la tasa de cambio: `to_amount` sigue derivándose
--    de `amount` solamente (el trigger de coherencia 01A/01B no cambia en eso).
--  * No es un ingreso ficticio, no duplica el egreso, no es una segunda
--    transferencia y NO se contabiliza como gasto presupuestario (las
--    transferencias siguen fuera de periodSummary/budgetUsage del dominio).
--  * Compatibilidad con USD, VES y USDT y con los tres modos de tasa existentes.
--
-- EXTENSIONES FUTURAS (NO implementadas aquí, documentadas a propósito):
--  * Comisión debitada del destino y comisión en una tercera moneda.
--  * Repartos complejos de gastos entre cuentas.
--
-- GARANTÍAS DE COMPATIBILIDAD (estrictamente aditiva):
--  * Columna nueva ANULABLE `fee_amount bigint`: las transferencias históricas
--    quedan con comisión NULL = cero; ninguna fila existente se reescribe.
--  * CHECK nueva y exclusiva de la comisión (rango y solidez con `transfer`).
--  * `_parse_tx`, `_tx_json`, `tg_transaction_rate_check` y `save_transaction`
--    se reemplazan por versiones compatibles (MISMAS firmas y privilegios;
--    patrón de 01A/01B): el contrato RPC no cambia.
--  * No se modifican RLS, datos existentes, migraciones ya aplicadas, tasas
--    históricas ni la lógica de referencias 01B (salvo compatibilidad estricta:
--    `_tx_json` expone el campo nuevo; el trigger solo añade validación de la
--    comisión sin tocar la coherencia tasa ↔ importe recibido).

-- 1) Referencia de la comisión (nullable; NULL = sin comisión = cero).
alter table public.transactions drop constraint if exists transactions_fee_scope;
alter table public.transactions add column if not exists fee_amount bigint;
alter table public.transactions
  add constraint transactions_fee_scope check (
    fee_amount is null or (type = 'transfer' and fee_amount between 0 and 1000000000000)
  );

-- 2) Trigger: toda la lógica de 01A/01B MÁS la validación de la comisión.
--    La coherencia tasa ↔ to_amount sigue calculándose SOLO con `amount`:
--    la comisión jamás entra en la tasa de cambio.
drop trigger if exists transactions_rate_check on public.transactions;
create or replace function public.tg_transaction_rate_check() returns trigger
language plpgsql set search_path = pg_catalog, public, pg_temp as $$
declare
  v_from text;
  v_to text;
  v_expected numeric;
  v_q numeric;
  v_r numeric;
  v_fx_base text;
  v_fx_quote text;
  v_fx_rate numeric;
  v_fx_date date;
begin
  -- MULTIMONEDA 02: la comisión es exclusiva de transferencias, no negativa y
  -- acotada al máximo del dominio (defensa en profundidad: `_parse_tx` ya lo
  -- garantiza; las CHECK se evalúan DESPUÉS del trigger).
  if new.fee_amount is not null then
    if new.type <> 'transfer' then
      perform public._fail('validation', 'La comisión solo aplica a transferencias');
    end if;
    if new.fee_amount < 0 or new.fee_amount > 1000000000000 then
      perform public._fail('validation', 'La comisión está fuera de rango');
    end if;
  end if;
  if new.rate is null then
    if new.rate_effective_date is not null or new.rate_source is not null or new.rate_verification_method is not null then
      perform public._fail('validation', 'Metadatos de tasa sin tasa');
    end if;
    if new.rate_fx_rate_id is not null then
      perform public._fail('validation', 'Referencia de tasa sin tasa');
    end if;
    return new;
  end if;
  -- Defensa en profundidad: `_parse_tx` ya garantiza rate > 0, pero el trigger
  -- no divide por una tasa que no sea positiva (las CHECK se evalúan DESPUÉS).
  if new.rate <= 0 then
    perform public._fail('validation', 'La tasa debe ser positiva');
  end if;
  if new.type <> 'transfer' or new.to_account_id is null then
    perform public._fail('validation', 'La tasa solo aplica a transferencias');
  end if;
  if new.to_amount is null then
    perform public._fail('validation', 'La tasa exige importe recibido');
  end if;
  -- Precisión funcional: 1–8 decimales significativos (el contrato del dominio).
  -- NUMERIC(30,12) admite 12, pero el relleno de ceros NO es precisión añadida:
  -- "876.797600000000" es válido (== trunc a 8) y "876.797612345678" se RECHAZA
  -- aquí (nunca se trunca en silencio una tasa declarada por el usuario).
  if new.rate <> trunc(new.rate, 8) then
    perform public._fail('validation', 'La tasa admite como máximo 8 decimales significativos');
  end if;
  select a.currency into v_from from public.accounts a where a.user_id = new.user_id and a.id = new.account_id;
  select a.currency into v_to from public.accounts a where a.user_id = new.user_id and a.id = new.to_account_id;
  if v_from is null or v_to is null then
    perform public._fail('validation', 'Cuentas de la transferencia inexistentes');
  end if;
  if not ((v_from = 'USD' and v_to = 'VES') or (v_from = 'VES' and v_to = 'USD')) then
    perform public._fail('validation', 'La tasa solo aplica entre USD y VES');
  end if;
  -- MULTIMONEDA 01B: si el movimiento referencia un registro de fx_rates, la
  -- AUTORIDAD (PostgreSQL) comprueba contra la propia tabla que el registro
  -- existe (la FK ya lo garantiza), que el par es USD/VES, que la tasa coincide
  -- EXACTAMENTE (NUMERIC = NUMERIC, sin redondeos) y que la fecha efectiva es la
  -- del registro. Un id falsificado o una tasa que no case se rechazan aquí,
  -- con independencia de lo que el cliente haya declarado.
  if new.rate_fx_rate_id is not null then
    if new.rate_verification_method is distinct from 'seleccionada-fx-rates' then
      perform public._fail('validation', 'La referencia de tasa exige verificación seleccionada-fx-rates');
    end if;
    if new.rate_source is distinct from 'usuario' then
      perform public._fail('validation', 'La referencia de tasa exige procedencia usuario');
    end if;
    select f.base_currency, f.quote_currency, f.rate, f.effective_date
      into v_fx_base, v_fx_quote, v_fx_rate, v_fx_date
      from public.fx_rates f where f.id = new.rate_fx_rate_id;
    if not found then
      perform public._fail('validation', 'La referencia de tasa no existe');
    end if;
    if v_fx_base is distinct from 'USD' or v_fx_quote is distinct from 'VES' then
      perform public._fail('validation', 'La referencia de tasa debe ser el par USD/VES');
    end if;
    if v_fx_rate is distinct from new.rate then
      perform public._fail('validation', 'La tasa no coincide con el registro de referencia');
    end if;
    if new.rate_effective_date is distinct from v_fx_date then
      perform public._fail('validation', 'La fecha de la tasa no coincide con el registro de referencia');
    end if;
  end if;
  -- Coherencia tasa ↔ importe recibido (validada también en PostgreSQL, para que
  -- una solicitud manipulada no guarde una tasa contradictoria con los importes).
  -- Mismo redondeo que el cliente: «mitad hacia fuera de cero», sobre NUMERIC
  -- exacto (nunca coma flotante), con la orientación canónica VES por 1 USD.
  if v_from = 'USD' then
    v_expected := round(new.amount * new.rate); -- céntimos USD × tasa = céntimos VES
  else
    v_q := trunc(new.amount / new.rate);        -- céntimos VES ÷ tasa = céntimos USD
    v_r := new.amount - (v_q * new.rate);       -- resto exacto (el producto es exacto)
    v_expected := case when v_r * 2 >= new.rate then v_q + 1 else v_q end;
  end if;
  if new.to_amount <> v_expected then
    perform public._fail('validation', 'El importe recibido no corresponde a la tasa declarada');
  end if;
  return new;
end $$;
create trigger transactions_rate_check
  before insert or update on public.transactions
  for each row execute function public.tg_transaction_rate_check();

-- 3) _tx_json: exponer la comisión al cliente (jsonb_strip_nulls la omite si no
--    existe; una comisión guardada como 0 se expone como "0"). Así el ledger
--    (ledger_revisions.before/after) conserva la trazabilidad de la comisión.
create or replace function public._tx_json(t public.transactions) returns jsonb
language sql stable set search_path = pg_catalog, public, pg_temp as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'id', t.id, 'type', t.type, 'date', to_char(t.date, 'YYYY-MM-DD'), 'amount', t.amount::text,
    'accountId', t.account_id, 'toAccountId', t.to_account_id, 'toAmount', t.to_amount::text,
    'categoryId', t.category_id, 'investmentId', t.investment_id, 'quantity', t.quantity::text,
    'closesPosition', case when t.closes_position then true end, 'description', t.description,
    'rate', t.rate::text, 'rateEffectiveDate', to_char(t.rate_effective_date, 'YYYY-MM-DD'),
    'rateSource', t.rate_source, 'rateVerificationMethod', t.rate_verification_method,
    'rateFxRateId', t.rate_fx_rate_id::text,
    'feeAmount', t.fee_amount::text,
    'rowVersion', t.row_version::text))
$$;

-- 4) _parse_tx: aceptar la comisión (entero como texto, 0..10^12) y fijar su
--    alcance EN EL SERVIDOR. `amount` no se toca: principal y comisión van
--    separados y la comisión nunca participa en la tasa.
create or replace function public._parse_tx(p_uid uuid, p jsonb) returns public.transactions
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
                       'investmentId', 'quantity', 'closesPosition', 'description',
                       'rate', 'rateEffectiveDate', 'rateSource', 'rateVerificationMethod', 'rateFxRateId',
                       'feeAmount']) then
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
  -- MULTIMONEDA 02: comisión opcional de la transferencia, en la moneda de la
  -- cuenta de origen (unidades menores, entero exacto). Un "0" explícito se
  -- guarda como 0 (equivalente a ausente); negativos, no enteros y fuera de
  -- rango se rechazan aquí (nunca se trunca en silencio).
  if p ? 'feeAmount' and jsonb_typeof(p -> 'feeAmount') <> 'null' then
    r.fee_amount := public._wire_int(p, 'feeAmount', 0, 1000000000000, false);
    if r.fee_amount is not null and r.type <> 'transfer' then
      perform public._fail('validation', 'La comisión solo aplica a transferencias');
    end if;
  end if;
  -- MULTIMONEDA 01A/01B: trazabilidad de tasa (opcional; sin tasa => sin metadatos).
  if p ? 'rate' and jsonb_typeof(p -> 'rate') <> 'null' then
    if jsonb_typeof(p -> 'rate') <> 'string' then
      perform public._fail('validation', 'rate debe ser texto decimal');
    end if;
    r.rate := public._text_numeric(p ->> 'rate', 'rate');
    if r.rate <= 0 then
      perform public._fail('validation', 'La tasa debe ser positiva');
    end if;
  end if;
  if p ? 'rateEffectiveDate' and jsonb_typeof(p -> 'rateEffectiveDate') <> 'null' then
    r.rate_effective_date := public._wire_date(p, 'rateEffectiveDate');
  end if;
  if p ? 'rateSource' and jsonb_typeof(p -> 'rateSource') <> 'null' then
    if jsonb_typeof(p -> 'rateSource') <> 'string' then
      perform public._fail('validation', 'rateSource debe ser texto');
    end if;
    r.rate_source := nullif(btrim(p ->> 'rateSource'), '');
    -- Procedencia inequívoca: en un movimiento la tasa la declara el usuario.
    if r.rate_source is not null and r.rate_source <> 'usuario' then
      perform public._fail('validation', 'rateSource no válido: la tasa de una transferencia la declara el usuario');
    end if;
  end if;
  if p ? 'rateVerificationMethod' and jsonb_typeof(p -> 'rateVerificationMethod') <> 'null' then
    if jsonb_typeof(p -> 'rateVerificationMethod') <> 'string'
       or (p ->> 'rateVerificationMethod') not in ('declarada-usuario', 'seleccionada-fx-rates') then
      perform public._fail('validation', 'rateVerificationMethod no válido: un usuario no puede declararse verificado por un tercero');
    end if;
    r.rate_verification_method := p ->> 'rateVerificationMethod';
  end if;
  -- MULTIMONEDA 01B: la referencia a fx_rates. El cliente envía SOLO el id; la
  -- coherencia id <-> tasa <-> fecha <-> par la valida el trigger contra la
  -- tabla (la autoridad es PostgreSQL, nunca la declaración del navegador).
  if p ? 'rateFxRateId' and jsonb_typeof(p -> 'rateFxRateId') <> 'null' then
    if jsonb_typeof(p -> 'rateFxRateId') <> 'string' then
      perform public._fail('validation', 'rateFxRateId debe ser un UUID');
    end if;
    r.rate_fx_rate_id := public._wire_uuid(p, 'rateFxRateId', true);
  end if;
  if r.rate_fx_rate_id is not null then
    if r.rate is null then
      perform public._fail('validation', 'La referencia de tasa exige la tasa');
    end if;
    -- Procedencia declarada pero INCONSISTENTE con la referencia: rechazo
    -- (nada de corregir en silencio una afirmación del cliente).
    if r.rate_verification_method is not null and r.rate_verification_method <> 'seleccionada-fx-rates' then
      perform public._fail('validation', 'La referencia de tasa exige verificación seleccionada-fx-rates');
    end if;
    -- La autoridad fija la procedencia de la referencia histórica.
    r.rate_source := 'usuario';
    r.rate_verification_method := 'seleccionada-fx-rates';
  elsif r.rate_verification_method = 'seleccionada-fx-rates' then
    -- «Seleccionada de fx_rates» SIN referencia: procedencia falsificada.
    perform public._fail('validation', 'rateVerificationMethod no válido: una tasa seleccionada de fx_rates exige su referencia');
  end if;
  if (r.rate is null) <> (r.rate_effective_date is null) then
    perform public._fail('validation', 'La tasa y su fecha van juntas');
  end if;
  if r.rate is not null and (r.rate_source is null or r.rate_verification_method is null) then
    perform public._fail('validation', 'La tasa exige fuente y procedencia');
  end if;
  if r.rate is not null and r.rate_effective_date > r.date then
    perform public._fail('validation', 'La fecha de la tasa no puede ser posterior a la del movimiento');
  end if;
  return r;
end $$;

-- 5) save_transaction: la comisión entra en idempotencia, UPDATE e INSERT.
--    Mismo contrato (firma y privilegios) que en 01A/01B.
create or replace function public.save_transaction(p_request_id uuid, p_tx jsonb, p_expected_version text default null,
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
         and v_old.description is not distinct from v_new.description
         and v_old.rate is not distinct from v_new.rate
         and v_old.rate_effective_date is not distinct from v_new.rate_effective_date
         and v_old.rate_source is not distinct from v_new.rate_source
         and v_old.rate_verification_method is not distinct from v_new.rate_verification_method
         and v_old.rate_fx_rate_id is not distinct from v_new.rate_fx_rate_id
         and v_old.fee_amount is not distinct from v_new.fee_amount then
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
      closes_position = v_new.closes_position, description = v_new.description,
      rate = v_new.rate, rate_effective_date = v_new.rate_effective_date,
      rate_source = v_new.rate_source, rate_verification_method = v_new.rate_verification_method,
      rate_fx_rate_id = v_new.rate_fx_rate_id, fee_amount = v_new.fee_amount
    where t.user_id = v_uid and t.id = v_new.id and t.row_version = v_expected
    returning * into v_new;
    if not found then perform public._fail('conflict', 'El movimiento cambió en otro dispositivo'); end if;
  else
    insert into public.transactions (user_id, id, type, date, amount, account_id, to_account_id, to_amount,
      category_id, investment_id, quantity, closes_position, description,
      rate, rate_effective_date, rate_source, rate_verification_method, rate_fx_rate_id, fee_amount)
    values (v_uid, v_new.id, v_new.type, v_new.date, v_new.amount, v_new.account_id, v_new.to_account_id, v_new.to_amount,
      v_new.category_id, v_new.investment_id, v_new.quantity, v_new.closes_position, v_new.description,
      v_new.rate, v_new.rate_effective_date, v_new.rate_source, v_new.rate_verification_method, v_new.rate_fx_rate_id,
      v_new.fee_amount)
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

-- 6) Privilegios idénticos a 01A/01B: solo `save_transaction` (SECURITY DEFINER)
--    es invocable por la app; los auxiliares quedan SIN EXECUTE para los roles
--    cliente (el trigger no necesita EXECUTE: se dispara como dueño). `create
--    or replace` conserva los ACL, este bloque los reafirma de forma idempotente.
revoke all on function
  public._parse_tx(uuid, jsonb),
  public.tg_transaction_rate_check(),
  public._text_numeric(text, text)
from public, anon, authenticated;
revoke all on function public.save_transaction(uuid, jsonb, text, uuid[], boolean) from public, anon;
grant execute on function public.save_transaction(uuid, jsonb, text, uuid[], boolean) to authenticated;
