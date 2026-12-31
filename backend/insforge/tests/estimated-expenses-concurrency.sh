#!/usr/bin/env bash
set -euo pipefail
root=$(cd "$(dirname "$0")/.." && pwd)
container="kosmos-estimated-test-$$"
docker run -d --rm --name "$container" -e POSTGRES_PASSWORD=test-only postgres:16 >/dev/null
trap 'docker rm -f "$container" >/dev/null 2>&1 || true' EXIT
docker cp "$root" "$container":/test
for i in {1..30}; do docker exec "$container" pg_isready -U postgres >/dev/null 2>&1 && break; sleep 1; done
docker exec "$container" psql -U postgres -v ON_ERROR_STOP=1 -f /test/tests/estimated-expenses.sql >/dev/null
session="SET ROLE authenticated; SELECT set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',false); SELECT set_config('request.headers','{\"x-kosmos-session\":\"browser-proof\"}',false);"
payment="public.pay_estimated_expense('60000000-0000-4000-8000-000000000001','2026-12','70000000-0000-4000-8000-000000000001',current_date::text,'1000'"
docker exec "$container" psql -U postgres -v ON_ERROR_STOP=1 -c "$session BEGIN; SELECT $payment,'80000000-0000-4000-8000-000000000005'); SELECT pg_sleep(2); COMMIT;" >/dev/null &
first=$!
sleep 0.3
docker exec "$container" psql -U postgres -v ON_ERROR_STOP=1 -c "$session SELECT $payment,'80000000-0000-4000-8000-000000000006');" >/dev/null
wait "$first"
count=$(docker exec "$container" psql -U postgres -Atc "SELECT count(*) FROM public.transactions WHERE id='1aaef3bc-ee78-5a63-8f3c-82b39447edc6'")
test "$count" = 1
echo "Dos pagos simultáneos produjeron un solo movimiento."

docker exec "$container" psql -U postgres -v ON_ERROR_STOP=1 -c "INSERT INTO public.categories(user_id,id,name,kind) VALUES ('00000000-0000-4000-8000-000000000001','50000000-0000-4000-8000-000000000002','Ingreso','income')" >/dev/null
docker exec "$container" psql -U postgres -v ON_ERROR_STOP=1 -c "$session BEGIN; SELECT public.save_transaction('80000000-0000-4000-8000-000000000007',jsonb_build_object('id','a0000000-0000-4000-8000-000000000001','type','income','date',current_date::text,'amount','500','accountId','70000000-0000-4000-8000-000000000001','categoryId','50000000-0000-4000-8000-000000000002'),null,'{}',false); SELECT pg_sleep(2); COMMIT;" >/dev/null &
first=$!
sleep 0.3
docker exec "$container" psql -U postgres -v ON_ERROR_STOP=1 -c "$session SELECT public.set_account_balance('70000000-0000-4000-8000-000000000001','3000','90000000-0000-4000-8000-000000000002');" >/dev/null
wait "$first"
balance=$(docker exec "$container" psql -U postgres -Atc "SELECT 10000 + coalesce((SELECT sum(CASE WHEN type='income' THEN amount ELSE -amount END) FROM public.transactions WHERE account_id='70000000-0000-4000-8000-000000000001'),0) + coalesce((SELECT sum(amount) FROM public.account_balance_adjustments WHERE account_id='70000000-0000-4000-8000-000000000001'),0)")
test "$balance" = 3000
echo "El ajuste esperó al movimiento concurrente y conservó el saldo indicado."
