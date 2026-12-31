-- Fase 02.1 · 0001 · Endurecimiento de privilegios por defecto.
-- Verificado en appfinanzas (2.3.3) y en la instancia local: las tablas que crea postgres en public nacen con
-- INSERT/SELECT/UPDATE/DELETE para anon y authenticated, y las funciones con EXECUTE para PUBLIC.
-- Esto es una red de seguridad: cada migración posterior revoca y concede de forma explícita igualmente.

alter default privileges for role postgres in schema public revoke all on tables from anon, authenticated;
alter default privileges for role postgres in schema public revoke all on sequences from anon, authenticated;
-- Sin «in schema»: una entrada por esquema solo AÑADE privilegios; el EXECUTE de PUBLIC es global.
alter default privileges for role postgres revoke execute on functions from public;

-- Solo Supabase: sus privilegios por defecto también cubren las funciones; se retiran igual que las tablas.
alter default privileges for role postgres in schema public revoke all on functions from anon, authenticated;
