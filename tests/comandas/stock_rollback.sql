\set ON_ERROR_STOP on
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',false);
DO $$ DECLARE r jsonb; a uuid; BEGIN
 r:=public.vicora_comanda_operar('N1','CREAR',gen_random_uuid(),NULL,NULL,'{"tipo":"MESA","referencia":"rollback","lineas":[{"id_producto":"P1","cantidad":80}]}');
 a:=(r->>'id_comanda')::uuid;
 PERFORM public.vicora_comanda_operar('N1','CANCELAR',gen_random_uuid(),a,1,'{}');
END $$;
RESET ROLE;
DO $$ BEGIN
 IF (SELECT stock FROM productos WHERE id_negocio='N1' AND id_producto='P1')<>32 OR (SELECT count(*) FROM ventas)<>1 THEN RAISE EXCEPTION 'Rollback altered business data'; END IF;
END $$;
SELECT 'Early stock rollback OK: original helper restored; stock/ventas preserved';
