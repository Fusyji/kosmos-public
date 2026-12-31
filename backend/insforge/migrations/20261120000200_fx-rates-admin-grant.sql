-- Prueba real contra Supabase (20/11/2026): service_role no podía leer fx_rates (42501) porque solo authenticated tenía SELECT.
-- La herramienta del operador (fx-admin-store: lectura e INSERT directo con la clave de servidor) necesita estos permisos.
-- En InsForge project_admin ya los tenía por ser dueño: el grant es idempotente e inocuo. RLS no aplica (BYPASSRLS).
grant select, insert on public.fx_rates to project_admin;
