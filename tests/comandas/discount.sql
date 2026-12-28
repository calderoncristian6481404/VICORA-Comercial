\set ON_ERROR_STOP on
-- Continua en el PostgreSQL aislado: stock 32, una venta anterior.
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',false);
DO $$
DECLARE a uuid; b uuid; c uuid; r jsonb; again jsonb; pay jsonb; inval jsonb; tok uuid:='dddddddd-2222-4444-aaaa-000000000001';
BEGIN
 r:=public.vicora_comanda_operar('N1','CREAR',gen_random_uuid(),NULL,NULL,'{"tipo":"MESA","referencia":"descuento-pesos","lineas":[{"id_producto":"P1","cantidad":2}]}');
 a:=(r->>'id_comanda')::uuid;
 PERFORM public.vicora_comanda_operar('N1','PREPARAR',gen_random_uuid(),a,1,'{}');
 PERFORM public.vicora_comanda_operar('N1','LISTO',gen_random_uuid(),a,2,'{}');
 pay:='{"modalidad":"CONTADO","medio":"EFECTIVO","tipo_descuento":"PESOS","valor_descuento":25.50}';
 FOR inval IN SELECT value FROM jsonb_array_elements('[{"valor_descuento":-1},{"valor_descuento":0},{"valor_descuento":200},{"valor_descuento":0.001},{"valor_descuento":"25"},{"tipo_descuento":"PORCENTAJE","valor_descuento":100},{"tipo_descuento":"PORCENTAJE","valor_descuento":0.001},{"tipo_descuento":"INVALIDO"}]') LOOP
  BEGIN
   PERFORM public.vicora_comanda_operar('N1','COBRAR_DESCUENTO',gen_random_uuid(),a,3,pay||inval);
   RAISE EXCEPTION 'unexpected invalid discount sale' USING ERRCODE='XX000';
  EXCEPTION WHEN raise_exception THEN IF lower(SQLERRM) NOT LIKE '%descuento%' THEN RAISE; END IF; END;
 END LOOP;
 BEGIN
  PERFORM public.vicora_comanda_operar('N1','COBRAR_DESCUENTO',gen_random_uuid(),a,3,'{"modalidad":"PARCIAL","medio":"EFECTIVO","id_cliente":"C1","anticipo":170,"tipo_descuento":"PORCENTAJE","valor_descuento":20}');
  RAISE EXCEPTION 'unexpected partial exceeds discounted total' USING ERRCODE='XX000';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE '%Anticipo inválido%' THEN RAISE; END IF; END;
 BEGIN
  PERFORM public.vicora_comanda_operar('N1','COBRAR',gen_random_uuid(),a,3,pay);
  RAISE EXCEPTION 'unexpected silently ignored discount' USING ERRCODE='XX000';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE '%cobro con descuento%' THEN RAISE; END IF; END;
 PERFORM set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000003',false);
 BEGIN
  PERFORM public.vicora_comanda_operar('N1','COBRAR_DESCUENTO',gen_random_uuid(),a,3,pay);
  RAISE EXCEPTION 'unexpected cross tenant discount' USING ERRCODE='XX000';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',false);
 r:=public.vicora_comanda_operar('N1','COBRAR_DESCUENTO',tok,a,3,pay);
 again:=public.vicora_comanda_operar('N1','COBRAR_DESCUENTO',tok,a,3,pay);
 IF r<>again THEN RAISE EXCEPTION 'discount token replay differed'; END IF;
 again:=public.vicora_comanda_operar('N1','COBRAR_DESCUENTO',gen_random_uuid(),a,3,pay);
 IF again->>'id_venta'<>r->>'id_venta' OR again->>'repetida'<>'true' THEN RAISE EXCEPTION 'discount double sale'; END IF;

 r:=public.vicora_comanda_operar('N1','CREAR',gen_random_uuid(),NULL,NULL,'{"tipo":"MESA","referencia":"descuento-parcial","lineas":[{"id_producto":"P1","cantidad":3}]}');
 b:=(r->>'id_comanda')::uuid;
 PERFORM public.vicora_comanda_operar('N1','PREPARAR',gen_random_uuid(),b,1,'{}');
 PERFORM public.vicora_comanda_operar('N1','LISTO',gen_random_uuid(),b,2,'{}');
 PERFORM public.vicora_comanda_operar('N1','COBRAR_DESCUENTO',gen_random_uuid(),b,3,'{"modalidad":"PARCIAL","medio":"TRANSFERENCIA","id_cliente":"C1","anticipo":100,"tipo_descuento":"PORCENTAJE","valor_descuento":12.5}');

 r:=public.vicora_comanda_operar('N1','CREAR',gen_random_uuid(),NULL,NULL,'{"tipo":"MESA","referencia":"descuento-cuenta","lineas":[{"id_producto":"P1","cantidad":1}]}');
 c:=(r->>'id_comanda')::uuid;
 PERFORM public.vicora_comanda_operar('N1','PREPARAR',gen_random_uuid(),c,1,'{}');
 PERFORM public.vicora_comanda_operar('N1','LISTO',gen_random_uuid(),c,2,'{}');
 PERFORM public.vicora_comanda_operar('N1','COBRAR_DESCUENTO',gen_random_uuid(),c,3,'{"modalidad":"CUENTA_CORRIENTE","id_cliente":"C1","tipo_descuento":"PORCENTAJE","valor_descuento":10}');
 r:=public.vicora_comanda_operar('N1','CREAR',gen_random_uuid(),NULL,NULL,'{"tipo":"MESA","referencia":"descuento-sin-stock","lineas":[{"id_producto":"P1","cantidad":1}]}');
 c:=(r->>'id_comanda')::uuid;
 PERFORM public.vicora_comanda_operar('N1','PREPARAR',gen_random_uuid(),c,1,'{}');
 PERFORM public.vicora_comanda_operar('N1','LISTO',gen_random_uuid(),c,2,'{}');
END $$;
RESET ROLE;
DO $$ DECLARE a text;b text;c text; BEGIN
 SELECT id_venta INTO a FROM vicora_comandas WHERE referencia='descuento-pesos';
 SELECT id_venta INTO b FROM vicora_comandas WHERE referencia='descuento-parcial';
 SELECT id_venta INTO c FROM vicora_comandas WHERE referencia='descuento-cuenta';
 IF NOT EXISTS (SELECT 1 FROM ventas WHERE id_venta=a AND subtotal=200 AND descuento=25.50 AND total=174.50 AND cobrado_inicial=174.50) OR NOT EXISTS (SELECT 1 FROM movimientos_caja WHERE id_venta=a AND importe=174.50) THEN RAISE EXCEPTION 'Incorrect pesos, cash or sale'; END IF;
 IF NOT EXISTS (SELECT 1 FROM ventas WHERE id_venta=b AND subtotal=300 AND descuento=37.50 AND total=262.50 AND cobrado_inicial=100) OR NOT EXISTS (SELECT 1 FROM cuentas_cobrar WHERE id_venta=b AND total=262.50 AND total_cobrado=100) OR NOT EXISTS (SELECT 1 FROM movimientos_caja WHERE id_venta=b AND importe=100) THEN RAISE EXCEPTION 'Incorrect percentage, debt or partial'; END IF;
 IF NOT EXISTS (SELECT 1 FROM ventas WHERE id_venta=c AND subtotal=100 AND descuento=10 AND total=90 AND cobrado_inicial=0) OR NOT EXISTS (SELECT 1 FROM cuentas_cobrar WHERE id_venta=c AND total=90 AND total_cobrado=0) OR EXISTS (SELECT 1 FROM movimientos_caja WHERE id_venta=c) THEN RAISE EXCEPTION 'Incorrect account credit'; END IF;
 IF (SELECT count(*) FROM ventas)<>4 OR (SELECT count(*) FROM movimientos_stock)<>4 OR (SELECT count(*) FROM movimientos_caja)<>3 OR (SELECT stock FROM productos WHERE id_negocio='N1' AND id_producto='P1')<>26 THEN RAISE EXCEPTION 'Duplicate or incorrect stock/cash'; END IF;
 IF (SELECT total FROM vicora_comandas WHERE referencia='descuento-pesos')<>200 THEN RAISE EXCEPTION 'Order subtotal altered'; END IF;
END $$;
-- Se simuló una venta externa que agotó el producto: comprobación final del stock.
UPDATE public.productos SET stock=0 WHERE id_negocio='N1' AND id_producto='P1';
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',false);
DO $$ DECLARE a uuid; BEGIN
 SELECT id_comanda INTO a FROM vicora_comandas WHERE referencia='descuento-sin-stock';
 BEGIN
  PERFORM public.vicora_comanda_operar('N1','COBRAR_DESCUENTO',gen_random_uuid(),a,3,'{"modalidad":"CONTADO","medio":"EFECTIVO","tipo_descuento":"PESOS","valor_descuento":1}');
  RAISE EXCEPTION 'unexpected discount sale without stock' USING ERRCODE='XX000';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE '%Stock insuficiente%' THEN RAISE; END IF; END;
 IF (SELECT estado FROM vicora_comandas WHERE id_comanda=a)<>'LISTO' THEN RAISE EXCEPTION 'stock guard closed order'; END IF;
 PERFORM public.vicora_comanda_operar('N1','CANCELAR',gen_random_uuid(),a,3,'{}');
END $$;
RESET ROLE;
DO $$ BEGIN
 IF (SELECT count(*) FROM ventas)<>4 OR (SELECT count(*) FROM movimientos_stock)<>4 OR (SELECT count(*) FROM movimientos_caja)<>3 OR (SELECT stock FROM productos WHERE id_negocio='N1' AND id_producto='P1')<>0 THEN RAISE EXCEPTION 'Failed sale leaked movements'; END IF;
END $$;
UPDATE public.productos SET stock=26 WHERE id_negocio='N1' AND id_producto='P1';
SELECT 'Comandas descuentos OK: pesos, porcentaje, parcial, cuenta corriente, caja, stock, permisos y token único';
