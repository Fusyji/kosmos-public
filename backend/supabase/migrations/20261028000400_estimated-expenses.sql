create table public.estimated_expenses (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  id uuid not null,
  name text not null check (name = btrim(name) and char_length(name) between 1 and 60),
  kind text not null check (kind in ('fixed', 'variable')),
  month text not null check (month ~ '^([0-9]{4})-(0[1-9]|1[0-2])$'),
  day integer not null check (day between 1 and 31),
  amount bigint not null check (amount between 1 and 1000000000000),
  currency text not null check (currency in ('USD', 'VES', 'USDT', 'ARS', 'BTC')),
  category_id uuid not null,
  created_at timestamptz not null default now(),
  primary key (user_id, id),
  foreign key (user_id, category_id) references public.categories(user_id, id) on delete restrict
);
create index estimated_expenses_category_idx on public.estimated_expenses(user_id, category_id);

create function public.check_estimated_expense_category() returns trigger
language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
begin
  perform 1 from public.categories where user_id = new.user_id and id = new.category_id and kind = 'expense' for share;
  if not found then raise exception using errcode = '23514', message = 'invalid_expense_category'; end if;
  return new;
end;
$$;
revoke all on function public.check_estimated_expense_category() from public, anon, authenticated;
create trigger estimated_expense_category before insert or update of category_id on public.estimated_expenses
  for each row execute function public.check_estimated_expense_category();

create function public.guard_estimated_expense_category() returns trigger
language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
begin
  if new.kind <> old.kind and exists (select 1 from public.estimated_expenses where user_id = old.user_id and category_id = old.id) then
    raise exception using errcode = '23514', message = 'category_in_use';
  end if;
  return new;
end;
$$;
revoke all on function public.guard_estimated_expense_category() from public, anon, authenticated;
create trigger categories_estimated_expenses_guard before update of kind on public.categories
  for each row execute function public.guard_estimated_expense_category();

alter table public.estimated_expenses enable row level security;
revoke all on public.estimated_expenses from public, anon, authenticated;
grant select, delete on public.estimated_expenses to authenticated;
grant insert (id, name, kind, month, day, amount, currency, category_id) on public.estimated_expenses to authenticated;
grant update (name, kind, month, day, amount, currency, category_id) on public.estimated_expenses to authenticated;
create policy estimated_expenses_own on public.estimated_expenses for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy kosmos_session_required on public.estimated_expenses as restrictive for all to authenticated
  using ((select public.kosmos_session_allowed())) with check ((select public.kosmos_session_allowed()));

-- La lectura del plan y el alta del movimiento comparten transacción y bloqueo.
create function public.pay_estimated_expense(p_id uuid, p_month text, p_account_id uuid, p_date text, p_amount text, p_request_id uuid)
returns jsonb language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
declare
  uid uuid := public._require_user();
  plan public.estimated_expenses;
  account_currency text;
  bytes bytea;
  tx_id uuid;
begin
  select * into plan from public.estimated_expenses where user_id = uid and id = p_id for update;
  if not found then raise exception using errcode = 'P0001', message = 'not_found'; end if;
  if p_request_id is null or p_month is null or p_month !~ '^([0-9]{4})-(0[1-9]|1[0-2])$' or
    (plan.kind = 'fixed' and p_month < plan.month) or (plan.kind = 'variable' and p_month <> plan.month) then
    raise exception using errcode = 'P0001', message = 'validation', detail = 'El gasto no corresponde al mes seleccionado';
  end if;
  select currency into account_currency from public.accounts where user_id = uid and id = p_account_id for share;
  if account_currency is distinct from plan.currency then
    raise exception using errcode = 'P0001', message = 'validation', detail = 'La cuenta debe tener la misma moneda del gasto';
  end if;
  bytes := substring(sha256(convert_to('kosmos-estimated-expense:' || p_id::text || ':' || p_month, 'UTF8')) from 1 for 16);
  bytes := set_byte(bytes, 6, (get_byte(bytes, 6) & 15) | 80);
  bytes := set_byte(bytes, 8, (get_byte(bytes, 8) & 63) | 128);
  tx_id := encode(bytes, 'hex')::uuid;
  return public.save_transaction(p_request_id, jsonb_build_object(
    'id', tx_id, 'type', 'expense', 'date', p_date, 'amount', p_amount,
    'accountId', p_account_id, 'categoryId', plan.category_id, 'description', plan.name
  ), null, '{}'::uuid[], false);
end;
$$;
revoke all on function public.pay_estimated_expense(uuid, text, uuid, text, text, uuid) from public, anon, authenticated;
grant execute on function public.pay_estimated_expense(uuid, text, uuid, text, text, uuid) to authenticated;
