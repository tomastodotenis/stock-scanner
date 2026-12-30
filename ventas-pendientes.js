// Ventas de MeLi que NO se pudieron descontar del stock de la app (el Worker las guarda en ventasMeli/{orden}
// con items[].estado = 'sin_stock_en_app'). Pasa cuando algo se vende antes de cargarlo en la app (o si el
// Worker no pudo leer el stock). Al escanear una ENTRADA de ese producto, la app avisa para no cargar de más
// y ofrece descontarlas. Lo que se resuelve queda marcado en ventasMeli/{orden}.resuelta (no vuelve a avisar).
// Módulo aislado: lo que necesita de index.html llega por iniciar({...}).
(function () {
  'use strict';
  const DIAS = 21;                 // ventas de las últimas 3 semanas
  const LS = 'ss_vpend1';          // cache local (para no releer todo cada vez que se abre la app)
  let H = null, pend = {}, ultima = '', unsub = null, cargando = null;

  const up = s => String(s || '').trim().toUpperCase();
  function guardarCache() { try { localStorage.setItem(LS, JSON.stringify({ ultima, pend })); } catch (e) { } }
  function leerCache() {
    try {
      const c = JSON.parse(localStorage.getItem(LS) || 'null');
      if (c && c.pend) { pend = c.pend; ultima = c.ultima || ''; }
    } catch (e) { }
    // lo que ya quedó viejo se descarta
    const corte = new Date(Date.now() - DIAS * 864e5).toISOString();
    Object.keys(pend).forEach(id => { if ((pend[id].fecha || '') < corte) delete pend[id]; });
  }
  // Una venta (doc de ventasMeli) → lo que hay que recordar de ella (o null si no hay nada pendiente)
  function deDoc(id, x) {
    if (!x || x.revertida || x.aplicado === false) return null;
    const res = x.resueltos || {};
    const items = (x.items || []).filter(i => i && i.estado === 'sin_stock_en_app' && i.sku && !res[up(i.sku)]).map(i => ({ sku: up(i.sku), qty: +i.qty || 1 }));
    if (!items.length) return null;
    return { id: String(x.orderId || id), fecha: x.fecha || '', depId: x.depId || '', items };
  }
  function aplicar(docs) {
    docs.forEach(d => {
      const x = d.data ? d.data() : d;
      const v = deDoc(d.id, x);
      if (v) pend[v.id] = v; else delete pend[String(x.orderId || d.id)];
      if ((x.fecha || '') > ultima) ultima = x.fecha;
    });
    guardarCache();
  }
  async function cargar() {
    const { db, collection, query, where, getDocs, onSnapshot } = H.fb();
    const corte = new Date(Date.now() - DIAS * 864e5).toISOString();
    const desde = ultima && ultima > corte ? ultima : corte;
    const s = await getDocs(query(collection(db, 'ventasMeli'), where('fecha', '>=', desde)));
    aplicar(s.docs);
    // las que entren de acá en adelante, en vivo
    if (unsub) try { unsub(); } catch (e) { }
    unsub = onSnapshot(query(collection(db, 'ventasMeli'), where('fecha', '>=', new Date().toISOString())), sn => aplicar(sn.docs), () => { });
  }
  function iniciar(deps) {
    H = deps; leerCache(); renderNotas();
    cargando = cargar().catch(e => { console.error('ventas pendientes', e); if (H.logError) H.logError('ventas-pendientes', e && e.message); });
  }
  function detener() { if (unsub) try { unsub(); } catch (e) { } unsub = null; }

  // Ventas pendientes de este producto en este depósito
  function de(entry, key, depId) {
    const skus = new Set([up(entry && entry.sku), up(key)].filter(Boolean));
    const cat = H.catalog() || {};
    const out = [];
    Object.values(pend).forEach(v => {
      if (v.depId && depId && v.depId !== depId) return;
      v.items.forEach(i => {
        const e = cat[i.sku] || cat[i.sku.toLowerCase()];
        if (skus.has(i.sku) || (e && e.canonical === key)) out.push({ orden: v.id, fecha: v.fecha, qty: i.qty, sku: i.sku });
      });
    });
    return out.sort((a, b) => a.fecha.localeCompare(b.fecha));
  }
  // ── Notas: los avisos que aparecieron al escanear y todavía no se resolvieron (quedan guardados en este aparato
  // hasta que alguien elija "Descontar" o "Ya lo tuve en cuenta"; así se puede seguir cargando y revisar después) ──
  const LS_NOTAS = 'ss_vpend_notas1';
  let notas = [];
  try { notas = JSON.parse(localStorage.getItem(LS_NOTAS) || '[]') || []; } catch (e) { notas = []; }
  const guardarNotas = () => { try { localStorage.setItem(LS_NOTAS, JSON.stringify(notas)); } catch (e) { } };
  const idVenta = v => v.orden + '|' + v.sku;
  function anotar(entry, key, depId, lista) {
    let n = notas.find(x => x.key === key && x.depId === depId);
    if (!n) { n = { key, depId, entry: { name: entry.name || '', talle: entry.talle || '', sku: entry.sku || '', canonical: entry.canonical || key }, lista: [], cuando: new Date().toISOString() }; notas.push(n); }
    const ya = new Set(n.lista.map(idVenta));
    lista.forEach(v => { if (!ya.has(idVenta(v))) n.lista.push({ orden: v.orden, fecha: v.fecha, qty: v.qty, sku: v.sku }); });
    guardarNotas(); renderNotas();
  }
  function sacarDeNotas(lista) {
    const fuera = new Set(lista.map(idVenta));
    notas.forEach(n => { n.lista = n.lista.filter(v => !fuera.has(idVenta(v))); });
    notas = notas.filter(n => n.lista.length);
    guardarNotas(); renderNotas();
  }
  // Se vuelve a mirar en la base, justo antes de tocar el stock, cuáles siguen sin resolver (otro aparato pudo hacerlo)
  async function siguePendiente(lista) {
    const { db, doc, getDoc } = H.fb();
    const ok = await Promise.all(lista.map(v => getDoc(doc(db, 'ventasMeli', v.orden)).then(s => {
      const d = s.exists() ? deDoc(s.id, s.data()) : null;
      if (d) pend[v.orden] = d; else delete pend[v.orden];
      return !!(d && d.items.some(i => i.sku === v.sku));
    })));
    guardarCache();
    return lista.filter((v, i) => ok[i]);
  }
  // Lo que hacen los dos botones (en el aviso del escaneo y en las notas): un solo camino, sin descontar dos veces
  const enCurso = new Set();
  async function resolver(key, entry, depId, lista, accion) {
    const ids = lista.map(idVenta);
    if (ids.some(i => enCurso.has(i))) return 'ocupado';
    ids.forEach(i => enCurso.add(i));
    try {
      const vigentes = await siguePendiente(lista);
      const resueltasAntes = lista.filter(v => !vigentes.includes(v));
      if (resueltasAntes.length) sacarDeNotas(resueltasAntes);
      if (!vigentes.length) { H.toast('Ya estaba resuelta (desde otro aparato): no se tocó el stock', 'ok'); return 'ya'; }
      const n = vigentes.reduce((a, v) => a + v.qty, 0);
      if (accion === 'descontar') {
        const hay = H.stockEn(depId, key), saca = Math.min(hay, n);
        if (saca > 0) H.descontar(key, entry, depId, saca, vigentes);
        if (saca < n) H.toast(`Se descontaron ${saca} (no había más cargado)`, 'err'); else H.toast(`➖ Descontadas ${saca} ventas de MeLi`, 'ok');
      } else H.toast('Listo, no te lo vuelvo a avisar', 'ok');
      await marcar(vigentes, accion === 'descontar' ? 'descontada' : 'ignorada', key);
      sacarDeNotas(vigentes);
      return 'ok';
    } finally { ids.forEach(i => enCurso.delete(i)); }
  }
  function renderNotas() {
    const card = document.getElementById('vpNotasCard'), box = document.getElementById('vpNotas');
    if (!card || !box || !H) return;
    const total = notas.reduce((a, n) => a + n.lista.reduce((b, v) => b + v.qty, 0), 0);
    card.style.display = notas.length ? '' : 'none';
    const tit = document.getElementById('vpNotasTit');
    if (tit) tit.textContent = `📝 Ventas de MeLi sin descontar para revisar (${total})`;
    box.innerHTML = notas.map((n, i) => {
      const u = n.lista.reduce((a, v) => a + v.qty, 0), hay = H.stockEn(n.depId, n.key);
      return `<div class="vpn-fila" data-i="${i}" style="padding:9px 0;border-top:1px solid var(--border);font-size:.8rem;">
        <div style="font-weight:700;">${H.esc(n.entry.name || n.key)}${n.entry.talle ? ' · T' + H.esc(n.entry.talle) : ''}</div>
        <div style="color:var(--muted);font-size:.72rem;">${H.esc(n.entry.sku || '')} · hoy en la app: ${hay} · ${u === 1 ? '1 venta' : u + ' unidades vendidas'} sin descontar</div>
        <div style="margin-top:3px;">${n.lista.map(v => `• ${H.esc(fechaTxt(v.fecha))} · orden ${H.esc(v.orden)}${v.qty > 1 ? ' · ' + v.qty + ' u.' : ''}`).join('<br>')}</div>
        <div style="display:flex;gap:8px;margin-top:7px;flex-wrap:wrap;">
          <button type="button" class="btn btn-danger btn-sm" data-vpn="descontar">➖ Descontar ${u}</button>
          <button type="button" class="btn btn-ghost btn-sm" data-vpn="ignorar">Ya lo tuve en cuenta</button>
        </div></div>`;
    }).join('');
    if (!box._vpn) {
      box._vpn = true;
      box.addEventListener('click', async e => {
        const b = e.target.closest('[data-vpn]'); if (!b) return;
        const fila = b.closest('.vpn-fila'), n = notas[+fila.dataset.i]; if (!n) return;
        fila.querySelectorAll('button').forEach(x => { x.disabled = true; });
        try { await resolver(n.key, n.entry, n.depId, n.lista.slice(), b.dataset.vpn); }
        catch (err) { H.toast('No se pudo: ' + (err.message || err), 'err'); }
        renderNotas();
      });
    }
  }

  const fechaTxt = iso => { try { return new Date(iso).toLocaleString('es-AR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }); } catch (e) { return iso; } };

  // Después de escanear una ENTRADA: si el producto tiene ventas sin descontar, avisa en el recuadro del escaneo
  async function revisar(entry, key, depId, caja) {
    if (!H) return;
    try { if (cargando) await cargando; } catch (e) { }
    let lista = de(entry, key, depId);
    if (!lista.length || !caja) return;
    // se confirma con la base que sigan pendientes (otro aparato pudo resolverlas recién)
    try {
      const { db, doc, getDoc } = H.fb();
      const ok = await Promise.all(lista.map(v => getDoc(doc(db, 'ventasMeli', v.orden)).then(s => {
        const d = s.exists() ? deDoc(s.id, s.data()) : null;
        if (d) pend[v.orden] = d; else delete pend[v.orden];
        return !!(d && d.items.some(i => i.sku === v.sku));
      }).catch(() => true)));
      lista = lista.filter((v, i) => ok[i]); guardarCache();
    } catch (e) { }
    if (!lista.length) return;
    const n = lista.reduce((a, v) => a + v.qty, 0);
    const id = 'vp_' + Date.now();
    const div = document.createElement('div');
    div.id = id; div.className = 'vpend-aviso';
    div.style.cssText = 'margin-top:10px;padding:10px 11px;border-radius:9px;background:rgba(239,68,68,.12);border:1px solid rgba(239,68,68,.55);font-size:.8rem;';
    div.innerHTML = `<div style="font-weight:700;color:var(--danger);margin-bottom:4px;">⚠️ Ojo: ${n === 1 ? 'hay 1 venta' : 'hay ' + n + ' unidades vendidas'} de MeLi de este producto que no se ${n === 1 ? 'descontó' : 'descontaron'}</div>
      <div style="color:var(--text);">${lista.map(v => `• ${H.esc(fechaTxt(v.fecha))} · orden ${H.esc(v.orden)}${v.qty > 1 ? ' · ' + v.qty + ' u.' : ''}`).join('<br>')}</div>
      <div style="color:var(--muted);margin-top:4px;">Se vendió antes de que estuviera cargado en la app. Si lo vendido todavía no salió del depósito, no lo cuentes, o descontalo acá.</div>
      <div style="display:flex;gap:8px;margin-top:8px;flex-wrap:wrap;">
        <button type="button" class="btn btn-danger btn-sm" data-vp="descontar">➖ Descontar ${n} (ya ${n === 1 ? 'está vendida' : 'están vendidas'})</button>
        <button type="button" class="btn btn-ghost btn-sm" data-vp="ignorar">Ya lo tuve en cuenta</button>
      </div>`;
    caja.appendChild(div);
    if (H.beep) H.beep();
    anotar(entry, key, depId, lista); // queda como nota aunque se siga escaneando
    div.addEventListener('click', async e => {
      const b = e.target.closest('[data-vp]'); if (!b) return;
      div.querySelectorAll('button').forEach(x => { x.disabled = true; });
      const accion = b.dataset.vp;
      try {
        const r = await resolver(key, entry, depId, lista, accion);
        if (r === 'ocupado') { div.querySelectorAll('button').forEach(x => { x.disabled = false; }); return; }
        div.innerHTML = `<div style="color:var(--muted);">${r === 'ya' ? '✅ Ya estaba resuelta desde otro aparato.' : accion === 'descontar' ? '✅ Ventas descontadas del stock.' : '✅ Marcadas como tenidas en cuenta.'}</div>`;
      } catch (err) {
        H.toast('No se pudo: ' + (err.message || err), 'err');
        div.querySelectorAll('button').forEach(x => { x.disabled = false; });
      }
    });
  }
  async function marcar(lista, accion, key) {
    const { db, doc, setDoc } = H.fb();
    const quien = H.nombreYo(), cuando = new Date().toISOString();
    await Promise.all(lista.map(v => setDoc(doc(db, 'ventasMeli', v.orden), { resueltos: { [v.sku]: { accion, por: quien, fecha: cuando, key } } }, { merge: true })));
    lista.forEach(v => {
      const p = pend[v.orden]; if (!p) return;
      p.items = p.items.filter(i => i.sku !== v.sku);
      if (!p.items.length) delete pend[v.orden];
    });
    guardarCache();
  }

  window.VentasPend = { iniciar, detener, revisar, renderNotas, _test: { get notas() { return notas; }, de, aplicar, deDoc, get pend() { return pend; }, set pend(v) { pend = v; }, cargando: () => cargando } };
})();
