CREATE FUNCTION public.vicora_previsualizar_precios_compra(
  p_id_negocio text, p_id_compra text, p_recargo numeric
)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY INVOKER
SET search_path = pg_catalog
AS $function$
DECLARE
  resultado jsonb;
BEGIN
  IF auth.uid() IS NULL OR p_recargo IS NULL OR p_recargo < 0
     OR p_recargo > 10000 OR p_recargo <> round(p_recargo, 2) THEN
    RAISE EXCEPTION 'Ingresá un recargo válido.' USING ERRCODE = '22023';
  END IF;
  IF NOT EXISTS (
    SELECT FROM public.compras c
    WHERE c.id_negocio = p_id_negocio AND c.id_compra = p_id_compra AND c.estado = 'BORRADOR'
  ) THEN
    RAISE EXCEPTION 'La compra no está disponible como borrador.';
  END IF;

  WITH detalle AS MATERIALIZED (
    SELECT numero_linea, id_producto, cantidad, precio_compra
    FROM public.compras_detalle
    WHERE id_negocio = p_id_negocio AND id_compra = p_id_compra
  ), costos AS (
    SELECT id_producto, round(sum(cantidad * precio_compra) / sum(cantidad), 2) AS costo
    FROM detalle GROUP BY id_producto
  ), cambios AS (
    SELECT p.id_producto, p.nombre, p.estado, p.precio_compra AS costo_anterior,
           c.costo AS costo_nuevo, p.precio_venta AS venta_anterior,
           round(c.costo * (1 + p_recargo / 100), 2) AS venta_nueva
    FROM costos c JOIN public.productos p
      ON p.id_negocio = p_id_negocio AND p.id_producto = c.id_producto
  )
  SELECT jsonb_build_object(
    'recargo', p_recargo,
    'lineas', (SELECT jsonb_agg(to_jsonb(d) ORDER BY d.numero_linea) FROM detalle d),
    'productos', (SELECT jsonb_agg(to_jsonb(c) ORDER BY c.id_producto) FROM cambios c),
    'valido', (SELECT count(*) > 0 AND count(*) = (SELECT count(*) FROM costos)
      AND bool_and(estado = 'ACTIVO' AND costo_anterior IS NOT NULL AND venta_anterior IS NOT NULL
        AND venta_nueva >= 0 AND venta_nueva < 1000000000000) FROM cambios)
  ) INTO resultado;
  IF (resultado->>'valido') IS DISTINCT FROM 'true' THEN
    RAISE EXCEPTION 'Revisá los productos y costos de la compra. Hay precios fuera de rango o productos no disponibles.';
  END IF;
  RETURN resultado;
END;
$function$;

CREATE FUNCTION public.vicora_confirmar_compra_con_precios(
  p_id_negocio text, p_id_compra text, p_recargo numeric, p_vista jsonb
)
RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER
SET search_path = pg_catalog
AS $function$
DECLARE
  vista jsonb;
  confirmacion jsonb;
  aplicados integer;
BEGIN
  PERFORM FROM public.compras c
    WHERE c.id_negocio = p_id_negocio AND c.id_compra = p_id_compra AND c.estado = 'BORRADOR'
    FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'La compra ya no está disponible como borrador.'; END IF;

  PERFORM FROM public.compras_detalle d
    WHERE d.id_negocio = p_id_negocio AND d.id_compra = p_id_compra
    ORDER BY d.numero_linea FOR SHARE;
  vista := public.vicora_previsualizar_precios_compra(p_id_negocio,p_id_compra,p_recargo);
  IF vista IS DISTINCT FROM p_vista THEN
    RAISE EXCEPTION 'Cambió el detalle o los precios del catálogo. Revisá la vista previa nuevamente.'
      USING ERRCODE = '40001';
  END IF;

  confirmacion := public.confirmar_compra(p_id_negocio,p_id_compra);
  IF confirmacion->>'ok' IS DISTINCT FROM 'true' THEN
    RAISE EXCEPTION 'No se pudo confirmar la compra.';
  END IF;

  UPDATE public.productos p
  SET precio_compra = c.costo_nuevo, precio_venta = c.venta_nueva
  FROM jsonb_to_recordset(vista->'productos') AS c(
    id_producto text, costo_anterior numeric, costo_nuevo numeric,
    venta_anterior numeric, venta_nueva numeric
  )
  WHERE p.id_negocio = p_id_negocio AND p.id_producto = c.id_producto
    AND p.estado = 'ACTIVO' AND p.precio_compra = c.costo_anterior AND p.precio_venta = c.venta_anterior;
  GET DIAGNOSTICS aplicados = ROW_COUNT;
  IF aplicados <> jsonb_array_length(vista->'productos') THEN
    RAISE EXCEPTION 'Cambió un precio del catálogo. Revisá la vista previa nuevamente.' USING ERRCODE = '40001';
  END IF;
  RETURN confirmacion || jsonb_build_object('precios_actualizados', aplicados);
END;
$function$;

REVOKE ALL ON FUNCTION public.vicora_previsualizar_precios_compra(text,text,numeric) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.vicora_confirmar_compra_con_precios(text,text,numeric,jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.vicora_previsualizar_precios_compra(text,text,numeric) TO authenticated;
GRANT EXECUTE ON FUNCTION public.vicora_confirmar_compra_con_precios(text,text,numeric,jsonb) TO authenticated;
NOTIFY pgrst, 'reload schema';
