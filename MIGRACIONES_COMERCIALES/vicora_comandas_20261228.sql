-- VICORA Comercial: módulo de comandas opcional por negocio.
-- Aplicar primero en un PostgreSQL de pruebas. No activa ningún comercio.
BEGIN;
CREATE SCHEMA vicora_comandas_priv;
REVOKE ALL ON SCHEMA vicora_comandas_priv FROM PUBLIC, anon, authenticated;
GRANT USAGE ON SCHEMA vicora_comandas_priv TO authenticated;

CREATE TABLE public.vicora_comandas_config (
 id_negocio text PRIMARY KEY REFERENCES public.negocios(id_negocio),
 habilitado boolean NOT NULL DEFAULT false
);
CREATE TABLE public.vicora_comandas (
 id_comanda uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 id_negocio text NOT NULL REFERENCES public.negocios(id_negocio),
 numero bigint GENERATED ALWAYS AS IDENTITY,
 tipo text NOT NULL CHECK (tipo IN ('MESA','RETIRO','DELIVERY')),
 referencia text NOT NULL CHECK (length(btrim(referencia)) BETWEEN 1 AND 100),
 estado text NOT NULL CHECK (estado IN ('PENDIENTE','PREPARANDO','LISTO','COBRADA','CANCELADA')),
 revision bigint NOT NULL DEFAULT 1 CHECK (revision>0),
 lineas jsonb NOT NULL CHECK (jsonb_typeof(lineas)='array' AND jsonb_array_length(lineas) BETWEEN 1 AND 100),
 total numeric(14,2) NOT NULL CHECK (total>0),
 creado timestamptz NOT NULL DEFAULT now(),
 actualizado timestamptz NOT NULL DEFAULT now(),
 id_venta text,
 FOREIGN KEY (id_negocio,id_venta) REFERENCES public.ventas(id_negocio,id_venta),
 UNIQUE(id_negocio,id_venta),
 CHECK ((estado='COBRADA')=(id_venta IS NOT NULL))
);
CREATE UNIQUE INDEX vicora_comandas_mesa_abierta ON public.vicora_comandas(id_negocio,lower(btrim(referencia)))
 WHERE tipo='MESA' AND estado IN ('PENDIENTE','PREPARANDO','LISTO');
CREATE INDEX vicora_comandas_activas ON public.vicora_comandas(id_negocio,creado)
 WHERE estado IN ('PENDIENTE','PREPARANDO','LISTO');
CREATE INDEX vicora_comandas_historial ON public.vicora_comandas(id_negocio,actualizado DESC);
CREATE TABLE vicora_comandas_priv.operaciones (
 id_negocio text NOT NULL REFERENCES public.negocios(id_negocio),
 token uuid NOT NULL,
 solicitud jsonb NOT NULL,
 resultado jsonb NOT NULL,
 creado timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY (id_negocio,token)
);
REVOKE ALL ON public.vicora_comandas_config,public.vicora_comandas,vicora_comandas_priv.operaciones FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.vicora_comandas_config, public.vicora_comandas TO authenticated;
ALTER TABLE public.vicora_comandas_config ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.vicora_comandas ENABLE ROW LEVEL SECURITY;
ALTER TABLE vicora_comandas_priv.operaciones ENABLE ROW LEVEL SECURITY;

CREATE FUNCTION vicora_comandas_priv.puede_leer(p_negocio text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT EXISTS (SELECT 1 FROM public.usuarios u JOIN public.negocios n USING(id_negocio)
 WHERE u.auth_user_id=auth.uid() AND u.id_negocio=p_negocio AND upper(btrim(u.estado))='ACTIVO'
 AND upper(btrim(n.estado))='ACTIVO')
$$;
REVOKE ALL ON FUNCTION vicora_comandas_priv.puede_leer(text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION vicora_comandas_priv.puede_leer(text) TO authenticated;
CREATE POLICY comandas_config_lectura ON public.vicora_comandas_config FOR SELECT TO authenticated
 USING(vicora_comandas_priv.puede_leer(id_negocio));
CREATE POLICY comandas_lectura ON public.vicora_comandas FOR SELECT TO authenticated
 USING(vicora_comandas_priv.puede_leer(id_negocio));

-- Normaliza las líneas usando exclusivamente el catálogo del comercio.
CREATE FUNCTION vicora_comandas_priv.nuevas_lineas(p_negocio text,p_lineas jsonb)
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

CREATE FUNCTION vicora_comandas_priv.operar(p_negocio text,p_accion text,p_token uuid,p_id uuid,p_revision bigint,p_datos jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
 rol_actual text; cfg boolean; pedido public.vicora_comandas%ROWTYPE;
 solicitud jsonb; anterior vicora_comandas_priv.operaciones%ROWTYPE; respuesta jsonb;
 lineas_nuevas jsonb; estado_nuevo text; total_nuevo numeric(14,2);
 tipo_nuevo text; ref_nueva text; venta_id text; cliente_id text; cliente_nombre text;
 modalidad text; medio text; anticipo numeric; resultado_venta jsonb;
 hoy date:=(now() AT TIME ZONE 'America/Argentina/Buenos_Aires')::date;
BEGIN
 SELECT upper(btrim(u.rol)) INTO rol_actual FROM public.usuarios u JOIN public.negocios n USING(id_negocio)
 WHERE u.auth_user_id=auth.uid() AND u.id_negocio=p_negocio AND upper(btrim(u.estado))='ACTIVO' AND upper(btrim(n.estado))='ACTIVO';
 IF NOT FOUND THEN RAISE EXCEPTION 'Negocio no autorizado' USING ERRCODE='42501'; END IF;
 IF NOT EXISTS (SELECT 1 FROM public.suscripciones s WHERE s.id_negocio=p_negocio AND s.id_sistema='SIS-000001' AND
    ((upper(btrim(s.estado))='PRUEBA' AND s.fecha_fin_prueba>=hoy) OR (upper(btrim(s.estado))='ACTIVA' AND s.proximo_vencimiento>=hoy))) THEN
  RAISE EXCEPTION 'Suscripción vencida o no habilitada. Solo consultas.' USING ERRCODE='42501';
 END IF;
 IF p_accion IS NULL OR p_accion NOT IN ('CONFIGURAR','CREAR','AGREGAR','PREPARAR','LISTO','CANCELAR','COBRAR') OR p_token IS NULL
    OR jsonb_typeof(p_datos) IS DISTINCT FROM 'object' OR octet_length(p_datos::text)>100000 THEN
  RAISE EXCEPTION 'Solicitud inválida';
 END IF;
 IF p_accion='CONFIGURAR' AND rol_actual IS DISTINCT FROM 'ADMINISTRADOR' THEN
  RAISE EXCEPTION 'Solo el administrador puede configurar módulos' USING ERRCODE='42501';
 END IF;
 solicitud:=jsonb_build_object('accion',p_accion,'id',p_id,'revision',p_revision,'datos',p_datos);
 -- Un token repetido no repite movimientos, incluso si se perdió la conexión.
 PERFORM pg_advisory_xact_lock(hashtextextended(p_negocio||':'||p_token::text,0));
 SELECT * INTO anterior FROM vicora_comandas_priv.operaciones WHERE id_negocio=p_negocio AND token=p_token;
 IF FOUND THEN
  IF anterior.solicitud<>solicitud THEN RAISE EXCEPTION 'Token ya utilizado para otra operación'; END IF;
  RETURN anterior.resultado;
 END IF;
 IF p_accion='CONFIGURAR' THEN
  IF jsonb_typeof(p_datos->'habilitado') IS DISTINCT FROM 'boolean' THEN RAISE EXCEPTION 'Configuración inválida'; END IF;
  INSERT INTO public.vicora_comandas_config(id_negocio) VALUES(p_negocio) ON CONFLICT DO NOTHING;
  PERFORM 1 FROM public.vicora_comandas_config WHERE id_negocio=p_negocio FOR UPDATE;
  cfg:=(p_datos->>'habilitado')::boolean;
  IF NOT cfg AND EXISTS (SELECT 1 FROM public.vicora_comandas WHERE id_negocio=p_negocio AND estado IN ('PENDIENTE','PREPARANDO','LISTO')) THEN
   RAISE EXCEPTION 'Cerrá o cancelá las comandas abiertas antes de desactivar el módulo';
  END IF;
  UPDATE public.vicora_comandas_config SET habilitado=cfg WHERE id_negocio=p_negocio;
  respuesta:=jsonb_build_object('ok',true,'habilitado',cfg);
 ELSE
  SELECT habilitado INTO cfg FROM public.vicora_comandas_config WHERE id_negocio=p_negocio FOR SHARE;
  IF cfg IS DISTINCT FROM true THEN RAISE EXCEPTION 'El módulo Comandas no está habilitado'; END IF;
  IF p_accion='CREAR' THEN
   tipo_nuevo:=p_datos->>'tipo'; ref_nueva:=btrim(p_datos->>'referencia');
   IF tipo_nuevo IS NULL OR tipo_nuevo NOT IN ('MESA','RETIRO','DELIVERY') OR ref_nueva IS NULL OR length(ref_nueva) NOT BETWEEN 1 AND 100 THEN RAISE EXCEPTION 'Indicá el tipo y la referencia del pedido'; END IF;
   lineas_nuevas:=vicora_comandas_priv.nuevas_lineas(p_negocio,p_datos->'lineas');
   SELECT sum(round((l->>'cantidad')::numeric*(l->>'precio')::numeric,2)) INTO total_nuevo FROM jsonb_array_elements(lineas_nuevas) l;
   INSERT INTO public.vicora_comandas(id_negocio,tipo,referencia,estado,lineas,total)
    VALUES(p_negocio,tipo_nuevo,ref_nueva,'PENDIENTE',lineas_nuevas,total_nuevo) RETURNING * INTO pedido;
  ELSE
   SELECT * INTO pedido FROM public.vicora_comandas WHERE id_negocio=p_negocio AND id_comanda=p_id FOR UPDATE;
   IF NOT FOUND THEN RAISE EXCEPTION 'Comanda inexistente'; END IF;
   IF p_accion='COBRAR' AND pedido.estado='COBRADA' THEN
    -- Otro dispositivo ya cerró esta misma comanda. Nunca crea otra venta.
    respuesta:=jsonb_build_object('ok',true,'id_comanda',pedido.id_comanda,'id_venta',pedido.id_venta,'repetida',true);
   ELSE
    IF pedido.revision IS DISTINCT FROM p_revision THEN RAISE EXCEPTION 'La comanda cambió en otro equipo. Actualizá y volvé a intentar.'; END IF;
    IF pedido.estado IN ('COBRADA','CANCELADA') THEN RAISE EXCEPTION 'La comanda ya está cerrada'; END IF;
    lineas_nuevas:=pedido.lineas;
    estado_nuevo:=pedido.estado;
    venta_id:=NULL;
    IF p_accion='AGREGAR' THEN
     lineas_nuevas:=pedido.lineas||vicora_comandas_priv.nuevas_lineas(p_negocio,p_datos->'lineas');
     IF jsonb_array_length(lineas_nuevas)>100 THEN RAISE EXCEPTION 'Máximo de 100 renglones por comanda'; END IF;
    ELSIF p_accion IN ('PREPARAR','LISTO') THEN
     IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(pedido.lineas) l WHERE l->>'estado'=CASE WHEN p_accion='PREPARAR' THEN 'PENDIENTE' ELSE 'PREPARANDO' END) THEN
      RAISE EXCEPTION 'No hay renglones para cambiar a ese estado';
     END IF;
     SELECT jsonb_agg(CASE WHEN l->>'estado'=CASE WHEN p_accion='PREPARAR' THEN 'PENDIENTE' ELSE 'PREPARANDO' END
       THEN jsonb_set(l,'{estado}',to_jsonb(CASE WHEN p_accion='PREPARAR' THEN 'PREPARANDO' ELSE 'LISTO' END::text)) ELSE l END ORDER BY ord)
       INTO lineas_nuevas FROM jsonb_array_elements(pedido.lineas) WITH ORDINALITY AS t(l,ord);
    ELSIF p_accion='CANCELAR' THEN estado_nuevo:='CANCELADA';
    ELSIF p_accion='COBRAR' THEN
     IF pedido.estado<>'LISTO' THEN RAISE EXCEPTION 'Primero marcá toda la comanda como lista'; END IF;
     modalidad:=p_datos->>'modalidad'; medio:=p_datos->>'medio';
     cliente_id:=nullif(btrim(p_datos->>'id_cliente'),'');
     anticipo:=coalesce((p_datos->>'anticipo')::numeric,0);
     IF modalidad IS NULL OR modalidad NOT IN ('CONTADO','CUENTA_CORRIENTE','PARCIAL') THEN RAISE EXCEPTION 'Modalidad inválida'; END IF;
     IF modalidad<>'CUENTA_CORRIENTE' AND (medio IS NULL OR medio NOT IN ('EFECTIVO','TRANSFERENCIA','DEBITO','CREDITO','OTRO')) THEN RAISE EXCEPTION 'Medio de pago inválido'; END IF;
     IF modalidad<>'CONTADO' AND cliente_id IS NULL THEN RAISE EXCEPTION 'Seleccioná un cliente registrado'; END IF;
     IF modalidad='PARCIAL' AND (anticipo::text IN ('NaN','Infinity','-Infinity') OR anticipo<=0 OR anticipo>=pedido.total OR anticipo<>round(anticipo,2)) THEN RAISE EXCEPTION 'Anticipo inválido'; END IF;
     cliente_nombre:='Consumidor final';
     IF cliente_id IS NOT NULL THEN
      SELECT trim(concat_ws(' ',nombre,apellido)) INTO cliente_nombre FROM public.clientes
       WHERE id_negocio=p_negocio AND id_cliente=cliente_id AND upper(btrim(estado))='ACTIVO';
      IF NOT FOUND THEN RAISE EXCEPTION 'Cliente no disponible'; END IF;
     END IF;
     INSERT INTO public.ventas(id_negocio,id_cliente,cliente,subtotal,descuento,total,modalidad_cobro,medio_pago,cobrado_inicial,observaciones,estado)
     VALUES(p_negocio,cliente_id,cliente_nombre,pedido.total,0,pedido.total,modalidad,
      CASE WHEN modalidad='CUENTA_CORRIENTE' THEN NULL ELSE medio END,CASE WHEN modalidad='PARCIAL' THEN anticipo ELSE 0 END,
      concat('Origen: comanda ',pedido.numero,' · ',pedido.tipo,' · ',pedido.referencia),'BORRADOR') RETURNING id_venta INTO venta_id;
     INSERT INTO public.ventas_detalle(id_negocio,id_venta,numero_linea,id_producto,cantidad,precio_unitario,subtotal)
      SELECT p_negocio,venta_id,ord::integer,l->>'id_producto',(l->>'cantidad')::numeric,(l->>'precio')::numeric,
       round((l->>'cantidad')::numeric*(l->>'precio')::numeric,2)
      FROM jsonb_array_elements(pedido.lineas) WITH ORDINALITY AS t(l,ord);
     resultado_venta:=public.confirmar_venta(p_negocio,venta_id);
     IF (resultado_venta->>'ok')::boolean IS DISTINCT FROM true THEN RAISE EXCEPTION 'No se pudo confirmar la venta'; END IF;
     estado_nuevo:='COBRADA';
    END IF;
    IF p_accion IN ('AGREGAR','PREPARAR','LISTO') THEN
     estado_nuevo:=CASE WHEN EXISTS (SELECT 1 FROM jsonb_array_elements(lineas_nuevas) l WHERE l->>'estado'='PENDIENTE') THEN 'PENDIENTE'
      WHEN EXISTS (SELECT 1 FROM jsonb_array_elements(lineas_nuevas) l WHERE l->>'estado'='PREPARANDO') THEN 'PREPARANDO' ELSE 'LISTO' END;
    END IF;
    SELECT sum(round((l->>'cantidad')::numeric*(l->>'precio')::numeric,2)) INTO total_nuevo FROM jsonb_array_elements(lineas_nuevas) l;
    UPDATE public.vicora_comandas SET lineas=lineas_nuevas,estado=estado_nuevo,total=total_nuevo,
     id_venta=venta_id,revision=revision+1,actualizado=now() WHERE id_comanda=pedido.id_comanda RETURNING * INTO pedido;
   END IF;
  END IF;
  respuesta:=coalesce(respuesta,jsonb_build_object('ok',true,'id_comanda',pedido.id_comanda,'numero',pedido.numero,'id_venta',pedido.id_venta,'estado',pedido.estado,'revision',pedido.revision));
 END IF;
 INSERT INTO vicora_comandas_priv.operaciones(id_negocio,token,solicitud,resultado) VALUES(p_negocio,p_token,solicitud,respuesta);
 RETURN respuesta;
END $$;
REVOKE ALL ON FUNCTION vicora_comandas_priv.operar(text,text,uuid,uuid,bigint,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION vicora_comandas_priv.operar(text,text,uuid,uuid,bigint,jsonb) TO authenticated;
CREATE FUNCTION public.vicora_comanda_operar(p_negocio text,p_accion text,p_token uuid,p_id uuid,p_revision bigint,p_datos jsonb)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$
 SELECT vicora_comandas_priv.operar(p_negocio,p_accion,p_token,p_id,p_revision,p_datos)
$$;
REVOKE ALL ON FUNCTION public.vicora_comanda_operar(text,text,uuid,uuid,bigint,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.vicora_comanda_operar(text,text,uuid,uuid,bigint,jsonb) TO authenticated;
-- Realtime solo para las comandas, filtrado por RLS y por negocio en el cliente.
DO $$ BEGIN
 IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname='supabase_realtime' AND NOT puballtables)
  AND NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname='supabase_realtime' AND schemaname='public' AND tablename='vicora_comandas') THEN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.vicora_comandas;
 END IF;
END $$;
COMMIT;
