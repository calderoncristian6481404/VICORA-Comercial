"""Update the published manual, preserving its original pages and fiscal guide."""
from pathlib import Path
import re, json, subprocess, tempfile, base64, shutil
import pymupdf as f

ROOT=Path.cwd()
PDF=ROOT/'VICORA_Comercial_Manual_Completo_Con_Celular.pdf'
INDEX=ROOT/'index.html'
BLUE=(.06,.16,.34)
TEXT=(.18,.23,.31)
W,H=595.2756,841.8898
def clean(s): return s.replace('&','&amp;').replace('<','&lt;').replace('>','&gt;')
index=INDEX.read_text(encoding='utf-8')
css='\n'.join(re.findall(r'<style\b[^>]*>([\s\S]*?)</style>',index,re.I))
# Extract the genuine product form function; it refers only to UI helpers when opening.
start=index.index("function abrirProductoFormulario(id='')")
end=index.index('async function guardarProducto(',start)
product_form=index[start:end]
products=(ROOT/'productos-importar.js').read_text(encoding='utf-8')
purchases=(ROOT/'compras-importar.js').read_text(encoding='utf-8')
buy=(ROOT/'compras.js').read_text(encoding='utf-8')
stubs=r"""
const $=id=>document.getElementById(id);
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const perfil={id_negocio:'DEMO'},negocio={nombre:'Negocio de ejemplo'};
const PRODUCTOS_UNIDADES=['Unidad','Kg','Litro','Caja','Paquete'];
const VICORA_IVA_PRODUCTOS=[],productoFiscalRI=null;
const vicoraBloquearEdicion=()=>false;
const productoPorId=()=>null,notificarVicora=()=>{},cerrarProductoModal=()=>{},guardarProducto=()=>{};
const confirmarVicora=async()=>false,vicoraExigirSuscripcionVigente=async()=>{};
const catalog=[{id_negocio:'DEMO',id_producto:'PRO-000001',codigo:'7790000000011',nombre:'Yerba 1 kg',precio_compra:2500,estado:'ACTIVO',stock:0},{id_negocio:'DEMO',id_producto:'PRO-000002',codigo:'',nombre:'Pan casero',precio_compra:1200,estado:'ACTIVO',stock:0}];
const obtenerProductosDB=async()=>[],db={from(){throw Error('Offline: no database access')}};
"""
def screenshot(folder,name,script,body,height):
    html='<!doctype html><meta charset="utf-8"><style>'+css+'</style><style>html,body{margin:0!important;background:#f5f7fa!important;font-family:Arial,sans-serif} #doc-sample{width:920px;margin:12px auto;padding:16px;background:white;border:1px solid #dbe3ec;border-radius:10px} .vi-client-overlay,.vi-prov-overlay{position:static!important;background:transparent!important;padding:0!important;display:block!important;inset:auto!important} .vi-client-dialog,.vi-prov-dialog{max-height:none!important;overflow:visible!important;margin:0 auto!important;box-shadow:none!important} .vi-client-footer,.vi-prov-footer{flex-wrap:wrap!important}</style><div id="doc-sample">'+body+'</div><script>'+stubs+'</script><script>'+script+'</script>'
    path=folder/(name+'.html'); png=folder/(name+'.png')
    path.write_text(html,encoding='utf-8')
    subprocess.run(['google-chrome','--headless','--no-sandbox','--disable-gpu','--disable-background-networking','--disable-sync','--hide-scrollbars','--no-first-run','--window-size=960,'+str(height),'--virtual-time-budget=2000','--user-data-dir='+str(folder/(name+'-profile')),'--screenshot='+str(png),path.as_uri()],check=True,timeout=35,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
    if not png.exists(): raise RuntimeError(name+' missing screenshot')
    return png
def boxed(p,rect,s,size=10.5,bold=False,color=TEXT):
    # Text overflow is a hard error, never silently clip a page.
    n=p.insert_textbox(f.Rect(rect),s,fontsize=size,fontname='hebo' if bold else 'helv',color=color,lineheight=1.28)
    if n<0: raise RuntimeError('Text overflow: '+s[:70]+' '+str(n))
def make_page(d,original,source_no,label,title,intro,shot,sections,height=300):
    p=d.new_page(width=W,height=H)
    source=original[source_no]
    header=source.get_pixmap(matrix=f.Matrix(2,2),clip=f.Rect(0,0,W,86),alpha=False)
    footer=source.get_pixmap(matrix=f.Matrix(2,2),clip=f.Rect(0,H-46,W,H),alpha=False)
    p.insert_image(f.Rect(0,0,W,86),stream=header.tobytes('png'))
    p.insert_image(f.Rect(0,H-46,W,H),stream=footer.tobytes('png'))
    # Repaint only the printed number, using matching dark blue footer.
    p.draw_rect(f.Rect(546,H-35,579,H-6),color=None,fill=(.10,.25,.61),overlay=True)
    boxed(p,(548,H-31,575,H-10),label,9,False,(1,1,1))
    boxed(p,(35,101,560,131),title,18,True,BLUE)
    p.draw_line(f.Point(35,137),f.Point(560,137),color=(.78,.84,.93),width=.7)
    boxed(p,(37,151,558,207),intro,10.5)
    y=216
    p.draw_rect(f.Rect(35,y,560,y+height),color=(.78,.83,.90),fill=(.96,.97,.99),width=.7)
    p.insert_image(f.Rect(40,y+5,555,y+height-5),filename=str(shot),keep_proportion=True)
    boxed(p,(38,y+height+6,558,y+height+23),'Pantalla ilustrativa del sistema actual · datos de ejemplo.',8.1,False,(.33,.39,.48))
    y+=height+32
    for heading,paragraph in sections:
        boxed(p,(37,y,558,y+20),heading,11.5,True,BLUE); y+=20
        # Allocate line height based on actual text fitting.
        h=30
        while h<=150:
            shape=p.new_shape()
            remaining=shape.insert_textbox(f.Rect(37,y,558,y+h),paragraph,fontsize=10.5,fontname='helv',color=TEXT,lineheight=1.28)
            if remaining>=0:
                shape.commit(); y+=h-remaining+12; break
            h+=15
        else: raise RuntimeError('Section too long '+heading)
    if y>H-57: raise RuntimeError('Page content overlaps footer '+label)
    return p
def update_index(doc):
    p=doc[1]
    for old,new in [('9·14','9·14B'),('29·35','29·35B')]:
        hit=p.search_for(old)
        if len(hit)!=1: raise RuntimeError('Index entry not unique '+old+': '+str(hit))
        r=hit[0]
        spans=[s for b in p.get_text('dict')['blocks'] if 'lines' in b for l in b['lines'] for s in l['spans'] if old in s['text']]
        if len(spans)!=1: raise RuntimeError('Index span missing '+old)
        s=spans[0]; pix=p.get_pixmap(matrix=f.Matrix(1,1),clip=f.Rect(r.x0-5,r.y0,r.x0-2,r.y1),alpha=False)
        rgb=tuple(v/255 for v in pix.pixel(0,max(0,pix.height//2))[:3])
        area=f.Rect(r.x0-15,r.y0-1,r.x1+1,r.y1+1)
        p.add_redact_annot(area,fill=rgb)
        p.apply_redactions(images=0,graphics=0)
        size=s['size']; color=tuple(((s['color']>>shift)&255)/255 for shift in (16,8,0))
        width=f.get_text_length(new,fontname='hebo',fontsize=size)
        p.insert_text(f.Point(r.x1-width,s['origin'][1]),new,fontname='hebo',fontsize=size,color=color)
    assert '9·14B' in p.get_text() and '29·35B' in p.get_text()

with tempfile.TemporaryDirectory(prefix='vicora-manual-') as temp:
    tmp=Path(temp)
    original=f.open(PDF)
    assert len(original)==82, 'Unexpected original page count'
    assert 'Productos · Vista general' in original[9].get_text() and 'Compras · Registro y seguimiento' in original[31].get_text()
    toc=original.get_toc()
    # Real UI markup in an offline browser; never contact production.
    a=screenshot(tmp,'producto-rapido',product_form+"\nabrirProductoFormulario();",'<div id="productosModal"></div>',660)
    b=screenshot(tmp,'productos-excel',products+"\nviImportOpen();",'<div id="productosModal"></div>',475)
    c=screenshot(tmp,'compras-lector',buy+"\ncompraProductos=catalog;compraMostrarAgregar();",'<div id="compraAgregarContenedor"></div>',370)
    # Use the exact importer view and feed it a local example file + mock catalog.
    harness=products+'\n'+purchases+"""
const compraSeleccionada={id_negocio:'DEMO',id_compra:'COM-000001',estado:'BORRADOR'};
const compraMoney=n=>new Intl.NumberFormat('es-AR',{style:'currency',currency:'ARS'}).format(n);
const compraEsc=esc;
viCompraSnapshot=async()=>({lines:[],catalog});
viCompraImportOpen();
const dt=new DataTransfer();
dt.items.add(new File(['codigo;nombre;cantidad;precio_compra\\n7790000000011;Yerba 1 kg;10;2500\\n;Pan casero;20;1200'], 'Ejemplo_compras.csv',{type:'text/csv'}));
$('viCompraFile').files=dt.files;
viCompraImportLoad();
"""
    d=screenshot(tmp,'compras-excel',harness,'<div id="comprasModal"><div id="compraAgregarContenedor"></div></div>',540)
    additions=f.open()
    make_page(additions,original,9,'14A','Productos · Carga rápida','Si necesitás registrar muchos artículos, podés usar el lector de códigos de barras y continuar con el siguiente producto sin cerrar el formulario.',a,[
        ('Cómo registrar varios productos','1. Entrá a Productos y presioná + Nuevo producto.\n2. Escaneá el código de barras o escribilo manualmente; Enter pasa al nombre.\n3. Completá nombre, unidad, precios, existencias y los datos que correspondan.\n4. Elegí Guardar y agregar otro. El nuevo formulario queda preparado para el siguiente artículo.'),
        ('Importante','El código de barras es opcional. Si se informa, no puede repetirse dentro del mismo negocio. El precio de venta es el importe final (IVA incluido si corresponde). Guardar registra el producto y vuelve al listado.')],280)
    make_page(additions,original,9,'14B','Productos · Importar desde Excel','La importación permite dar de alta muchos productos nuevos a la vez. No modifica los que ya existen en el catálogo.',b,[
        ('Prepará y revisá la planilla','1. Entrá a Productos > Importar desde Excel y descargá la plantilla.\n2. Completá el nombre y los demás datos: código, descripción, categoría, marca, unidad de medida, presentación, precios, stock inicial y mínimo. El código puede quedar vacío.\n3. Seleccioná el archivo .xlsx o .csv y revisá la vista previa. Guardá los códigos como texto para conservar ceros iniciales.'),
        ('Confirmación y controles','Corregí las filas con errores o duplicados antes de confirmar. Se admiten hasta 5.000 filas y 8 MB por archivo. Presioná Confirmar importación para registrar los artículos nuevos. Si la mercadería ingresará mediante Compras, usá stock inicial 0.')],225)
    make_page(additions,original,31,'35A','Compras · Buscar y escanear productos','Dentro de un borrador de compra, presioná + Agregar producto. El buscador permite localizar artículos por nombre o código comercial, además de usar un lector de barras.',c,[
        ('Cómo agregar un producto','1. Ubicá el cursor en el campo Buscar por nombre, código o lector de barras.\n2. Escaneá o escribí el código. Enter selecciona la coincidencia exacta. También podés buscar por nombre y elegir un artículo de la lista.\n3. Ingresá la cantidad. El precio de compra sugerido se puede modificar.\n4. Presioná Guardar producto para agregar el renglón al borrador.'),
        ('El stock no cambia todavía','El lector no confirma la compra ni guarda por sí solo el renglón. El stock aumenta únicamente al confirmar la compra. Si el producto no existe, registralo primero en Productos.')],210)
    make_page(additions,original,31,'35B','Compras · Importar desde Excel','Podés cargar hasta 1.000 renglones por archivo (.xlsx o .csv, hasta 8 MB) en una compra que todavía esté en borrador. Los productos deben existir y estar activos.',d,[
        ('Preparar la importación','1. En el borrador, elegí Importar desde Excel y descargá la plantilla.\n2. Completá código o nombre, cantidad y costo unitario. Si el código está vacío, VICORA identifica por nombre exacto, sin distinguir tildes ni mayúsculas. Un código informado tiene prioridad.'),
        ('Revisar y confirmar','Verificá cantidades, costos y total. Corregí productos inexistentes, inactivos, nombres ambiguos o repetidos; unificá cantidades. Agregar al borrador guarda los renglones, sin cambiar stock ni registrar pagos. Confirmá la compra solo cuando todo sea correcto. Si registrás un producto nuevo para esta compra, usá stock inicial 0.')],260)
    # Insert after the original chapters, preserving printed numbering (like 28A/28B).
    out=tmp/'manual-final.pdf'
    shutil.copyfile(PDF,out)
    result=f.open(out)
    update_index(result)
    result.insert_pdf(additions,from_page=2,to_page=3,start_at=38)
    result.insert_pdf(additions,from_page=0,to_page=1,start_at=15)
    bookmarks=[]
    for level,title,pg in toc:
        shift=2*(pg>=16)+2*(pg>=39)
        bookmarks.append([level,title,pg+shift])
        if title=='Productos y stock':
            bookmarks.extend([[2,'Carga rápida de productos',16],[2,'Importar productos desde Excel',17]])
        if title=='Compras':
            bookmarks.extend([[2,'Buscar y escanear productos',41],[2,'Importar compras desde Excel',42]])
    result.set_toc(bookmarks)
    result.saveIncr()
    result.close()
    assert out.read_bytes().startswith(PDF.read_bytes()), 'Original byte prefix not preserved'
    verified=f.open(out)
    assert len(verified)==86
    # Check all original pages except the updated index preserve exact rendered pixels.
    for old in range(len(original)):
        if old==1:continue
        new=old+2*(old>=15)+2*(old>=38)
        a=original[old].get_pixmap(matrix=f.Matrix(.5,.5),alpha=False)
        b=verified[new].get_pixmap(matrix=f.Matrix(.5,.5),alpha=False)
        assert (a.width,a.height)==(b.width,b.height), ('Dimensions changed',old+1)
        assert original[old].read_contents()==verified[new].read_contents(), ('Original content stream changed',old+1)
        assert original[old].get_text()==verified[new].get_text(), ('Original page text changed',old+1)
        if a.samples!=b.samples:
            delta=[abs(x-y) for x,y in zip(a.samples,b.samples)]
            major=sum(x>12 for x in delta)/len(delta)
            mean=sum(delta)/len(delta)
            print('Render delta',old+1,new+1,'mean',mean,'major',major)
            assert mean<.30 and major<.005,('Original page changed',old+1,new+1,mean,major)
    for i in [1,15,16,40,41]:
        page=verified[i]
        print('UPDATED_PAGE',i+1,repr(page.get_text()[:350]))
        print('VISUAL_NEW_'+str(i+1)+'='+base64.b64encode(page.get_pixmap(matrix=f.Matrix(.85,.85),alpha=False).tobytes('jpeg',jpg_quality=72)).decode())
    assert '9·14B' in verified[1].get_text() and '29·35B' in verified[1].get_text()
    assert 'Importar desde Excel' in verified[16].get_text() and 'Importar desde Excel' in verified[41].get_text()
    assert '6 / 6' in verified[-1].get_text()
    # Only modify link cache and last-updated label; preserve version number.
    old='VICORA_Comercial_Manual_Completo_Con_Celular.pdf?v=20261207'
    assert index.count(old)==1
    updated=index.replace(old,'VICORA_Comercial_Manual_Completo_Con_Celular.pdf?v=20261209')
    old_version="const VERSION={numero:'1.0.0',fecha:'07/12/2026',cambios:'Manual de usuario actualizado y guía de habilitación de facturación electrónica disponible.'};"
    assert updated.count(old_version)==1
    updated=updated.replace(old_version,"const VERSION={numero:'1.0.0',fecha:'09/12/2026',cambios:'Carga rápida e importación desde Excel en Productos y Compras; manual de usuario actualizado.'};")
    PDF.write_bytes(out.read_bytes()); INDEX.write_text(updated,encoding='utf-8')
    print('MANUAL_VERIFIED: 86 pages, 81 original pages preserved (visual tolerance for antialiasing), updated index, fiscal guide retained, version unchanged.')
