CREATE FUNCTION public.vicora_actualizar_costos_productos(
  p_negocio text, p_recargo numeric, p_cambios jsonb
)
RETURNS integer
LANGUAGE plpgsql SECURITY INVOKER
SET search_path = pg_catalog
AS $function$
DECLARE
  cantidad integer;
  aplicados integer;
BEGIN
  IF auth.uid() IS NULL OR p_negocio IS NULL
     OR p_recargo IS NULL OR p_recargo < 0 OR p_recargo > 10000
     OR p_recargo <> round(p_recargo, 2)
     OR jsonb_typeof(p_cambios) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'Lote de costos o recargo inválido.' USING ERRCODE = '22023';
  END IF;
  cantidad := jsonb_array_length(p_cambios);
  IF cantidad NOT BETWEEN 1 AND 5000 OR EXISTS (
    SELECT FROM jsonb_to_recordset(p_cambios) AS c(
      id_producto text, codigo text, costo_anterior numeric, costo_nuevo numeric,
      anterior numeric, nuevo numeric
    )
    WHERE c.id_producto IS NULL OR c.codigo IS NULL OR trim(c.codigo) = ''
      OR c.costo_anterior IS NULL OR c.anterior IS NULL
      OR c.costo_nuevo IS NULL OR c.costo_nuevo < 0 OR c.costo_nuevo >= 1000000000000
      OR c.costo_nuevo <> round(c.costo_nuevo, 2)
      OR c.nuevo IS DISTINCT FROM round(c.costo_nuevo * (1 + p_recargo / 100), 2)
      OR c.nuevo >= 1000000000000
  ) OR cantidad <> (
    SELECT count(DISTINCT c.id_producto)
    FROM jsonb_to_recordset(p_cambios) AS c(id_producto text)
  ) THEN
    RAISE EXCEPTION 'Lote de costos o precios inválido.' USING ERRCODE = '22023';
  END IF;

  UPDATE public.productos AS p
  SET precio_compra = c.costo_nuevo,
      precio_venta = round(c.costo_nuevo * (1 + p_recargo / 100), 2)
  FROM jsonb_to_recordset(p_cambios) AS c(
    id_producto text, codigo text, costo_anterior numeric, costo_nuevo numeric,
    anterior numeric, nuevo numeric
  )
  WHERE p.id_negocio = p_negocio AND p.id_producto = c.id_producto
    AND p.codigo = c.codigo AND p.estado = 'ACTIVO'
    AND p.precio_compra = c.costo_anterior AND p.precio_venta = c.anterior;
  GET DIAGNOSTICS aplicados = ROW_COUNT;
  IF aplicados <> cantidad THEN
    RAISE EXCEPTION 'El catálogo cambió o no tenés acceso a todos los productos. Volvé a revisar el archivo.'
      USING ERRCODE = '40001';
  END IF;
  RETURN aplicados;
END;
$function$;
REVOKE ALL ON FUNCTION public.vicora_actualizar_costos_productos(text,numeric,jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.vicora_actualizar_costos_productos(text,numeric,jsonb) TO authenticated;
NOTIFY pgrst, 'reload schema';
