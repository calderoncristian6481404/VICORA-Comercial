#!/usr/bin/env bash
set -euo pipefail
dir=$(mktemp -d)
trap 'rm -rf "$dir"' EXIT
docker exec -i "$PG_CONTAINER" psql -X -v ON_ERROR_STOP=1 -U postgres -A -t >"$dir/a.log" 2>&1 <<'SQL' &
BEGIN;
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',false);
SELECT public.vicora_comanda_operar('N1','CREAR',gen_random_uuid(),NULL,NULL,'{"tipo":"MESA","referencia":"concurrent-a","lineas":[{"id_producto":"P1","cantidad":20}]}');
\echo COMANDA_LOCK_READY
SELECT pg_sleep(3);
COMMIT;
SQL
first=$!
for i in $(seq 1 60); do
  grep -q COMANDA_LOCK_READY "$dir/a.log" && break
  sleep 0.1
done
grep -q COMANDA_LOCK_READY "$dir/a.log" || { cat "$dir/a.log"; exit 1; }
if ! kill -0 "$first" 2>/dev/null; then cat "$dir/a.log"; echo "First transaction already ended"; exit 1; fi
if docker exec -i "$PG_CONTAINER" psql -X -v ON_ERROR_STOP=1 -U postgres -A -t >"$dir/b.log" 2>&1 <<'SQL'
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',false);
SELECT public.vicora_comanda_operar('N1','CREAR',gen_random_uuid(),NULL,NULL,'{"tipo":"MESA","referencia":"concurrent-b","lineas":[{"id_producto":"P1","cantidad":20}]}');
SQL
then cat "$dir/b.log"; echo "Concurrent order overcommitted"; exit 1; fi
wait "$first" || { cat "$dir/a.log"; exit 1; }
grep -q 'Disponible para agregar: 12' "$dir/b.log" || { cat "$dir/b.log"; exit 1; }
docker exec -i "$PG_CONTAINER" psql -X -v ON_ERROR_STOP=1 -U postgres <<'SQL'
DO $$ BEGIN
 IF (SELECT count(*) FROM public.vicora_comandas WHERE referencia IN ('concurrent-a','concurrent-b') AND estado='PENDIENTE')<>1 OR (SELECT stock FROM productos WHERE id_negocio='N1' AND id_producto='P1')<>32 THEN RAISE EXCEPTION 'Concurrent stock validation failed'; END IF;
END $$;
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',false);
SELECT public.vicora_comanda_operar('N1','CANCELAR',gen_random_uuid(),id_comanda,revision,'{}') FROM public.vicora_comandas WHERE referencia='concurrent-a';
SQL
echo 'Concurrent Comandas OK: two devices 20+20 cannot exceed stock 32; no stock movement.'
