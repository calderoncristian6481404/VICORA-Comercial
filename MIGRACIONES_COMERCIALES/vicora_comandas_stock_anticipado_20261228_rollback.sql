-- Reversión: restaura el helper anterior, conserva todos los datos operativos.
BEGIN;
CREATE OR REPLACE FUNCTION vicora_comandas_priv.nuevas_lineas(p_negocio text,p_lineas jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE l jsonb; prod record; cant numeric; acumulado jsonb:='[]'; nota text;
BEGIN
 IF jsonb_typeof(p_lineas) IS DISTINCT FROM 'array' OR jsonb_array_length(p_lineas) NOT BETWEEN 1 AND 100 THEN
  RAISE EXCEPTION 'Agregá entre 1 y 100 renglones.';
 END IF;
 FOR l IN SELECT value FROM jsonb_array_elements(p_lineas) LOOP
  IF jsonb_typeof(l) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'Producto inválido'; END IF;
  cant:=(l->>'cantidad')::numeric;
  IF cant IS NULL OR cant::text IN ('NaN','Infinity','-Infinity') OR cant<=0 OR cant>99999 OR cant<>round(cant,3) THEN
   RAISE EXCEPTION 'Cantidad inválida (hasta 3 decimales)';
  END IF;
  nota:=btrim(coalesce(l->>'nota',''));
  IF length(nota)>300 THEN RAISE EXCEPTION 'La nota admite hasta 300 caracteres'; END IF;
  SELECT id_producto,nombre,precio_venta INTO prod FROM public.productos
   WHERE id_negocio=p_negocio AND id_producto=l->>'id_producto' AND upper(btrim(estado))='ACTIVO';
  IF NOT FOUND OR prod.precio_venta IS NULL OR prod.precio_venta::text IN ('NaN','Infinity','-Infinity') OR prod.precio_venta<=0 OR round(cant*prod.precio_venta,2)<=0 THEN
   RAISE EXCEPTION 'Producto no disponible o sin precio válido';
  END IF;
  acumulado:=acumulado||jsonb_build_array(jsonb_build_object('id_linea',gen_random_uuid(),'id_producto',prod.id_producto,
    'nombre',prod.nombre,'cantidad',cant,'precio',prod.precio_venta,'nota',nota,'estado','PENDIENTE'));
 END LOOP;
 RETURN acumulado;
END $$;
REVOKE ALL ON FUNCTION vicora_comandas_priv.nuevas_lineas(text,jsonb) FROM PUBLIC,anon,authenticated;
COMMIT;
