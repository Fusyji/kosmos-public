-- Cuentas por cobrar: los abonos son seguimiento, nunca movimientos contables.
create table public.pending_income (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  id uuid not null,
  name text not null check (name = btrim(name) and char_length(name) between 1 and 60),
  currency text not null check (currency in ('USD', 'VES', 'USDT', 'ARS', 'BTC')),
  amount bigint not null check (amount between 1 and 1000000000000),
  created_at timestamptz not null default now(),
  primary key (user_id, id)
);

create table public.pending_income_payments (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  id uuid not null,
  pending_income_id uuid not null,
  date date not null,
  amount bigint not null check (amount between 1 and 1000000000000),
  created_at timestamptz not null default now(),
  primary key (user_id, id),
  foreign key (user_id, pending_income_id) references public.pending_income(user_id, id) on delete cascade
);
create index pending_income_payments_parent_idx on public.pending_income_payments(user_id, pending_income_id);

-- El bloqueo serializa los abonos simultáneos a una misma cuenta por cobrar.
create function public.check_pending_income_payment() returns trigger
language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
declare total bigint; paid numeric;
begin
  select amount into total from public.pending_income
    where user_id = new.user_id and id = new.pending_income_id for update;
  if not found then raise exception using errcode = '23503', message = 'pending_income_not_found'; end if;
  select coalesce(sum(amount), 0) into paid from public.pending_income_payments
    where user_id = new.user_id and pending_income_id = new.pending_income_id;
  if paid + new.amount > total then
    raise exception using errcode = '23514', message = 'payment_exceeds_remaining';
  end if;
  return new;
end;
$$;
revoke all on function public.check_pending_income_payment() from public, anon, authenticated;
create trigger pending_income_payment_limit before insert on public.pending_income_payments
  for each row execute function public.check_pending_income_payment();

alter table public.pending_income enable row level security;
alter table public.pending_income_payments enable row level security;
revoke all on public.pending_income, public.pending_income_payments from public, anon, authenticated;
grant select, delete on public.pending_income, public.pending_income_payments to authenticated;
grant insert (id, name, currency, amount) on public.pending_income to authenticated;
grant insert (id, pending_income_id, date, amount) on public.pending_income_payments to authenticated;
create policy pending_income_own on public.pending_income for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy pending_income_payments_own on public.pending_income_payments for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy kosmos_session_required on public.pending_income as restrictive for all to authenticated
  using ((select public.kosmos_session_allowed())) with check ((select public.kosmos_session_allowed()));
create policy kosmos_session_required on public.pending_income_payments as restrictive for all to authenticated
  using ((select public.kosmos_session_allowed())) with check ((select public.kosmos_session_allowed()));

create function public.pending_income_snapshot() returns jsonb
language sql stable security invoker set search_path = pg_catalog, public, pg_temp as $$
  select jsonb_build_object(
    'incomes', coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'name', i.name, 'currency', i.currency, 'amount', i.amount) order by i.created_at, i.id)
      from public.pending_income i), '[]'::jsonb),
    'payments', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'pendingIncomeId', p.pending_income_id, 'date', p.date, 'amount', p.amount) order by p.date, p.created_at, p.id)
      from public.pending_income_payments p), '[]'::jsonb)
  );
$$;
revoke all on function public.pending_income_snapshot() from public, anon, authenticated;
grant execute on function public.pending_income_snapshot() to authenticated;
