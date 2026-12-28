\set ON_ERROR_STOP on
-- Fixture is disposable. Assertions fail CI on unexpected outcomes.
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',false);
DO $$
DECLARE
 r jsonb; again jsonb; pid uuid; pid2 uuid; tok uuid:=gen_random_uuid(); sale text;
 payload jsonb:='{"tipo":"MESA","referencia":"3","lineas":[{"id_producto":"P1","cantidad":2,"nota":"sin cebolla","precio":1}]}';
 payment jsonb:='{"modalidad":"CONTADO","medio":"EFECTIVO"}';
BEGIN
 IF (SELECT count(*) FROM public.vicora_comandas_config)<>0 THEN RAISE EXCEPTION 'Enabled by default'; END IF;
 BEGIN
  PERFORM public.vicora_comanda_operar('N1','CREAR',gen_random_uuid(),NULL,NULL,payload);
  RAISE EXCEPTION 'unexpected success disabled' USING ERRCODE='XX000';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE '%no está habilitado%' THEN RAISE; END IF; END;
 PERFORM public.vicora_comanda_operar('N1','CONFIGURAR',gen_random_uuid(),NULL,NULL,'{"habilitado":true}');
 r:=public.vicora_comanda_operar('N1','CREAR',tok,NULL,NULL,payload);
 pid:=(r->>'id_comanda')::uuid;
 again:=public.vicora_comanda_operar('N1','CREAR',tok,NULL,NULL,payload);
 IF again<>r OR (SELECT count(*) FROM public.vicora_comandas)<>1 THEN RAISE EXCEPTION 'Duplicate create'; END IF;
 IF (SELECT total FROM public.vicora_comandas WHERE id_comanda=pid)<>200 THEN RAISE EXCEPTION 'Client tampered with price'; END IF;
 BEGIN
  PERFORM public.vicora_comanda_operar('N1','CREAR',tok,NULL,NULL,payload||'{"referencia":"4"}');
  RAISE EXCEPTION 'unexpected token reuse' USING ERRCODE='XX000';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE '%Token ya utilizado%' THEN RAISE; END IF; END;
 BEGIN
  PERFORM public.vicora_comanda_operar('N1','CREAR',gen_random_uuid(),NULL,NULL,payload||'{"referencia":" 3 "}');
  RAISE EXCEPTION 'unexpected duplicate table' USING ERRCODE='XX000';
 EXCEPTION WHEN unique_violation THEN NULL; END;
 BEGIN
  UPDATE public.vicora_comandas SET estado='LISTO' WHERE id_comanda=pid;
  RAISE EXCEPTION 'unexpected direct write' USING ERRCODE='XX000';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN
  PERFORM public.vicora_comanda_operar('N2','CONFIGURAR',gen_random_uuid(),NULL,NULL,'{"habilitado":true}');
  RAISE EXCEPTION 'unexpected cross-tenant write' USING ERRCODE='XX000';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN
  PERFORM public.vicora_comanda_operar('N1','COBRAR',gen_random_uuid(),pid,1,payment);
  RAISE EXCEPTION 'unexpected early sale' USING ERRCODE='XX000';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE '%Primero marcá%' THEN RAISE; END IF; END;
 PERFORM set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',false);
 IF (SELECT count(*) FROM public.vicora_comandas)<>1 THEN RAISE EXCEPTION 'Same business cannot read'; END IF;
 BEGIN
  PERFORM public.vicora_comanda_operar('N1','CONFIGURAR',gen_random_uuid(),NULL,NULL,'{"habilitado":false}');
  RAISE EXCEPTION 'unexpected seller config' USING ERRCODE='XX000';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM public.vicora_comanda_operar('N1','PREPARAR',gen_random_uuid(),pid,1,'{}');
 BEGIN
  PERFORM public.vicora_comanda_operar('N1','LISTO',gen_random_uuid(),pid,1,'{}');
  RAISE EXCEPTION 'unexpected stale revision' USING ERRCODE='XX000';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE '%otro equipo%' THEN RAISE; END IF; END;
 PERFORM public.vicora_comanda_operar('N1','AGREGAR',gen_random_uuid(),pid,2,'{"lineas":[{"id_producto":"P1","cantidad":1,"nota":"extra"}]}');
 PERFORM public.vicora_comanda_operar('N1','LISTO',gen_random_uuid(),pid,3,'{}');
 IF (SELECT lineas->0->>'estado' FROM public.vicora_comandas WHERE id_comanda=pid)<>'LISTO'
    OR (SELECT lineas->1->>'estado' FROM public.vicora_comandas WHERE id_comanda=pid)<>'PENDIENTE' THEN RAISE EXCEPTION 'New line incorrectly marked ready'; END IF;
 PERFORM public.vicora_comanda_operar('N1','PREPARAR',gen_random_uuid(),pid,4,'{}');
 PERFORM public.vicora_comanda_operar('N1','LISTO',gen_random_uuid(),pid,5,'{}');
 tok:=gen_random_uuid();
 r:=public.vicora_comanda_operar('N1','COBRAR',tok,pid,6,payment);
 sale:=r->>'id_venta';
 IF sale IS NULL THEN RAISE EXCEPTION 'No sale created'; END IF;
 again:=public.vicora_comanda_operar('N1','COBRAR',tok,pid,6,payment);
 IF again<>r THEN RAISE EXCEPTION 'Response lost on retry'; END IF;
 again:=public.vicora_comanda_operar('N1','COBRAR',gen_random_uuid(),pid,6,payment);
 IF again->>'id_venta'<>sale OR again->>'repetida'<>'true' THEN RAISE EXCEPTION 'Duplicate close'; END IF;
 r:=public.vicora_comanda_operar('N1','CREAR',gen_random_uuid(),NULL,NULL,'{"tipo":"RETIRO","referencia":"Juan","lineas":[{"id_producto":"P2","cantidad":1}]}');
 pid2:=(r->>'id_comanda')::uuid;
 PERFORM public.vicora_comanda_operar('N1','PREPARAR',gen_random_uuid(),pid2,1,'{}');
 PERFORM public.vicora_comanda_operar('N1','LISTO',gen_random_uuid(),pid2,2,'{}');
 BEGIN
  PERFORM public.vicora_comanda_operar('N1','COBRAR',gen_random_uuid(),pid2,3,payment);
  RAISE EXCEPTION 'unexpected sale without stock' USING ERRCODE='XX000';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE '%Stock insuficiente%' THEN RAISE; END IF; END;
 IF (SELECT estado FROM public.vicora_comandas WHERE id_comanda=pid2)<>'LISTO' THEN RAISE EXCEPTION 'Failed sale altered order'; END IF;
 PERFORM set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',false);
 BEGIN
  PERFORM public.vicora_comanda_operar('N1','CONFIGURAR',gen_random_uuid(),NULL,NULL,'{"habilitado":false}');
  RAISE EXCEPTION 'unexpected disabled with open orders' USING ERRCODE='XX000';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE '%comandas abiertas%' THEN RAISE; END IF; END;
 PERFORM public.vicora_comanda_operar('N1','CANCELAR',gen_random_uuid(),pid2,3,'{}');
 PERFORM public.vicora_comanda_operar('N1','CONFIGURAR',gen_random_uuid(),NULL,NULL,'{"habilitado":false}');
 PERFORM set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000003',false);
 IF (SELECT count(*) FROM public.vicora_comandas)<>0 OR (SELECT count(*) FROM public.vicora_comandas_config)<>0 THEN RAISE EXCEPTION 'Cross-tenant leak'; END IF;
 PERFORM set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000004',false);
 BEGIN
  PERFORM public.vicora_comanda_operar('N3','CONFIGURAR',gen_random_uuid(),NULL,NULL,'{"habilitado":true}');
  RAISE EXCEPTION 'unexpected expired user write' USING ERRCODE='XX000';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
DO $$ BEGIN
 IF (SELECT count(*) FROM ventas)<>1 OR (SELECT count(*) FROM ventas WHERE estado='CONFIRMADA' AND total=300)<>1
 OR (SELECT count(*) FROM movimientos_caja)<>1 OR (SELECT count(*) FROM movimientos_stock)<>1
 OR (SELECT stock FROM productos WHERE id_negocio='N1' AND id_producto='P1')<>7
 OR (SELECT count(*) FROM cobros_clientes WHERE importe=300)<>1 THEN
  RAISE EXCEPTION 'Duplicate, missing or partial stock/cash movement';
 END IF;
END $$;
SET ROLE anon;
DO $$ BEGIN
 BEGIN
  PERFORM * FROM public.vicora_comandas;
  RAISE EXCEPTION 'anonymous read' USING ERRCODE='XX000';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN
  PERFORM public.vicora_comanda_operar('N1','CONFIGURAR',gen_random_uuid(),NULL,NULL,'{"habilitado":true}');
  RAISE EXCEPTION 'anonymous RPC' USING ERRCODE='XX000';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
SELECT 'Comandas: aislamiento, flujo, stock, caja, tokens y rollback OK' AS resultado;
