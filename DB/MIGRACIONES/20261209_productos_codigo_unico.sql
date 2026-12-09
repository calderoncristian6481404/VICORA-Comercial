-- Impide duplicados concurrentes en altas manuales e importaciones.
-- Códigos vacíos siguen permitidos; no se cambian productos existentes.
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '20s';
CREATE UNIQUE INDEX productos_codigo_unico_negocio_20261209
 ON public.productos (id_negocio, lower(btrim(codigo)))
 WHERE nullif(btrim(codigo),'') IS NOT NULL;
