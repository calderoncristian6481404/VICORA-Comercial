CREATE FUNCTION public.vicora_estado_facturacion_ventas(p_negocio text, p_ventas text[])
RETURNS TABLE (id_venta text, estado_fiscal text)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog
AS $function$
  SELECT v.id_venta::text, CASE
    WHEN EXISTS (
      SELECT FROM vicora_daily_private.instructions i
      JOIN vicora_r100_private.plans p
        ON p.business::text = i.instruction->>'fiscal_business'
       AND p.operation = i.operation
      JOIN vicora_fiscal_authority.fiscal_operaciones_r100 f
        ON f.id_negocio = p.business AND f.id_operacion = p.r100_operation
      WHERE i.business = v.id_negocio AND i.sale = v.id_venta
        AND p.snapshot->>'source_seal' = i.source_seal
        AND p.snapshot->>'environment' = 'PRODUCCION'
        AND p.snapshot->>'document_hash' = encode(sha256(convert_to(p.document_text, 'UTF8')), 'hex')
        AND f.estado = 'AUTORIZADA' AND f.tipo_comprobante IN (1,6,11)
        AND f.cae ~ '^[0-9]{14}$' AND f.numero_comprobante > 0
        AND EXISTS (
          SELECT FROM vicora_r100_private.attempts a
          WHERE a.business = p.business AND a.operation = p.operation
            AND a.attempt = 1 AND a.state = 'CONSULTA_REGISTRADA'
            AND a.conflict IS FALSE AND a.consulted IS NOT NULL
        )
        AND NOT EXISTS (
          SELECT FROM vicora_r100_private.attempts a
          WHERE a.business = p.business AND a.operation = p.operation
            AND (a.attempt IS DISTINCT FROM 1 OR a.state IS DISTINCT FROM 'CONSULTA_REGISTRADA'
                 OR a.conflict IS DISTINCT FROM false)
        )
    ) THEN 'FACTURADA'
    WHEN vicora_commercial_guard_private.sale_has_fiscal_trace(v.id_negocio, v.id_venta)
      THEN 'PENDIENTE'
    ELSE 'SIN_FACTURAR'
  END
  FROM public.ventas v
  WHERE cardinality(p_ventas) BETWEEN 1 AND 500
    AND v.id_negocio = p_negocio
    AND v.id_venta = ANY(p_ventas)
    AND EXISTS (
      SELECT FROM public.usuarios u
      WHERE u.auth_user_id = (SELECT auth.uid()) AND u.id_negocio = v.id_negocio
        AND upper(trim(u.estado)) = 'ACTIVO'
    );
$function$;

REVOKE ALL ON FUNCTION public.vicora_estado_facturacion_ventas(text,text[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.vicora_estado_facturacion_ventas(text,text[]) TO authenticated;
NOTIFY pgrst, 'reload schema';
