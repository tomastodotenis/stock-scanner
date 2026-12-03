// Depósito (modo prueba): alta de productos nuevos + ingreso de mercadería + pendientes de publicar. Solo admin.
// Todo lo que se carga acá queda en config/depositoPrueba. NO toca stock, catálogo, movimientos ni MeLi.
// Módulo: lo que necesita de la app se lo pasa index.html en `iniciar` (nada de variables globales).
(function () {
  'use strict';
  let H = null;
  const escHtml = (...a) => H.escHtml(...a), showToast = (...a) => H.showToast(...a), fb = () => H.fb(), getDisplayName = () => H.nombre();
  // ── DEPÓSITO (modo prueba): alta de productos + ingreso de mercadería, solo admin ──
  // Todo lo que se carga acá queda en config/depositoPrueba. NO toca stock, catálogo, movimientos ni MeLi.
  const DEP_BARCODE_BASE=59425; // último correlativo interno usado (se guarda con 13 dígitos y ceros a la izquierda)
  let depDatos=null, depDatosCargando=false, depDatosError=false, depPruebaCargada=false;
  let depPrueba={ingresos:[],proxBarcode:DEP_BARCODE_BASE};
  let depForm={};
  // "Características" queda abierta o cerrada como la dejó el usuario (y se recuerda entre sesiones)
  let depCaracAbierta=false;
  try{depCaracAbierta=localStorage.getItem('ss_dep_carac')==='1';}catch(e){}
  window.depCaracToggle=function(abierta){depCaracAbierta=abierta;try{localStorage.setItem('ss_dep_carac',abierta?'1':'0');}catch(e){}};
  function depFormNuevo(){return {cat:'',tipoNom:'',marca:'',codMarca:'',genero:'',modelo:'',colorNom:'',color:'',cod:'',codTalle:false,matp:'',suela:'',inter:'',origen:'',disc:'',talles:{},depSec:{},precio:'',titulo:'',fotos:null};}
  depForm=depFormNuevo();
  function depLimpiar(s){return String(s==null?'':s).toUpperCase().replace(/[^A-Z0-9]/g,'');}
  function depCodigoMarca(m){
    if(!m)return '';
    const d=depDatos&&depDatos.marcas;
    if(d&&d[m])return d[m];
    if(d){const k=Object.keys(d).find(x=>x.toLowerCase()===String(m).toLowerCase());if(k)return d[k];}
    return depLimpiar(m).slice(0,3);
  }
  function depSkuDe(codMarca,cod,talle){return depLimpiar(codMarca)+depLimpiar(cod)+depLimpiar(talle);}
  function depBarcodeInterno(n){return String(n).padStart(13,'0');}
  function depTipoDeCat(cat){
    const ult=String(cat||'').split(' / ').pop().trim();
    if(!ult)return '';
    const p=ult.split(/ y | - /)[0].trim();
    return /ss$/i.test(p)||!/s$/i.test(p)?p:p.slice(0,-1);
  }
  function depNombreDe(f){return [f.tipoNom,f.marca,f.genero,f.modelo,f.colorNom].map(x=>String(x||'').trim()).filter(Boolean).join(' ').replace(/\s+/g,' ');}
  // ── Borrador de publicación para MercadoLibre (solo vista previa: todavía no se manda nada a MeLi) ──
  function depTituloAuto(f){
    const t=[f.tipoNom,f.marca,f.genero,f.modelo,f.colorNom].map(x=>String(x||'').trim()).filter(Boolean).join(' ').replace(/\s+/g,' ');
    return t.slice(0,60);
  }
  function depBorradorMeli(f,vars){
    const attr=(id,v)=>v?{id,value_name:String(v)}:null;
    const total=vars.reduce((a,v)=>a+v.qty,0);
    return {
      _aviso:'BORRADOR: los ids de atributos y la categoría hay que confirmarlos con MercadoLibre antes de publicar',
      title:(f.titulo||depTituloAuto(f)).slice(0,60),
      categoria_odoo:f.cat,
      condition:'new',currency_id:'ARS',
      price:parseFloat(String(f.precio).replace(',','.'))||0,
      available_quantity:total,
      attributes:[attr('BRAND',f.marca),attr('MODEL',f.modelo),attr('GENDER',f.genero),attr('COLOR',f.color||f.colorNom),attr('MAIN_MATERIAL',f.matp),attr('SELLER_SKU',f.codTalle?'':depLimpiar(f.codMarca)+depLimpiar(f.cod))].filter(Boolean),
      pictures:((f.fotos&&f.fotos.items)||[]).map(x=>({drive_id:x.id,name:x.name})),
      variations:vars.filter(v=>v.qty>0).map(v=>({
        attribute_combinations:[{id:'SIZE',value_name:v.talle}],
        available_quantity:v.qty,
        attributes:[attr('SELLER_SKU',v.sku),v.interno?null:attr('GTIN',v.barcode)].filter(Boolean)
      }))
    };
  }
  // Fotos desde Drive: el módulo vive en deposito-drive.js y se carga recién al tocar el botón.
  let _depDriveP=null;
  function depDriveCargar(){
    if(window.DepDrive)return Promise.resolve();
    if(_depDriveP)return _depDriveP;
    _depDriveP=new Promise((ok,ko)=>{const sc=document.createElement('script');sc.src='deposito-drive.js?v='+H.build;sc.onload=ok;sc.onerror=()=>{_depDriveP=null;ko(new Error('Falta deposito-drive.js en el repo'));};document.head.appendChild(sc);});
    return _depDriveP;
  }
  window.depFotosBuscar=async function(id){
    if(!H.isAdmin())return;
    try{await depDriveCargar();window.DepDrive.buscar(id);}catch(e){showToast(e.message,'err');}
  };
  // Mientras el módulo de Drive no esté cargado, la caja de fotos muestra lo guardado y un botón.
  function depFotosBoxHtml(ing){
    if(window.DepDrive)return window.DepDrive.html(ing.id);
    const fo=ing.fotos&&ing.fotos.items&&ing.fotos.items.length?ing.fotos:null;
    const q="'"+ing.id+"'";
    return fo
      ?`<div style="font-size:.78rem;color:var(--muted);">📷 <b>${escHtml(fo.carpeta)}</b> · ${fo.items.length} foto(s)</div><div><button class="btn btn-ghost btn-sm" onclick="depFotosBuscar(${q})">🔄 Ver o cambiar fotos</button></div>`
      :`<div style="font-size:.78rem;color:var(--muted);">Todavía sin fotos. Cuando estén en "FOTOS PUBLICACIONES", buscalas acá.</div><div><button class="btn btn-ghost btn-sm" onclick="depFotosBuscar(${q})">📷 Buscar fotos en Drive</button></div>`;
  }
  // ── Pendientes de publicar: cada ingreso guardado se completa después (fotos y precio) ──
  function depIngreso(id){return (depPrueba.ingresos||[]).find(x=>x.id===id);}
  function depFormDeIngreso(g){
    const a=g.atributos||{};
    return {cat:g.categoria||'',tipoNom:g.tipoNom||'',marca:g.marca||'',codMarca:g.codMarca||'',genero:g.genero||'',modelo:g.modelo||'',colorNom:g.colorNombre||'',color:a.color||'',cod:g.codFabrica||'',codTalle:!!g.codPorTalle,matp:a.materialPrincipal||'',titulo:g.titulo||'',precio:g.precio||'',fotos:g.fotos||null};
  }
  function depPubBorrador(g){return depBorradorMeli(depFormDeIngreso(g),g.variantes||[]);}
  function depPubEstado(g){
    const nf=((g.fotos&&g.fotos.items)||[]).length,pr=parseFloat(String(g.precio||'').replace(',','.'))>0;
    return !nf?'Sin fotos':!pr?'Falta el precio':'Listo para publicar';
  }
  function depPubCabeza(g){
    const est=depPubEstado(g),b=depPubBorrador(g),ok=est==='Listo para publicar';
    const pr=depProblemasMeli(b);
    return `<div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;flex-wrap:wrap;"><div style="font-weight:700;font-size:.88rem;">${escHtml(b.title)||'—'} <span style="font-weight:400;color:var(--muted);font-size:.72rem;">(${b.title.length}/60)</span></div><span style="padding:3px 10px;border-radius:999px;font-size:.72rem;font-weight:700;border:1px solid ${ok?'var(--accent-line)':'var(--border)'};background:var(--surface2);">${escHtml(est)}</span></div>
      <div style="font-size:.76rem;color:var(--muted);">${b.variations.length} talle(s) · ${b.available_quantity} u. · ${escHtml(g.nombre||'')}</div>
      <div style="font-size:.76rem;color:var(--amber-text);">${pr.map(x=>'• '+escHtml(x)).join('<br>')}</div>`;
  }
  function depPubActualizar(id){
    const g=depIngreso(id);if(!g)return;
    const e=document.getElementById('depPubCab_'+id);if(e)e.innerHTML=depPubCabeza(g);
    const n=document.getElementById('depPendN');if(n)n.textContent=depPubPendientes().length;
  }
  function depPubPendientes(){return (depPrueba.ingresos||[]).filter(g=>depPubEstado(g)!=='Listo para publicar');}
  function depHtmlPendientes(){
    const lista=(depPrueba.ingresos||[]).slice().reverse().slice(0,15);
    if(!lista.length)return '<div style="color:var(--muted);font-size:.8rem;">Cuando guardes un ingreso aparece acá para completarlo con fotos y precio.</div>';
    return lista.map(g=>`<div style="border:1px solid var(--border);border-radius:12px;padding:10px;display:flex;flex-direction:column;gap:7px;">
      <div id="depPubCab_${escHtml(g.id)}" style="display:flex;flex-direction:column;gap:3px;">${depPubCabeza(g)}</div>
      <div id="depFotosBox_${escHtml(g.id)}" style="display:flex;flex-direction:column;gap:6px;padding:7px 0;border-top:1px solid var(--border);border-bottom:1px solid var(--border);">${depFotosBoxHtml(g)}</div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;"><input class="inp" style="max-width:170px;" inputmode="decimal" value="${escHtml(g.precio||'')}" oninput="depPubPrecio('${escHtml(g.id)}',this.value)" placeholder="Precio de venta ($)" /><button class="btn btn-ghost btn-sm" onclick="depPubCopiar('${escHtml(g.id)}')">📋 Copiar borrador (JSON)</button></div>
    </div>`).join('');
  }
  let _depPubT=null;
  window.depPubPrecio=function(id,v){
    const g=depIngreso(id);if(!g)return;
    g.precio=v;depPubActualizar(id);
    clearTimeout(_depPubT);
    _depPubT=setTimeout(()=>depGuardarPrueba().catch(e=>{console.error(e);showToast('No se pudo guardar el precio','err');}),900);
  };
  window.depPubCopiar=async function(id){
    const g=depIngreso(id);if(!g)return;
    try{await navigator.clipboard.writeText(JSON.stringify(depPubBorrador(g),null,2));showToast('Borrador copiado','ok');}
    catch(e){showToast('No se pudo copiar','err');}
  };
  function depProblemasMeli(b){
    const p=[];
    if(!b.price)p.push('Falta el precio');
    if(b.title.length<10)p.push('El título es muy corto');
    if(!b.variations.length)p.push('No hay talles con unidades');
    const sinGtin=b.variations.filter(v=>!v.attributes.some(a=>a.id==='GTIN')).length;
    if(sinGtin)p.push(sinGtin+' talle(s) sin código de barras del fabricante (MeLi pide GTIN o que se declare "sin código")');
    if(!(b.pictures&&b.pictures.length))p.push('Faltan las fotos');
    else p.push('Fotos: '+b.pictures.length+' desde Drive (se suben a MeLi en la etapa siguiente)');
    return p;
  }
  function depTodosLosCodigos(){
    const s=new Set();
    (depPrueba.ingresos||[]).forEach(i=>(i.variantes||[]).forEach(v=>{if(v.sku)s.add(v.sku);if(v.barcode)s.add(v.barcode);}));
    return s;
  }
  function depDuplicado(sku,barcode){
    const prueba=depTodosLosCodigos();
    return {
      sku:!!(sku&&(H.catalog()[sku]||prueba.has(sku))),
      barcode:!!(barcode&&(H.catalog()[barcode]||prueba.has(barcode)))
    };
  }
  // Arma las variantes (una por talle) con SKU y código de barras. Los códigos internos son correlativos desde proxBarcode.
  // Depósitos disponibles en orden fijo (el primero lleva los − / +; el segundo recibe lo que sobra).
  function depIdsOrden(){return Object.keys(H.depositos()||{}).sort();}
  function depNombreDep(id){return (H.depositos()[id]&&H.depositos()[id].nombre)||id;}
  // Reparte las unidades de un talle: el primer depósito recibe 'reparto' (o todo si no se tocó) y el segundo lo que sobra.
  function depRepartoDe(x,qty){
    const ids=depIdsOrden(),r={};
    if(!ids.length)return r;
    const a=(x&&x.reparto!=null)?Math.min(Math.max(0,parseInt(x.reparto,10)||0),qty):qty;
    ids.forEach(id=>{r[id]=0;});
    r[ids[0]]=a;
    if(ids.length>1)r[ids[1]]=qty-a;
    return r;
  }
  // Orden de talles: números (7, 7M = 7.5, 8, 8M…), rangos (35/38), letras (XS…XXL), con prefijo (C10, J1, M7) y el resto.
  function depTalleClave(t){
    const x=String(t).trim().toUpperCase().replace(/\s+/g,' ');
    let m;
    if((m=x.match(/^(\d+(?:[.,]\d+)?)(M?)$/)))return [0,parseFloat(m[1].replace(',','.'))+(m[2]?0.5:0),0,x];
    if((m=x.match(/^(\d+(?:[.,]\d+)?)\s*[\/-]\s*(\d+(?:[.,]\d+)?)$/)))return [1,parseFloat(m[1].replace(',','.')),parseFloat(m[2].replace(',','.')),x];
    const L=['XXS','2XS','XS','XS-S','S','S-M','M','M-L','MD','L','LG','L-XL','XL','XL-2XL','XXL','2XL','2XM','2L','3XL','4XL','5XL'];
    const i=L.indexOf(x);if(i>=0)return [2,i,0,x];
    if((m=x.match(/^([A-Z]+)\s*(\d+(?:[.,]\d+)?)$/)))return [3,parseFloat(m[2].replace(',','.')),0,m[1]];
    return [4,0,0,x];
  }
  function depTalleCmp(a,b){
    const A=depTalleClave(a),B=depTalleClave(b);
    for(let i=0;i<3;i++)if(A[i]!==B[i])return A[i]-B[i];
    return String(A[3]).localeCompare(String(B[3]),'es');
  }
  function depArmarVariantes(f,proxBarcode){
    let prox=proxBarcode;
    const talles=Object.keys(f.talles);
    talles.sort(depTalleCmp);
    const out=talles.map(t=>{
      const x=f.talles[t]||{};
      const manual=String(x.barcode||'').trim();
      let bc=manual,interno=false;
      if(!bc){prox++;bc=depBarcodeInterno(prox);interno=true;}
      const qty=Math.max(0,parseInt(x.qty,10)||0);
      return {talle:t,qty,reparto:depRepartoDe(x,qty),sku:f.codTalle?depSkuDe(f.codMarca,manual,''):depSkuDe(f.codMarca,f.cod,t),barcode:bc,interno};
    });
    return {variantes:out,proxBarcode:prox};
  }
  function depProblemas(f,vars){
    const p=[];
    if(!f.cat)p.push('Falta la categoría');
    if(!f.marca)p.push('Falta la marca');
    if(!f.codMarca)p.push('Falta el código de marca (3 letras)');
    if(f.codTalle){if(vars.some(v=>v.interno))p.push('Falta el código de barras de algún talle (en esta marca es también el código de fábrica)');}
    else if(!f.cod)p.push('Falta el código de fábrica');
    if(!String(f.modelo||'').trim())p.push('Falta el modelo');
    if(!vars.length)p.push('Elegí al menos un talle');
    else if(!vars.some(v=>v.qty>0))p.push('Poné al menos 1 unidad');
    if(!depIdsOrden().length)p.push('No hay depósitos configurados');
    const vistos=new Set();
    vars.forEach(v=>{
      const d=depDuplicado(v.sku,v.interno?'':v.barcode);
      if(d.sku)p.push('El SKU '+v.sku+' ya existe');
      if(d.barcode)p.push('El código de barras '+v.barcode+' ya existe');
      if(vistos.has(v.sku))p.push('SKU repetido: '+v.sku);
      if(!v.interno&&vistos.has(v.barcode))p.push('Código de barras repetido: '+v.barcode);
      vistos.add(v.sku);if(!v.interno)vistos.add(v.barcode);
    });
    return [...new Set(p)];
  }
  async function depCargarDatos(){
    if(depDatos||depDatosCargando)return;
    depDatosCargando=true;depDatosError=false;
    try{
      const r=await fetch('deposito-datos.json?v='+H.build);
      if(!r.ok)throw new Error('HTTP '+r.status);
      depDatos=await r.json();
    }catch(e){console.error(e);depDatosError=true;}
    depDatosCargando=false;
    renderDeposito();
  }
  async function depCargarPrueba(){
    if(depPruebaCargada)return;
    try{
      const{db,doc,getDoc}=fb();
      const s=await getDoc(doc(db,'config','depositoPrueba'));
      if(s.exists()){const d=s.data();depPrueba={ingresos:Array.isArray(d.ingresos)?d.ingresos:[],proxBarcode:Math.max(DEP_BARCODE_BASE,parseInt(d.proxBarcode,10)||DEP_BARCODE_BASE)};}
      depPruebaCargada=true;
    }catch(e){console.error(e);}
    renderDeposito();
  }
  async function depGuardarPrueba(){
    const{db,doc,setDoc}=fb();
    await setDoc(doc(db,'config','depositoPrueba'),{ingresos:depPrueba.ingresos,proxBarcode:depPrueba.proxBarcode,upd:new Date().toISOString(),por:getDisplayName()});
  }
  function depOpts(lista,sel,vacio){
    return '<option value="">'+vacio+'</option>'+(lista||[]).map(x=>`<option value="${escHtml(x)}"${x===sel?' selected':''}>${escHtml(x)}</option>`).join('');
  }
  // Partes que cambian mientras se escribe: se actualizan sin redibujar todo (así no se pierde el foco ni se cierra el teclado).
  function depTq(t){return String(t).replace(/['"\\<>&]/g,'');}
  function depHtmlFilas(prev){
    return prev.variantes.map(v=>{
      const d=depDuplicado(v.sku,v.interno?'':v.barcode), tq=depTq(v.talle);
      return `<div style="display:grid;grid-template-columns:54px minmax(0,1fr) 112px;gap:6px;align-items:center;padding:7px 0;border-top:1px solid var(--border);">
        <b>${escHtml(v.talle)}</b>
        <span style="font-size:.76rem;word-break:break-all;color:${d.sku?'var(--danger)':'var(--text)'};">${escHtml(v.sku)}${d.sku?' ⚠️ ya existe':''}</span>
        
        <div style="display:flex;align-items:center;gap:4px;justify-content:flex-end;"><button class="qbtn" onclick="depQty('${tq}',-1)">−</button><b style="min-width:24px;text-align:center;">${v.qty}</b><button class="qbtn" onclick="depQty('${tq}',1)">+</button></div>
        <input class="inp" style="grid-column:1/-1;padding:6px 8px;font-size:.78rem;" placeholder="${escHtml(depForm.codTalle?'Código de barras = código de fábrica del talle':v.interno?'Código de barras (vacío = interno '+v.barcode+')':'Código de barras')}" value="${escHtml((depForm.talles[v.talle]&&depForm.talles[v.talle].barcode)||'')}" onchange="depTalleCampo('${tq}','barcode',this.value)" />
      </div>`;}).join('')||'<div style="color:var(--muted);font-size:.8rem;">Todavía no elegiste talles.</div>';
  }
  function depHtmlReparto(prev){
    const ids=depIdsOrden();
    if(!ids.length)return '';
    const a=ids[0],b=ids[1];
    const vs=prev.variantes.filter(v=>v.qty>0);
    if(!vs.length)return '<div style="color:var(--muted);font-size:.85rem;">Primero poné cantidades en el paso 2.</div>';
    const tot=id=>vs.reduce((n,v)=>n+(v.reparto[id]||0),0);
    const resumen=`<div style="display:flex;gap:8px;flex-wrap:wrap;font-size:.85rem;"><span style="padding:5px 10px;border-radius:999px;background:var(--surface2);border:1px solid var(--border);">En total → <b>${escHtml(depNombreDep(a))}: ${tot(a)}</b></span>${b?`<span style="padding:5px 10px;border-radius:999px;background:var(--surface2);border:1px solid var(--border);"><b>${escHtml(depNombreDep(b))}: ${tot(b)}</b></span>`:''}</div>`;
    const filas=vs.map(v=>{
      const tq=depTq(v.talle);
      const cajaA=b?`<div style="border:2px solid var(--accent-line);border-radius:10px;padding:8px;text-align:center;"><div style="font-size:.72rem;font-weight:700;text-transform:uppercase;margin-bottom:4px;">Van a ${escHtml(depNombreDep(a))}</div><div style="display:flex;align-items:center;justify-content:center;gap:8px;"><button class="qbtn" onclick="depRep('${tq}',-1)">−</button><b style="font-size:1.25rem;min-width:28px;">${v.reparto[a]}</b><button class="qbtn" onclick="depRep('${tq}',1)">+</button></div></div>`
        :`<div style="border:2px solid var(--accent-line);border-radius:10px;padding:8px;text-align:center;"><div style="font-size:.72rem;font-weight:700;text-transform:uppercase;margin-bottom:4px;">Van a ${escHtml(depNombreDep(a))}</div><b style="font-size:1.25rem;">${v.reparto[a]}</b></div>`;
      const cajaB=b?`<div style="border:1px dashed var(--border);border-radius:10px;padding:8px;text-align:center;background:var(--surface2);"><div style="font-size:.72rem;font-weight:700;text-transform:uppercase;margin-bottom:4px;">Van a ${escHtml(depNombreDep(b))}</div><b style="font-size:1.25rem;">${v.reparto[b]}</b><div style="font-size:.68rem;color:var(--muted);">las que sobran</div></div>`:'';
      return `<div style="border:1px solid var(--border);border-radius:12px;padding:10px;display:flex;flex-direction:column;gap:8px;"><div style="display:flex;justify-content:space-between;align-items:center;"><b>Talle ${escHtml(v.talle)}</b><span style="font-size:.82rem;color:var(--muted);">Llegaron <b style="color:var(--text);">${v.qty}</b></span></div><div style="display:grid;grid-template-columns:${b?'1fr 1fr':'1fr'};gap:8px;">${cajaA}${cajaB}</div></div>`;
    }).join('');
    return resumen+filas;
  }
  function depHtmlAccion(probs){
    const off=probs.length;
    return (probs.length?`<div style="font-size:.8rem;color:var(--danger);">${probs.map(x=>'• '+escHtml(x)).join('<br>')}</div>`:'')+
      `<div style="display:flex;gap:8px;flex-wrap:wrap;"><button class="btn btn-primary" ${off?'disabled style="opacity:.5;"':''} onclick="depGuardar()">💾 Guardar ingreso (prueba)</button><button class="btn btn-ghost" onclick="depReset()">Limpiar formulario</button></div>`;
  }
  function depActualizarLive(){
    const prev=depArmarVariantes(depForm,depPrueba.proxBarcode), probs=depProblemas(depForm,prev.variantes);
    const set=(id,h)=>{const e=document.getElementById(id);if(e)e.innerHTML=h;};
    set('depNombre',escHtml(depNombreDe(depForm))||'—');
    set('depTituloSug',escHtml(depTituloAuto(depForm))||'—');
    {const e=document.getElementById('depTituloInp');if(e)e.placeholder=depTituloAuto(depForm)||'Se arma solo';}
    set('depFilas',depHtmlFilas(prev));
    set('depReparto',depHtmlReparto(prev));
    set('depAccion',depHtmlAccion(probs));
  }
  function renderDeposito(){
    const cont=document.getElementById('depContent');if(!cont)return;
    if(!H.isAdmin()){cont.innerHTML='';return;}
    if(!depDatos){
      if(depDatosError){cont.innerHTML='<div style="text-align:center;padding:20px;color:var(--danger);">No se pudieron cargar las listas de Odoo (falta el archivo deposito-datos.json en el repo o no hay conexión).<br><button class="btn btn-ghost btn-sm" style="margin-top:10px;" onclick="depDatosError=false;renderDeposito();">Reintentar</button></div>';return;}
      cont.innerHTML='<div style="text-align:center;padding:20px;color:var(--muted);">Cargando listas de Odoo...</div>';depCargarDatos();return;
    }
    if(!depPruebaCargada)depCargarPrueba();
    const f=depForm, D=depDatos, F=(l,inner)=>`<div style="flex:1;min-width:150px;"><div class="slabel" style="margin-bottom:4px;">${l}</div>${inner}</div>`;
    const sel=(k,lista,vacio)=>`<select class="inp" onchange="depSet('${k}',this.value)">${depOpts(lista,f[k],vacio)}</select>`;
    const txt=(k,ph,extra)=>`<input class="inp" ${extra||''} value="${escHtml(f[k])}" oninput="${k==='colorNom'?`depSetMayus(this,'${k}')`:`depSet('${k}',this.value,true)`}" placeholder="${ph}" />`;
    const marcas=Object.keys(D.marcas);
    const chips=D.talle.slice().sort(depTalleCmp).map(t=>{const on=!!f.talles[t], tq=depTq(t);return `<span onclick="depTalle('${tq}')" style="cursor:pointer;padding:5px 10px;border-radius:999px;font-size:.78rem;border:1px solid ${on?'var(--accent-line)':'var(--border)'};background:${on?'var(--accent)':'var(--surface2)'};color:${on?'var(--on-accent)':'var(--text)'};font-weight:${on?700:500};">${escHtml(t)}</span>`;}).join('');
    const ult=(depPrueba.ingresos||[]).slice().reverse().slice(0,15).map(i=>`<div style="padding:8px 0;border-top:1px solid var(--border);font-size:.8rem;">
        <b>${escHtml(i.nombre)}</b><div style="color:var(--muted);">${i.variantes.length} talle(s) · ${i.variantes.reduce((a,v)=>a+v.qty,0)} u. · ${(i.depositos||[]).map(d=>escHtml(d.depNombre)+': '+d.unidades).join(' · ')} · 👤 ${escHtml(i.usuario||'')} · ${escHtml((i.fecha||'').slice(0,16).replace('T',' '))}</div></div>`).join('');
    cont.innerHTML=`
      <div style="background:rgba(251,191,36,.15);border:1px solid var(--amber-text);color:var(--amber-text);border-radius:10px;padding:10px 12px;font-size:.82rem;font-weight:700;">
        🧪 MODO PRUEBA — lo que cargues acá NO modifica el stock, el catálogo, el historial ni MeLi.
        <div style="font-weight:500;margin-top:2px;">Pasar a modo activo todavía no está habilitado: se hace en una próxima versión, cuando lo decidas.</div>
      </div>
      <div class="card" style="display:flex;flex-direction:column;gap:10px;">
        <div style="font-weight:700;">1 · Datos del producto</div>
        <div style="display:flex;gap:9px;flex-wrap:wrap;">
          ${F('Categoría',sel('cat',D.cats,'— Elegí —'))}
          ${F('Tipo (va en el nombre)',txt('tipoNom','Zapatilla'))}
          ${F('Marca',txt('marca','Hoka','list="depMarcas" onchange="depMarcaCambio()"')+`<datalist id="depMarcas">${marcas.map(m=>`<option value="${escHtml(m)}">`).join('')}</datalist>`)}
          ${F('Código de marca',txt('codMarca','HKA','id="depCodMarca" maxlength="4"'))}
          ${F('Género',sel('genero',D.genero,'— Elegí —'))}
          ${F('Modelo',txt('modelo','Bondi 9'))}
          ${F('Color (va en el nombre)',txt('colorNom','Negra Blanca'))}
          ${F('Código de fábrica',f.codTalle?'<div style="font-size:.78rem;color:var(--muted);padding:8px 0;">Es el código de barras de cada talle (paso 2)</div>':txt('cod','1162011BWHT'))}
          <label style="flex-basis:100%;font-size:.82rem;display:flex;gap:7px;align-items:center;"><input type="checkbox" ${f.codTalle?'checked':''} onchange="depCodTalle(this.checked)" /> Esta marca usa un código distinto por talle (el código de barras es el código de fábrica)</label>
        </div>
        <div style="font-size:.8rem;color:var(--muted);">Nombre: <b id="depNombre" style="color:var(--text);">${escHtml(depNombreDe(f))||'—'}</b></div>
        <details${depCaracAbierta?' open':''} ontoggle="depCaracToggle(this.open)"><summary class="slabel" style="cursor:pointer;">Características (opcionales)</summary>
          <div style="display:flex;gap:9px;flex-wrap:wrap;margin-top:8px;">
            ${F('Color principal',sel('color',D.color,'—'))}
            ${F('Material principal',sel('matp',D.matp,'—'))}
            ${F('Material de la suela',sel('suela',D.suela,'—'))}
            ${F('Material interior',sel('inter',D.inter,'—'))}
            ${F('Origen',sel('origen',D.origen,'—'))}
            ${F('Disciplina',sel('disc',D.disc,'—'))}
          </div>
        </details>
      </div>
      <div class="card" style="display:flex;flex-direction:column;gap:8px;">
        <div style="font-weight:700;">2 · Talles <span style="font-weight:400;color:var(--muted);font-size:.8rem;">(tocá los que llegaron)</span></div>
        <div id="depChips" style="display:flex;flex-wrap:wrap;gap:6px;max-height:150px;overflow:auto;">${chips}</div>
        <div style="display:flex;gap:7px;"><input class="inp" id="depTalleExtra" placeholder="Otro talle..." /><button class="btn btn-ghost btn-sm" onclick="depTalleExtra()">Agregar</button></div>
        <div id="depFilas"></div>
        <div style="font-size:.75rem;color:var(--muted);">SKU = código de marca + código de fábrica + talle. Si dejás vacío el código de barras, se asigna uno interno correlativo (13 dígitos).</div>
      </div>
      <div class="card" style="display:flex;flex-direction:column;gap:8px;">
        <div style="font-weight:700;">3 · Dónde queda</div>
        <div style="font-size:.82rem;color:var(--muted);">Por cada talle, tocá − o + para elegir cuántas unidades van al primer depósito. Las que sobran van solas al otro.</div>
        <div id="depReparto" style="display:flex;flex-direction:column;"></div>
        <div style="display:flex;gap:9px;flex-wrap:wrap;">${depIdsOrden().map(id=>`<div style="flex:1;min-width:150px;"><div class="slabel" style="margin-bottom:4px;">Sector en ${escHtml(depNombreDep(id))} (opcional)</div><select class="inp" onchange="depSecSet('${id}',this.value)"><option value="">— Sin sector —</option>${Object.values(H.sectoresDB()[id]||{}).sort((x,y)=>x.nombre.localeCompare(y.nombre)).map(sc=>`<option value="${sc.id}"${f.depSec[id]===sc.id?' selected':''}>${escHtml(sc.nombre)}</option>`).join('')}</select></div>`).join('')}</div>
        <div id="depAccion" style="display:flex;flex-direction:column;gap:8px;"></div>
      </div>
      <div class="card" style="display:flex;flex-direction:column;gap:8px;">
        <div style="font-weight:700;">4 · Título de la publicación</div>
        <div style="font-size:.8rem;color:var(--muted);">Sugerido: <b id="depTituloSug" style="color:var(--text);">${escHtml(depTituloAuto(f))||'—'}</b></div>
        ${F('Escribirlo a mano (máx. 60). Si lo dejás vacío se usa el sugerido',`<input class="inp" id="depTituloInp" maxlength="60" value="${escHtml(f.titulo)}" oninput="depSetMayus(this,'titulo')" placeholder="${escHtml(depTituloAuto(f))||'Se arma solo'}" />`)}
        <div><button class="btn btn-ghost btn-sm" onclick="depTituloUsar()">✏️ Copiar el sugerido para editarlo</button></div>
        <div style="font-size:.78rem;color:var(--muted);">El precio y las fotos se completan después, en "Pendientes de publicar" (más abajo), cuando las fotos ya estén en el Drive.</div>
      </div>
      <div class="card" style="display:flex;flex-direction:column;gap:8px;">
        <div style="font-weight:700;">Pendientes de publicar <span style="font-weight:400;color:var(--muted);font-size:.8rem;">(<span id="depPendN">${depPubPendientes().length}</span> sin completar)</span></div>
        <div id="depPendientes" style="display:flex;flex-direction:column;gap:9px;">${depHtmlPendientes()}</div>
      </div>
      <div class="card">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
          <div style="font-weight:700;">Ingresos de prueba (${(depPrueba.ingresos||[]).length})</div>
          <div style="display:flex;gap:6px;"><button class="btn btn-ghost btn-sm" onclick="depExportar()">⬇️ Descargar CSV</button><button class="btn btn-ghost btn-sm" onclick="depBorrarPrueba()">🗑️ Borrar datos de prueba</button></div>
        </div>
        ${ult||'<div style="color:var(--muted);font-size:.8rem;margin-top:6px;">Todavía no hay ingresos de prueba.</div>'}
      </div>`;
    depActualizarLive();
    if(window.DepDrive)(depPrueba.ingresos||[]).slice(-15).forEach(g=>{if(g.fotos)window.DepDrive.pintar(g.id);}); // vuelve a poner las miniaturas
  }
  // Cada palabra empieza con mayúscula (al arrancar y después de cada espacio); el resto queda como se escribió.
  function depMayus(v){return String(v||'').replace(/(^|\s)(\S)/g,(m,e,l)=>e+l.toLocaleUpperCase('es'));}
  window.depTituloUsar=function(){
    depForm.titulo=depTituloAuto(depForm);
    const e=document.getElementById('depTituloInp');if(e){e.value=depForm.titulo;e.focus();}
  };
  window.depSetMayus=function(el,k){
    const nv=depMayus(el.value);
    if(nv!==el.value){const pos=el.selectionStart;el.value=nv;try{el.setSelectionRange(pos,pos);}catch(e){}}
    depSet(k,nv,true);
  };
  // La marca recuerda si usa un código de fábrica por talle (se guarda en este dispositivo).
  function depMarcasTalle(){try{return JSON.parse(localStorage.getItem('depMarcasTalle')||'{}');}catch(e){return {};}}
  window.depCodTalle=function(on){
    depForm.codTalle=!!on;
    const m=depLimpiar(depForm.marca);
    if(m){const d=depMarcasTalle();if(on)d[m]=1;else delete d[m];try{localStorage.setItem('depMarcasTalle',JSON.stringify(d));}catch(e){}}
    renderDeposito();
  };
  window.depMarcaCambio=function(){
    const on=!!depMarcasTalle()[depLimpiar(depForm.marca)];
    if(on!==!!depForm.codTalle){depForm.codTalle=on;renderDeposito();}
  };
  window.depSet=function(k,v,live){
    depForm[k]=v;
    if(k==='cat'&&!depForm.tipoNom)depForm.tipoNom=depTipoDeCat(v);
    if(k==='marca'){const c=depCodigoMarca(v);if(c)depForm.codMarca=c;}
    if(k==='color'&&!depForm.colorNom)depForm.colorNom=v;
    if(live){ // al escribir solo se actualizan las partes que dependen del texto
      if(k==='marca'){const e=document.getElementById('depCodMarca');if(e)e.value=depForm.codMarca;}
      depActualizarLive();return;
    }
    renderDeposito();
  };
  window.depTalle=function(t){if(depForm.talles[t])delete depForm.talles[t];else depForm.talles[t]={qty:1,barcode:''};renderDeposito();};
  window.depTalleExtra=function(){
    const el=document.getElementById('depTalleExtra');const t=depTq((el&&el.value||'').trim().toUpperCase());
    if(!t)return;
    if(!depDatos.talle.includes(t))depDatos.talle.push(t);
    depForm.talles[t]=depForm.talles[t]||{qty:1,barcode:''};renderDeposito();
  };
  window.depQty=function(t,d){const x=depForm.talles[t];if(!x)return;x.qty=Math.max(0,(parseInt(x.qty,10)||0)+d);depActualizarLive();};
  // − / + en el primer depósito: el segundo se ajusta solo (total − primero)
  window.depRep=function(t,d){
    const x=depForm.talles[t];if(!x)return;
    const qty=Math.max(0,parseInt(x.qty,10)||0),a=depIdsOrden()[0];
    const act=depRepartoDe(x,qty)[a];
    x.reparto=Math.min(qty,Math.max(0,act+d));
    depActualizarLive();
  };
  window.depSecSet=function(id,v){depForm.depSec[id]=v;};
  window.depTalleCampo=function(t,c,v){const x=depForm.talles[t];if(!x)return;x[c]=v.trim();depActualizarLive();};
  window.depReset=function(){depForm=depFormNuevo();renderDeposito();};
  window.depGuardar=async function(){
    if(!H.isAdmin()){showToast('Solo el administrador puede hacer esto','err');return;}
    const f=depForm;
    const prev=depArmarVariantes(f,depPrueba.proxBarcode);
    if(depProblemas(f,prev.variantes).length){showToast('Revisá los datos antes de guardar','err');return;}
    const deps=depIdsOrden().map(id=>{const sc=f.depSec[id]&&H.sectoresDB()[id]&&H.sectoresDB()[id][f.depSec[id]];return {depId:id,depNombre:depNombreDep(id),sectorId:f.depSec[id]||'',sectorNombre:sc?sc.nombre:'',unidades:prev.variantes.reduce((a,v)=>a+(v.reparto[id]||0),0)};});
    const ing={
      id:'p'+Date.now(),fecha:new Date().toISOString(),usuario:getDisplayName(),modo:'prueba',
      nombre:depNombreDe(f),titulo:(f.titulo||depTituloAuto(f)).slice(0,60),tipoNom:f.tipoNom,precio:'',fotos:null,categoria:f.cat,marca:f.marca,codMarca:f.codMarca,genero:f.genero,modelo:f.modelo,colorNombre:f.colorNom,codFabrica:f.cod,codPorTalle:!!f.codTalle,
      atributos:{color:f.color,materialPrincipal:f.matp,materialSuela:f.suela,materialInterior:f.inter,origen:f.origen,disciplina:f.disc},
      depositos:deps,
      variantes:prev.variantes.map(v=>({talle:v.talle,qty:v.qty,reparto:v.reparto,sku:v.sku,barcode:v.barcode,interno:!!v.interno}))
    };
    const copia={ingresos:depPrueba.ingresos.concat([ing]).slice(-150),proxBarcode:prev.proxBarcode};
    const antes=depPrueba;depPrueba=copia;
    try{await depGuardarPrueba();showToast('Ingreso de prueba guardado ✅','ok');depForm=depFormNuevo();}
    catch(e){console.error(e);depPrueba=antes;showToast('No se pudo guardar: '+(e&&e.code||'error'),'err');}
    renderDeposito();
  };
  window.depBorrarPrueba=async function(){
    if(!H.isAdmin())return;
    if(!confirm('¿Borrar TODOS los ingresos de prueba? No afecta el stock ni el catálogo reales.'))return;
    const antes=depPrueba;depPrueba={ingresos:[],proxBarcode:DEP_BARCODE_BASE};
    try{await depGuardarPrueba();showToast('Datos de prueba borrados','ok');}
    catch(e){console.error(e);depPrueba=antes;showToast('No se pudo borrar','err');}
    renderDeposito();
  };
  window.depExportar=function(){
    const filas=[['Fecha','Usuario','Nombre','Categoría','Marca','Género','Talle','SKU','Código de barras','Cantidad','Depósito','Sector']];
    depPrueba.ingresos.forEach(i=>i.variantes.forEach(v=>(i.depositos||[]).forEach(d=>{const n=(v.reparto&&v.reparto[d.depId])||0;if(n>0)filas.push([(i.fecha||'').slice(0,10),i.usuario,i.nombre,i.categoria,i.marca,i.genero,v.talle,v.sku,v.barcode,n,d.depNombre,d.sectorNombre]);})));
    if(filas.length<2){showToast('No hay ingresos de prueba','err');return;}
    const q=v=>`"${String(v==null?'':v).replace(/"/g,'""')}"`;
    const csv=filas.map((r,n)=>r.map((c,j)=>n&&(j===7||j===8)?'="'+c+'"':q(c)).join(',')).join('\n');
    const a=document.createElement('a');
    a.href=URL.createObjectURL(new Blob(['﻿'+csv],{type:'text/csv;charset=utf-8'}));
    a.download='ingresos_prueba_'+new Date().toISOString().slice(0,10)+'.csv';a.click();
  };
  
  

  window.Deposito = {
    iniciar(h) { H = h; },
    render: () => renderDeposito(),
    // Solo para pruebas: deja las variables internas y funciones como globales de la ventana.
    _test: {
      exponer() {
        const est = { depDatos: [() => depDatos, v => { depDatos = v; }], depPruebaCargada: [() => depPruebaCargada, v => { depPruebaCargada = v; }],
          depForm: [() => depForm, v => { depForm = v; }], depPrueba: [() => depPrueba, v => { depPrueba = v; }] };
        Object.keys(est).forEach(k => Object.defineProperty(window, k, { configurable: true, get: est[k][0], set: est[k][1] }));
        Object.assign(window, { renderDeposito, depFormNuevo, depRepartoDe, depArmarVariantes, depProblemas, depPubEstado, depTipoDeCat, depTalleCmp,
          depSkuDe, depNombreDe, depIngreso, depCodigoMarca, depBorradorMeli, depPubBorrador, depProblemasMeli, depMayus, depGuardarPrueba,
          depDuplicado, depDriveCargar, depBarcodeInterno, depIdsOrden });
      },
    },
  };
})();
