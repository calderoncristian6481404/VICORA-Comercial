CREATE FUNCTION public.vicora_resumen_facturacion_mes(p_negocio text, p_mes date)
RETURNS TABLE (
  facturas bigint, notas_credito bigint,
  facturado_centavos numeric, creditos_centavos numeric, neto_centavos numeric
)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog
AS $function$
  WITH alcance AS (
    SELECT p_negocio AS negocio
    WHERE p_mes BETWEEN DATE '2000-01-01' AND DATE '2099-12-01'
      AND extract(day FROM p_mes) = 1
      AND EXISTS (
        SELECT FROM public.usuarios u
        WHERE u.auth_user_id = (SELECT auth.uid()) AND u.id_negocio = p_negocio
          AND upper(trim(u.estado)) = 'ACTIVO'
      )
  ), documentos AS (
    -- Facturas vinculadas por la decisión de origen, incluidas las históricas.
    SELECT p.business, p.operation, p.r100_operation, p.snapshot, p.document_text, false AS credito
    FROM alcance a
    JOIN vicora_origin_private.decisions d ON d.business = a.negocio
    JOIN vicora_r100_private.plans p ON p.operation = d.id
    WHERE d.state = 'MATERIALIZED' AND d.target_operation = d.id
      AND p.snapshot->>'source_seal' = d.seal
      AND EXISTS (
        SELECT FROM vicora_daily_private.tenants t
        WHERE t.business = a.negocio AND t.fiscal_business = p.business
      )
    UNION ALL
    SELECT p.business, p.operation, p.r100_operation, p.snapshot, p.document_text, true
    FROM alcance a
    JOIN vicora_daily_private.credit_c c ON c.business = a.negocio
    JOIN vicora_r100_private.plans p ON p.business = c.fiscal_business AND p.operation = c.operation
    WHERE c.document_hash = p.snapshot->>'document_hash' AND c.document_text = p.document_text
  ), verificados AS (
    SELECT DISTINCT d.business, d.r100_operation, d.credito, f.importe_centavos
    FROM documentos d
    JOIN vicora_fiscal_authority.fiscal_operaciones_r100 f
      ON f.id_negocio = d.business AND f.id_operacion = d.r100_operation
    WHERE d.snapshot->>'environment' = 'PRODUCCION'
      AND d.snapshot->>'document_hash' = encode(sha256(convert_to(d.document_text, 'UTF8')), 'hex')
      AND d.document_text::jsonb->>'kind' = CASE WHEN d.credito THEN 'CREDIT_NOTE' ELSE 'INVOICE' END
      AND d.document_text::jsonb->>'issue_date' >= to_char(p_mes, 'YYYY-MM-DD')
      AND d.document_text::jsonb->>'issue_date' < to_char(p_mes + interval '1 month', 'YYYY-MM-DD')
      AND f.estado = 'AUTORIZADA' AND f.cae ~ '^[0-9]{14}$'
      AND f.numero_comprobante > 0 AND f.importe_centavos > 0
      AND ((d.credito AND f.tipo_comprobante IN (3,8,13)) OR
          (NOT d.credito AND f.tipo_comprobante IN (1,6,11)))
      AND EXISTS (
        SELECT FROM vicora_r100_private.attempts x
        WHERE x.business = d.business AND x.operation = d.operation
          AND x.attempt = 1 AND x.state = 'CONSULTA_REGISTRADA' AND x.conflict IS FALSE
          AND x.consulted IS NOT NULL
      )
      AND NOT EXISTS (
        SELECT FROM vicora_r100_private.attempts x
        WHERE x.business = d.business AND x.operation = d.operation
          AND (x.attempt IS DISTINCT FROM 1 OR x.state IS DISTINCT FROM 'CONSULTA_REGISTRADA'
               OR x.conflict IS DISTINCT FROM false)
      )
  ), totales AS (
    SELECT count(*) FILTER (WHERE NOT credito) AS facturas,
           count(*) FILTER (WHERE credito) AS notas_credito,
           coalesce(sum(importe_centavos) FILTER (WHERE NOT credito), 0)::numeric AS bruto,
           coalesce(sum(importe_centavos) FILTER (WHERE credito), 0)::numeric AS creditos
    FROM verificados
  )
  SELECT t.facturas, t.notas_credito, t.bruto, t.creditos, t.bruto - t.creditos
  FROM totales t CROSS JOIN alcance;
$function$;
REVOKE ALL ON FUNCTION public.vicora_resumen_facturacion_mes(text,date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.vicora_resumen_facturacion_mes(text,date) TO authenticated;
NOTIFY pgrst, 'reload schema';
