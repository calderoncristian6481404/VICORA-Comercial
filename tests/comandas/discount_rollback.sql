\set ON_ERROR_STOP on
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',false);
DO $$ DECLARE a uuid; r jsonb; sale text; BEGIN
 SELECT id_comanda,id_venta INTO a,sale FROM vicora_comandas WHERE referencia='descuento-pesos';
 r:=public.vicora_comanda_operar('N1','COBRAR_DESCUENTO','dddddddd-2222-4444-aaaa-000000000001',a,3,'{"modalidad":"CONTADO","medio":"EFECTIVO","tipo_descuento":"PESOS","valor_descuento":25.50}');
 IF r->>'id_venta'<>sale THEN RAISE EXCEPTION 'rollback lost token replay'; END IF;
 r:=public.vicora_comanda_operar('N1','CREAR',gen_random_uuid(),NULL,NULL,'{"tipo":"MESA","referencia":"descuento-rollback","lineas":[{"id_producto":"P1","cantidad":1}]}');
 a:=(r->>'id_comanda')::uuid;
 PERFORM public.vicora_comanda_operar('N1','PREPARAR',gen_random_uuid(),a,1,'{}');
 PERFORM public.vicora_comanda_operar('N1','LISTO',gen_random_uuid(),a,2,'{}');
 BEGIN
  PERFORM public.vicora_comanda_operar('N1','COBRAR_DESCUENTO',gen_random_uuid(),a,3,'{"modalidad":"CONTADO","medio":"EFECTIVO","tipo_descuento":"PESOS","valor_descuento":1}');
  RAISE EXCEPTION 'rollback wrong charge' USING ERRCODE='XX000';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE '%temporalmente deshabilitados%' THEN RAISE; END IF; END;
 PERFORM public.vicora_comanda_operar('N1','CANCELAR',gen_random_uuid(),a,3,'{}');
END $$;
RESET ROLE;
DO $$ BEGIN IF (SELECT count(*) FROM ventas)<>4 OR (SELECT count(*) FROM movimientos_caja)<>3 OR (SELECT stock FROM productos WHERE id_negocio='N1' AND id_producto='P1')<>26 THEN RAISE EXCEPTION 'rollback modified sale or physical stock'; END IF; END $$;
SELECT 'Comandas descuento rollback OK: no double charge, prior discounted sales intact and new discount safely refused';
