\set ON_ERROR_STOP on
-- Continúa después de test.sql: comercio N1 desactivado, venta previa confirmada y sin comandas abiertas.
UPDATE public.productos SET stock=32 WHERE id_negocio='N1' AND id_producto='P1';
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',false);
DO $$
DECLARE a uuid; b uuid; res jsonb; again jsonb; tok uuid:=gen_random_uuid();
BEGIN
 PERFORM public.vicora_comanda_operar('N1','CONFIGURAR',gen_random_uuid(),NULL,NULL,'{"habilitado":true}');
 BEGIN
  PERFORM public.vicora_comanda_operar('N1','CREAR',gen_random_uuid(),NULL,NULL,'{"tipo":"MESA","referencia":"A","lineas":[{"id_producto":"P1","cantidad":80}]}');
  RAISE EXCEPTION 'unexpected overstock' USING ERRCODE='XX000';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE '%Stock insuficiente: Pizza.%Disponible para agregar: 32.%' THEN RAISE; END IF; END;
 BEGIN
  PERFORM public.vicora_comanda_operar('N1','CREAR',gen_random_uuid(),NULL,NULL,'{"tipo":"MESA","referencia":"A","lineas":[{"id_producto":"P1","cantidad":20},{"id_producto":"P1","cantidad":13}]}');
  RAISE EXCEPTION 'unexpected duplicate lines overstock' USING ERRCODE='XX000';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE '%Solicitado: 33.%' THEN RAISE; END IF; END;
 BEGIN
  PERFORM public.vicora_comanda_operar('N1','CREAR',gen_random_uuid(),NULL,NULL,'{"tipo":"MESA","referencia":"A","lineas":[{"id_producto":"P2","cantidad":1}]}');
  RAISE EXCEPTION 'unexpected cross-tenant stock' USING ERRCODE='XX000';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE '%Disponible para agregar: 0.%' THEN RAISE; END IF; END;
 res:=public.vicora_comanda_operar('N1','CREAR',tok,NULL,NULL,'{"tipo":"MESA","referencia":"A","lineas":[{"id_producto":"P1","cantidad":20}]}');
 a:=(res->>'id_comanda')::uuid;
 again:=public.vicora_comanda_operar('N1','CREAR',tok,NULL,NULL,'{"tipo":"MESA","referencia":"A","lineas":[{"id_producto":"P1","cantidad":20}]}');
 IF again<>res THEN RAISE EXCEPTION 'early retry duplicated allocation'; END IF;
 PERFORM set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',false);
 BEGIN
  PERFORM public.vicora_comanda_operar('N1','CREAR',gen_random_uuid(),NULL,NULL,'{"tipo":"MESA","referencia":"B","lineas":[{"id_producto":"P1","cantidad":13}]}');
  RAISE EXCEPTION 'unexpected cross-mesa overcommit' USING ERRCODE='XX000';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE '%Disponible para agregar: 12.%' THEN RAISE; END IF; END;
 res:=public.vicora_comanda_operar('N1','CREAR',gen_random_uuid(),NULL,NULL,'{"tipo":"MESA","referencia":"B","lineas":[{"id_producto":"P1","cantidad":12}]}');
 b:=(res->>'id_comanda')::uuid;
 BEGIN
  PERFORM public.vicora_comanda_operar('N1','AGREGAR',gen_random_uuid(),a,1,'{"lineas":[{"id_producto":"P1","cantidad":1}]}');
  RAISE EXCEPTION 'unexpected full allocation add' USING ERRCODE='XX000';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE '%Disponible para agregar: 0.%' THEN RAISE; END IF; END;
 PERFORM public.vicora_comanda_operar('N1','CANCELAR',gen_random_uuid(),b,1,'{}');
 PERFORM public.vicora_comanda_operar('N1','AGREGAR',gen_random_uuid(),a,1,'{"lineas":[{"id_producto":"P1","cantidad":12}]}');
 PERFORM public.vicora_comanda_operar('N1','PREPARAR',gen_random_uuid(),a,2,'{}');
 PERFORM public.vicora_comanda_operar('N1','LISTO',gen_random_uuid(),a,3,'{}');
 IF (SELECT total FROM public.vicora_comandas WHERE id_comanda=a)<>3200 THEN RAISE EXCEPTION 'order total changed'; END IF;
END $$;
RESET ROLE;
DO $$ BEGIN
 IF (SELECT stock FROM productos WHERE id_negocio='N1' AND id_producto='P1')<>32 OR (SELECT count(*) FROM ventas)<>1 OR (SELECT count(*) FROM movimientos_caja)<>1 THEN RAISE EXCEPTION 'early validation touched stock/sales/cash'; END IF;
END $$;
-- Simula una venta por otro módulo después de la comanda.
UPDATE public.productos SET stock=30 WHERE id_negocio='N1' AND id_producto='P1';
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',false);
DO $$ DECLARE a uuid; BEGIN
 SELECT id_comanda INTO a FROM public.vicora_comandas WHERE referencia='A' AND estado='LISTO';
 BEGIN
  PERFORM public.vicora_comanda_operar('N1','COBRAR',gen_random_uuid(),a,4,'{"modalidad":"CONTADO","medio":"EFECTIVO"}');
  RAISE EXCEPTION 'unexpected sale after stock changed' USING ERRCODE='XX000';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE '%Stock insuficiente%' THEN RAISE; END IF; END;
 PERFORM public.vicora_comanda_operar('N1','CANCELAR',gen_random_uuid(),a,4,'{}');
END $$;
RESET ROLE;
DO $$ BEGIN
 IF (SELECT stock FROM productos WHERE id_negocio='N1' AND id_producto='P1')<>30 OR (SELECT count(*) FROM ventas)<>1 OR (SELECT count(*) FROM movimientos_caja)<>1 THEN RAISE EXCEPTION 'final stock rejection leaked changes'; END IF;
END $$;
UPDATE public.productos SET stock=32 WHERE id_negocio='N1' AND id_producto='P1';
SELECT 'Stock anticipado OK: 80/32, productos repetidos, otras mesas, cancelación libera, no descuenta, guardia final permanece' AS resultado;
