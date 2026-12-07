# Publicación coordinada — preparada, NO ejecutada

ComercialPR29 conserva main/PR28. Se comprobó por HTTPS que arca.js, ventas.js e
index.html publicados coincidían con main0f3a0784 antes de desarrollar; evidencia
sanitizada en el PR fiscal coordinado. No se volvió a medir una emisión real.

1. Revisar los PR Comercial29, ADMIN2 y fiscal61 y sus CI. Aprobar por separado
   el SQL nuevo, sus tres límites estrechos de Auth/lectura/lock y sus permisos SELECT/RLS.
2. Inspeccionar catálogos reales/autorizados y respaldar ACL/DDL con el procedimiento
   existente. No ejecutar migraciones anteriores ni modificar el motor optimizado.
   La candidata SQL y su reversión están únicamente en el repositorio privado.
3. Instalar únicamente lo autorizado. Si los nuevos RPC no están disponibles, los
   formularios comerciales mantienen el guardado existente y el seguimiento se
   informa no verificado; ADMIN no debe aprobar usando una ficha no verificada.
4. Publicar juntos fiscal-onboarding.js, arca.js, index.html y los hashes de assets,
   mediante el mecanismo GitHub autorizado. No publicar código del servidor privado.
   Publicar el componente ADMIN coordinado y comprobar los archivos/versiones exactos.
5. Aceptar con usuarios consentidos y sin emitir: roles, sesiones, borradores,
   seguimiento, revisión, alertas y documentos existentes. No habilitar otro emisor
   durante el desarrollo. La futura aceptación A/B exige un piloto real autorizado.

Reversión de interfaz: revertir el merge o el commit publicado usando GitHub,
restaurando todos los assets/versiones como conjunto. No borrar solicitudes,
documentos o datos. Reversión SQL: script privado revisado, conserva auditoría y
configuración de representante; retira sólo funciones/políticas/trigger nuevos y
los SELECT de columnas que realmente se añadieron. No restaura bases completas,
no cambia permisos históricos ni borra operaciones fiscales.

No hay instalación de Contabo en esta entrega: el trabajador gestionado, el
certificado, la custodia, R100 y el respaldo existentes se reutilizan. Su presencia
en código no acredita que sus tareas automáticas estén activas en el servidor;
esa aceptación privada debe confirmarse antes del alta real de otro comercio.

Revisión final del07/12: la publicación requiere primero aceptar los RPC SQL con
sesiones reales. No publicar las interfaces por tolerar un estado NO VERIFICADO.
El alcance de backend de este alta es SQL, no desplegar el árbol del motor PR60.
No copiar plantillas Nginx históricas: preservar la corrección productiva de
/v1/fiscal/complete y la configuración efectiva existente sin reload/reinstalación.
El procedimiento privado coordinado está en PR61, ONBOARDING_FISCAL/
PUBLICACION_COORDINADA_20261207.md. Respaldo recuperable y aceptación del trabajador
global son requisitos previos, no se acreditan por su sola presencia en código.
