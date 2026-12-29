\set ON_ERROR_STOP on
-- All rows below exist only in the disposable CI database.
INSERT INTO public.negocios VALUES('ND','ACTIVO');
INSERT INTO public.usuarios VALUES('00000000-0000-0000-0000-000000000005','ND','ADMINISTRADOR','ACTIVO');
INSERT INTO public.suscripciones VALUES('ND','SIS-000001','PRUEBA',current_date+7,NULL);
INSERT INTO public.productos VALUES('ND','B','Bebida',50,10,'ACTIVO'),('ND','P','Pizza',100,10,'ACTIVO');
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000005',false);
DO $$
DECLARE d jsonb; m jsonb; p uuid; q uuid; t uuid:=gen_random_uuid(); v uuid; r jsonb;
 direct jsonb:='{"tipo":"MESA","referencia":"directa","lineas":[{"id_producto":"B","cantidad":2,"destino":"DIRECTA","estado":"PENDIENTE","precio":1}]}';
 mixed jsonb:='{"tipo":"MESA","referencia":"mixta","lineas":[{"id_producto":"B","cantidad":1,"destino":"DIRECTA"},{"id_producto":"P","cantidad":2,"destino":"COCINA","estado":"LISTO"}]}';
 payment jsonb:='{"modalidad":"CONTADO","medio":"EFECTIVO"}';
BEGIN
 PERFORM public.vicora_comanda_operar('ND','CONFIGURAR',gen_random_uuid(),NULL,NULL,'{"habilitado":true}');
 d:=public.vicora_comanda_operar('ND','CREAR_DESTINOS',t,NULL,NULL,direct);p:=(d->>'id_comanda')::uuid;
 IF d->>'estado'<>'LISTO' OR (SELECT total FROM public.vicora_comandas WHERE id_comanda=p)<>100 OR
   (SELECT lineas->0->>'estado' FROM public.vicora_comandas WHERE id_comanda=p)<>'LISTO' THEN RAISE EXCEPTION 'Direct ready or price incorrect'; END IF;
 IF public.vicora_comanda_operar('ND','CREAR_DESTINOS',t,NULL,NULL,direct)<>d THEN RAISE EXCEPTION 'Duplicate request'; END IF;
 m:=public.vicora_comanda_operar('ND','CREAR_DESTINOS',gen_random_uuid(),NULL,NULL,mixed);q:=(m->>'id_comanda')::uuid;
 IF m->>'estado'<>'PENDIENTE' OR (SELECT lineas->1->>'estado' FROM public.vicora_comandas WHERE id_comanda=q)<>'PENDIENTE' THEN RAISE EXCEPTION 'Kitchen not pending'; END IF;
 BEGIN
  PERFORM public.vicora_comanda_operar('ND','CREAR_DESTINOS',gen_random_uuid(),NULL,NULL,'{"tipo":"MESA","referencia":"stock","lineas":[{"id_producto":"B","cantidad":8,"destino":"DIRECTA"}]}');
  RAISE EXCEPTION 'Unexpected stock success' USING ERRCODE='XX000';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE '%Stock insuficiente%' THEN RAISE; END IF; END;
 BEGIN
  PERFORM public.vicora_comanda_operar('ND','CREAR_DESTINOS',gen_random_uuid(),NULL,NULL,'{"tipo":"MESA","referencia":"invalida","lineas":[{"id_producto":"B","cantidad":1,"destino":"FALSO"}]}');
  RAISE EXCEPTION 'Unexpected invalid destination success' USING ERRCODE='XX000';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE '%Destino inválido%' THEN RAISE; END IF; END;
 BEGIN
  PERFORM public.vicora_comanda_operar('ND','COBRAR',gen_random_uuid(),q,1,payment);
  RAISE EXCEPTION 'Unexpected early checkout' USING ERRCODE='XX000';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE '%Primero marcá%' THEN RAISE; END IF; END;
 BEGIN
  PERFORM public.vicora_comanda_operar('N1','CREAR_DESTINOS',gen_random_uuid(),NULL,NULL,direct);
  RAISE EXCEPTION 'Unexpected cross-tenant' USING ERRCODE='XX000';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 r:=public.vicora_comanda_operar('ND','PREPARAR',gen_random_uuid(),q,1,'{}');
 IF r->>'estado'<>'PREPARANDO' OR (SELECT lineas->0->>'estado' FROM public.vicora_comandas WHERE id_comanda=q)<>'LISTO' THEN RAISE EXCEPTION 'Direct transitioned'; END IF;
 r:=public.vicora_comanda_operar('ND','AGREGAR_DESTINOS',gen_random_uuid(),q,2,'{"lineas":[{"id_producto":"B","cantidad":1,"destino":"DIRECTA"}]}');
 IF r->>'estado'<>'PREPARANDO' OR (SELECT lineas->2->>'estado' FROM public.vicora_comandas WHERE id_comanda=q)<>'LISTO' THEN RAISE EXCEPTION 'Adding direct resets kitchen'; END IF;
 r:=public.vicora_comanda_operar('ND','LISTO',gen_random_uuid(),q,3,'{}');
 IF r->>'estado'<>'LISTO' THEN RAISE EXCEPTION 'Mixed not ready'; END IF;
 r:=public.vicora_comanda_operar('ND','AGREGAR_DESTINOS',gen_random_uuid(),q,4,'{"lineas":[{"id_producto":"P","cantidad":1,"destino":"COCINA"}]}');
 IF r->>'estado'<>'PENDIENTE' THEN RAISE EXCEPTION 'New kitchen line did not reopen'; END IF;
 PERFORM public.vicora_comanda_operar('ND','PREPARAR',gen_random_uuid(),q,5,'{}');
 PERFORM public.vicora_comanda_operar('ND','LISTO',gen_random_uuid(),q,6,'{}');
 r:=public.vicora_comanda_operar('ND','CREAR',gen_random_uuid(),NULL,NULL,'{"tipo":"MESA","referencia":"legacy","lineas":[{"id_producto":"B","cantidad":1}]}');v:=(r->>'id_comanda')::uuid;
 IF r->>'estado'<>'PENDIENTE' THEN RAISE EXCEPTION 'Legacy should still go to kitchen'; END IF;
 PERFORM public.vicora_comanda_operar('ND','CANCELAR',gen_random_uuid(),v,1,'{}');
END $$;
RESET ROLE;
DO $$ BEGIN
 IF (SELECT stock FROM public.productos WHERE id_negocio='ND' AND id_producto='B')<>10 OR
    EXISTS(SELECT 1 FROM public.movimientos_stock WHERE id_negocio='ND') OR EXISTS(SELECT 1 FROM public.movimientos_caja WHERE id_negocio='ND') OR
    EXISTS(SELECT 1 FROM public.ventas WHERE id_negocio='ND') THEN RAISE EXCEPTION 'Saving or preparation changed accounting'; END IF;
END $$;
SET ROLE authenticated;
DO $$
DECLARE p uuid; q uuid; r jsonb; t uuid:=gen_random_uuid(); pay jsonb:='{"modalidad":"CONTADO","medio":"EFECTIVO","tipo_descuento":"PORCENTAJE","valor_descuento":10}';
BEGIN
 SELECT id_comanda INTO p FROM public.vicora_comandas WHERE id_negocio='ND' AND referencia='directa';
 SELECT id_comanda INTO q FROM public.vicora_comandas WHERE id_negocio='ND' AND referencia='mixta';
 r:=public.vicora_comanda_operar('ND','COBRAR_DESCUENTO',t,p,1,pay);
 IF r->>'id_venta' IS NULL OR public.vicora_comanda_operar('ND','COBRAR_DESCUENTO',t,p,1,pay)<>r THEN RAISE EXCEPTION 'Direct sale failure'; END IF;
 PERFORM public.vicora_comanda_operar('ND','COBRAR',gen_random_uuid(),q,7,'{"modalidad":"CONTADO","medio":"EFECTIVO"}');
 PERFORM public.vicora_comanda_operar('ND','CREAR_DESTINOS',gen_random_uuid(),NULL,NULL,'{"tipo":"MESA","referencia":"rollback-direct","lineas":[{"id_producto":"B","cantidad":1,"destino":"DIRECTA"}]}');
END $$;
RESET ROLE;
DO $$ BEGIN
 IF (SELECT stock FROM public.productos WHERE id_negocio='ND' AND id_producto='B')<>6 OR
    (SELECT stock FROM public.productos WHERE id_negocio='ND' AND id_producto='P')<>7 OR
    (SELECT count(*) FROM public.ventas WHERE id_negocio='ND')<>2 OR
    (SELECT sum(total) FROM public.ventas WHERE id_negocio='ND')<>490 OR
    (SELECT sum(importe) FROM public.movimientos_caja WHERE id_negocio='ND')<>490 OR
    (SELECT count(*) FROM public.ventas_detalle WHERE id_negocio='ND')<>5 THEN RAISE EXCEPTION 'Direct and mixed accounting incorrect'; END IF;
END $$;
