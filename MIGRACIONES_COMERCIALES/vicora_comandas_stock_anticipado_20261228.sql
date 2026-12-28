-- Control anticipado de stock para crear/ampliar comandas. No descuenta stock ni cambia ventas o caja.
BEGIN;
CREATE OR REPLACE FUNCTION vicora_comandas_priv.nuevas_lineas(p_negocio text,p_lineas jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE l jsonb; prod record; cant numeric; acumulado jsonb:='[]'; nota text; requerido record; disponible numeric;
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
 -- Todas las altas/ampliaciones toman los mismos bloqueos de producto que ventas,
 -- en orden estable. La siguiente consulta ve las comandas confirmadas por
 -- otros dispositivos mientras se esperaban esos bloqueos.
 PERFORM p.id_producto FROM public.productos p
 WHERE p.id_negocio=p_negocio AND p.id_producto IN (SELECT x->>'id_producto' FROM jsonb_array_elements(acumulado) x)
 ORDER BY p.id_producto FOR UPDATE OF p;
 FOR requerido IN
  WITH solicitados AS (
   SELECT x->>'id_producto' AS id_producto,sum((x->>'cantidad')::numeric) AS cantidad
   FROM jsonb_array_elements(acumulado) x GROUP BY 1
  ), comprometidos AS (
   SELECT l2->>'id_producto' AS id_producto,sum((l2->>'cantidad')::numeric) AS cantidad
   FROM public.vicora_comandas c CROSS JOIN LATERAL jsonb_array_elements(c.lineas) l2
   WHERE c.id_negocio=p_negocio AND c.estado IN ('PENDIENTE','PREPARANDO','LISTO')
     AND l2->>'id_producto' IN (SELECT s.id_producto FROM solicitados s)
   GROUP BY 1
  )
  SELECT s.id_producto,s.cantidad,p.nombre,p.estado,p.stock,coalesce(c.cantidad,0) AS comprometido
  FROM solicitados s LEFT JOIN public.productos p ON p.id_negocio=p_negocio AND p.id_producto=s.id_producto
  LEFT JOIN comprometidos c ON c.id_producto=s.id_producto ORDER BY s.id_producto
 LOOP
  IF requerido.estado IS NULL OR upper(btrim(requerido.estado))<>'ACTIVO' THEN RAISE EXCEPTION 'Producto no disponible'; END IF;
  disponible:=greatest(0,CASE WHEN requerido.stock IS NULL OR requerido.stock::text IN ('NaN','Infinity','-Infinity') THEN 0 ELSE requerido.stock END-requerido.comprometido);
  IF requerido.cantidad>disponible THEN
   RAISE EXCEPTION 'Stock insuficiente: %. Solicitado: %. Disponible para agregar: %.',
    requerido.nombre,trim_scale(requerido.cantidad),trim_scale(disponible);
  END IF;
 END LOOP;
 RETURN acumulado;
END $$;
REVOKE ALL ON FUNCTION vicora_comandas_priv.nuevas_lineas(text,jsonb) FROM PUBLIC,anon,authenticated;
COMMIT;
