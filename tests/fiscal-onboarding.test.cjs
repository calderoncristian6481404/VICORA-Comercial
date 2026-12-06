const {test}=require('node:test'),assert=require('node:assert/strict');
const {validCuit,statusText,official}=require('../fiscal-onboarding');
test('CUIT syntax/checksum never proves an official identity',()=>{assert(validCuit('20000000001'));for(const v of ['','20-00000000-1','20000000002','00000000000','<script>','2000000000'])assert(!validCuit(v));});
test('unknown fiscal state never appears enabled',()=>{assert.equal(statusText('UNKNOWN'),'Estado no verificado');assert.equal(statusText('SOLICITADA'),'Solicitud recibida');assert.notEqual(statusText('PENDIENTE_VERIFICACION'),statusText('HABILITADA'));});
test('guidance links only reference official HTTPS resources',()=>{for(const v of Object.values(official)){assert.equal(new URL(v).protocol,'https:');assert.match(new URL(v).hostname,/(^|\.)arca.gob.ar$/);}});
