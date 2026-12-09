from pathlib import Path
import re, subprocess, tempfile, base64, shutil
import pymupdf as f

pdf=Path('VICORA_Comercial_Manual_Completo_Con_Celular.pdf')
index=Path('index.html')
original=pdf.read_bytes()
doc=f.open(pdf)
assert len(doc)==86
p=doc[41]
assert 'Importar desde Excel' in p.get_text()
assert 'Los productos deben existir' in p.get_text()
W,H=p.rect.width,p.rect.height
blue=(.06,.16,.34); text=(.18,.23,.31)
# Preserve original page dimensions, header/footer, page reference, TOC and all other pages.
before=[(pg.get_text(),pg.read_contents(),pg.get_pixmap(matrix=f.Matrix(.5,.5),alpha=False).samples) for pg in doc]
toc=doc.get_toc()
header=p.get_pixmap(matrix=f.Matrix(1,1),clip=f.Rect(0,0,W,86),alpha=False).samples
footer=p.get_pixmap(matrix=f.Matrix(1,1),clip=f.Rect(0,H-46,W,H),alpha=False).samples
html=index.read_text(encoding='utf-8')
css='\n'.join(re.findall(r'<style\b[^>]*>([\s\S]*?)</style>',html,re.I))
products=Path('productos-importar.js').read_text()
purchases=Path('compras-importar.js').read_text()
stubs=r"""
const $=id=>document.getElementById(id);
const compraEsc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const compraMoney=n=>new Intl.NumberFormat('es-AR',{style:'currency',currency:'ARS'}).format(n);
const perfil={id_negocio:'DEMO'},compraSeleccionada={id_negocio:'DEMO',id_compra:'COM-000001',estado:'BORRADOR'};
const PRODUCTOS_UNIDADES=['Unidad','Kg','Litro','Caja','Paquete'];
const VICORA_IVA_PRODUCTOS=[];
const vicoraBloquearEdicion=()=>false;
const catalog=[{id_negocio:'DEMO',id_producto:'PRO-000001',codigo:'7790000000011',nombre:'Yerba 1 kg',estado:'ACTIVO'}];
"""
script=r"""
viCompraImportOpen();
const rows=[['codigo','nombre','cantidad','precio_compra'],['7790000000011','Yerba 1 kg',10,2500],['','Pan casero',20,1200]];
const plan=viCompraPlan(rows,catalog,[]);
if(plan.pending.length!==1||plan.entries.some(e=>e.error))throw Error('Unexpected sample');
viCompraRender({...plan,ri:false});
document.querySelector('[data-campo="precio_venta"]').value='1800';
document.querySelector('[data-campo="categoria"]').value='Panificados';
"""
def box(rect,s,size=10.5,bold=False,color=text):
    n=p.insert_textbox(f.Rect(rect),s,fontsize=size,fontname='hebo' if bold else 'helv',color=color,lineheight=1.23)
    assert n>=0,(s[:60],n)
with tempfile.TemporaryDirectory(prefix='manual-vicora-') as td:
    tmp=Path(td); shot=tmp/'screen.png'; page=tmp/'sample.html'
    page.write_text('<!doctype html><meta charset="utf-8"><style>'+css+'</style><style>html,body{margin:0!important;background:#f5f7fa!important;font-family:Arial,sans-serif} #doc-sample{width:900px;margin:10px auto;padding:12px;background:white;border:1px solid #dbe3ec;border-radius:10px} .vi-prov-footer{flex-wrap:wrap!important}</style><div id="doc-sample"><div id="comprasModal"><div id="compraAgregarContenedor"></div></div></div><script>'+stubs+'\n'+products+'\n'+purchases+'\n'+script+'</script>',encoding='utf-8')
    cmd=['google-chrome','--headless','--no-sandbox','--disable-gpu','--disable-background-networking','--hide-scrollbars','--window-size=960,850','--virtual-time-budget=2000','--user-data-dir='+str(tmp/'profile')]
    result=subprocess.run(cmd+['--dump-dom',page.as_uri()],check=True,timeout=40,capture_output=True,text=True)
    assert '1 encontrados' in result.stdout and '1 nuevos' in result.stdout and 'Nuevo producto' in result.stdout
    subprocess.run(cmd+['--screenshot='+str(shot),page.as_uri()],check=True,timeout=40,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
    assert shot.exists()
    # Remove obsolete body content, then reconstruct the single page in the original visual system.
    p.add_redact_annot(f.Rect(0,87,W,H-47),fill=(1,1,1))
    p.apply_redactions(images=2,graphics=1,text=0)
    box((35,101,560,132),'Compras · Importar desde Excel',18,True,blue)
    p.draw_line(f.Point(35,137),f.Point(560,137),color=(.78,.84,.93),width=.7)
    box((37,151,558,201),'Importá hasta 1.000 renglones (.xlsx o .csv, máximo 8 MB) en una compra en borrador. VICORA identifica los productos existentes y permite registrar los nuevos desde la misma pantalla.',10.5)
    p.draw_rect(f.Rect(35,202,560,472),color=(.78,.83,.90),fill=(.96,.97,.99),width=.7)
    p.insert_image(f.Rect(40,207,555,467),filename=str(shot),keep_proportion=True)
    box((37,478,558,496),'Pantalla ilustrativa del sistema actual · datos de ejemplo.',8.1,False,(.33,.39,.48))
    box((37,501,558,521),'1. Preparar y revisar el Excel',11.5,True,blue)
    box((37,522,558,575),'Descargá la plantilla. Completá código o nombre, cantidad y costo unitario. El código informado tiene prioridad; si está vacío se busca el nombre exacto, sin distinguir tildes ni mayúsculas. Corregí filas con errores, inactivos o duplicados.',10.5)
    box((37,582,558,602),'2. Registrar productos faltantes',11.5,True,blue)
    box((37,603,558,675),'Si aparecen productos nuevos, completá el precio de venta final, categoría y unidad de medida. El IVA es opcional cuando corresponde. Presioná Registrar productos faltantes: se dan de alta en Productos con stock 0, aunque luego abandones la compra.',10.5)
    box((37,681,558,701),'3. Agregar al borrador y confirmar',11.5,True,blue)
    box((37,702,558,775),'Una vez registrados, revisá los renglones y presioná Agregar al borrador. No se modifican los productos existentes ni se registra un pago en esta etapa. El stock aumenta únicamente cuando confirmás la compra.',10.5)
    doc.saveIncr();doc.close()
verified=f.open(pdf)
assert len(verified)==86 and verified.get_toc()==toc
assert pdf.read_bytes().startswith(original)
for i,pg in enumerate(verified):
    if i==41:continue
    assert pg.get_text()==before[i][0] and pg.read_contents()==before[i][1],i
    assert pg.get_pixmap(matrix=f.Matrix(.5,.5),alpha=False).samples==before[i][2],i
page=verified[41]
assert 'Registrar productos faltantes' in page.get_text() and 'stock 0' in page.get_text()
assert 'Los productos deben existir' not in page.get_text()
assert page.get_pixmap(matrix=f.Matrix(1,1),clip=f.Rect(0,0,W,86),alpha=False).samples==header
assert page.get_pixmap(matrix=f.Matrix(1,1),clip=f.Rect(0,H-46,W,H),alpha=False).samples==footer
assert '6 / 6' in verified[-1].get_text()
print('MANUAL_VALIDADO_86_PAGINAS_85_INTACTAS')
print('VISUAL_PAGE_42='+base64.b64encode(page.get_pixmap(matrix=f.Matrix(.85,.85),alpha=False).tobytes('jpeg',jpg_quality=75)).decode())
old='VICORA_Comercial_Manual_Completo_Con_Celular.pdf?v=20261209'
assert html.count(old)==1
html=html.replace(old,old+'-alta-compras')
old='Carga rápida e importación desde Excel en Productos y Compras; manual de usuario actualizado.'
assert html.count(old)==1
html=html.replace(old,'Carga rápida e importación desde Excel en Productos y Compras, alta de productos faltantes y manual actualizado.')
index.write_text(html,encoding='utf-8')
