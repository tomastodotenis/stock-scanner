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
  let escucharPendiente = false;
  function escuchar() {
    // Si el login llega antes de que se arme la Planilla, se engancha apenas se arma (antes se perdía)
    if (!D || !API.render) { escucharPendiente = true; return; }
    escucharPendiente = false;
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
    if (API.escucharEstacion) API.escucharEstacion();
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
        // Sin SKU cargado en MeLi: la venta aparece igual (con título y variante) pero no se puede ubicar en el depósito
        const ub=sku?ubicarSku(sku):{deposito:'⚠️ Sin SKU en MeLi',sector:'—',sinUbicar:true,depIds:[]};
        const variante=(Array.isArray(p.variacion)?p.variacion:[]).map(a=>`${a.nombre}: ${a.valor}`).join(' | ');
        out.push({id:'p'+(pid++),unidades:Number(p.cantidad)||1,sku,titulo:p.titulo||'',variante,deposito:ub.deposito,sector:ub.sector,sinUbicar:ub.sinUbicar,depIds:ub.depIds,checked:false,salidaHecha:false,shipmentId:p.shipment_id?String(p.shipment_id):null,itemId:p.item_id?String(p.item_id):null,variationId:p.variation_id?String(p.variation_id):null,ventaId:String(p.pack_id||p.order_id||''),etiqueta:p.substatus==='printed'?'impresa':'por_imprimir',fecha:p.fecha||''});
      });
      if(!out.length){
        st.className='ist err';st.innerHTML='❌ No se pudieron leer los pedidos pendientes.';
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
        if(prev){r.id=prev.id;r.checked=!!prev.checked;r.salidaHecha=!!prev.salidaHecha;if(prev.despacho)r.despacho=prev.despacho;if(prev.copiado)r.copiado=prev.copiado;if(prev.etiqImpresa)r.etiqImpresa=prev.etiqImpresa;if(prev.msgFlex)r.msgFlex=prev.msgFlex;if(prev.impPlanilla)r.impPlanilla=prev.impPlanilla;if(prev.itemId===r.itemId&&prev.variationId===r.variationId){if(prev.foto){r.foto=prev.foto;r.fotoGrande=prev.fotoGrande;}else if(prev.fotoSin){r.foto='';r.fotoSin=true;}}r._conservada=true;idsUsados.add(r.id);conservadas++;}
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
      +'.pl-destino{font-size:.72rem;margin-top:3px;padding:4px 7px;border-radius:7px;background:var(--surface2,rgba(127,127,127,.12));line-height:1.35}.pl-destino a{color:inherit;text-decoration:none}.pl-destino b{font-weight:700}.pl-color{font-family:inherit;font-size:.72rem;font-weight:700;color:var(--text);margin-top:3px;white-space:normal;word-break:break-word}.pl-etiq-sel{display:inline-flex;align-items:center;padding:1px 5px;margin-left:4px;vertical-align:middle}.pl-etiq-sel input{margin:0;width:15px;height:15px;cursor:pointer}.stbl-row.pl-marcada{background:rgba(255,230,0,.13)}.pl-copiado{background:rgba(34,197,94,.14)!important;border-color:rgba(34,197,94,.55)!important}.pl-copiar{flex:none;border:1px solid var(--border);background:var(--surface,#fff);color:inherit;border-radius:6px;font-size:.68rem;padding:3px 7px;cursor:pointer;white-space:nowrap}';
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
      titulo:(a,b)=>cmp(a.titulo,b.titulo)||cmp(a.variante,b.variante),
      // por módulos: 1H, 2H … 6H y después 1V … 4V; dentro de cada módulo, por sector (PA antes que PB). Lo que no es H/V, al final.
      modulos:(a,b)=>{const k=r=>{const x=partesSector(r)[0]||{};return x.orient?[x.orient==='H'?0:1,x.num]:[2,0];};const ka=k(a),kb=k(b);return (ka[0]-kb[0])||(ka[1]-kb[1])||cmp(sec(a),sec(b))||cmp(a.titulo,b.titulo);}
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
  // Estantes: el sector se llama "1H-PA-M1A-E1" (Soler) o "1A-E2" / "1-P1-E1" (Local): el estante es la primera parte
  // y la planta (PA alta / PB baja) la parte "PA"/"PB". Una venta con stock en varios lugares tiene "sector A + sector B".
  function partesSector(r){
    return String(r.sector||'').split('+').map(x=>x.trim()).filter(x=>x&&x!=='—'&&x!=='Sin sector').map(x=>{
      const seg=x.toUpperCase().split('-').map(y=>y.trim());
      const m=/^(\d+)([HV])$/.exec(seg[0]||'');
      return {estante:seg[0]||'',planta:seg.find(y=>/^P[AB]$/.test(y))||'',orient:m?m[2]:'',num:m?+m[1]:0};
    });
  }
  const valSel=id=>document.getElementById(id)?.value||'';
  // Filtros: estantes horizontales (H) o verticales (V), y planta alta (PA) o baja (PB)
  function enEstante(r){
    const o=valSel('planillaEstFilter'),pl=valSel('planillaPlantaFilter');
    if(!o&&!pl)return true;
    return partesSector(r).some(x=>(!o||x.orient===o)&&(!pl||x.planta===pl));
  }
  // Muestra los desplegables solo si hay ventas en estantes H/V o en plantas PA/PB (en el Local no hay)
  function planillaPoblarEstantes(){
    let hayHV=false,hayP=false;
    planillaData.forEach(r=>partesSector(r).forEach(x=>{if(x.orient)hayHV=true;if(x.planta)hayP=true;}));
    const se=document.getElementById('planillaEstFilter'),sp=document.getElementById('planillaPlantaFilter');
    if(se){se.style.display=hayHV?'':'none';if(!hayHV)se.value='';}
    if(sp){sp.style.display=hayP?'':'none';if(!hayP)sp.value='';}
  }
  function planillaFiltroTxt(){
    const o=valSel('planillaEstFilter'),pl=valSel('planillaPlantaFilter');
    return [o?(o==='H'?'Horizontales':'Verticales'):'',pl?(pl==='PA'?'Planta Alta':'Planta Baja'):'',fDia!=='todos'?({hoy:'Para hoy',manana:'Mañana',despues:'Más adelante',sin:'Sin fecha'}[fDia]):'',fTipo!=='todos'?({colecta:'Colecta',flex:'Flex',otros:'Otros envíos'}[fTipo]):''].filter(Boolean).join(' · ');
  }
  function planillaFiltradas(ignorarDep){
    const q=normPlanilla(document.getElementById('planillaSearch')?.value||'');
    const depSel=ignorarDep?'':(document.getElementById('planillaDepFilter')?.value||'');
    return planillaOrdenar(planillaData.filter(r=>{
      if(depSel&&!(r.depIds||[]).includes(depSel))return false;
      if(!enDia(r)||!enTipo(r)||!enEstante(r))return false;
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
  // Color de la variante ("Color: Negro", "Color principal: Azul"…), si la venta tiene
  const RE_COLOR=/(?:^|\|)\s*(color[^:|]*)\s*:\s*([^|]+)/i;
  function planillaColor(variante){
    if(!variante||typeof variante!=='string')return '';
    const m=variante.match(RE_COLOR);return m?m[2].trim():'';
  }
  function planillaSinColor(variante){
    if(!variante||typeof variante!=='string')return variante||'';
    return variante.split('|').map(x=>x.trim()).filter(x=>x&&!/^color[^:]*:/i.test(x)).join(' | ');
  }
  function planillaVarianteHTML(variante){
    variante=planillaSinColor(variante); // el color se muestra abajo del SKU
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
  // ── Etiquetas de envío (Zebra) ──
  // La etiqueta la da MeLi (formato Zebra/ZPL) y se manda a la Zebra con "Zebra Browser Print", el programa gratis de Zebra
  // instalado en la compu que tiene la impresora. Si no está, se descarga el archivo .zpl. Al descargarla, MeLi la pasa a
  // "impresa" (igual que imprimirla desde Ventas), así que después se actualiza la lista.
  const ZEBRAS=['http://127.0.0.1:9100','https://127.0.0.1:9101'];
  async function zebraImprimir(zpl,soloProbar){
    let dev,base;
    for(const b of ZEBRAS){
      const ctl=new AbortController();const to=setTimeout(()=>ctl.abort(),2500);
      try{const r=await fetch(b+'/default?type=printer',{signal:ctl.signal});const t=await r.text();dev=t?JSON.parse(t):null;base=b;break;}
      catch(e){}finally{clearTimeout(to);}
    }
    if(!base)throw new Error('sin-browser-print');
    if(!dev||!dev.uid){ // sin impresora predeterminada: se usa la primera Zebra que vea Browser Print (USB, red o compartida)
      try{const r=await fetch(base+'/available');const d=await r.json();dev=(d&&d.printer||[])[0]||null;}catch(e){}
    }
    if(!dev||!dev.uid)throw new Error('sin-impresora');
    if(soloProbar)return dev.name||'Zebra';
    const w=await fetch(base+'/write',{method:'POST',headers:{'content-type':'text/plain;charset=UTF-8'},body:JSON.stringify({device:dev,data:zpl})});
    if(!w.ok)throw new Error('no-imprimio');
    return dev.name||'Zebra';
  }
  function descargarZpl(zpl){
    const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([zpl],{type:'text/plain'}));
    a.download=`etiquetas-meli-${new Date().toISOString().slice(0,16).replace(/[:T]/g,'-')}.zpl`;document.body.appendChild(a);a.click();
    setTimeout(()=>{URL.revokeObjectURL(a.href);a.remove();},1000);
  }
  // Etiquetas de MeLi en tandas chicas. Si MeLi rechaza una tanda (alcanza con UN envío que no se pueda imprimir:
  // cancelado, ya despachado, todavía sin etiqueta…) se piden de a una, así las demás salen igual y se sabe cuál falló.
  const TANDA_ETIQ=10;
  async function pedirEtiq(ids){
    try{
      const r=await fetch(`${D.workerUrl}/etiquetas?ids=${ids.join(',')}`);
      if(r.ok){const t=await r.text();if(/\^XA/i.test(t))return {ok:true,zpl:t};return {ok:false,error:'MeLi no devolvió la etiqueta'};}
      let d={};try{d=await r.json();}catch(e){}
      return {ok:false,error:d.error||('Error '+r.status)};
    }catch(e){return {ok:false,error:'Sin conexión'};}
  }
  // → { partes:[{ships,zpl}], fallidas:[{ship,error}] }
  async function traerEtiquetas(ships){
    const partes=[],fallidas=[];
    for(let i=0;i<ships.length;i+=TANDA_ETIQ){
      const t=ships.slice(i,i+TANDA_ETIQ);
      const r=await pedirEtiq(t);
      if(r.ok){partes.push({ships:t,zpl:r.zpl});continue;}
      if(t.length===1){fallidas.push({ship:t[0],error:r.error});continue;}
      const ok=[],zpls=[];
      for(const sh of t){const u=await pedirEtiq([sh]);if(u.ok){ok.push(sh);zpls.push(u.zpl);}else fallidas.push({ship:sh,error:u.error});}
      if(ok.length)partes.push({ships:ok,zpl:zpls.join('\n')});
    }
    return {partes,fallidas};
  }
  // Manda las tandas a la Zebra de a una (un envío gigante a Browser Print puede cortarse a la mitad).
  // Si una falla, para ahí: devuelve cuáles salieron, para marcar como impresas solo esas.
  async function imprimirPartes(partes){
    const impresas=[];let imp='',error=null;
    for(let i=0;i<partes.length;i++){
      if(i)await new Promise(r=>setTimeout(r,400)); // un respiro entre tanda y tanda
      try{imp=await zebraImprimir(partes[i].zpl);impresas.push(...partes[i].ships);}
      catch(e){error=e;break;}
    }
    return {impresas,imp,error};
  }
  const nombreErrorZebra=e=>e&&e.message==='sin-browser-print'?'Esta PC no encuentra Zebra Browser Print':e&&e.message==='sin-impresora'?'Zebra Browser Print no encuentra la impresora':e&&e.message==='no-imprimio'?'La Zebra no tomó la impresión':(e&&e.message)||'error';
  function textoFallidas(f){
    if(!f.length)return '';
    const filas=planillaData.concat(listasData);
    const quien=sh=>{const r=filas.find(x=>String(x.shipmentId)===String(sh));return r?`venta ${r.ventaId||sh}`:`envío ${sh}`;};
    return ` · ${f.length} no ${plural(f.length,'salió','salieron')} (${f.slice(0,3).map(x=>quien(x.ship)).join(', ')}${f.length>3?'…':''}): ${f[0].error}`;
  }
  const plural=(n,s1,s2)=>n===1?s1:s2;
  function refrescarEnUnRato(){setTimeout(()=>{try{API.actualizar&&API.actualizar({auto:true});}catch(e){}},4000);}

  // ── Impresión a distancia (una o varias PC con la Zebra) ──
  // Cada PC donde a veces se enchufa la Zebra se marca como "impresora" (queda guardado en ese aparato). Pueden ser varias:
  // la Zebra se pasa de una a otra con el cable USB. Desde cualquier aparato (celu, otra PC) los botones de etiquetas dejan
  // un pedido en Firestore (`impresiones`) y lo imprime la PC que en ese momento TIENE la Zebra conectada (las otras lo dejan pasar).
  // Cada PC avisa cada 2 minutos en config/impresoras si está prendida y si ve la Zebra.
  const LS_EST='ss_estacion_zebra',LS_EQ='ss_estacion_id';
  const ONLINE_MS=5*60e3, VENCE_MS=2*3600e3, LATIDO_MS=2*60e3;
  function esEstacion(){try{return localStorage.getItem(LS_EST)==='1';}catch(e){return false;}}
  function miEquipo(){try{let id=localStorage.getItem(LS_EQ);if(!id){id='pc'+Math.random().toString(36).slice(2,10);localStorage.setItem(LS_EQ,id);}return id;}catch(e){return 'pc-sin-id';}}
  let equipos={},unsubEstInfo=null,unsubCola=null,latido=null,colaOcupada=false,colaOtraVez=false,ultimaCola=[],tengoZebra=false;
  const msDe=v=>v&&v.toMillis?v.toMillis():(Number(v)||0);
  const prendido=e=>!!e&&Date.now()-msDe(e.visto)<ONLINE_MS;
  function equiposLista(){return Object.entries(equipos||{}).map(([id,e])=>({id,...e})).filter(e=>e&&e.activo!==false);}
  function conZebraAhora(){return equiposLista().filter(e=>prendido(e)&&e.conZebra);}
  function estacionOnline(){return conZebraAhora().length>0;}
  function pintarEstacion(){
    const el=document.getElementById('planillaZebraEstado');if(!el)return;
    const yo=esEstacion(),lista=equiposLista(),activas=conZebraAhora();
    let txt;
    if(yo&&tengoZebra)txt='🖨️ <b>La Zebra está conectada a esta PC</b> 🟢: imprime lo que manden desde otros aparatos. Dejá la app abierta.';
    else if(yo&&activas.length)txt=`🖨️ Esta PC es una de las impresoras, pero ahora la Zebra está en <b>${esc(activas[0].nombre||'otra PC')}</b> 🟢. Si pasás el cable acá, imprime esta.`;
    else if(yo)txt='🖨️ Esta PC es una de las impresoras, pero <b>no ve la Zebra</b> 🟠. Si la enchufás acá, empieza a imprimir sola.';
    else if(activas.length)txt=`🖨️ Las etiquetas salen en la Zebra de <b>${esc(activas[0].nombre||'la PC del Local')}</b> 🟢`;
    else if(lista.length)txt=`🖨️ Ninguna PC tiene la Zebra conectada ahora 🔴 (${esc(lista.map(e=>e.nombre||'PC').join(', '))}). Lo que mandes se imprime cuando una la tenga (hasta 2 h).`;
    else txt='🖨️ Todavía no hay ninguna PC marcada como impresora de etiquetas.';
    // elegir qué PC es impresora: solo el admin (con el PIN)
    const admin=!!(D.isAdmin&&D.isAdmin());
    el.innerHTML=`<span style="flex:1;">${txt}</span>${admin?`<button type="button" class="pl-copiar" onclick="planillaEstacionCambiar()">${yo?'Dejar de imprimir acá':'Usar esta PC como impresora'}</button>`:''}`;
  }
  function esc(t){return String(t==null?'':t).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
  function escucharEstacion(){
    try{
      const {db,doc,onSnapshot}=D.fb();
      if(unsubEstInfo)unsubEstInfo();
      unsubEstInfo=onSnapshot(doc(db,'config','impresoras'),s=>{equipos=(s.exists()&&s.data().porEquipo)||{};pintarEstacion();});
      if(esEstacion())arrancarEstacion();else pararEstacion();
    }catch(e){console.error(e);}
  }
  async function avisarPrendida(){
    // ¿la Zebra está enchufada a esta PC ahora?
    let ve=false;try{await zebraImprimir(null,true);ve=true;}catch(e){}
    const cambio=ve!==tengoZebra;tengoZebra=ve;
    try{const {db,doc,setDoc,serverTimestamp}=D.fb();const u=D.usuario();
      await setDoc(doc(db,'config','impresoras'),{porEquipo:{[miEquipo()]:{nombre:D.nombre?D.nombre():'',uid:u&&u.uid||null,visto:serverTimestamp(),conZebra:ve,activo:true}}},{merge:true});}catch(e){}
    pintarEstacion();
    if(ve&&(cambio||ultimaCola.length))procesarCola(); // se enchufó acá con pedidos esperando
  }
  function arrancarEstacion(){
    if(unsubCola)return;
    const {db,collection,query,where,onSnapshot}=D.fb();
    avisarPrendida();latido=setInterval(avisarPrendida,LATIDO_MS);
    unsubCola=onSnapshot(query(collection(db,'impresiones'),where('estado','==','pendiente')),snap=>{
      ultimaCola=snap.docs.map(d=>({id:d.id,...d.data()}));procesarCola();
    });
  }
  function pararEstacion(){if(unsubCola){unsubCola();unsubCola=null;}if(latido){clearInterval(latido);latido=null;}tengoZebra=false;}
  // Toma el pedido solo si sigue pendiente (si hubiera dos PC con Zebra, no sale dos veces)
  async function tomarPedido(ref){
    const f=D.fb();
    if(!f.runTransaction){await f.setDoc(ref,{estado:'imprimiendo',equipo:miEquipo()},{merge:true});return true;}
    return f.runTransaction(f.db,async tx=>{
      const s=await tx.get(ref);
      if(!s.exists()||s.data().estado!=='pendiente')return false;
      tx.update(ref,{estado:'imprimiendo',equipo:miEquipo()});return true;
    });
  }
  async function procesarCola(){
    if(colaOcupada){colaOtraVez=true;return;}
    colaOcupada=true;
    try{
      do{
        colaOtraVez=false;
        const trabajos=ultimaCola.slice().sort((a,b)=>msDe(a.creado)-msDe(b.creado));
        if(!trabajos.length)break;
        const {db,doc,setDoc,serverTimestamp}=D.fb();
        // Si esta PC no tiene la Zebra, los pedidos quedan para la que la tenga (o para cuando la enchufen acá)
        let ve=false;try{await zebraImprimir(null,true);ve=true;}catch(e){}
        if(ve!==tengoZebra){tengoZebra=ve;avisarPrendida();}
        const vencidos=trabajos.filter(t=>t.creado&&Date.now()-msDe(t.creado)>VENCE_MS);
        for(const t of vencidos)await setDoc(doc(db,'impresiones',t.id),{estado:'vencida'},{merge:true});
        if(!ve)break;
        ultimaCola=[];
        for(const t of trabajos){
          if(vencidos.includes(t))continue;
          const ref=doc(db,'impresiones',t.id);
          if(!(await tomarPedido(ref)))continue;
          try{
            const {partes,fallidas}=await traerEtiquetas(t.ships||[]);
            if(!partes.length)throw new Error('MeLi no dio las etiquetas: '+((fallidas[0]||{}).error||'error'));
            const {impresas,imp,error}=await imprimirPartes(partes);
            if(impresas.length)marcarEtiqImpresas(impresas);
            const noSalieron=fallidas.concat(error?(t.ships||[]).filter(sh=>!impresas.includes(sh)&&!fallidas.some(f=>f.ship===sh)).map(sh=>({ship:sh,error:nombreErrorZebra(error)})):[]);
            if(!impresas.length)throw error||new Error('No se imprimió ninguna');
            await setDoc(ref,{estado:'impresa',impresora:imp,impresaEn:serverTimestamp(),impresas,
              errores:noSalieron.length?noSalieron.map(f=>`${f.ship}: ${f.error}`):null},{merge:true});
            showToast(`🖨️ ${impresas.length} ${plural(impresas.length,'etiqueta','etiquetas')} de ${t.por||'otro aparato'} a la Zebra`+textoFallidas(noSalieron),noSalieron.length?'err':'ok');
          }catch(e){
            const msg=nombreErrorZebra(e);
            await setDoc(ref,{estado:'error',error:msg},{merge:true});
            showToast('❌ No se pudo imprimir: '+msg,'err');
          }
        }
        refrescarEnUnRato();
      }while(colaOtraVez);
    }catch(e){console.error(e);}
    finally{colaOcupada=false;}
  }
  window.planillaEstacionCambiar=async function(){
    if(!(D.isAdmin&&D.isAdmin())){showToast('Solo el admin puede elegir qué PC imprime las etiquetas','err');return;}
    if(esEstacion()){
      if(!confirm('¿Dejar de usar esta PC como impresora de etiquetas?'))return;
      try{localStorage.removeItem(LS_EST);}catch(e){}
      pararEstacion();
      try{const {db,doc,setDoc}=D.fb();await setDoc(doc(db,'config','impresoras'),{porEquipo:{[miEquipo()]:{activo:false,conZebra:false}}},{merge:true});}catch(e){}
      pintarEstacion();showToast('Esta PC ya no imprime las etiquetas','ok');return;
    }
    let sinZebra=false;
    try{await zebraImprimir(null,true);}
    catch(e){
      if(e.message!=='sin-impresora'){showToast('Esta PC no tiene Zebra Browser Print abierto. Instalalo (o abrilo) en esta PC primero.','err');return;}
      sinZebra=true; // tiene Browser Print pero la Zebra está enchufada en otra PC: igual se puede marcar
    }
    try{localStorage.setItem(LS_EST,'1');}catch(e){}
    arrancarEstacion();pintarEstacion();
    showToast(sinZebra?'✅ Esta PC queda como impresora. Cuando le enchufes la Zebra, imprime sola. Dejá la app abierta.':'✅ Esta PC ahora imprime las etiquetas. Dejá la app abierta.','ok');
  };
  // Etiquetas ya impresas (o descargadas): el botón pasa a "Reimprimir", como en MeLi. Queda guardado en la Planilla (todos los aparatos).
  function marcarEtiqImpresas(ships){
    const set=new Set((ships||[]).map(String));let n=0;
    planillaData.concat(listasData).forEach(r=>{if(r.shipmentId&&set.has(String(r.shipmentId))&&!r.etiqImpresa){r.etiqImpresa=true;n++;}});
    if(n){API.guardar();API.render();}
  }
  const etiqYaImpresa=r=>r.etiqueta==='impresa'||!!r.etiqImpresa;
  // Flex: después de imprimir la etiqueta se le avisa al comprador que sale con el cadete (lo manda el Worker,
  // una sola vez por venta aunque se reimprima). Nunca frena ni cambia la impresión, y no toca el stock.
  let _plMsgFlexCola=Promise.resolve();
  function mensajeFlex(ships){
    const set=new Set((ships||[]).map(String));
    const filas=planillaData.concat(listasData).filter(r=>r.shipmentId&&set.has(String(r.shipmentId))&&r.ventaId&&!r.msgFlex
      &&(!r.despacho||r.despacho.logistic_type==='self_service'));
    const porVenta=new Map();filas.forEach(r=>{if(!porVenta.has(r.ventaId))porVenta.set(r.ventaId,[]);porVenta.get(r.ventaId).push(r);});
    if(!porVenta.size)return;
    _plMsgFlexCola=_plMsgFlexCola.then(async()=>{
      let ok=0,malas=[],cambio=false;
      for(const [venta,rs] of porVenta){
        let d=null;
        try{const res=await fetch(D.workerUrl+'/flex/mensaje',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({venta})});d=await res.json();}
        catch(e){malas.push('sin conexión');continue;}
        if(!d||d.pausado||typeof d.ok!=='boolean')continue;
        const estado=d.ok?'enviado':d.noCorresponde?'no':(d.ya||d.definitivo)?'rechazado':null; // null = error pasajero: se reintenta en la próxima impresión
        if(estado){rs.forEach(r=>{r.msgFlex=estado;});cambio=true;}
        if(d.ok&&!d.ya)ok++;
        else if(!d.ok&&!d.noCorresponde&&!d.ya)malas.push(d.error||'error');
      }
      if(cambio)API.guardar();
      if(ok)showToast(`💬 ${ok===1?'Se le avisó al comprador':'Se les avisó a '+ok+' compradores'} que sale con el cadete`,'ok');
      if(malas.length)showToast(`⚠️ No se pudo mandar el mensaje Flex${malas.length>1?' ('+malas.length+')':''}: ${malas[0]}. Mandalo a mano desde MeLi.`,'err');
    }).catch(e=>console.error('mensaje flex',e));
  }
  async function mandarAImprimir(ships){
    const {db,doc,collection,setDoc,onSnapshot,serverTimestamp}=D.fb();const u=D.usuario();
    const ref=doc(collection(db,'impresiones'));
    await setDoc(ref,{ships,n:ships.length,estado:'pendiente',creado:serverTimestamp(),por:D.nombre?D.nombre():'',porUid:u&&u.uid||null});
    const online=estacionOnline();
    showToast(online?`📤 ${ships.length} ${plural(ships.length,'etiqueta mandada','etiquetas mandadas')} a la Zebra del Local`:'📤 Pedido guardado: se imprime cuando se abra la app en la PC de la Zebra','ok');
    // Se espera la respuesta de la PC de la Zebra (hasta 3 minutos) para avisar cómo salió
    let fin=null;
    const off=onSnapshot(ref,s=>{
      const d=s.data()||{};
      if(d.estado==='impresa'){
        // solo las que la PC de la Zebra confirmó (si alguna no salió, viene en d.errores)
        const ok=Array.isArray(d.impresas)?d.impresas:ships, malas=Array.isArray(d.errores)?d.errores:[];
        showToast(`✅ Impresas en la Zebra: ${ok.length}`+(malas.length?` · ${malas.length} no ${plural(malas.length,'salió','salieron')}: ${String(malas[0]).replace(/^\d+:\s*/,'')}`:''),malas.length?'err':'ok');
        marcarEtiqImpresas(ok);mensajeFlex(ok);refrescarEnUnRato();cerrar();
      }
      else if(d.estado==='error'){showToast('❌ La Zebra no imprimió: '+(d.error||'error'),'err');cerrar();}
    });
    function cerrar(){try{off();}catch(e){}if(fin)clearTimeout(fin);}
    fin=setTimeout(cerrar,3*60e3);
  }

  let _plEtiqOcupado=false;
  async function planillaEtiquetas(ships,btn){
    ships=[...new Set(ships.filter(Boolean))];
    if(!ships.length){showToast('No hay ventas con envío de MeLi para imprimir','err');return;}
    if(_plEtiqOcupado)return;_plEtiqOcupado=true;
    const txt0=btn?btn.textContent:'';if(btn){btn.disabled=true;btn.textContent='⏳ …';}
    try{
      // Imprime acá solo si esta PC es impresora Y tiene la Zebra enchufada ahora;
      // si no (ej. la Zebra está en la PC de Vero), se manda el pedido y lo imprime la PC que la tiene.
      let aca=false;
      if(esEstacion()){try{await zebraImprimir(null,true);aca=true;}catch(e){}}
      if(!aca){await mandarAImprimir(ships);return true;}
      const {partes,fallidas}=await traerEtiquetas(ships);
      if(!partes.length){showToast('MeLi no dio las etiquetas: '+((fallidas[0]||{}).error||'error')+textoFallidas(fallidas.slice(1)),'err');return;}
      const {impresas,imp,error}=await imprimirPartes(partes);
      if(impresas.length){marcarEtiqImpresas(impresas);mensajeFlex(impresas);}
      if(!error){
        showToast(`🏷️ ${impresas.length} ${plural(impresas.length,'etiqueta enviada','etiquetas enviadas')} a ${imp}`+textoFallidas(fallidas),fallidas.length?'err':'ok');
      }else{
        // lo que no llegó a la Zebra se descarga en un archivo, para no perderlo
        const resto=partes.filter(p=>!p.ships.every(sh=>impresas.includes(sh)));
        descargarZpl(resto.map(p=>p.zpl).join('\n'));marcarEtiqImpresas(resto.flatMap(p=>p.ships)); // al descargarla MeLi también la da por impresa
        const pre=impresas.length?`Se imprimieron ${impresas.length}; `:'';
        showToast(pre+(error.message==='sin-impresora'?'Zebra Browser Print no encuentra la impresora: se descargó el archivo con las demás etiquetas':error.message==='no-imprimio'?'la Zebra no tomó la impresión: se descargó el archivo con las demás etiquetas (.zpl)':'no está Zebra Browser Print en esta compu: se descargó el archivo de etiquetas (.zpl)')+textoFallidas(fallidas),'err');
      }
      refrescarEnUnRato(); // MeLi tarda unos segundos en pasarlas a "impresa"
      return true;
    }catch(e){console.error(e);showToast('No se pudieron mandar las etiquetas','err');}
    finally{_plEtiqOcupado=false;if(btn){btn.disabled=false;btn.textContent=txt0;}}
  }
  // Etiquetas marcadas para imprimir (como en MeLi): se guardan por número de envío, solo en este aparato
  const selEtiq=new Set();
  function botonesEtiq(filtered){
    filtered=filtered||planillaFiltradas();
    const enLista=new Set(filtered.map(r=>r.shipmentId).filter(Boolean));
    const todos=new Set(planillaData.concat(listasData).map(r=>r.shipmentId).filter(Boolean));
    [...selEtiq].forEach(sh=>{if(!todos.has(sh))selEtiq.delete(sh);}); // ventas que ya no están
    const nSel=selEtiq.size;
    const btnEt=document.getElementById('planillaBtnEtiquetas');
    if(btnEt&&!btnEt.disabled){
      const filas=planillaData.concat(listasData);
      const impresa=sh=>filas.some(r=>String(r.shipmentId)===String(sh)&&etiqYaImpresa(r));
      const grupo=nSel?[...selEtiq]:[...enLista], re=grupo.length&&grupo.every(impresa);
      btnEt.textContent=nSel?`🏷️ ${re?'Reimprimir':'Imprimir'} marcadas (${nSel})`:`🏷️ ${re?'Reimprimir etiquetas':'Etiquetas Zebra'} (${enLista.size})`;
      btnEt.style.display=(nSel||enLista.size)?'':'none';
    }
    const btnM=document.getElementById('planillaBtnEtiqMarcar');
    if(btnM){
      const todasMarcadas=enLista.size&&[...enLista].every(sh=>selEtiq.has(sh));
      btnM.textContent=todasMarcadas?`✖ Desmarcar (${nSel})`:`☑ Marcar las ${enLista.size}`;
      btnM.style.display=enLista.size?'':'none';
    }
  }
  window.planillaEtiqSel=function(sh,on,el){
    if(!sh)return;
    if(on)selEtiq.add(String(sh));else selEtiq.delete(String(sh));
    // todas las filas del mismo envío quedan iguales
    document.querySelectorAll(`#planillaList input[data-envio="${CSS.escape(String(sh))}"]`).forEach(i=>{i.checked=!!on;const f=i.closest('.stbl-row');if(f)f.classList.toggle('pl-marcada',!!on);});
    botonesEtiq();
  };
  window.planillaEtiqMarcarTodas=function(){
    const enLista=[...new Set(planillaFiltradas().map(r=>r.shipmentId).filter(Boolean))];
    const todas=enLista.length&&enLista.every(sh=>selEtiq.has(sh));
    if(todas)selEtiq.clear();else enLista.forEach(sh=>selEtiq.add(sh));
    API.render();
  };
  window.planillaEtiquetaUna=function(id,btn){
    const r=planillaData.concat(listasData).find(x=>x.id===id);if(!r||!r.shipmentId)return;
    planillaEtiquetas([r.shipmentId],btn);
  };
  window.planillaEtiquetasLote=async function(btn){
    const marcadas=selEtiq.size>0;
    const ships=marcadas?[...selEtiq]:[...new Set(planillaFiltradas().map(r=>r.shipmentId).filter(Boolean))];
    if(!ships.length){showToast('No hay ventas con envío de MeLi en la lista','err');return;}
    if(!confirm(`¿Imprimir ${ships.length} etiqueta${ships.length===1?'':'s'} de MeLi en la Zebra${esEstacion()?'':' del Local'}?\n\n${marcadas?'Son las que marcaste.':'Son las de la lista como está filtrada ahora (para elegir algunas, marcalas con el cuadradito 🏷️).'} Después pasan a "Listas para despachar".`))return;
    const ok=await planillaEtiquetas(ships,btn);
    if(ok&&marcadas){selEtiq.clear();API.render();}
  };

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
    const marca=r.shipmentId?` <label class="pl-copiar pl-etiq-sel" title="Marcar para imprimir varias juntas"><input type="checkbox" data-envio="${r.shipmentId}" ${selEtiq.has(String(r.shipmentId))?'checked':''} onchange="planillaEtiqSel('${r.shipmentId}',this.checked)"></label>`:'';
    const btnEt=r.shipmentId?` <button type="button" class="pl-copiar pl-etiq" onclick="planillaEtiquetaUna('${r.id}',this)" title="Imprimir la etiqueta de MeLi en la Zebra">🏷️ ${etiqYaImpresa(r)?'Reimprimir':'Imprimir'}</button>`:'';
    return `<div style="font-size:.7rem;margin-top:2px;">${etiqueta}${marca}${btnEt}</div>${linea}${planillaDestinoHTML(r)}`;
  }
  // Dirección de entrega (solo Flex), como en "Datos del envío" del detalle de la venta. Tocándola abre el mapa.
  const escP=x=>String(x==null?'':x).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  // Copia solo calle y número (para pegarlo en la app del cadete, el mapa, un mensaje...)
  // Texto para pegar en WhatsApp (al cadete), igual que se ve en la Planilla. *…* = negrita en WhatsApp.
  // Tipo de producto a partir del título de MeLi ("Zapatilla Asics…" → Zapatilla), para el mensaje al cadete
  const TIPOS_PRODUCTO=[
    [/\bzapatill/,'Zapatilla'],[/\bbotin|\bbotines/,'Botín'],[/\bpelota/,'Pelota'],[/\bojota/,'Ojota'],[/\bsandalia/,'Sandalia'],
    [/\bchancla/,'Chancla'],[/\bbota\b|\bbotas\b/,'Bota'],[/\bmedia\b|\bmedias\b|\bsoquete/,'Medias'],[/\bremera/,'Remera'],
    [/\bcamiseta/,'Camiseta'],[/\bmusculosa/,'Musculosa'],[/\bbuzo/,'Buzo'],[/\bcampera/,'Campera'],[/\bchaleco/,'Chaleco'],
    [/\bshort/,'Short'],[/\bbermuda/,'Bermuda'],[/\bcalza/,'Calza'],[/\bpantalon|\bjogging|\bjogger/,'Pantalón'],[/\bpollera|\bfalda/,'Pollera'],
    [/\btop\b|\bcorpiño|\bcorpino/,'Top'],[/\bmochila/,'Mochila'],[/\bbolso|\braquetero|\bpaletero/,'Bolso'],[/\bgorra|\bvisera/,'Gorra'],
    [/\bgorro/,'Gorro'],[/\braqueta/,'Raqueta'],[/\bpaleta/,'Paleta'],[/\bcanillera/,'Canilleras'],[/\bguante/,'Guantes'],
    [/\bbotella|\bbotell[oó]n|\bvaso\b/,'Botella'],[/\bgrip\b|\bovergrip|\bcubre ?grip/,'Grip'],[/\bencordado|\bcuerda/,'Encordado'],
    [/\bmuñequera|\bmunequera|\bvincha|\bcintillo/,'Muñequera'],[/\bplantilla/,'Plantillas'],[/\bcordon/,'Cordones'],[/\binflador/,'Inflador'],
    [/\bmalla/,'Malla'],[/\bsueco|\bcrocs?\b|\bcrocband/,'Sueco'],[/\bhavaianas|\bhawaianas|\bchinela/,'Ojota'],[/\brompeviento/,'Rompeviento'],
    [/\bchomba/,'Chomba'],[/\bpalo\b|\bpalos\b/,'Palo'],[/\bantiparra/,'Antiparras'],[/\brodillera/,'Rodillera'],[/\baleta/,'Aletas'],
    [/\bpechera/,'Pechera'],[/\bsudadera/,'Sudadera'],[/\bpancha/,'Pancha'],[/\btraje de ba/,'Traje de baño'],[/\bboxer/,'Boxer'],
    [/\bcapri\b/,'Calza'],[/\bconjunto/,'Conjunto'],[/\bbocha/,'Bocha'],[/\breloj/,'Reloj'],[/\btermo\b/,'Termo'],
  ];
  function planillaTipoProducto(titulo){
    const t=String(titulo||'').toLowerCase();
    if(!t.trim())return '';
    let mejor=null;
    for(const [re,nombre] of TIPOS_PRODUCTO){const m=t.match(re);if(m&&(!mejor||m.index<mejor.i))mejor={i:m.index,nombre};}
    if(mejor)return mejor.nombre;
    const w=String(titulo).trim().split(/\s+/)[0]||'';
    return w?w[0].toUpperCase()+w.slice(1).toLowerCase():'';
  }
  // Todos los productos del mismo envío: "Zapatilla", "Zapatilla x2", "Zapatilla + Medias"
  function planillaTiposEnvio(r){
    const filas=r.shipmentId?planillaData.concat(listasData).filter(x=>x.shipmentId===r.shipmentId):[r];
    const vistos=new Set(),cant={},orden=[];
    filas.forEach(x=>{if(vistos.has(x.id))return;vistos.add(x.id);const t=planillaTipoProducto(x.titulo);if(!t)return;if(!(t in cant)){cant[t]=0;orden.push(t);}cant[t]+=Number(x.unidades)||1;});
    return orden.map(t=>cant[t]>1?`${t} x${cant[t]}`:t).join(' + ');
  }
  function planillaTextoDestino(a,tipo){
    const zona=[a.barrio&&a.barrio!==a.ciudad?a.barrio:'',a.ciudad,a.cp?'CP '+a.cp:''].filter(Boolean).join(', ');
    const lineas=[];
    if(a.calle||zona)lineas.push(`📍 ${a.calle?`*${String(a.calle).replace(/\*/g,'')}*`:''}${a.calle&&zona?' · ':''}${zona}`);
    if(tipo)lineas.push(`📦 Producto: ${tipo}`);
    if(a.referencia)lineas.push(`📝 Referencia: ${a.referencia}`);
    if(a.recibe)lineas.push(`👤 Recibe: ${a.recibe}`);
    return lineas.join('\n');
  }
  window.planillaCopiarCalle=async function(id,btn){
    const r=planillaData.concat(listasData).find(x=>x.id===id);
    const a=r&&r.despacho&&r.despacho.destino;
    const txt=a?planillaTextoDestino(a,planillaTiposEnvio(r)):'';
    if(!txt)return;
    let ok=false;
    try{await navigator.clipboard.writeText(txt);ok=true;}catch(e){
      try{const ta=document.createElement('textarea');ta.value=txt;ta.setAttribute('readonly','');ta.style.cssText='position:fixed;top:0;left:0;opacity:0;';document.body.appendChild(ta);ta.select();ta.setSelectionRange(0,txt.length);ok=document.execCommand('copy');ta.remove();}catch(e2){ok=false;}
    }
    if(ok){
      showToast('📋 Copiado: '+(a.calle||'dirección'),'ok');
      // queda marcado como copiado (en todos los aparatos); se puede volver a copiar las veces que haga falta
      if(!r.copiado){r.copiado=true;API.guardar();}
      if(btn){btn.textContent='✅ Copiado';btn.classList.add('pl-copiado');btn.title='Ya se copió. Tocá para copiar de nuevo';}
    }
    else showToast('No se pudo copiar','err');
  };
  function planillaDestinoHTML(r){
    const d=r.despacho,a=d&&d.logistic_type==='self_service'&&d.destino;
    if(!a)return '';
    const zona=[a.barrio&&a.barrio!==a.ciudad?a.barrio:'',a.ciudad,a.cp?'CP '+a.cp:''].filter(Boolean).join(', ');
    const q=a.lat!=null&&a.lon!=null?`${a.lat},${a.lon}`:[a.calle,a.ciudad,a.provincia,'Argentina'].filter(Boolean).join(', ');
    const mapa=`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}`;
    const copiar=!a.calle?'':r.copiado?`<button type="button" class="pl-copiar pl-copiado" onclick="planillaCopiarCalle('${r.id}',this)" title="Ya se copió. Tocá para copiar de nuevo">✅ Copiado</button>`
      :`<button type="button" class="pl-copiar" onclick="planillaCopiarCalle('${r.id}',this)" title="Copiar la dirección para mandarla por WhatsApp">📋 Copiar</button>`;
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
    planillaPoblarDepFiltro();planillaPoblarEstantes();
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
    if(btnImp){const t=planillaFiltroTxt();const re=filtered.length&&filtered.every(r=>r.impPlanilla);btnImp.textContent=`🖨️ ${re?'Reimprimir':'Imprimir'}`+(t?` · ${t}`:'')+` (${filtered.length})`;btnImp.title=re?'Esta lista ya se imprimió. Tocá para imprimirla de nuevo':'';}
    botonesEtiq(filtered);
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
      <div class="stbl-row${r.shipmentId&&selEtiq.has(String(r.shipmentId))?' pl-marcada':''}" style="grid-template-columns:50px 110px 1fr 160px 120px 50px;min-width:690px;${r.checked?'opacity:.45;':''}">
        <div class="rqty" style="border-right:1px solid var(--border);">${r.checked?'✅':r.unidades}</div>
        <div class="rsku" style="border-right:1px solid var(--border);${r.checked?'text-decoration:line-through;':''}">${r.sku||'<span style="color:var(--warn,#c77d00);font-family:inherit;" title="La publicación de MeLi no tiene SKU cargado">Sin SKU</span>'}${planillaColor(r.variante)?`<div class="pl-color">🎨 ${esc(planillaColor(r.variante))}</div>`:''}</div>
        <div style="border-right:1px solid var(--border);display:flex;gap:8px;align-items:flex-start;min-width:0;">
          ${planillaFotoHTML(r)}
          <div style="min-width:0;${r.checked?'text-decoration:line-through;':''}">
          <div class="rname">${r.titulo||'—'}</div>
          ${planillaSinColor(r.variante)?`<div class="rsku">${planillaVarianteHTML(r.variante)}</div>`:''}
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
    const filas=data.map(r=>`<tr class="${r.checked?'ok':''}"><td class="c">${r.checked?'☑':'☐'}</td><td class="q">${esc(r.unidades)}</td><td class="m">${esc(r.sku)}${planillaColor(r.variante)?`<div class="col">${esc(planillaColor(r.variante))}</div>`:''}</td><td>${esc(r.titulo||'—')}${planillaSinColor(r.variante)?`<div class="v">${esc(typeof r.variante==='string'?planillaSinColor(r.variante):JSON.stringify(r.variante))}</div>`:''}</td><td>${esc(r.deposito)}</td><td class="s">${esc(r.sector)}</td></tr>`).join('');
    const win=window.open('','_blank');
    if(!win){showToast('El navegador bloqueó la ventana de impresión','err');return;}
    // las filas impresas quedan marcadas: el botón pasa a "Reimprimir" (como en MeLi) en todos los aparatos
    if(data.some(r=>!r.impPlanilla)){data.forEach(r=>{r.impPlanilla=true;});API.guardar();setTimeout(()=>API.render(),0);}
    win.document.write(`<!DOCTYPE html><html lang="es"><head><meta charset="UTF-8"><title>Planilla de búsqueda — Todo Tenis & Running</title><style>
    body{font-family:Arial,sans-serif;margin:20px;color:#111;}h1{font-size:19px;margin:0 0 3px;}.sub{font-size:12px;color:#555;margin-bottom:12px;}
    table{width:100%;border-collapse:collapse;font-size:12px;}th{background:#111;color:#fff;padding:6px 7px;text-align:left;}td{padding:6px 7px;border-bottom:1px solid #ccc;vertical-align:top;}
    .c{width:24px;text-align:center;font-size:16px;}.q{width:40px;text-align:center;font-weight:700;font-size:14px;}.m{font-family:monospace;font-size:11px;width:110px;}.s{font-weight:700;width:120px;}.v{font-size:11px;color:#555;}.col{font-family:Arial,sans-serif;font-size:11px;font-weight:700;margin-top:2px;}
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
    API.filtradas = planillaFiltradas; API.ordenar = planillaOrdenar; API.cargarFotos = planillaCargarFotos; API.cargarDespachos = planillaCargarDespachos; API.etiquetas = planillaEtiquetas; API.seleccion = () => [...selEtiq]; API.color = planillaColor; API.tipo = planillaTipoProducto; API.sinColor = planillaSinColor; API.escucharEstacion = escucharEstacion; API.pararEstacion = () => { pararEstacion(); if (unsubEstInfo) { unsubEstInfo(); unsubEstInfo = null; } }; API.setEquipos = e => { equipos = e; pintarEstacion(); }; API.pintarEstacion = pintarEstacion; API.procesarCola = procesarCola; API.setCola = c => { ultimaCola = c; };
  }

  window.Planilla = {
    iniciar(deps) { D = deps; if (!montado) { montado = true; montar(); } if (escucharPendiente) escuchar(); },
    escuchar, render: () => API.render && API.render(),
    pintarEstacion: () => { if (API.pintarEstacion) API.pintarEstacion(); },
    detenerEstacion: () => { if (API.pararEstacion) API.pararEstacion(); },
    listas: () => listasData,
    despachadas: () => despachadasData,
    // Al abrir la pestaña: se refresca solo, pero no más de una vez por minuto (cada refresco son 3-4 consultas a MeLi)
    refrescar(forzar) { if (!API.actualizar || !D || !D.usuario()) return; if (!forzar && Date.now() - ultimaAct < 60000) return; API.actualizar({ auto: true }); },
    _test: { cargarFotos: () => API.cargarFotos(), cargarDespachos: () => API.cargarDespachos(), etiquetas: (ships) => API.etiquetas(ships), get seleccion() { return API.seleccion(); }, color: v => API.color(v), tipo: t => API.tipo(t), sinColor: v => API.sinColor(v), escucharEstacion: () => API.escucharEstacion(), procesarCola: (c) => { API.setCola(c); return API.procesarCola(); }, guardarCon(f) { API.guardar = f; }, get listas() { return listasData; }, set listas(v) { listasData = v; }, get despachadas() { return despachadasData; }, set despachadas(v) { despachadasData = v; }, get data() { return planillaData; }, set data(v) { planillaData = v; }, filtradas: (...a) => API.filtradas(...a), ordenar: (...a) => API.ordenar(...a) },
  };
})();
