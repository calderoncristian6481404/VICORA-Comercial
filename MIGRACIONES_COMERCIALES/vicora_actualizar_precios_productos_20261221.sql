CREATE FUNCTION public.vicora_actualizar_precios_productos(p_negocio text, p_cambios jsonb)
RETURNS integer
LANGUAGE plpgsql SECURITY INVOKER
SET search_path = pg_catalog
AS $function$
DECLARE
  cantidad integer;
  aplicados integer;
BEGIN
  IF auth.uid() IS NULL OR p_negocio IS NULL
     OR jsonb_typeof(p_cambios) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'Lote de precios inválido.' USING ERRCODE = '22023';
  END IF;
  cantidad := jsonb_array_length(p_cambios);
  IF cantidad NOT BETWEEN 1 AND 5000 OR EXISTS (
    SELECT FROM jsonb_to_recordset(p_cambios)
      AS c(id_producto text, codigo text, anterior numeric, nuevo numeric)
    WHERE c.id_producto IS NULL OR c.codigo IS NULL OR trim(c.codigo) = ''
      OR c.anterior IS NULL OR c.nuevo IS NULL
      OR c.nuevo < 0 OR c.nuevo >= 1000000000000
      OR c.nuevo <> round(c.nuevo, 2)
  ) OR cantidad <> (
    SELECT count(DISTINCT c.id_producto)
    FROM jsonb_to_recordset(p_cambios) AS c(id_producto text)
  ) THEN
    RAISE EXCEPTION 'Lote de precios inválido.' USING ERRCODE = '22023';
  END IF;

  UPDATE public.productos AS p
  SET precio_venta = c.nuevo
  FROM jsonb_to_recordset(p_cambios)
    AS c(id_producto text, codigo text, anterior numeric, nuevo numeric)
  WHERE p.id_negocio = p_negocio AND p.id_producto = c.id_producto
    AND p.codigo = c.codigo AND p.estado = 'ACTIVO'
    AND p.precio_venta = c.anterior;
  GET DIAGNOSTICS aplicados = ROW_COUNT;
  IF aplicados <> cantidad THEN
    RAISE EXCEPTION 'El catálogo cambió o no tenés acceso a todos los productos. Volvé a revisar el archivo.'
      USING ERRCODE = '40001';
  END IF;
  RETURN aplicados;
END;
$function$;

REVOKE ALL ON FUNCTION public.vicora_actualizar_precios_productos(text,jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.vicora_actualizar_precios_productos(text,jsonb) TO authenticated;
NOTIFY pgrst, 'reload schema';
