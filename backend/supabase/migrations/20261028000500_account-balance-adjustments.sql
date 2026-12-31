create table public.account_balance_adjustments (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  id uuid not null,
  account_id uuid not null,
  date date not null,
  amount bigint not null check (amount between -9007199254740991 and 9007199254740991),
  target bigint not null check (target between -1000000000000 and 1000000000000),
  created_at timestamptz not null default now(),
  primary key (user_id, id),
  foreign key (user_id, account_id) references public.accounts(user_id, id) on delete restrict
);
create index account_balance_adjustments_account_idx on public.account_balance_adjustments(user_id, account_id, date);
alter table public.account_balance_adjustments enable row level security;
revoke all on public.account_balance_adjustments from public, anon, authenticated;
grant select on public.account_balance_adjustments to authenticated;
create policy account_balance_adjustments_own on public.account_balance_adjustments for select to authenticated
  using (user_id = (select auth.uid()));
create policy kosmos_session_required on public.account_balance_adjustments as restrictive for all to authenticated
  using ((select public.kosmos_session_allowed())) with check ((select public.kosmos_session_allowed()));

-- Orden común de bloqueos para ajustes, transferencias y movimientos concurrentes.
create function public.lock_transaction_accounts() returns trigger
language plpgsql set search_path = pg_catalog, public, pg_temp as $$
declare ids uuid[] := '{}'; uid uuid;
begin
  if tg_op <> 'INSERT' then ids := ids || array[old.account_id, old.to_account_id]; uid := old.user_id; end if;
  if tg_op <> 'DELETE' then ids := ids || array[new.account_id, new.to_account_id]; uid := new.user_id; end if;
  perform 1 from public.accounts a where a.user_id = uid and a.id = any(ids) order by a.id for update;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;
revoke all on function public.lock_transaction_accounts() from public, anon, authenticated;
create trigger transactions_balance_lock before insert or update or delete on public.transactions
  for each row execute function public.lock_transaction_accounts();

create function public.guard_adjusted_account_currency() returns trigger
language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
begin
  if new.currency <> old.currency and exists (select 1 from public.account_balance_adjustments where user_id = old.user_id and account_id = old.id) then
    raise exception using errcode = '23514', message = 'account_has_adjustments';
  end if;
  return new;
end;
$$;
revoke all on function public.guard_adjusted_account_currency() from public, anon, authenticated;
create trigger accounts_adjustment_currency_guard before update of currency on public.accounts
  for each row execute function public.guard_adjusted_account_currency();

create function public.set_account_balance(p_account_id uuid, p_target text, p_request_id uuid)
returns jsonb language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
declare
  uid uuid := public._require_user();
  opening bigint;
  target_value bigint;
  prior public.account_balance_adjustments;
  current_value numeric;
  delta numeric;
begin
  if p_account_id is null or p_request_id is null then
    raise exception using errcode = 'P0001', message = 'validation';
  end if;
  target_value := public._text_int(p_target, -1000000000000, 1000000000000, 'saldo');
  if target_value is null then raise exception using errcode = 'P0001', message = 'validation'; end if;
  select opening_balance into opening from public.accounts where user_id = uid and id = p_account_id for update;
  if not found then raise exception using errcode = 'P0001', message = 'not_found'; end if;
  select * into prior from public.account_balance_adjustments where user_id = uid and id = p_request_id;
  if found then
    if prior.account_id <> p_account_id or prior.target <> target_value then
      raise exception using errcode = 'P0001', message = 'request_reused';
    end if;
    return jsonb_build_object('ok', true);
  end if;
  select opening + coalesce(sum(case
    when t.account_id = p_account_id and t.type in ('income', 'divestment') then t.amount
    when t.account_id = p_account_id and t.type in ('expense', 'investment') then -t.amount
    when t.account_id = p_account_id and t.type = 'transfer' then -(t.amount + coalesce(t.fee_amount, 0))
    when t.to_account_id = p_account_id and t.type = 'transfer' then coalesce(t.to_amount, t.amount)
    else 0 end), 0)
    + coalesce((select sum(a.amount) from public.account_balance_adjustments a where a.user_id = uid and a.account_id = p_account_id), 0)
    into current_value from public.transactions t where t.user_id = uid and (t.account_id = p_account_id or t.to_account_id = p_account_id);
  delta := target_value - current_value;
  if abs(current_value) > 9007199254740991 or abs(delta) > 9007199254740991 then
    raise exception using errcode = 'P0001', message = 'validation', detail = 'El saldo excede el rango admitido';
  end if;
  insert into public.account_balance_adjustments(user_id, id, account_id, date, amount, target)
    values (uid, p_request_id, p_account_id, timezone('America/Caracas', now())::date, delta::bigint, target_value);
  return jsonb_build_object('ok', true);
end;
$$;
revoke all on function public.set_account_balance(uuid, text, uuid) from public, anon, authenticated;
grant execute on function public.set_account_balance(uuid, text, uuid) to authenticated;

-- Ambas partes de la instantánea se leen con el mismo snapshot de PostgreSQL.
alter function public.get_snapshot() rename to get_snapshot_without_balance_adjustments;
create function public.get_snapshot() returns jsonb
language sql stable security invoker set search_path = pg_catalog, public, pg_temp as $$
  select public.get_snapshot_without_balance_adjustments() || jsonb_build_object(
    'balanceAdjustments', coalesce((select jsonb_agg(jsonb_build_object(
      'id', a.id, 'accountId', a.account_id, 'date', a.date, 'amount', a.amount::text, 'target', a.target::text
    ) order by a.date, a.created_at, a.id) from public.account_balance_adjustments a), '[]'::jsonb)
  );
$$;
revoke all on function public.get_snapshot() from public, anon, authenticated;
grant execute on function public.get_snapshot() to authenticated;
