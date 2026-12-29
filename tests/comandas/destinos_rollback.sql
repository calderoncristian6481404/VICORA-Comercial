\set ON_ERROR_STOP on
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000005',false);
DO $$
DECLARE p uuid; r jsonb;
BEGIN
 SELECT id_comanda INTO p FROM public.vicora_comandas WHERE id_negocio='ND' AND referencia='rollback-direct';
 IF (SELECT estado FROM public.vicora_comandas WHERE id_comanda=p)<>'LISTO' THEN RAISE EXCEPTION 'Rollback changed existing direct order'; END IF;
 BEGIN
  PERFORM public.vicora_comanda_operar('ND','CREAR_DESTINOS',gen_random_uuid(),NULL,NULL,'{"tipo":"MESA","referencia":"not-created","lineas":[{"id_producto":"B","cantidad":1,"destino":"DIRECTA"}]}');
  RAISE EXCEPTION 'Old server accepted new action' USING ERRCODE='XX000';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE '%Solicitud inválida%' THEN RAISE; END IF; END;
 r:=public.vicora_comanda_operar('ND','COBRAR',gen_random_uuid(),p,1,'{"modalidad":"CONTADO","medio":"EFECTIVO"}');
 IF r->>'id_venta' IS NULL THEN RAISE EXCEPTION 'Existing direct order cannot be charged after rollback'; END IF;
END $$;
RESET ROLE;
DO $$ BEGIN
 IF (SELECT count(*) FROM public.ventas WHERE id_negocio='ND')<>3 OR
    (SELECT stock FROM public.productos WHERE id_negocio='ND' AND id_producto='B')<>5 OR
    (SELECT sum(importe) FROM public.movimientos_caja WHERE id_negocio='ND')<>540 THEN RAISE EXCEPTION 'Rollback accounting incorrect'; END IF;
END $$;
