-- Fase 02.1 · 0004 · Triggers de integridad. Todas son funciones de INVOCADOR (no elevan privilegios);
-- el privilegio EXECUTE de una función de trigger no se comprueba al dispararse, así que se revoca a todos.

-- Inmutables y versión de fila (tablas con id + row_version).
create function public.tg_touch_versioned() returns trigger
language plpgsql set search_path = pg_catalog, public, pg_temp as $$
begin
  if new.user_id is distinct from old.user_id or new.id is distinct from old.id then
    raise exception using errcode = 'P0001', message = 'immutable_field', detail = 'user_id e id no se pueden modificar';
  end if;
  new.created_at := old.created_at;
  new.updated_at := now();
  new.row_version := old.row_version + 1;
  return new;
end $$;

create function public.tg_touch_settings() returns trigger
language plpgsql set search_path = pg_catalog, public, pg_temp as $$
begin
  if new.user_id is distinct from old.user_id then
    raise exception using errcode = 'P0001', message = 'immutable_field', detail = 'user_id no se puede modificar';
  end if;
  new.created_at := old.created_at;
  new.updated_at := now();
  return new;
end $$;

create trigger accounts_touch before update on public.accounts for each row execute function public.tg_touch_versioned();
create trigger categories_touch before update on public.categories for each row execute function public.tg_touch_versioned();
create trigger investments_touch before update on public.investments for each row execute function public.tg_touch_versioned();
create trigger budgets_touch before update on public.budgets for each row execute function public.tg_touch_versioned();
create trigger transactions_touch before update on public.transactions for each row execute function public.tg_touch_versioned();
create trigger user_settings_touch before update on public.user_settings for each row execute function public.tg_touch_settings();

-- Moneda inmutable si la cuenta tiene movimientos (regla de saveAccount).
create function public.tg_account_guard() returns trigger
language plpgsql set search_path = pg_catalog, public, pg_temp as $$
begin
  if new.currency <> old.currency and exists (
    select 1 from public.transactions t
    where t.user_id = old.user_id and (t.account_id = old.id or t.to_account_id = old.id)
  ) then
    raise exception using errcode = 'P0001', message = 'account_has_movements', detail = 'No se puede cambiar la moneda de una cuenta con movimientos';
  end if;
  return new;
end $$;
create trigger accounts_guard before update of currency on public.accounts for each row execute function public.tg_account_guard();

-- Moneda inmutable si la inversión tiene movimientos (regla de saveInvestment).
create function public.tg_investment_guard() returns trigger
language plpgsql set search_path = pg_catalog, public, pg_temp as $$
begin
  if new.currency <> old.currency and exists (
    select 1 from public.transactions t where t.user_id = old.user_id and t.investment_id = old.id
  ) then
    raise exception using errcode = 'P0001', message = 'investment_has_movements', detail = 'No se puede cambiar la moneda de una inversión con movimientos';
  end if;
  return new;
end $$;
create trigger investments_guard before update of currency on public.investments for each row execute function public.tg_investment_guard();

-- Tipo de categoría inmutable si está en uso (regla de saveCategory).
create function public.tg_category_guard() returns trigger
language plpgsql set search_path = pg_catalog, public, pg_temp as $$
begin
  if new.kind <> old.kind and (
    exists (select 1 from public.transactions t where t.user_id = old.user_id and t.category_id = old.id)
    or exists (select 1 from public.budgets b where b.user_id = old.user_id and b.category_id = old.id)
  ) then
    raise exception using errcode = 'P0001', message = 'category_in_use', detail = 'No se puede cambiar el tipo de una categoría en uso';
  end if;
  return new;
end $$;
create trigger categories_guard before update of kind on public.categories for each row execute function public.tg_category_guard();

-- Reglas entre filas de un movimiento (réplica de checkTransaction, sin la fecha futura, que valida la RPC).
create function public.tg_transaction_validate() returns trigger
language plpgsql set search_path = pg_catalog, public, pg_temp as $$
declare
  v_from text;
  v_to text;
  v_inv text;
  v_kind text;
begin
  select a.currency into v_from from public.accounts a where a.user_id = new.user_id and a.id = new.account_id;
  if v_from is null then
    raise exception using errcode = 'P0001', message = 'not_found', detail = 'accountId';
  end if;
  if new.type = 'transfer' then
    select a.currency into v_to from public.accounts a where a.user_id = new.user_id and a.id = new.to_account_id;
    if v_to is null then
      raise exception using errcode = 'P0001', message = 'not_found', detail = 'toAccountId';
    end if;
    if v_to = v_from and new.to_amount <> new.amount then
      raise exception using errcode = 'P0001', message = 'validation', detail = 'En la misma moneda el importe enviado y el recibido deben coincidir';
    end if;
  elsif new.type in ('investment', 'divestment') then
    select i.currency into v_inv from public.investments i where i.user_id = new.user_id and i.id = new.investment_id;
    if v_inv is null then
      raise exception using errcode = 'P0001', message = 'not_found', detail = 'investmentId';
    end if;
    if v_inv <> v_from then
      raise exception using errcode = 'P0001', message = 'validation', detail = 'La cuenta y la inversión deben estar en la misma moneda';
    end if;
  else
    select c.kind into v_kind from public.categories c where c.user_id = new.user_id and c.id = new.category_id;
    if v_kind is null then
      raise exception using errcode = 'P0001', message = 'not_found', detail = 'categoryId';
    end if;
    if v_kind <> new.type then
      raise exception using errcode = 'P0001', message = 'validation', detail = 'La categoría no corresponde al tipo de movimiento';
    end if;
  end if;
  return new;
end $$;
create trigger transactions_validate before insert or update on public.transactions for each row execute function public.tg_transaction_validate();

-- Una instantánea solo puede contener movimientos de la MISMA inversión y del mismo usuario.
create function public.tg_valuation_tx_validate() returns trigger
language plpgsql set search_path = pg_catalog, public, pg_temp as $$
begin
  if not exists (
    select 1 from public.valuations v join public.transactions t
      on t.user_id = v.user_id and t.investment_id = v.investment_id
    where v.user_id = new.user_id and v.id = new.valuation_id and t.id = new.transaction_id
  ) then
    raise exception using errcode = 'P0001', message = 'validation', detail = 'El movimiento no pertenece a la inversión valorada';
  end if;
  return new;
end $$;
create trigger valuation_transactions_validate before insert or update on public.valuation_transactions for each row execute function public.tg_valuation_tx_validate();

-- Historial: nunca se modifica. (El borrado no se bloquea: lo usa la cascada al eliminar el usuario; a los clientes se les niega por privilegios.)
create function public.tg_ledger_revisions_immutable() returns trigger
language plpgsql set search_path = pg_catalog, public, pg_temp as $$
begin
  raise exception using errcode = 'P0001', message = 'immutable_history', detail = 'El historial es de solo anexado';
end $$;
create trigger ledger_revisions_immutable before update on public.ledger_revisions for each row execute function public.tg_ledger_revisions_immutable();

revoke all on function public.tg_touch_versioned(), public.tg_touch_settings(), public.tg_account_guard(),
  public.tg_investment_guard(), public.tg_category_guard(), public.tg_transaction_validate(),
  public.tg_valuation_tx_validate(), public.tg_ledger_revisions_immutable() from public, anon, authenticated;
