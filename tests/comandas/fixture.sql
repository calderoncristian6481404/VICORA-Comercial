-- Isolated test schema. No production data or database connection.
CREATE ROLE anon NOLOGIN;
CREATE ROLE authenticated NOLOGIN;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
GRANT USAGE ON SCHEMA auth TO authenticated,anon;
CREATE TABLE public.negocios(id_negocio text PRIMARY KEY,estado text);
CREATE TABLE public.usuarios(auth_user_id uuid PRIMARY KEY,id_negocio text REFERENCES negocios,rol text,estado text);
CREATE TABLE public.suscripciones(id_negocio text,id_sistema text,estado text,fecha_fin_prueba date,proximo_vencimiento date);
CREATE TABLE public.productos(id_negocio text,id_producto text,nombre text,precio_venta numeric,stock numeric,estado text,PRIMARY KEY(id_negocio,id_producto));
CREATE TABLE public.clientes(id_negocio text,id_cliente text,nombre text,apellido text,estado text,PRIMARY KEY(id_negocio,id_cliente));
CREATE SEQUENCE venta_seq;
CREATE TABLE public.ventas(id_negocio text,id_venta text DEFAULT ('VEN-'||nextval('venta_seq')),
 id_cliente text,cliente text,subtotal numeric,descuento numeric NOT NULL DEFAULT 0,total numeric,
 modalidad_cobro text,medio_pago text,cobrado_inicial numeric,observaciones text,estado text,
 fecha_confirmacion timestamptz,usuario_id uuid,PRIMARY KEY(id_negocio,id_venta));
CREATE TABLE public.ventas_detalle(id_negocio text,id_venta text,numero_linea int,id_producto text,cantidad numeric,precio_unitario numeric,
 subtotal numeric,PRIMARY KEY(id_negocio,id_venta,numero_linea),FOREIGN KEY(id_negocio,id_venta) REFERENCES ventas,FOREIGN KEY(id_negocio,id_producto) REFERENCES productos);
CREATE TABLE public.movimientos_stock(id_negocio text,id_producto text,tipo text,cantidad numeric,motivo text,usuario_id uuid);
CREATE TABLE public.cuentas_cobrar(id_negocio text,id_venta text,id_cliente text,total numeric,total_cobrado numeric,estado text);
CREATE TABLE public.cobros_clientes(id_cobro bigint GENERATED ALWAYS AS IDENTITY,id_negocio text,id_venta text,id_cliente text,importe numeric,medio_pago text,origen text,estado text,usuario_id uuid);
CREATE TABLE public.movimientos_caja(id_negocio text,tipo text,origen text,id_venta text,id_cobro bigint,importe numeric,medio_pago text,usuario_id uuid);
CREATE PUBLICATION supabase_realtime;
INSERT INTO negocios VALUES('N1','ACTIVO'),('N2','ACTIVO'),('N3','ACTIVO');
INSERT INTO usuarios VALUES('00000000-0000-0000-0000-000000000001','N1','ADMINISTRADOR','ACTIVO'),('00000000-0000-0000-0000-000000000002','N1','VENDEDOR','ACTIVO'),('00000000-0000-0000-0000-000000000003','N2','ADMINISTRADOR','ACTIVO'),('00000000-0000-0000-0000-000000000004','N3','ADMINISTRADOR','ACTIVO');
INSERT INTO suscripciones VALUES('N1','SIS-000001','PRUEBA',current_date+7,NULL),('N2','SIS-000001','ACTIVA',NULL,current_date+7),('N3','SIS-000001','ACTIVA',NULL,current_date-7);
INSERT INTO productos VALUES('N1','P1','Pizza',100,10,'ACTIVO'),('N1','P2','Bebida',50,0,'ACTIVO'),('N2','P2','Otro negocio',999,20,'ACTIVO');
INSERT INTO clientes VALUES('N1','C1','Cliente','Prueba','ACTIVO');
-- Snapshot del procedimiento confirmar_venta para validar la integración local.
CREATE OR REPLACE FUNCTION public.confirmar_venta(p_id_negocio text, p_id_venta text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_venta public.ventas%ROWTYPE;
    v_linea RECORD;
    v_total NUMERIC(14,2);
    v_subtotal NUMERIC(14,2);
    v_cobro NUMERIC(14,2);
    v_saldo NUMERIC(14,2);
    v_lineas INTEGER;
    v_stock NUMERIC(14,3);
    v_id_cobro BIGINT;
BEGIN
    IF (SELECT auth.uid()) IS NULL OR NOT EXISTS (
        SELECT 1 FROM public.usuarios u
        WHERE u.auth_user_id=(SELECT auth.uid())
          AND u.id_negocio=p_id_negocio
          AND UPPER(TRIM(u.estado))='ACTIVO'
    ) THEN RAISE EXCEPTION 'Usuario no autorizado para este negocio'; END IF;

    SELECT * INTO v_venta FROM public.ventas
    WHERE id_negocio=p_id_negocio AND id_venta=p_id_venta FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Venta inexistente'; END IF;
    IF v_venta.estado <> 'BORRADOR' THEN
        RAISE EXCEPTION 'La venta ya fue confirmada o anulada';
    END IF;

    SELECT COUNT(*), COALESCE(SUM(ROUND(cantidad*precio_unitario,2)),0)
    INTO v_lineas,v_subtotal
    FROM public.ventas_detalle
    WHERE id_negocio=p_id_negocio AND id_venta=p_id_venta;
    IF v_lineas=0 THEN RAISE EXCEPTION 'La venta no tiene productos'; END IF;
    IF v_venta.descuento>v_subtotal THEN
        RAISE EXCEPTION 'El descuento supera el subtotal'; END IF;
    v_total := v_subtotal-v_venta.descuento;
    IF v_total<=0 THEN RAISE EXCEPTION 'El total de la venta debe ser mayor que cero'; END IF;

    IF v_venta.id_cliente IS NOT NULL AND BTRIM(v_venta.id_cliente)<>'' THEN
        IF NOT EXISTS (
            SELECT 1 FROM public.clientes c
            WHERE c.id_negocio=p_id_negocio AND c.id_cliente=v_venta.id_cliente
              AND UPPER(TRIM(c.estado))='ACTIVO'
        ) THEN RAISE EXCEPTION 'El cliente no existe o no esta activo en este negocio'; END IF;
    END IF;

    IF v_venta.modalidad_cobro='CONTADO' THEN
        v_cobro:=v_total;
        IF v_venta.medio_pago NOT IN ('EFECTIVO','TRANSFERENCIA','DEBITO','CREDITO','OTRO')
           OR v_venta.medio_pago IS NULL THEN
            RAISE EXCEPTION 'Selecciona un medio de pago valido'; END IF;
    ELSIF v_venta.modalidad_cobro='CUENTA_CORRIENTE' THEN
        IF NULLIF(BTRIM(COALESCE(v_venta.id_cliente,'')),'') IS NULL THEN
            RAISE EXCEPTION 'Cuenta corriente requiere cliente registrado'; END IF;
        IF v_venta.cobrado_inicial<>0 THEN
            RAISE EXCEPTION 'Cuenta corriente no admite cobro inicial'; END IF;
        v_cobro:=0;
    ELSIF v_venta.modalidad_cobro='PARCIAL' THEN
        IF NULLIF(BTRIM(COALESCE(v_venta.id_cliente,'')),'') IS NULL THEN
            RAISE EXCEPTION 'Pago parcial requiere cliente registrado'; END IF;
        IF v_venta.cobrado_inicial<=0 OR v_venta.cobrado_inicial>=v_total THEN
            RAISE EXCEPTION 'Cobro parcial debe ser mayor que cero y menor al total'; END IF;
        IF v_venta.medio_pago NOT IN ('EFECTIVO','TRANSFERENCIA','DEBITO','CREDITO','OTRO')
           OR v_venta.medio_pago IS NULL THEN
            RAISE EXCEPTION 'Selecciona un medio de pago valido'; END IF;
        v_cobro:=v_venta.cobrado_inicial;
    ELSE RAISE EXCEPTION 'Modalidad de cobro no valida'; END IF;
    v_saldo:=v_total-v_cobro;

    -- Bloqueos en orden estable por producto para evitar stock negativo.
    FOR v_linea IN
        SELECT id_producto,SUM(cantidad) AS cantidad_total
        FROM public.ventas_detalle
        WHERE id_negocio=p_id_negocio AND id_venta=p_id_venta
        GROUP BY id_producto ORDER BY id_producto
    LOOP
        SELECT stock INTO v_stock FROM public.productos
        WHERE id_negocio=p_id_negocio AND id_producto=v_linea.id_producto
          AND UPPER(TRIM(estado))='ACTIVO' FOR UPDATE;
        IF NOT FOUND THEN RAISE EXCEPTION 'Producto inactivo o inexistente: %',v_linea.id_producto; END IF;
        IF COALESCE(v_stock,0)<v_linea.cantidad_total THEN
            RAISE EXCEPTION 'Stock insuficiente para %. Disponible: %',v_linea.id_producto,COALESCE(v_stock,0);
        END IF;
        UPDATE public.productos SET stock=stock-v_linea.cantidad_total
        WHERE id_negocio=p_id_negocio AND id_producto=v_linea.id_producto;
        INSERT INTO public.movimientos_stock
            (id_negocio,id_producto,tipo,cantidad,motivo,usuario_id)
        VALUES (p_id_negocio,v_linea.id_producto,'SALIDA',v_linea.cantidad_total,
                'VENTA '||p_id_venta,(SELECT auth.uid()));
    END LOOP;

    UPDATE public.ventas SET subtotal=v_subtotal,total=v_total,
        cobrado_inicial=v_cobro,estado='CONFIRMADA',fecha_confirmacion=NOW(),
        usuario_id=(SELECT auth.uid())
    WHERE id_negocio=p_id_negocio AND id_venta=p_id_venta;

    -- Deuda inicial solo para ventas no totalmente cobradas.
    IF v_saldo>0 THEN
        INSERT INTO public.cuentas_cobrar
            (id_negocio,id_venta,id_cliente,total,total_cobrado,estado)
        VALUES (p_id_negocio,p_id_venta,v_venta.id_cliente,v_total,v_cobro,
                CASE WHEN v_cobro=0 THEN 'PENDIENTE' ELSE 'PARCIAL' END);
    END IF;

    -- Cobro inicial y asiento financiero, solo si ingreso dinero.
    IF v_cobro>0 THEN
        INSERT INTO public.cobros_clientes
            (id_negocio,id_venta,id_cliente,importe,medio_pago,origen,estado,usuario_id)
        VALUES (p_id_negocio,p_id_venta,v_venta.id_cliente,v_cobro,
                v_venta.medio_pago,'VENTA_INICIAL','REGISTRADO',(SELECT auth.uid()))
        RETURNING id_cobro INTO v_id_cobro;

        INSERT INTO public.movimientos_caja
            (id_negocio,tipo,origen,id_venta,id_cobro,importe,medio_pago,usuario_id)
        VALUES (p_id_negocio,'INGRESO','VENTA_INICIAL',p_id_venta,v_id_cobro,
                v_cobro,v_venta.medio_pago,(SELECT auth.uid()));
    END IF;

    RETURN jsonb_build_object('ok',true,'id_venta',p_id_venta,
        'estado','CONFIRMADA','subtotal',v_subtotal,
        'descuento',v_venta.descuento,'total',v_total,
        'cobrado',v_cobro,'saldo_pendiente',v_saldo,
        'lineas',v_lineas);
END;
$function$
;
