-- BCV 02.4 · Procedencia automatica por intermediario para fx_rates.
-- SOLO LOCAL: no aplicar en InsForge Cloud sin autorizacion del propietario.
--
-- 'automatico-tercero' Nunca equivale a 'automatico-verificado' (verificacion
-- oficial directa del BCV, aun bloqueada por TLS del sitio). Un intermediario
-- (bcv.today, dolarapi) puede ir por detras de la publicacion oficial: la app
-- muestra esa procedencia explicita y jamas sobrescribe el historico.

alter table public.fx_rates
  drop constraint if exists fx_rates_verification_method_check,
  add constraint fx_rates_verification_method_check
    check (verification_method in ('manual-operador', 'automatico-verificado', 'automatico-tercero'));
