// Planilla de búsqueda (ventas de Mercado Libre → depósito/sector): importar, ordenar, imprimir, marcar juntado y descontar stock.
// Módulo: todo lo que necesita de la app se lo pasa index.html en `iniciar` (nada de variables globales).
(function () {
  'use strict';
  let D = null;
  let planillaData = [];
  let listasData = []; // ventas con la etiqueta ya impresa: salen de la Planilla y se ven en 'Listas para despachar'
  let despachadasData = []; // ventas que MeLi ya marcó en camino (la colecta las escaneó): no van en la Planilla
  let ultimaAct = 0;
  let unsubPlanilla = null;
  let montado = false;
  let fDia = 'todos', fTipo = 'todos', diaElegido = false; // diaElegido: ya se aplicó el "Para hoy" inicial
   // filtros: día de despacho (todos/hoy/manana/despues/sin) y tipo de envío
  const API = {};
  const L = n => (...a) => D[n](...a);
  const showToast = L('showToast'), flashScr = L('flashScr'), playBeep = L('playBeep'), vibrateDevice = L('vibrateDevice'),
    getStockInDep = L('getStockInDep'), lookupOdoo = L('lookupOdoo'), setStockVal = L('setStockVal'), getStockVal = L('getStockVal'),
    fbAddMov = L('fbAddMov'), makeMov = L('makeMov'), fbSaveStock = L('fbSaveStock'), updateHeader = L('updateHeader'),
    renderStock = L('renderStock'), pushStockToMeli = L('pushStockToMeli');
  const normPlanilla = s => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

  // Comparte la planilla entre todos los aparatos conectados (se sube desde la compu y se ve en el celu).
  API.guardar = async function () {
    if (!D.usuario()) return;
    try { const { db, doc, setDoc } = D.fb(); await setDoc(doc(db, 'config', 'planilla'), { data: planillaData, listas: listasData, despachadas: despachadasData, upd: new Date().toISOString(), por: D.nombre() }); } catch (e) { console.error(e); }
  };
  function escuchar() {
    try {
      const { db, doc, onSnapshot } = D.fb();
      if (unsubPlanilla) unsubPlanilla();
      unsubPlanilla = onSnapshot(doc(db, 'config', 'planilla'), snap => {
        if (!snap.exists()) return;
        planillaData = snap.data().data || [];
        despachadasData = snap.data().despachadas || [];
        listasData = snap.data().listas || [];
        API.render();
      });
    } catch (e) { console.error(e); }
  }

  function montar() {
  // ── PLANILLA DE BÚSQUEDA (ventas MeLi → sector/depósito) ──
  const pz=document.getElementById('planillaZone'),pfi=document.getElementById('planillaFileInput');
  pz.addEventListener('click',()=>pfi.click());
  pz.addEventListener('dragover',e=>{e.preventDefault();pz.style.borderColor='var(--accent-line)';});
  pz.addEventListener('dragleave',()=>pz.style.borderColor='');
  pz.addEventListener('drop',e=>{e.preventDefault();pz.style.borderColor='';if(e.dataTransfer.files[0])processPlanillaFile(e.dataTransfer.files[0]);});
  pfi.addEventListener('change',()=>{if(pfi.files[0])processPlanillaFile(pfi.files[0]);});
  
  
  // Busca en qué depósito(s)/sector(es) hay stock de un SKU de MeLi (=canonical en el catálogo)
  function ubicarSku(sku){
    const entry=D.catalog()[String(sku).trim()];
    if(!entry) return {deposito:'❓ No está en el catálogo',sector:'—',sinUbicar:true,depIds:[]};
    const can=entry.canonical;
    const matches=[];
    Object.keys(D.depositos()).forEach(depId=>{
      const qty=getStockInDep(depId,can);
      if(qty<=0)return;
      const secId=(D.sectorMapDB()[depId]||{})[can];
      const secNombre=secId&&D.sectoresDB()[depId]&&D.sectoresDB()[depId][secId]?D.sectoresDB()[depId][secId].nombre:'Sin sector';
      const depNombre=D.depositos()[depId]?.nombre||depId;
      matches.push({depId,depNombre,secNombre,qty});
    });
    if(!matches.length) return {deposito:'⚠️ Sin stock',sector:'—',sinUbicar:true,depIds:[]};
    return {
      deposito:matches.map(m=>`${m.depNombre} (${m.qty})`).join(' + '),
      sector:matches.map(m=>m.secNombre).join(' + '),
      sinUbicar:false,
      depIds:matches.map(m=>m.depId)
    };
  }
  
  function processPlanillaFile(file){
    const r=new FileReader();
    r.onload=e=>{
      const st=document.getElementById('planillaStatus');
      try{
        const wb=XLSX.read(e.target.result,{type:'array'});
        const ws=wb.Sheets[wb.SheetNames[0]];
        // El export de MeLi trae varias filas de encabezado/promo arriba (varían según el reporte
        // y cambian de vez en cuando) antes de la fila real de columnas. En vez de asumir un número
        // fijo de filas, buscamos la fila que contiene la columna "SKU" y arrancamos desde ahí.
        const rawRows=XLSX.utils.sheet_to_json(ws,{header:1,defval:''});
        const headerIdx=rawRows.findIndex(r=>r.some(cell=>String(cell||'').trim().toUpperCase()==='SKU'));
        if(headerIdx===-1){
          st.style.display='block';st.className='ist err';
          st.innerHTML='❌ No se encontró la columna "SKU" en el archivo. ¿Es el reporte de Ventas de Mercado Libre?';
          return;
        }
        const rows=XLSX.utils.sheet_to_json(ws,{range:headerIdx,defval:''});
        const out=[];
        let pid=0;
        rows.forEach(row=>{
          const sku=String(row['SKU']||'').trim();
          if(!sku)return; // filas de estado sin producto (cambios/reclamos)
          const unidades=Number(row['Unidades'])||1;
          const titulo=String(row['Título de la publicación']||'').trim();
          const variante=String(row['Variante']||'').trim();
          const ub=ubicarSku(sku);
          out.push({id:'p'+(pid++),unidades,sku,titulo,variante,deposito:ub.deposito,sector:ub.sector,sinUbicar:ub.sinUbicar,depIds:ub.depIds,checked:false,salidaHecha:false});
        });
        if(!out.length){
          st.style.display='block';st.className='ist err';
          st.innerHTML='❌ No se encontraron filas con SKU en el archivo';
          return;
        }
        planillaData=out;
        st.style.display='block';st.className='ist ok';
        st.innerHTML=`✅ <b>${out.length} ventas</b> procesadas`;
        showToast(`${out.length} ventas procesadas`,'ok');
        API.guardar();
        const df=document.getElementById('planillaDepFilter');
        if(df)df.value='';
        API.render();
      }catch(err){
        st.style.display='block';st.className='ist err';
        st.innerHTML=`❌ ${err.message}`;
      }
    };
    r.readAsArrayBuffer(file);
  }
  
  // Trae directo de la API de Mercado Libre los pedidos "listos para imprimir"
  // (vía el endpoint /ordenes/pendientes-imprimir del Worker meli-proxy), para
  // no depender de que alguien suba el Excel manual todos los días.
  async function actualizarPendientesImprimir(opts){
    const auto=!!(opts&&opts.auto);
    ultimaAct=Date.now();
    const st=document.getElementById('planillaStatus');
    st.style.display='block';st.className='ist';st.innerHTML='⏳ Consultando pedidos pendientes de imprimir en Mercado Libre...';
    try{
      const res=await fetch(D.workerUrl+'/ordenes/pendientes-imprimir?despachadas=1');
      const data=await res.json();
      if(data.error){
        st.className='ist err';st.innerHTML=`❌ ${data.error}`;
        return;
      }
      const todos=data.pedidos||[];
      const enCamino=todos.filter(p=>p.substatus==='shipped');
      const pendientes=todos.filter(p=>p.substatus!=='shipped');
      // Despachadas: solo se guardan los datos para mostrar (el sector se resuelve al dibujar)
      despachadasData=enCamino.map(p=>({sku:String(p.sku||'').trim(),titulo:p.titulo||'',unidades:Number(p.cantidad)||1,ventaId:String(p.pack_id||p.order_id||''),shipmentId:p.shipment_id?String(p.shipment_id):null,fecha:p.fecha||''}));
      if(!pendientes.length){
        planillaData=[];listasData=[];
        st.className='ist ok';st.innerHTML=`✅ No hay ventas pendientes en MeLi en este momento${enCamino.length?` · ${enCamino.length} despachadas`:''}`;
        API.guardar();API.render();
        return;
      }
      const out=[];
      let pid=0;
      pendientes.forEach(p=>{
        const sku=String(p.sku||'').trim();
        if(!sku)return; // sin SKU cargado en MeLi, no se puede ubicar
        const ub=ubicarSku(sku);
        out.push({id:'p'+(pid++),unidades:Number(p.cantidad)||1,sku,titulo:p.titulo||'',variante:'',deposito:ub.deposito,sector:ub.sector,sinUbicar:ub.sinUbicar,depIds:ub.depIds,checked:false,salidaHecha:false,shipmentId:p.shipment_id?String(p.shipment_id):null,itemId:p.item_id?String(p.item_id):null,variationId:p.variation_id?String(p.variation_id):null,ventaId:String(p.pack_id||p.order_id||''),etiqueta:p.substatus==='printed'?'impresa':'por_imprimir',fecha:p.fecha||''});
      });
      if(!out.length){
        st.className='ist err';st.innerHTML='❌ Los pedidos pendientes no tienen SKU cargado en Mercado Libre.';
        return;
      }
      // Conserva lo ya hecho: si una venta que ya estaba en la planilla sigue pendiente en MeLi, mantiene su
      // estado (juntada / salida hecha) y su id. Solo las ventas nuevas entran sin marcar.
      const clavePl=r=>[r.ventaId||'',r.sku,r.unidades,r.shipmentId||''].join('|');
      const previas={};
      (planillaData||[]).concat(listasData||[]).forEach(r=>{if(!r.ventaId)return;(previas[clavePl(r)]=previas[clavePl(r)]||[]).push(r);});
      const idsUsados=new Set();
      let conservadas=0;
      out.forEach(r=>{
        const prev=(previas[clavePl(r)]||[]).shift();
        if(prev){r.id=prev.id;r.checked=!!prev.checked;r.salidaHecha=!!prev.salidaHecha;if(prev.despacho)r.despacho=prev.despacho;if(prev.itemId===r.itemId&&prev.variationId===r.variationId){if(prev.foto){r.foto=prev.foto;r.fotoGrande=prev.fotoGrande;}else if(prev.fotoSin){r.foto='';r.fotoSin=true;}}r._conservada=true;idsUsados.add(r.id);conservadas++;}
      });
      let nid=0;
      out.forEach(r=>{
        if(r._conservada){delete r._conservada;return;}
        while(idsUsados.has('p'+nid))nid++;
        r.id='p'+nid;idsUsados.add(r.id);
      });
      planillaData=out.filter(r=>r.etiqueta!=='impresa'); // en la Planilla queda solo lo que falta imprimir
      listasData=out.filter(r=>r.etiqueta==='impresa');
      st.className='ist ok';
      const porImp=out.filter(r=>r.etiqueta==='por_imprimir').length;
      st.innerHTML=`✅ <b>${out.length} ventas</b> en la lista (${porImp} por imprimir · ${out.length-porImp} listas para despachar) · ${out.length-conservadas} nuevas · ${conservadas} ya estaban`;
      if(!auto)showToast(`${out.length-conservadas} ventas nuevas (${conservadas} ya estaban)`,'ok');
      API.guardar();
      const df=document.getElementById('planillaDepFilter');
      if(df)df.value='';
      API.render();
      planillaCargarDespachos(); // las fechas de despacho se completan después, sin hacer esperar la lista
      planillaCargarFotos(); // y las fotos de las publicaciones también
    }catch(err){
      st.style.display='block';st.className='ist err';
      st.innerHTML=`❌ ${err.message}`;
    }
  }
  // Fecha/hora de despacho de cada envío: son muchas consultas a MeLi, así que se piden en segundo plano,
  // varias tandas de 20 a la vez, y la lista se va completando sin bloquear nada.
  let _planDespachoN=0;
  async function planillaCargarDespachos(){
    const mi=++_planDespachoN;
    const st=document.getElementById('planillaStatus');
    // Las que ya tienen fecha no se vuelven a pedir, salvo los Flex que todavía no tienen la dirección de entrega
    const falta=r=>!r.despacho||(r.despacho.logistic_type==='self_service'&&!('destino' in r.despacho));
    const ids=[...new Set(planillaData.concat(listasData).filter(falta).map(r=>r.shipmentId).filter(Boolean))];
    if(!ids.length)return;
    const tandas=[];for(let i=0;i<ids.length;i+=20)tandas.push(ids.slice(i,i+20));
    let hechas=0,cambios=false;
    // La dirección de los Flex solo la entrega el Worker a alguien con sesión iniciada en la app
    let auth={};try{const u=D.usuario();if(u&&u.getIdToken)auth={authorization:'Bearer '+await u.getIdToken()};}catch(e){}
    const nota=()=>{if(_planDespachoN===mi&&st)st.innerHTML=`✅ Lista lista · ⏳ trayendo fechas de despacho ${Math.min(hechas*20,ids.length)} de ${ids.length}`;};
    nota();
    const worker=async()=>{
      while(tandas.length&&_planDespachoN===mi){
        const t=tandas.shift();
        try{
          const rr=await fetch(`${D.workerUrl}/envios/despacho?ids=${t.join(',')}`,{headers:auth});
          const dd=await rr.json();
          const info=dd.envios||{};
          planillaData.concat(listasData).forEach(r=>{if(r.shipmentId&&info[r.shipmentId]){r.despacho=info[r.shipmentId];cambios=true;}});
        }catch(e){console.error('despacho',e);}
        hechas++;nota();
      }
    };
    await Promise.all([worker(),worker(),worker(),worker()]);
    if(_planDespachoN!==mi)return;
    if(st)st.innerHTML='✅ Lista lista · fechas de despacho al día';
    if(cambios){API.render();API.guardar();}
  }
  
  // Foto de cada venta (la de la variante vendida, si la tiene): se pide al Worker de a 40 publicaciones, en segundo plano.
  // Se guarda en la fila (foto chica y grande) para que los demás aparatos no tengan que volver a pedirla.
  let _planFotosN=0,_planFotosAuto=false,_planFotosReint=0;
  async function planillaCargarFotos(){
    const mi=++_planFotosN;
    // Se piden las que no tienen foto todavía. Las que quedaron vacías por un error de MeLi (antes se guardaban igual
    // que "sin foto") se vuelven a pedir; solo no se repiten las que MeLi confirmó que no tienen foto (fotoSin).
    const falta=r=>r.itemId&&(r.foto===undefined||(r.foto===''&&!r.fotoSin));
    const filas=planillaData.concat(listasData).filter(falta);
    const ids=[...new Set(filas.map(r=>r.itemId))];
    if(!ids.length)return;
    const tandas=[];for(let i=0;i<ids.length;i+=40)tandas.push(ids.slice(i,i+40));
    const info={};
    const worker=async()=>{
      while(tandas.length&&_planFotosN===mi){
        const t=tandas.shift();
        // Las que no vuelven (MeLi falló en esa consulta) quedan sin tocar y se reintentan más tarde
        try{const rr=await fetch(`${D.workerUrl}/items/fotos?ids=${t.join(',')}`);const dd=await rr.json();Object.assign(info,dd.fotos||{});}
        catch(e){console.error('fotos',e);}
      }
    };
    await Promise.all([worker(),worker()]);
    if(_planFotosN!==mi)return;
    let cambios=false;
    let faltan=0;
    planillaData.concat(listasData).forEach(r=>{
      if(!falta(r))return;
      if(!(r.itemId in info)||!info[r.itemId]){faltan++;return;}
      const it=info[r.itemId];
      const v=r.variationId&&it.variantes?it.variantes[r.variationId]:null;
      r.foto=(v&&v.foto)||it.foto||'';r.fotoGrande=(v&&v.grande)||it.grande||r.foto;
      if(!r.foto)r.fotoSin=true; else delete r.fotoSin;
      cambios=true;
    });
    if(cambios){API.render();API.guardar();}
    // Si MeLi no devolvió algunas, se reintenta sola un par de veces (a los 20 s y al minuto)
    if(faltan&&_planFotosReint<2){const espera=_planFotosReint?60000:20000;_planFotosReint++;setTimeout(()=>{if(_planFotosN===mi)planillaCargarFotos();},espera);}
    else if(!faltan)_planFotosReint=0;
  }
  function planillaFotoHTML(r){
    if(!r.foto)return`<div class="pl-foto pl-foto-vacia" title="${r.itemId?'Sin foto':'Sin foto (venta cargada desde Excel)'}">📦</div>`;
    return`<img class="pl-foto" src="${String(r.foto).replace(/"/g,'&quot;')}" alt="" loading="lazy" onclick="planillaVerFoto('${r.id}')" onerror="planillaFotoError(this,'${r.id}')" title="Tocá para agrandar">`;
  }
  // Si la miniatura no carga, prueba con la foto grande; si tampoco, deja el ícono de caja
  window.planillaFotoError=function(img,id){
    const r=planillaData.concat(listasData).find(x=>x.id===id);
    if(r&&r.fotoGrande&&img.dataset.reintento!=='1'&&img.src!==r.fotoGrande){img.dataset.reintento='1';img.src=r.fotoGrande;return;}
    const d=document.createElement('div');d.className='pl-foto pl-foto-vacia';d.textContent='📦';img.replaceWith(d);
  };
  window.planillaVerFoto=function(id){
    const r=planillaData.concat(listasData).find(x=>x.id===id);if(!r||!r.foto)return;
    const ov=document.createElement('div');
    ov.style.cssText='position:fixed;inset:0;background:rgba(0,0,0,.82);z-index:9999;display:flex;flex-direction:column;align-items:center;justify-content:center;padding:16px;gap:10px;cursor:zoom-out;';
    const img=document.createElement('img');img.src=r.fotoGrande||r.foto;img.alt='';img.style.cssText='max-width:100%;max-height:78vh;border-radius:10px;background:#fff;object-fit:contain;';
    const t=document.createElement('div');t.style.cssText='color:#fff;font-size:.9rem;text-align:center;max-width:600px;';t.textContent=(r.unidades>1?r.unidades+' × ':'')+(r.titulo||'')+(r.sku?' · '+r.sku:'')+(r.sector&&r.sector!=='—'?' · '+r.sector:'');
    ov.append(img,t);ov.onclick=()=>ov.remove();document.body.appendChild(ov);
  };
  function planillaEstiloFotos(){
    if(document.getElementById('plFotoEstilo'))return;
    const st=document.createElement('style');st.id='plFotoEstilo';
    st.textContent='.pl-foto{width:44px;height:44px;flex:none;border-radius:8px;object-fit:contain;background:#fff;border:1px solid var(--border);cursor:zoom-in}.pl-foto-vacia{display:flex;align-items:center;justify-content:center;font-size:1.1rem;background:var(--surface2,rgba(127,127,127,.12));cursor:default;opacity:.6}'
      +'.pl-destino{font-size:.72rem;margin-top:3px;padding:4px 7px;border-radius:7px;background:var(--surface2,rgba(127,127,127,.12));line-height:1.35}.pl-destino a{color:inherit;text-decoration:none}.pl-destino b{font-weight:700}.pl-copiar{flex:none;border:1px solid var(--border);background:var(--surface,#fff);color:inherit;border-radius:6px;font-size:.68rem;padding:3px 7px;cursor:pointer;white-space:nowrap}';
    document.head.appendChild(st);
  }

  // Devuelve las filas de la planilla que coinciden con el buscador y el depósito elegidos
  // (lo mismo que se ve en pantalla) — usado tanto para pintar la tabla como para exportar.
  function planillaModoOrden(){
    const o=document.getElementById('planillaOrden')?.value||'';
    if(o)return o;
    return document.getElementById('planillaDepFilter')?.value?'sector':''; // con un depósito elegido, agrupa por sector
  }
  function planillaOrdenar(arr){
    const o=planillaModoOrden();
    const col=window._planCol||(window._planCol=new Intl.Collator('es',{numeric:true,sensitivity:'base'}));
    const cmp=(a,b)=>col.compare(String(a||''),String(b||''));
    const sec=r=>r.sector&&r.sector!=='—'?r.sector:'\uffff'; // sin sector, al final
    const k={
      sector:(a,b)=>cmp(sec(a),sec(b))||cmp(a.titulo,b.titulo),
      dep_sector:(a,b)=>cmp(a.deposito||'\uffff',b.deposito||'\uffff')||cmp(sec(a),sec(b))||cmp(a.titulo,b.titulo),
      titulo:(a,b)=>cmp(a.titulo,b.titulo)||cmp(a.variante,b.variante)
    }[o];
    const base=k?arr.slice().sort(k):arr;
    // lo ya juntado va al final (tachado), lo que falta buscar queda arriba
    return base.filter(r=>!r.checked).concat(base.filter(r=>r.checked));
  }
  // Cuándo hay que despacharla: 'hoy' incluye lo demorado (hay que sacarlo hoy a más tardar).
  function diaDe(r){
    const d=r.despacho; if(!d||!d.expected_date)return 'sin';
    const tz={timeZone:'America/Argentina/Buenos_Aires'}, key=x=>new Date(x).toLocaleDateString('en-CA',tz);
    const f=new Date(d.expected_date).getTime();
    if(f<Date.now()||d.sla_status==='delayed'||key(f)===key(Date.now()))return 'hoy';
    if(key(f)===key(Date.now()+864e5))return 'manana';
    return 'despues';
  }
  // Tipo de envío, como en la pantalla "Envíos de hoy" de MeLi: colecta (cross_docking), flex (self_service) u otros (a acordar, etc.).
  function tipoDe(r){
    const t=r.despacho&&r.despacho.logistic_type;
    return t==='cross_docking'?'colecta':t==='self_service'?'flex':'otros';
  }
  const enDia=r=>fDia==='todos'||diaDe(r)===fDia;
  const enTipo=r=>fTipo==='todos'||tipoDe(r)===fTipo;
  function planillaFiltroTxt(){
    return [fDia!=='todos'?({hoy:'Para hoy',manana:'Mañana',despues:'Más adelante',sin:'Sin fecha'}[fDia]):'',fTipo!=='todos'?({colecta:'Colecta',flex:'Flex',otros:'Otros envíos'}[fTipo]):''].filter(Boolean).join(' · ');
  }
  function planillaFiltradas(ignorarDep){
    const q=normPlanilla(document.getElementById('planillaSearch')?.value||'');
    const depSel=ignorarDep?'':(document.getElementById('planillaDepFilter')?.value||'');
    return planillaOrdenar(planillaData.filter(r=>{
      if(depSel&&!(r.depIds||[]).includes(depSel))return false;
      if(!enDia(r)||!enTipo(r))return false;
      if(!q)return true;
      return normPlanilla(r.sku).includes(q)||normPlanilla(r.titulo).includes(q)||normPlanilla(r.variante).includes(q);
    }));
  }
  
  // Repuebla el desplegable de depósito sin perder lo elegido (se llama en cada render porque los
  // datos pueden llegar de otro dispositivo, no solo de una importación hecha acá mismo).
  function planillaPoblarDepFiltro(){
    const df=document.getElementById('planillaDepFilter');
    if(!df)return;
    const cur=df.value;
    const depOpts=Object.entries(D.depositos()).map(([id,d])=>`<option value="${id}">${d.nombre}</option>`).join('');
    df.innerHTML='<option value="">Todos los depósitos</option>'+depOpts;
    df.value=(cur&&D.depositos()[cur])?cur:'';
  }
  
  // Resalta "Talle : ..." dentro del texto de variante con el mismo color que sector/depósito,
  // para que se vea de un vistazo al juntar el pedido.
  function planillaVarianteHTML(variante){
    if(!variante)return '';
    const m=variante.match(/Talle\s*:\s*[^|]+/i);
    if(!m)return variante;
    const resto=(variante.slice(0,m.index)+variante.slice(m.index+m[0].length)).replace(/\s*\|\s*\|\s*/,' | ').replace(/^\s*\|\s*|\s*\|\s*$/g,'');
    const talleHTML=`<span class="rsec">${m[0].trim()}</span>`;
    return resto?`${talleHTML} · ${resto}`:talleHTML;
  }
  
  
  // Línea de despacho bajo el título, al estilo de la pantalla de ventas de MeLi:
  //   "Etiqueta lista para imprimir" (link a la venta) + cuándo hay que entregar el paquete.
  // La hora sale del SLA de MeLi (expected_date). Ojo: MeLi no informa el fin de la ventana de colecta.
  function planillaDespachoHTML(r){
    if(!r.ventaId&&!r.despacho)return '';
    const link=r.ventaId?`https://www.mercadolibre.com.ar/ventas/${encodeURIComponent(r.ventaId)}/detalle`:null;
    const txtEt=r.etiqueta==='impresa'?'✅ Lista para despachar':'🏷️ Etiqueta por imprimir';
    const etiqueta=link?`<a href="${link}" target="_blank" rel="noopener" style="color:var(--blue-text);text-decoration:none;">${txtEt}</a>`:txtEt;
    const d=r.despacho;
    let linea='';
    if(d&&d.expected_date){
      const f=new Date(d.expected_date);
      const tz={timeZone:'America/Argentina/Buenos_Aires'};
      const diaKey=x=>x.toLocaleDateString('en-CA',tz);
      const hoy=new Date(),man=new Date(Date.now()+864e5);
      const hora=f.toLocaleTimeString('es-AR',{...tz,hour:'2-digit',minute:'2-digit',hour12:false});
      const vencido=f.getTime()<Date.now()||d.sla_status==='delayed';
      let cuando;
      if(diaKey(f)===diaKey(hoy))cuando='hoy';
      else if(diaKey(f)===diaKey(man))cuando='mañana';
      else cuando='el '+f.toLocaleDateString('es-AR',{...tz,weekday:'long',day:'numeric',month:'numeric'});
      const tipo=d.logistic_type==='cross_docking'?'🚚 Colecta':d.logistic_type==='self_service'?'⚡ Flex':'📦 Despacho';
      const col=vencido?'var(--danger)':'var(--muted)';
      linea=`<div style="font-size:.7rem;color:${col};${vencido?'font-weight:700;':''}">${vencido?'⚠️ Demorado · ':''}${tipo}: ${cuando} ${hora} hs</div>`;
    }
    return `<div style="font-size:.7rem;margin-top:2px;">${etiqueta}</div>${linea}${planillaDestinoHTML(r)}`;
  }
  // Dirección de entrega (solo Flex), como en "Datos del envío" del detalle de la venta. Tocándola abre el mapa.
  const escP=x=>String(x==null?'':x).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  // Copia solo calle y número (para pegarlo en la app del cadete, el mapa, un mensaje...)
  // Texto para pegar en WhatsApp (al cadete), igual que se ve en la Planilla. *…* = negrita en WhatsApp.
  function planillaTextoDestino(a){
    const zona=[a.barrio&&a.barrio!==a.ciudad?a.barrio:'',a.ciudad,a.cp?'CP '+a.cp:''].filter(Boolean).join(', ');
    const lineas=[];
    if(a.calle||zona)lineas.push(`📍 ${a.calle?`*${String(a.calle).replace(/\*/g,'')}*`:''}${a.calle&&zona?' · ':''}${zona}`);
    if(a.referencia)lineas.push(`📝 Referencia: ${a.referencia}`);
    if(a.recibe)lineas.push(`👤 Recibe: ${a.recibe}`);
    return lineas.join('\n');
  }
  window.planillaCopiarCalle=async function(id,btn){
    const r=planillaData.concat(listasData).find(x=>x.id===id);
    const a=r&&r.despacho&&r.despacho.destino;
    const txt=a?planillaTextoDestino(a):'';
    if(!txt)return;
    let ok=false;
    try{await navigator.clipboard.writeText(txt);ok=true;}catch(e){
      try{const ta=document.createElement('textarea');ta.value=txt;ta.setAttribute('readonly','');ta.style.cssText='position:fixed;top:0;left:0;opacity:0;';document.body.appendChild(ta);ta.select();ta.setSelectionRange(0,txt.length);ok=document.execCommand('copy');ta.remove();}catch(e2){ok=false;}
    }
    if(ok){showToast('📋 Copiado: '+(a.calle||'dirección'),'ok');if(btn){const t=btn.textContent;btn.textContent='✓ Copiado';setTimeout(()=>{btn.textContent=t;},1500);}}
    else showToast('No se pudo copiar','err');
  };
  function planillaDestinoHTML(r){
    const d=r.despacho,a=d&&d.logistic_type==='self_service'&&d.destino;
    if(!a)return '';
    const zona=[a.barrio&&a.barrio!==a.ciudad?a.barrio:'',a.ciudad,a.cp?'CP '+a.cp:''].filter(Boolean).join(', ');
    const q=a.lat!=null&&a.lon!=null?`${a.lat},${a.lon}`:[a.calle,a.ciudad,a.provincia,'Argentina'].filter(Boolean).join(', ');
    const mapa=`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}`;
    const copiar=a.calle?`<button type="button" class="pl-copiar" onclick="planillaCopiarCalle('${r.id}',this)" title="Copiar la dirección para mandarla por WhatsApp">📋 Copiar</button>`:'';
    return `<div class="pl-destino"><a href="${mapa}" target="_blank" rel="noopener" title="Ver en el mapa">📍 <b>${escP(a.calle||'Sin calle')}</b>${zona?' · '+escP(zona):''}</a>`
      +(a.referencia?`<div>📝 ${escP(a.referencia)}</div>`:'')
      +(a.recibe?`<div>👤 Recibe: ${escP(a.recibe)}</div>`:'')+(copiar?`<div style="margin-top:4px;">${copiar}</div>`:'')+'</div>';
  }
  
  function renderPlanilla(){
    const hasData=planillaData.length>0;
    document.getElementById('planillaStats').style.display=hasData?'block':'none';
    document.getElementById('planillaScanWrap').style.display=hasData?'block':'none';
    document.getElementById('planillaSearchWrap').style.display=hasData?'flex':'none';
    document.getElementById('planillaActions').style.display=hasData?'flex':'none';
    document.getElementById('planillaTbl').style.display=hasData?'block':'none';
    document.getElementById('planillaEmpty').style.display=hasData?'none':'block';
    const dd0=document.getElementById('planillaDias');if(dd0&&!hasData)dd0.style.display='none';
    if(!hasData)return;
    planillaEstiloFotos();
    // Ventas traídas antes de que existieran las fotos: se completan solas una vez por sesión
    if(!_planFotosAuto&&planillaData.concat(listasData).some(r=>r.itemId&&(r.foto===undefined||(r.foto===''&&!r.fotoSin)))){_planFotosAuto=true;setTimeout(planillaCargarFotos,1500);}
  
    if(!diaElegido){ // la primera vez abre en "Para hoy" si hay algo para hoy
      diaElegido=true;
      if(fDia==='todos'&&planillaData.some(r=>diaDe(r)==='hoy'))fDia='hoy';
    }
    planillaPoblarDepFiltro();
    const filtered=planillaFiltradas();
    const depSel=document.getElementById('planillaDepFilter')?.value||'';
  
    const alcance=planillaData.filter(r=>enDia(r)&&enTipo(r)); // los cuadritos cuentan lo del día y tipo elegidos
    document.getElementById('planillaTotalUnid').textContent=alcance.reduce((s,r)=>s+r.unidades,0).toLocaleString('es-AR');
    document.getElementById('planillaTotalFilas').textContent=alcance.length;
    // Chips de día de despacho (solo los que tienen algo) y cuadritos que marcan el filtro activo
    const nom={todos:'Todos',hoy:'Para hoy',manana:'Mañana',despues:'Más adelante',sin:'Sin fecha'};
    const cuenta={todos:0,hoy:0,manana:0,despues:0,sin:0};
    planillaData.filter(enTipo).forEach(r=>{cuenta.todos++;cuenta[diaDe(r)]++;});
    const nomT={todos:'Todos los envíos',colecta:'🚚 Colecta',flex:'⚡ Flex',otros:'📦 Otros'};
    const cuentaT={todos:0,colecta:0,flex:0,otros:0};
    planillaData.filter(enDia).forEach(r=>{cuentaT.todos++;cuentaT[tipoDe(r)]++;});
    const dd=document.getElementById('planillaDias');
    if(dd){
      dd.style.display='flex';
      const btn=(fn,k,act,txt,n)=>`<button class="btn ${act?'btn-primary':'btn-ghost'} btn-sm" onclick="${fn}('${k}')">${txt} (${n})</button>`;
      const dias=['todos','hoy','manana','despues','sin'];
      const tipos=['colecta','flex','otros'];
      dd.style.flexWrap='nowrap';dd.style.overflowX='auto';dd.style.paddingBottom='2px';
      dd.innerHTML=dias.filter(k=>k==='todos'||cuenta[k]>0||fDia===k).map(k=>btn('planillaFiltroDia',k,fDia===k,nom[k],cuenta[k])).join('')
        +'<span style="flex:none;width:1px;background:var(--border);margin:0 2px;"></span>'
        +tipos.filter(k=>cuentaT[k]>0||fTipo===k).map(k=>btn('planillaFiltroTipo',k,fTipo===k,nomT[k],cuentaT[k])).join('');
      dd.querySelectorAll('button').forEach(b=>{b.style.flex='none';b.style.whiteSpace='nowrap';});
    }

    // El 3er cuadrito muestra "Sin ubicar" normalmente, pero si hay un depósito
    // elegido pasa a mostrar cuánto falta juntar (unidades pendientes) en ESE
    // depósito puntual — es el dato que sirve cuando vas a buscar en un lugar.
    const aBuscarTile=document.getElementById('planillaSinUbicar');
    const aBuscarLabel=document.getElementById('planillaSinUbicarLabel');
    const aBuscarCard=document.getElementById('planillaTileSin');
    if(depSel){
      const depNombre=D.depositos()[depSel]?.nombre||depSel;
      const aBuscar=alcance.filter(r=>!r.checked&&(r.depIds||[]).includes(depSel)).reduce((s,r)=>s+r.unidades,0);
      aBuscarTile.textContent=aBuscar.toLocaleString('es-AR');
      aBuscarLabel.textContent=`A buscar en ${depNombre}`;
      if(aBuscarCard)aBuscarCard.style.display='inline';
    }else if(aBuscarCard)aBuscarCard.style.display='none';
  
    const btnImp=document.getElementById('planillaBtnImprimir');
    if(btnImp){const t=planillaFiltroTxt();btnImp.textContent='🖨️ Imprimir'+(t?` · ${t}`:'')+` (${filtered.length})`;}
    const list=document.getElementById('planillaList');
    if(!filtered.length){
      list.innerHTML='<div class="empty"><div class="icon">🔍</div><p>Sin resultados.</p></div>';
      return;
    }
    const modo=planillaModoOrden();
    const grupoDe=r=>modo==='sector'?(r.sector&&r.sector!=='—'?r.sector:'Sin ubicar'):modo==='dep_sector'?((r.deposito||'Sin depósito')+' · '+(r.sector&&r.sector!=='—'?r.sector:'Sin sector')):'';
    let grupoPrev=null;
    list.innerHTML=filtered.map(r=>{
      let cab='';
      if(modo==='sector'||modo==='dep_sector'){
        const g=r.checked?'✅ Ya juntadas':grupoDe(r);
        if(g!==grupoPrev){grupoPrev=g;const n=filtered.filter(x=>(x.checked?'✅ Ya juntadas':grupoDe(x))===g);cab=`<div style="padding:5px 10px;font-size:.72rem;font-weight:700;color:var(--accent-text);background:var(--surface2,rgba(127,127,127,.12));border-bottom:1px solid var(--border);">${g} · ${n.length} ${n.length===1?'venta':'ventas'} · ${n.reduce((s,x)=>s+x.unidades,0)} u.</div>`;}
      }
      return cab+`
      <div class="stbl-row" style="grid-template-columns:50px 110px 1fr 160px 120px 50px;min-width:690px;${r.checked?'opacity:.45;':''}">
        <div class="rqty" style="border-right:1px solid var(--border);">${r.checked?'✅':r.unidades}</div>
        <div class="rsku" style="border-right:1px solid var(--border);${r.checked?'text-decoration:line-through;':''}">${r.sku}</div>
        <div style="border-right:1px solid var(--border);display:flex;gap:8px;align-items:flex-start;min-width:0;">
          ${planillaFotoHTML(r)}
          <div style="min-width:0;${r.checked?'text-decoration:line-through;':''}">
          <div class="rname">${r.titulo||'—'}</div>
          ${r.variante?`<div class="rsku">${planillaVarianteHTML(r.variante)}</div>`:''}
          ${planillaDespachoHTML(r)}
          </div>
        </div>
        <div class="rsec" style="border-right:1px solid var(--border);${r.sinUbicar?'color:var(--danger);':''}">${r.deposito}</div>
        <div class="rsec" style="border-right:1px solid var(--border);">${r.sector}</div>
        <div style="text-align:center;">${r.sinUbicar?'':`<button class="btn ${r.checked?'btn-ghost':'btn-primary'} btn-sm" style="padding:3px 6px;font-size:.7rem;" onclick="planillaMarcarJuntada('${r.id}')" title="${r.checked?'Desmarcar juntada':'Marcar como juntada'}">${r.checked?'↩':'✅'}</button>`}</div>
      </div>`;}).join('');
  }
  
  window.imprimirPlanilla=function(){
    const soloDep=!!document.getElementById('planillaImpSoloDep')?.checked;
    const data=planillaFiltradas(!soloDep);
    if(!data.length){showToast('No hay filas para imprimir','err');return;}
    const esc=x=>String(x==null?'':x).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
    const now=new Date().toLocaleString('es-AR',{day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit'});
    const dep=document.getElementById('planillaDepFilter');
    const depTxt=soloDep&&dep&&dep.value?dep.options[dep.selectedIndex].text:'Todos los depósitos';
    const ord=document.getElementById('planillaOrden');const ordTxt=ord&&ord.value?ord.options[ord.selectedIndex].text.replace('Orden: ',''):'';
    const q=(document.getElementById('planillaSearch')?.value||'').trim();
    const filtTxt=planillaFiltroTxt();
    const uni=data.reduce((a,r)=>a+(Number(r.unidades)||0),0);
    const filas=data.map(r=>`<tr class="${r.checked?'ok':''}"><td class="c">${r.checked?'☑':'☐'}</td><td class="q">${esc(r.unidades)}</td><td class="m">${esc(r.sku)}</td><td>${esc(r.titulo||'—')}${r.variante?`<div class="v">${esc(typeof r.variante==='string'?r.variante:JSON.stringify(r.variante))}</div>`:''}</td><td>${esc(r.deposito)}</td><td class="s">${esc(r.sector)}</td></tr>`).join('');
    const win=window.open('','_blank');
    if(!win){showToast('El navegador bloqueó la ventana de impresión','err');return;}
    win.document.write(`<!DOCTYPE html><html lang="es"><head><meta charset="UTF-8"><title>Planilla de búsqueda — Todo Tenis & Running</title><style>
    body{font-family:Arial,sans-serif;margin:20px;color:#111;}h1{font-size:19px;margin:0 0 3px;}.sub{font-size:12px;color:#555;margin-bottom:12px;}
    table{width:100%;border-collapse:collapse;font-size:12px;}th{background:#111;color:#fff;padding:6px 7px;text-align:left;}td{padding:6px 7px;border-bottom:1px solid #ccc;vertical-align:top;}
    .c{width:24px;text-align:center;font-size:16px;}.q{width:40px;text-align:center;font-weight:700;font-size:14px;}.m{font-family:monospace;font-size:11px;width:110px;}.s{font-weight:700;width:120px;}.v{font-size:11px;color:#555;}
    tr.ok td{color:#999;text-decoration:line-through;}.footer{margin-top:12px;font-size:11px;color:#888;}
    @media print{body{margin:8px;}thead{display:table-header-group;}tr{page-break-inside:avoid;}}</style></head><body>
    <h1>Planilla de búsqueda — Todo Tenis & Running</h1>
    <div class="sub">${esc(depTxt)}${ordTxt?' · Orden: '+esc(ordTxt):''}${filtTxt?' · '+esc(filtTxt):''}${q?' · Búsqueda: «'+esc(q)+'»':''} · ${data.length} filas · ${uni} unidades · ${now}</div>
    <table><thead><tr><th></th><th>Un.</th><th>SKU</th><th>Producto</th><th>Depósito</th><th>Sector</th></tr></thead><tbody>${filas}</tbody></table>
    <div class="footer">Stock Scanner</div></body></html>`);
    win.document.close();win.focus();setTimeout(()=>win.print(),500);
  };
  function exportPlanillaXLSX(){
    const data=planillaFiltradas();
    if(!data.length)return;
    const rows=data.map(r=>({
      'Unidades':r.unidades,'SKU':r.sku,'Título de la publicación':r.titulo,
      'Variante':r.variante,'Depósito':r.deposito,'Sector':r.sector,'Juntado':r.checked?'Sí':'No'
    }));
    const wb=XLSX.utils.book_new();const ws=XLSX.utils.json_to_sheet(rows);
    ws['!cols']=[{wch:9},{wch:20},{wch:45},{wch:30},{wch:22},{wch:18},{wch:9}];
    XLSX.utils.book_append_sheet(wb,ws,'Ventas');
    XLSX.writeFile(wb,`planilla_busqueda_${new Date().toISOString().slice(0,10)}.xlsx`);
  }
  
  function exportPlanillaCSV(){
    const data=planillaFiltradas();
    if(!data.length)return;
    const rows=data.map(r=>({
      'Unidades':r.unidades,'SKU':r.sku,'Título de la publicación':r.titulo,
      'Variante':r.variante,'Depósito':r.deposito,'Sector':r.sector,'Juntado':r.checked?'Sí':'No'
    }));
    const h=Object.keys(rows[0]);
    const csv=[h.join(','),...rows.map(r=>h.map(k=>`"${String(r[k]).replace(/"/g,'""')}"`).join(','))].join('\n');
    const a=document.createElement('a');
    a.href=URL.createObjectURL(new Blob(['﻿'+csv],{type:'text/csv;charset=utf-8'}));
    a.download=`planilla_busqueda_${new Date().toISOString().slice(0,10)}.csv`;a.click();
    showToast('CSV descargado ✅ — subilo a Google Drive y abrilo con Google Sheets','ok');
  }
  
  function clearPlanilla(){
    planillaData=[];
    pfi.value='';
    document.getElementById('planillaStatus').style.display='none';
    const s=document.getElementById('planillaSearch');if(s)s.value='';
    const df=document.getElementById('planillaDepFilter');if(df)df.value='';
    const si=document.getElementById('planillaScanInput');if(si)si.value='';
    API.render();
    API.guardar();
  }
  
  // Escanear (cámara o pistola) para marcar como "ya juntado" un producto de la planilla,
  // sin tocar el stock. Verde + sonido si matchea una fila pendiente, rojo + sonido si no.
  window.planillaScanCode=async function(code){
    code=(code||'').trim();
    const si=document.getElementById('planillaScanInput');if(si)si.value='';
    if(!code)return;
    let entry=D.catalog()[code];
    if(!entry)entry=await lookupOdoo(code);
    const can=entry?entry.canonical:null;
    // Busca, entre las filas NO marcadas todavía, una cuyo SKU resuelva al mismo producto escaneado.
    const match=planillaData.find(r=>{
      if(r.checked)return false;
      if(r.sku===code)return true;
      if(!can)return false;
      const rEntry=D.catalog()[r.sku];
      return rEntry&&rEntry.canonical===can;
    });
    if(match){
      match.checked=true;
      flashScr(true);playBeep(true);vibrateDevice(true);
      showToast(`✅ Juntado: ${match.titulo||match.sku}`,'ok');
      API.render();
      API.guardar();
    }else{
      flashScr(false);playBeep(false);vibrateDevice(false);
      const yaEstaba=entry&&planillaData.some(r=>r.checked&&(r.sku===code||D.catalog()[r.sku]?.canonical===can));
      showToast(yaEstaba?'Ese producto ya estaba marcado':'No está pendiente en esta planilla','err');
    }
  };
  
  // Descuenta stock (registra una SALIDA) directo desde una fila de la planilla, sin tener
  // que ir a Escanear. Si el producto tiene stock en varios depósitos, prioriza el depósito
  // activo; si no, usa el primero donde haya stock.
  window.planillaMarcarJuntada=function(rowId){
    const r=planillaData.find(x=>x.id===rowId);
    if(!r)return;
    r.checked=!r.checked;
    API.render();
    API.guardar();
  };
  window.planillaDescontarStock=function(rowId){
    const r=planillaData.find(x=>x.id===rowId);
    if(!r)return;
    if(r.salidaHecha){showToast('Esa fila ya se descontó del stock','err');return;}
    const entry=D.catalog()[r.sku];
    if(!entry){showToast('Producto no está en el catálogo','err');return;}
    const key=entry.canonical;
    const depId=(r.depIds||[]).includes(D.depActivo())?D.depActivo():(r.depIds||[])[0];
    if(!depId){showToast('No hay stock de este producto para descontar','err');return;}
    const curQ=getStockInDep(depId,key);
    if(curQ<=0){showToast(`Sin stock en ${D.depositos()[depId]?.nombre||depId}`,'err');return;}
    const desc=Math.min(r.unidades||1,curQ);
    if(!confirm(`¿Descontar ${desc} unidad(es) de "${entry.name}" del depósito ${D.depositos()[depId]?.nombre||depId}?`))return;
    planillaHacerSalida(key,entry,depId,desc,r);
  };
  async function planillaHacerSalida(key,entry,depId,desc,row){
    const prevDep=D.depActivo();
    D.setDepActivo(depId);
    setStockVal(key,getStockVal(key)-desc);
    fbAddMov(makeMov(key,entry,'salida',desc,'Salida desde Planilla de Búsqueda'));
    await fbSaveStock(depId);
    D.setDepActivo(prevDep);
    updateHeader();renderStock();
    pushStockToMeli(key,entry,depId);
    row.checked=true;
    row.salidaHecha=true;
    flashScr(true);playBeep(true);vibrateDevice(true);
    showToast(`📤 Salida registrada: ${desc} ud. de ${entry.name}`,'ok');
    API.render();
    API.guardar();
  }
  document.getElementById('planillaScanInput')?.addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();planillaScanCode(e.target.value);}});
  
  
    window.planillaFiltroDia = k => { fDia = (fDia === k) ? 'todos' : k; renderPlanilla(); };
    window.planillaFiltroTipo = k => { fTipo = (fTipo === k) ? 'todos' : k; renderPlanilla(); };
    Object.assign(window, { renderPlanilla, exportPlanillaXLSX, exportPlanillaCSV, clearPlanilla, actualizarPendientesImprimir });
    API.render = () => { renderPlanilla(); if (window.vmActualizarBadge) { window.vmActualizarBadge(); window.vmRender && window.vmRender(); } }; API.actualizar = actualizarPendientesImprimir;
    API.filtradas = planillaFiltradas; API.ordenar = planillaOrdenar; API.cargarFotos = planillaCargarFotos; API.cargarDespachos = planillaCargarDespachos;
  }

  window.Planilla = {
    iniciar(deps) { D = deps; if (!montado) { montado = true; montar(); } },
    escuchar, render: () => API.render && API.render(),
    listas: () => listasData,
    despachadas: () => despachadasData,
    // Al abrir la pestaña: se refresca solo, pero no más de una vez por minuto (cada refresco son 3-4 consultas a MeLi)
    refrescar(forzar) { if (!API.actualizar || !D || !D.usuario()) return; if (!forzar && Date.now() - ultimaAct < 60000) return; API.actualizar({ auto: true }); },
    _test: { cargarFotos: () => API.cargarFotos(), cargarDespachos: () => API.cargarDespachos(), guardarCon(f) { API.guardar = f; }, get listas() { return listasData; }, set listas(v) { listasData = v; }, get despachadas() { return despachadasData; }, set despachadas(v) { despachadasData = v; }, get data() { return planillaData; }, set data(v) { planillaData = v; }, filtradas: (...a) => API.filtradas(...a), ordenar: (...a) => API.ordenar(...a) },
  };
})();
