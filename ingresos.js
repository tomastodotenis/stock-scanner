// Ingresos de mercadería: Compras carga la factura (proveedor, transporte, productos, talles y cantidades) y
// Depósito controla lo que llegó. Cualquiera de los dos reparte entre depósitos viendo el stock actual.
// NO toca el stock: la mercadería entra al stock cuando se escanea en los sectores, como siempre.
// Datos: colección `ingresos` (un documento por ingreso) y `config/ingresos_listas` (proveedores y transportes).
// Módulo aislado: lo que necesita de la app se lo pasa index.html en `iniciar`.
(function () {
  'use strict';
  let H = null;
  let lista = [], listas = { proveedores: [], transportes: [] };
  let escuchando = false, cargado = false, errorCarga = '';
  let abrirAlCargar = '', pend = [], desuscribir = [], marcadoControl = null, panelAvisos = false, misAvisos = null;
  let vista = 'lista';          // lista | editar | controlar | ver
  let actual = null;            // ingreso abierto (copia de trabajo)
  let filtro = 'pendiente', busqueda = '';
  let buscarEn = null, buscarTxt = '', guardando = false;
  let idxCache = null, idxDe = null, idxN = -1;
  let archivoNuevo = null, lectura = null, leyendo = false; // factura adjunta (todavía sin guardar) y lo que se leyó de ella

  const esc = s => H.esc(s);
  const toast = (m, t) => H.toast(m, t);
  const el = id => document.getElementById(id);
  const hoyISO = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
  const nuevoId = p => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const ent = v => { const n = parseInt(String(v == null ? '' : v).trim(), 10); return Number.isFinite(n) && n > 0 ? Math.min(n, 99999) : 0; };
  const norm = s => String(s == null ? '' : s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim();
  const fechaAR = f => { if (!f) return ''; const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(f); return m ? `${m[3]}/${m[2]}/${m[1]}` : String(f); };
  const fechaHoraAR = f => { try { return new Date(f).toLocaleString('es-AR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }); } catch (e) { return ''; } };

  // ── Depósitos y stock ──
  function deps() { const d = H.depositos() || {}; return Object.keys(d).sort(); }
  function nomDep(id) { const d = (H.depositos() || {})[id]; return (d && d.nombre) || id; }
  function corto(id) { return nomDep(id).replace(/^dep[oó]sito\s+/i, ''); }
  function hoyEn(depId, key) { return key ? (H.stockEn(depId, key) || 0) : 0; }

  // ── Talles: orden natural (números, 7M = 7.5, rangos, letras, con prefijo) ──
  function talleClave(t) {
    const x = String(t).trim().toUpperCase().replace(/\s+/g, ' ');
    let m;
    if ((m = x.match(/^(\d+(?:[.,]\d+)?)(M?)$/))) return [0, parseFloat(m[1].replace(',', '.')) + (m[2] ? 0.5 : 0), 0, x];
    if ((m = x.match(/^(\d+(?:[.,]\d+)?)\s*[/-]\s*(\d+(?:[.,]\d+)?)$/))) return [1, parseFloat(m[1].replace(',', '.')), parseFloat(m[2].replace(',', '.')), x];
    const L = ['XXS', '2XS', 'XS', 'XS-S', 'S', 'S-M', 'M', 'M-L', 'MD', 'L', 'LG', 'L-XL', 'XL', 'XL-2XL', 'XXL', '2XL', '3XL', '4XL', '5XL'];
    const i = L.indexOf(x); if (i >= 0) return [2, i, 0, x];
    if ((m = x.match(/^([A-Z]+)\s*(\d+(?:[.,]\d+)?)$/))) return [3, parseFloat(m[2].replace(',', '.')), 0, m[1]];
    return [4, 0, 0, x];
  }
  function talleCmp(a, b) {
    const A = talleClave(a), B = talleClave(b);
    for (let i = 0; i < 3; i++) if (A[i] !== B[i]) return A[i] - B[i];
    return String(A[3]).localeCompare(String(B[3]), 'es');
  }
  // "38 39 40", "38,39", "38-42" (rango de enteros), "S M L"
  function parsearTalles(txt) {
    const out = [];
    String(txt || '').split(/[\s,;]+/).map(s => s.trim()).filter(Boolean).forEach(p => {
      const m = /^(\d{1,2})-(\d{1,2})$/.exec(p);
      if (m && +m[2] > +m[1] && +m[2] - +m[1] <= 30) { for (let n = +m[1]; n <= +m[2]; n++) out.push(String(n)); }
      else out.push(p.toUpperCase());
    });
    return [...new Set(out)];
  }

  // ── Catálogo: productos agrupados por nombre (cada talle es una variante) ──
  function indice() {
    const cat = H.catalog() || {}, n = Object.keys(cat).length;
    if (idxCache && idxDe === cat && idxN === n) return idxCache;
    const grupos = new Map(), vistos = new Set();
    Object.values(cat).forEach(e => {
      if (!e || !e.name || !e.canonical || vistos.has(e.canonical)) return;
      vistos.add(e.canonical);
      let g = grupos.get(e.name);
      if (!g) { g = { nombre: e.name, n: norm(e.name), codigos: '', vars: [] }; grupos.set(e.name, g); }
      g.vars.push({ talle: e.talle || '', key: e.canonical, sku: e.sku || '' });
      g.codigos += ' ' + norm(e.sku) + ' ' + norm(e.barcode);
    });
    idxCache = [...grupos.values()]; idxDe = cat; idxN = n;
    return idxCache;
  }
  function buscarProductos(q, max = 20) {
    const t = norm(q); if (t.length < 2) return [];
    const palabras = t.split(' ');
    const r = [];
    for (const g of indice()) {
      if (g.codigos.includes(' ' + t + ' ') || g.codigos.split(' ').includes(t) || palabras.every(p => g.n.includes(p) || g.codigos.includes(p))) {
        r.push(g); if (r.length >= max) break;
      }
    }
    return r;
  }

  // ── Cantidades y reparto ──
  // Cantidad a repartir de un talle: lo que llegó si ya se controló, si no lo esperado.
  function base(t) { return t.recibido != null ? t.recibido : t.esperado; }
  // Todos los depósitos menos el último se cargan a mano; el último recibe lo que sobra (nunca negativo).
  function repartir(t) {
    const ds = deps(), b = base(t), r = {};
    if (!ds.length) return r;
    let resto = b;
    ds.slice(0, -1).forEach(d => { const v = Math.min(ent((t.reparto || {})[d]), resto); r[d] = v; resto -= v; });
    r[ds[ds.length - 1]] = resto;
    t.reparto = r;
    return r;
  }
  function totales(ing) {
    let esp = 0, rec = 0, hayRec = false;
    (ing.items || []).forEach(it => (it.talles || []).forEach(t => { esp += t.esperado || 0; if (t.recibido != null) { hayRec = true; rec += t.recibido; } }));
    return { esperado: esp, recibido: hayRec ? rec : null };
  }
  function conDiferencias(ing) { return (ing.items || []).some(it => (it.talles || []).some(t => t.recibido != null && t.recibido !== t.esperado)); }
  function estadoTxt(ing) { return ing.estado === 'controlado' ? (ing.conDif ? '⚠️ Controlado con diferencias' : '✅ Controlado OK') : '⏳ Pendiente de control'; }

  // ── Firestore ──
  const miUid = () => { try { const u = H.user && H.user(); return u ? u.uid : ''; } catch (e) { return ''; } };
  // Contador de pendientes: escucha solo los ingresos pendientes (pocas lecturas) y lo muestra en la pestaña
  // ("📥 Ingresos (3)"); el menú lo suma también al grupo Depósito. Solo en aparatos que tienen la pestaña.
  function escucharPendientes() {
    if (desuscribir.length) return;
    const f = H.fb(); if (!f || !f.db || !miUid()) return;
    if (H.puede && !H.puede()) return;
    const { db, collection, query, where, onSnapshot } = f;
    desuscribir.push(onSnapshot(query(collection(db, 'ingresos'), where('estado', '==', 'pendiente')), sn => {
      pend = sn.docs.map(d => ({ ...d.data(), id: d.id }));
      actualizarContador();
    }, e => console.error('ingresos pendientes', e)));
  }
  function actualizarContador() {
    const t = document.querySelector('.tab[data-tab="ingresos"]'); if (!t) return;
    const n = pend.length, txt = '📥 Ingresos' + (n ? ` (${n})` : '');
    if (t.textContent !== txt) t.textContent = txt;
  }
  function detener() {
    desuscribir.forEach(f => { try { f(); } catch (e) {} }); desuscribir = [];
    escuchando = false; cargado = false; lista = []; pend = []; actual = null; vista = 'lista'; misAvisos = null; panelAvisos = false;
    actualizarContador();
  }
  function escuchar() {
    escucharPendientes();
    if (escuchando) return;
    const f = H.fb(); if (!f || !f.db) return;
    escuchando = true;
    const { db, collection, query, orderBy, limit, onSnapshot, doc } = f;
    desuscribir.push(onSnapshot(query(collection(db, 'ingresos'), orderBy('creado', 'desc'), limit(300)), sn => {
      lista = sn.docs.map(d => ({ ...d.data(), id: d.id })); cargado = true; errorCarga = '';
      if (abrirAlCargar) { const id = abrirAlCargar; abrirAlCargar = ''; if (lista.some(x => x.id === id)) { abrir(id); return; } }
      if (vista === 'lista') render();
    }, e => { console.error(e); errorCarga = String(e.code || e.message || e); cargado = true; if (vista === 'lista') render(); }));
    desuscribir.push(onSnapshot(doc(db, 'config', 'ingresos_listas'), sn => {
      const d = sn.exists() ? sn.data() : {};
      listas = { proveedores: Array.isArray(d.proveedores) ? d.proveedores : [], transportes: Array.isArray(d.transportes) ? d.transportes : [] };
      const a = el('ingDlProv'), b = el('ingDlTrans');
      if (a) a.innerHTML = opciones(listas.proveedores); if (b) b.innerHTML = opciones(listas.transportes);
    }, e => console.error(e)));
  }

  // ── Avisos al celu (por el Worker, con el mismo sistema de notificaciones de Mensajes) ──
  // 'nuevo': a quienes pidieron enterarse de cada ingreso. 'diferencias': a quien lo cargó y a quienes lo pidieron.
  async function avisar(id, tipo) {
    try {
      const u = H.user && H.user(); if (!u || !H.worker) return;
      const tk = await u.getIdToken();
      await fetch(H.worker + '/push/ingreso', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + tk }, body: JSON.stringify({ id, tipo }) });
    } catch (e) { console.error('aviso ingreso', e); }
  }
  async function cargarMisAvisos() {
    try { const { db, doc, getDoc } = H.fb(); const d = await getDoc(doc(db, 'perfiles', miUid())); const a = (d.exists() && d.data().avisosIngresos) || {}; misAvisos = { nuevos: !!a.nuevos, diferencias: !!a.diferencias }; }
    catch (e) { console.error(e); misAvisos = { nuevos: false, diferencias: false }; }
  }
  async function guardarMisAvisos() {
    try { const { db, doc, setDoc } = H.fb(); await setDoc(doc(db, 'perfiles', miUid()), { avisosIngresos: misAvisos }, { merge: true }); toast('🔔 Avisos guardados', 'ok'); }
    catch (e) { console.error(e); toast('No se pudieron guardar los avisos', 'err'); }
  }
  function htmlAvisos() {
    if (!misAvisos) return '<div style="font-size:.8rem;color:var(--muted);">Cargando…</div>';
    const chk = (k, t, d) => `<label style="display:flex;gap:8px;align-items:flex-start;font-size:.85rem;cursor:pointer;"><input type="checkbox" data-av="${k}" ${misAvisos[k] ? 'checked' : ''} style="margin-top:3px;"><span><b>${t}</b><br><span style="font-size:.74rem;color:var(--muted);">${d}</span></span></label>`;
    return `<div style="border:1px solid var(--border);border-radius:10px;padding:10px;display:flex;flex-direction:column;gap:8px;">
      ${chk('nuevos', 'Cada vez que se carga un ingreso nuevo', 'Para Depósito: te llega un aviso al celu con la factura y el proveedor.')}
      ${chk('diferencias', 'Cuando un control termina con diferencias', 'Para Compras: faltantes o sobrantes. A quien cargó el ingreso le llega siempre.')}
      <div style="font-size:.72rem;color:var(--muted);">Los avisos llegan a los aparatos de tu usuario que tengan las notificaciones activadas (las mismas de Mensajes).</div></div>`;
  }
  // Marca "En control" la primera vez que alguien carga lo que llegó (una sola escritura), para que no lo agarren dos.
  async function marcarEnControl() {
    if (!actual || actual._nuevo || actual.estado === 'controlado' || marcadoControl === actual.id) return;
    marcadoControl = actual.id;
    const ec = { por: H.nombre(), uid: miUid(), desde: new Date().toISOString() };
    if (actual.enControl && actual.enControl.uid === ec.uid) return;
    actual.enControl = ec;
    try { const { db, doc, setDoc } = H.fb(); await setDoc(doc(db, 'ingresos', actual.id), { enControl: ec }, { merge: true }); }
    catch (e) { console.error('en control', e); }
  }
  function haceCuanto(iso) {
    const ms = Date.now() - new Date(iso).getTime(); if (!(ms >= 0)) return '';
    const min = Math.round(ms / 60000), h = Math.round(ms / 3600000), d = Math.floor(ms / 86400000);
    return min < 60 ? `hace ${min} min` : h < 24 ? `hace ${h} h` : `hace ${d} día${d === 1 ? '' : 's'}`;
  }
  async function guardarDoc(ing) {
    const { db, doc, setDoc } = H.fb();
    const limpio = JSON.parse(JSON.stringify(ing));
    await setDoc(doc(db, 'ingresos', ing.id), limpio);
    const i = lista.findIndex(x => x.id === ing.id); if (i >= 0) lista[i] = limpio; else lista.unshift(limpio);
  }
  async function sumarALista(campo, valor) {
    const v = String(valor || '').trim(); if (!v) return;
    if ((listas[campo] || []).some(x => norm(x) === norm(v))) return;
    try { const { db, doc, setDoc, arrayUnion } = H.fb(); await setDoc(doc(db, 'config', 'ingresos_listas'), { [campo]: arrayUnion(v) }, { merge: true }); listas[campo] = [...(listas[campo] || []), v]; }
    catch (e) { console.error(e); }
  }
  async function quitarDeLista(campo, valor) {
    try { const { db, doc, setDoc, arrayRemove } = H.fb(); await setDoc(doc(db, 'config', 'ingresos_listas'), { [campo]: arrayRemove(valor) }, { merge: true }); listas[campo] = (listas[campo] || []).filter(x => x !== valor); }
    catch (e) { console.error(e); toast('No se pudo quitar', 'err'); }
  }
  function opciones(arr) { return [...arr].sort((a, b) => a.localeCompare(b, 'es')).map(x => `<option value="${esc(x)}"></option>`).join(''); }

  // ── Pantallas ──
  function render() {
    const box = el('ingContent'); if (!box || !H) return;
    escuchar();
    if (vista === 'lista' || !actual) { vista = 'lista'; box.innerHTML = htmlLista(); return; }
    box.innerHTML = htmlIngreso();
  }

  function htmlLista() {
    const n = k => lista.filter(x => (x.estado || 'pendiente') === k).length;
    const q = norm(busqueda);
    const filas = lista.filter(x => filtro === 'todos' || (x.estado || 'pendiente') === filtro)
      .filter(x => !q || norm([x.factura, x.proveedor, x.transporte, ...(x.items || []).map(i => i.nombre)].join(' ')).includes(q));
    // Pendientes: los más viejos arriba (es la lista de trabajo de Depósito). El resto: los más nuevos arriba.
    if (filtro === 'pendiente') filas.sort((a, b) => String(a.creado || '').localeCompare(String(b.creado || '')));
    const chip = (k, t) => `<button class="btn btn-sm ${filtro === k ? 'btn-primary' : 'btn-ghost'}" data-ia="filtro" data-v="${k}">${t}</button>`;
    let cuerpo;
    if (!cargado) cuerpo = '<div class="empty"><div class="icon">⏳</div><p>Cargando ingresos…</p></div>';
    else if (errorCarga) cuerpo = `<div class="empty"><div class="icon">⚠️</div><p>No se pudieron cargar los ingresos.<br><span style="font-size:.72rem;">${esc(errorCarga)}</span></p></div>`;
    else if (!filas.length) cuerpo = `<div class="empty"><div class="icon">📥</div><p>${lista.length ? 'No hay ingresos con ese filtro.' : 'Todavía no hay ingresos cargados.'}</p></div>`;
    else cuerpo = filas.map(x => {
      const tt = totales(x), prods = (x.items || []).length;
      const enCtrl = x.estado !== 'controlado' && x.enControl;
      const col = x.estado === 'controlado' ? (x.conDif ? 'var(--amber-text,#b7791f)' : 'var(--green-text,#2f855a)') : enCtrl ? 'var(--blue-text,#2563eb)' : 'var(--muted)';
      const est = enCtrl ? `🔍 En control · ${esc(x.enControl.por || '')}` : esc(estadoTxt(x));
      const espera = x.estado !== 'controlado' && x.creado ? `<div style="font-size:.68rem;color:var(--muted);font-weight:600;">${esc(haceCuanto(x.creado))}</div>` : '';
      return `<div class="stbl-row" style="grid-template-columns:1fr auto;gap:8px;cursor:pointer;" data-ia="abrir" data-id="${esc(x.id)}">
        <div style="min-width:0;"><div class="rname" style="white-space:normal;">Factura ${esc(x.factura || '—')} · ${esc(x.proveedor || '—')}</div>
        <div class="rsku">${esc(fechaAR(x.fecha))}${x.transporte ? ' · 🚚 ' + esc(x.transporte) : ''} · ${prods} producto${prods === 1 ? '' : 's'} · ${tt.esperado} u.${tt.recibido != null ? ' (llegaron ' + tt.recibido + ')' : ''} · cargó ${esc(x.creadoPor || '—')}</div></div>
        <div style="font-size:.72rem;font-weight:700;color:${col};text-align:right;white-space:nowrap;">${est}${espera}</div></div>`;
    }).join('');
    return `<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
        <div style="font-weight:800;font-size:1.05rem;">📥 Ingresos de mercadería</div>
        <div style="display:flex;gap:6px;flex-wrap:wrap;"><button class="btn btn-ghost btn-sm" data-ia="avisos">🔔 Avisos</button>${H.isAdmin() ? '<button class="btn btn-ghost btn-sm" data-ia="listas">📋 Proveedores y transportes</button>' : ''}<button class="btn btn-primary btn-sm" data-ia="nuevo">➕ Nuevo ingreso</button></div></div>
      <div style="font-size:.76rem;color:var(--muted);">Compras carga la factura y lo que tiene que llegar; Depósito controla lo que llegó. No cambia el stock: la mercadería entra al escanearla en los sectores.</div>
      <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">${chip('pendiente', `⏳ Pendientes (${n('pendiente')})`)}${chip('controlado', `✅ Controlados (${n('controlado')})`)}${chip('todos', 'Todos')}
        <input class="inp" id="ingBuscarLista" placeholder="🔎 Factura, proveedor o producto" value="${esc(busqueda)}" style="flex:1;min-width:180px;"></div>
      <div id="ingPanelAvisos">${panelAvisos ? htmlAvisos() : ''}</div>
      <div id="ingPanelListas"></div>
      <div class="stbl">${cuerpo}</div>`;
  }

  function htmlListas() {
    const bloque = (campo, tit) => `<div style="flex:1;min-width:200px;"><div style="font-weight:700;font-size:.82rem;margin-bottom:4px;">${tit}</div>${(listas[campo] || []).length ? [...listas[campo]].sort((a, b) => a.localeCompare(b, 'es')).map(v => `<div style="display:flex;justify-content:space-between;align-items:center;font-size:.85rem;padding:2px 0;">${esc(v)}<button class="btn btn-ghost btn-sm" data-ia="quitarLista" data-c="${campo}" data-v="${esc(v)}" title="Quitar">🗑</button></div>`).join('') : '<div style="font-size:.78rem;color:var(--muted);">Vacía (se completa sola al guardar ingresos).</div>'}</div>`;
    return `<div style="border:1px solid var(--border);border-radius:10px;padding:10px;display:flex;gap:14px;flex-wrap:wrap;">${bloque('proveedores', '🏢 Proveedores')}${bloque('transportes', '🚚 Transportes')}</div>`;
  }

  function puedeEditar() { return vista === 'editar' && actual.estado !== 'controlado'; }
  function puedeContar() { return vista === 'controlar' && actual.estado !== 'controlado'; }
  function puedeRepartir() { return puedeEditar() || puedeContar(); }

  function htmlIngreso() {
    const a = actual, ed = puedeEditar(), ver = vista === 'ver' || a.estado === 'controlado';
    const tit = ver ? 'Ingreso' : vista === 'controlar' ? '🔍 Controlar ingreso' : (a._nuevo ? '➕ Nuevo ingreso' : '✏️ Editar ingreso');
    const campo = (k, lbl, extra = '') => ed
      ? `<label style="display:flex;flex-direction:column;gap:3px;font-size:.74rem;font-weight:700;flex:1;min-width:150px;">${lbl}<input class="inp" data-ic="${k}" value="${esc(a[k] || '')}" ${extra}></label>`
      : `<div style="flex:1;min-width:150px;font-size:.74rem;font-weight:700;">${lbl}<div style="font-size:.95rem;font-weight:600;">${esc(k === 'fecha' ? fechaAR(a[k]) : a[k]) || '—'}</div></div>`;
    const cab = `<div style="display:flex;gap:10px;flex-wrap:wrap;">${campo('fecha', 'Fecha', 'type="date"')}${campo('factura', 'N° de factura')}${campo('proveedor', 'Proveedor', 'list="ingDlProv" autocomplete="off"')}${campo('transporte', 'Transporte', 'list="ingDlTrans" autocomplete="off"')}</div>
      <datalist id="ingDlProv">${opciones(listas.proveedores)}</datalist><datalist id="ingDlTrans">${opciones(listas.transportes)}</datalist>`;
    // Adjuntar/leer la factura (en la app real y en Prueba)
    const FI = window.FacturaIngreso || null;
    let fac = '';
    if (FI && ed) {
      const yaTiene = a.archivo ? `<button class="btn btn-ghost btn-sm" data-ia="verFactura">📎 Ver factura (${esc(a.archivo.nombre || 'archivo')})</button>` : '';
      const nueva = archivoNuevo ? `<span style="font-size:.78rem;">📎 <b>${esc(archivoNuevo.name)}</b> (se guarda al tocar Guardar)</span>` : '';
      fac = `<div data-isoltar="1" title="También podés arrastrar el archivo y soltarlo acá" style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;padding:8px 10px;border:1px dashed var(--border);border-radius:9px;">
          <label class="btn btn-ghost btn-sm" style="cursor:pointer;">📎 ${a.archivo || archivoNuevo ? 'Cambiar' : 'Adjuntar'} factura (PDF o foto)<input type="file" data-iarch="1" accept="application/pdf,image/*" style="display:none;"></label>
          ${yaTiene}${nueva}${leyendo ? '<span style="font-size:.78rem;">⏳ Leyendo la factura…</span>' : ''}${!archivoNuevo && !leyendo ? '<span style="font-size:.74rem;color:var(--muted);">o arrastralo y soltalo acá</span>' : ''}</div>
        ${lectura ? htmlLectura() : ''}`;
    } else if (FI && a.archivo) fac = `<div><button class="btn btn-ghost btn-sm" data-ia="verFactura">📎 Ver factura (${esc(a.archivo.nombre || 'archivo')})</button></div>`;
    const est = a._nuevo ? '' : `<div style="font-size:.76rem;color:var(--muted);">${esc(estadoTxt(a))} · cargó ${esc(a.creadoPor || '—')} el ${esc(fechaHoraAR(a.creado))}${a.control ? ` · controló ${esc(a.control.por)} el ${esc(fechaHoraAR(a.control.fecha))}` : ''}</div>`;
    const otro = vista === 'controlar' && !ver && a.enControl && a.enControl.uid && a.enControl.uid !== miUid()
      ? `<div style="font-size:.8rem;padding:8px 10px;border-radius:8px;background:rgba(245,158,11,.15);border:1px solid rgba(245,158,11,.5);">⚠️ Lo está controlando <b>${esc(a.enControl.por || 'otra persona')}</b> (${esc(haceCuanto(a.enControl.desde))}). Fijate con esa persona antes de seguir.</div>` : '';
    const ayuda = vista === 'controlar' && !ver ? '<div style="font-size:.78rem;padding:8px 10px;border-radius:8px;background:var(--surface2);">Contá lo que llegó y cargalo en <b>Llegó</b>. Si todo vino bien, tocá <b>Todo llegó bien</b>. El reparto se ajusta a lo que llegó.</div>' : '';
    const items = (a.items || []).map((it, i) => htmlItem(it, i)).join('');
    const agregar = ed ? '<div style="display:flex;gap:6px;flex-wrap:wrap;"><button class="btn btn-ghost btn-sm" data-ia="agregar" data-v="repo">🔁 Agregar reposición</button><button class="btn btn-ghost btn-sm" data-ia="agregar" data-v="nuevo">🆕 Agregar ingreso nuevo</button></div>' : '';
    const tt = totales(a);
    const obsCampo = (k, lbl, puede) => puede ? `<label style="display:flex;flex-direction:column;gap:3px;font-size:.74rem;font-weight:700;">${lbl}<textarea class="inp" rows="2" data-ic="${k}" style="resize:vertical;">${esc(k === 'obsControl' ? obsControlDe(a) : a[k] || '')}</textarea></label>`
      : ((k === 'obs' ? a.obs : a.control && a.control.obs) ? `<div style="font-size:.8rem;"><b>${lbl}:</b> ${esc(k === 'obs' ? a.obs : a.control.obs)}</div>` : '');
    let acciones = '';
    if (ed) acciones = `<button class="btn btn-primary" data-ia="guardar" ${guardando ? 'disabled' : ''}>💾 Guardar</button>`;
    else if (vista === 'controlar' && !ver) acciones = `<button class="btn btn-ghost" data-ia="todoBien">✅ Todo llegó bien</button><button class="btn btn-primary" data-ia="confirmar" ${guardando ? 'disabled' : ''}>📋 Confirmar control</button><button class="btn btn-ghost" data-ia="guardarConteo" ${guardando ? 'disabled' : ''}>💾 Guardar sin confirmar</button>`;
    const imp = a._nuevo ? '' : `<button class="btn btn-ghost btn-sm" data-ia="imprimir" data-v="control">🖨️ Hoja de control</button><button class="btn btn-ghost btn-sm" data-ia="imprimir" data-v="reparto">🖨️ Hoja de reparto</button>${a.estado === 'controlado' ? '<button class="btn btn-ghost btn-sm" data-ia="imprimir" data-v="comprobante">🖨️ Comprobante</button>' : ''}`;
    let otras = '';
    if (!a._nuevo && a.estado !== 'controlado' && vista === 'editar') otras += '<button class="btn btn-ghost btn-sm" data-ia="ir" data-v="controlar">🔍 Pasar a controlar</button>';
    if (!a._nuevo && a.estado !== 'controlado' && vista === 'controlar') otras += '<button class="btn btn-ghost btn-sm" data-ia="ir" data-v="editar">✏️ Editar carga</button>';
    if (a.estado === 'controlado' && H.isAdmin()) otras += '<button class="btn btn-ghost btn-sm" data-ia="reabrir">↩️ Reabrir (admin)</button>';
    if (!a._nuevo && (a.estado !== 'controlado' || H.isAdmin())) otras += '<button class="btn btn-ghost btn-sm" data-ia="eliminar">🗑 Eliminar</button>';
    return `<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
        <button class="btn btn-ghost btn-sm" data-ia="volver">← Volver</button><div style="font-weight:800;font-size:1.02rem;flex:1;">${tit}</div><div style="display:flex;gap:6px;flex-wrap:wrap;">${imp}</div></div>
      ${est}${cab}${fac}${otro}${ayuda}${items}${agregar}
      ${obsCampo('obs', 'Observaciones de Compras', ed)}${vista === 'controlar' || (a.control && a.control.obs) ? obsCampo('obsControl', 'Observaciones del control', puedeContar()) : ''}
      <div id="ingTotales" style="font-size:.85rem;font-weight:700;">${htmlTotales(tt)}</div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;">${acciones}</div>
      ${otras ? `<div style="display:flex;gap:6px;flex-wrap:wrap;border-top:1px solid var(--border);padding-top:9px;">${otras}</div>` : ''}`;
  }
  // Resumen de lo leído en la factura, para completar el ingreso con un toque
  function htmlLectura() {
    const l = lectura;
    if (l.noSePuede) return `<div style="font-size:.8rem;padding:8px 10px;border-radius:8px;background:var(--surface2);">ℹ️ ${esc(l.noSePuede)}</div>`;
    const u = l.items.reduce((n, it) => n + it.talles.reduce((m, t) => m + t.esperado, 0), 0);
    const cab = [l.factura && `Factura <b>${esc(l.factura)}</b>`, l.proveedor && `de <b>${esc(l.proveedor)}</b>${l.provDeducido ? ' <span style="color:var(--muted);">(por la marca de los productos; la factura no lo dice)</span>' : ''}`, l.fecha && `del ${esc(fechaAR(l.fecha))}`].filter(Boolean).join(' ');
    const prods = l.items.length ? `<div style="margin-top:4px;">${l.items.map(it => `• ${esc(it.nombre)}: ${it.talles.map(t => `${esc(t.talle)} ×${t.esperado}`).join(', ')}`).join('<br>')}</div>` : '';
    const nl = l.nuevos || [], un = nl.reduce((n, it) => n + it.talles.reduce((m, t) => m + t.esperado, 0), 0);
    const nuevos = nl.length ? `<div style="margin-top:6px;">🆕 <b>${nl.length} producto${nl.length === 1 ? '' : 's'} que todavía no ${nl.length === 1 ? 'está' : 'están'} en el catálogo</b> (${un} unidades): ${nl.length === 1 ? 'se carga' : 'se cargan'} como ingreso nuevo, con el nombre de la factura (podés corregirlo).<div style="margin-top:3px;">${nl.map(it => `• ${esc(it.nombre)}${it.codigo ? ` <span style="color:var(--muted);">(${esc(it.codigo)})</span>` : ''}: ${it.talles.map(t => `${esc(t.talle)} ×${t.esperado}`).join(', ')}`).join('<br>')}</div></div>` : '';
    const sin = l.sinReconocer.length ? `<details style="margin-top:6px;"><summary>⚠️ ${l.sinReconocer.length} ${l.sinReconocer.length === 1 ? 'renglón' : 'renglones'} de productos que no se reconocieron (cargalos a mano)</summary><div style="font-family:monospace;font-size:.72rem;white-space:pre-wrap;margin-top:4px;">${l.sinReconocer.map(esc).join('\n')}</div></details>` : '';
    return `<div style="font-size:.8rem;padding:9px 11px;border-radius:9px;background:rgba(34,197,94,.1);border:1px solid rgba(34,197,94,.4);">
        📖 <b>Leí la factura:</b> ${cab || 'no encontré número ni proveedor'}. ${l.items.length ? `Reconocí <b>${l.items.length} producto${l.items.length === 1 ? '' : 's'}</b> (${u} unidades).` : 'No reconocí productos del catálogo.'}
        ${prods}${nuevos}${sin}
        <div style="display:flex;gap:6px;margin-top:8px;flex-wrap:wrap;">${(l.items.length || (l.nuevos || []).length || l.factura || l.proveedor) ? '<button class="btn btn-primary btn-sm" data-ia="aplicarLectura">✅ Completar el ingreso con esto</button>' : ''}<button class="btn btn-ghost btn-sm" data-ia="cerrarLectura">Cerrar</button></div>
      </div>`;
  }
  async function elegirArchivo(file) {
    if (!file) return;
    archivoNuevo = file; lectura = null;
    const FI = window.FacturaIngreso; if (!FI) { render(); return; }
    leyendo = true; render();
    try {
      lectura = await FI.leer(file, H.catalog() || {}, listas.proveedores);
      if (lectura && !lectura.noSePuede && !lectura.proveedor) { const p = proveedorPorMarca(lectura); if (p) { lectura.proveedor = p; lectura.provDeducido = true; } }
    } catch (e) { console.error(e); lectura = { noSePuede: 'No se pudo leer la factura (' + (e.message || e) + '). Queda adjunta igual.' }; }
    leyendo = false; render();
  }
  // Facturas que no traen el nombre del proveedor en el texto (ej. el logo es una imagen):
  // se deduce por la marca de los productos, mirando a qué proveedor se le compró esa marca en ingresos anteriores
  function proveedorPorMarca(l) {
    const marcas = {};
    (l.items || []).forEach(it => (it.talles || []).forEach(t => { const m = String(t.sku || '').slice(0, 3).toUpperCase(); if (/^[A-Z]{3}$/.test(m)) marcas[m] = (marcas[m] || 0) + (t.esperado || 1); }));
    if (!Object.keys(marcas).length) return '';
    const votos = {};
    for (const ing of lista) {
      const p = String(ing.proveedor || '').trim(); if (!p) continue;
      for (const it of (ing.items || [])) for (const t of (it.talles || [])) { const m = String(t.sku || '').slice(0, 3).toUpperCase(); if (marcas[m]) votos[p] = (votos[p] || 0) + marcas[m]; }
    }
    const mejor = Object.entries(votos).sort((a, b) => b[1] - a[1])[0];
    return mejor ? mejor[0] : '';
  }
  function aplicarLectura() {
    const l = lectura; if (!l || !actual) return;
    // se completa lo que está vacío, o lo que había puesto una lectura anterior (si se cambió la factura adjunta)
    const prev = actual._deLectura || {};
    const poner = k => { if (!l[k]) return; const v = String(actual[k] || '').trim(); if (!v || v === prev[k]) actual[k] = l[k]; };
    poner('factura'); poner('proveedor');
    if (l.fecha && (!actual.fecha || actual._nuevo || actual.fecha === prev.fecha)) actual.fecha = l.fecha;
    actual._deLectura = { factura: actual.factura, proveedor: actual.proveedor, fecha: actual.fecha };
    for (const li of l.items) {
      let it = actual.items.find(x => x.nombre === li.nombre);
      if (!it) { it = { id: nuevoId('it_'), tipo: 'repo', nombre: li.nombre, talles: [] }; actual.items.push(it); }
      for (const t of li.talles) {
        const ya = it.talles.find(x => (t.key && x.key === t.key) || norm(x.talle) === norm(t.talle));
        if (ya) ya.esperado = t.esperado;
        else it.talles.push({ talle: t.talle, key: t.key, sku: t.sku, esperado: t.esperado, recibido: null, reparto: {} });
      }
      it.talles.sort((a, b) => talleCmp(a.talle, b.talle));
    }
    for (const ln of (l.nuevos || [])) {
      const nombre = ln.nombre + (ln.codigo ? ` (cód. ${ln.codigo})` : '');
      let it = actual.items.find(x => x.tipo === 'nuevo' && x.nombre === nombre);
      if (!it) { it = { id: nuevoId('it_'), tipo: 'nuevo', nombre, talles: [] }; actual.items.push(it); }
      for (const t of ln.talles) {
        const ya = it.talles.find(x => norm(x.talle) === norm(t.talle));
        if (ya) ya.esperado = t.esperado; else it.talles.push({ talle: t.talle, key: null, sku: '', esperado: t.esperado, recibido: null, reparto: {} });
      }
      it.talles.sort((a, b) => talleCmp(a.talle, b.talle));
    }
    lectura = null; buscarEn = null;
    toast('📖 Ingreso completado con la factura: revisalo antes de guardar', 'ok');
    render();
  }
  function obsControlDe(a) { return a._obsControl != null ? a._obsControl : (a.control && (a.control.obsBorrador != null ? a.control.obsBorrador : a.control.obs)) || ''; }
  function htmlTotales(tt) { return `Total: ${tt.esperado} unidades esperadas${tt.recibido != null ? ` · ${tt.recibido} llegaron` : ''}`; }

  function htmlItem(it, i) {
    const ed = puedeEditar(), ds = deps(), rep = puedeRepartir(), contar = vista === 'controlar' || actual.estado === 'controlado';
    const tipo = it.tipo === 'nuevo' ? '<span style="font-size:.68rem;font-weight:700;padding:2px 8px;border-radius:999px;background:var(--surface2);border:1px solid var(--border);">🆕 Ingreso nuevo</span>' : '<span style="font-size:.68rem;font-weight:700;padding:2px 8px;border-radius:999px;background:var(--surface2);border:1px solid var(--border);">🔁 Reposición</span>';
    let cabeza;
    if (ed && it.tipo === 'repo' && !it.nombre) {
      cabeza = `<input class="inp" data-ib="${i}" placeholder="🔎 Buscá el producto por nombre, SKU o código de barras" value="${buscarEn === i ? esc(buscarTxt) : ''}" style="width:100%;">
        <div id="ingRes${i}">${buscarEn === i ? htmlResultados(i) : ''}</div>`;
    } else if (ed && it.tipo === 'nuevo') {
      cabeza = `<input class="inp" data-ii="${i}" data-f="nombre" placeholder="Nombre del producto (ej. Zapatilla Asics Gel Kayano 31 Negro)" value="${esc(it.nombre || '')}" style="width:100%;">`;
    } else {
      cabeza = `<div style="font-weight:700;font-size:.92rem;">${esc(it.nombre || '—')}</div>`;
    }
    const hd = `<th style="text-align:left;">Talle</th>${contar ? '<th>Esperado</th><th>Llegó</th><th>Dif.</th>' : '<th>Llega</th>'}${ds.map(d => `<th title="Stock hoy en ${esc(nomDep(d))}">Hoy ${esc(corto(d))}</th>`).join('')}${ds.map(d => `<th>→ ${esc(corto(d))}</th>`).join('')}<th title="Stock total con lo que entra">Total</th>`;
    const filas = (it.talles || []).map((t, j) => htmlFila(it, i, t, j, ed, rep, contar, ds)).join('');
    const sinTalles = !(it.talles || []).length && (it.tipo === 'nuevo' || it.nombre) ? `<div style="font-size:.78rem;color:var(--muted);">${it.tipo === 'nuevo' ? 'Agregá los talles que vienen.' : 'Este producto no tiene talles en el catálogo: agregalos a mano.'}</div>` : '';
    const tabla = (it.talles || []).length ? `<div style="overflow-x:auto;"><table class="ing-tbl"><thead><tr>${hd}</tr></thead><tbody>${filas}</tbody></table></div>` : '';
    const herramientas = [];
    if ((ed || puedeContar()) && (it.tipo === 'nuevo' || it.nombre)) herramientas.push(`<input class="inp" data-it="${i}" placeholder="Talles: 38 39 40 o 38-44" style="width:170px;"><button class="btn btn-ghost btn-sm" data-ia="talles" data-i="${i}">➕ Talles</button>`);
    if (rep && (it.talles || []).length && ds.length > 1) herramientas.push(ds.map(d => `<button class="btn btn-ghost btn-sm" data-ia="todoA" data-i="${i}" data-v="${esc(d)}">Todo a ${esc(corto(d))}</button>`).join(''));
    if (ed && it.tipo === 'repo' && it.nombre) herramientas.push(`<button class="btn btn-ghost btn-sm" data-ia="cambiarProd" data-i="${i}">↺ Cambiar producto</button>`);
    if (ed) herramientas.push(`<button class="btn btn-ghost btn-sm" data-ia="quitarItem" data-i="${i}">🗑 Quitar</button>`);
    return `<div style="border:1px solid var(--border);border-radius:12px;padding:10px;display:flex;flex-direction:column;gap:8px;">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">${tipo}<span style="font-size:.74rem;color:var(--muted);" id="ingItTot${i}">${htmlItemTot(it)}</span></div>
      ${cabeza}${sinTalles}${tabla}
      ${herramientas.length ? `<div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">${herramientas.join('')}</div>` : ''}</div>`;
  }
  function htmlItemTot(it) {
    const e = (it.talles || []).reduce((s, t) => s + (t.esperado || 0), 0);
    const r = (it.talles || []).some(t => t.recibido != null) ? (it.talles || []).reduce((s, t) => s + (t.recibido || 0), 0) : null;
    return `${e} u.${r != null ? ' · llegaron ' + r : ''}`;
  }
  function htmlFila(it, i, t, j, ed, rep, contar, ds) {
    const r = repartir(t), inp = (f, v, extra = '') => `<input class="inp ing-n" type="number" min="0" inputmode="numeric" data-ii="${i}" data-ij="${j}" data-f="${f}" value="${v == null ? '' : v}" ${extra}>`;
    const hoy = ds.map(d => `<td class="ing-hoy">${it.tipo === 'nuevo' && !t.key ? '—' : hoyEn(d, t.key)}</td>`).join('');
    const reparto = ds.map((d, k) => {
      const ult = k === ds.length - 1;
      const v = rep && !ult ? inp('rep:' + d, r[d] || '') : `<b data-o="rep:${esc(d)}">${r[d] || 0}</b>`;
      return `<td>${v}<div class="ing-queda" data-o="queda:${esc(d)}">queda ${hoyEn(d, t.key) + (r[d] || 0)}</div></td>`;
    }).join('');
    const totalHoy = ds.reduce((s, d) => s + hoyEn(d, t.key), 0);
    let cant;
    if (contar) {
      const dif = t.recibido == null ? '' : t.recibido - t.esperado;
      cant = `<td>${ed ? inp('esp', t.esperado || '') : t.esperado}</td><td>${puedeContar() ? inp('rec', t.recibido) : (t.recibido == null ? '—' : t.recibido)}</td><td data-o="dif" class="${dif === '' || dif === 0 ? '' : dif < 0 ? 'ing-falta' : 'ing-sobra'}">${dif === '' ? '' : dif === 0 ? '✓' : dif < 0 ? '⬇️ ' + dif : '⬆️ +' + dif}</td>`;
    } else cant = `<td>${ed ? inp('esp', t.esperado || '') : t.esperado}</td>`;
    const quitar = ed ? ` <button class="ing-x" data-ia="quitarTalle" data-i="${i}" data-j="${j}" title="Quitar talle">✕</button>` : '';
    return `<tr data-row="${i}-${j}"><td style="text-align:left;font-weight:700;white-space:nowrap;">${esc(t.talle)}${quitar}</td>${cant}${hoy}${reparto}<td data-o="total"><b>${totalHoy + base(t)}</b></td></tr>`;
  }
  function htmlResultados(i) {
    if (norm(buscarTxt).length < 2) return '';
    const r = buscarProductos(buscarTxt);
    if (!r.length) return '<div style="font-size:.78rem;color:var(--muted);padding:6px 2px;">No se encontró en el catálogo. Si es un producto que nunca entró, agregalo como 🆕 ingreso nuevo.</div>';
    return `<div style="border:1px solid var(--border);border-radius:8px;max-height:260px;overflow-y:auto;margin-top:4px;">${r.map((g, k) => {
      const st = deps().reduce((s, d) => s + g.vars.reduce((a, v) => a + hoyEn(d, v.key), 0), 0);
      return `<div style="padding:7px 9px;border-bottom:1px solid var(--border);cursor:pointer;" data-ia="elegir" data-i="${i}" data-k="${k}"><div style="font-weight:600;font-size:.86rem;">${esc(g.nombre)}</div><div style="font-size:.72rem;color:var(--muted);">${g.vars.length} talle${g.vars.length === 1 ? '' : 's'} · stock hoy ${st}</div></div>`;
    }).join('')}</div>`;
  }
  function actualizarFila(i, j) {
    const it = actual.items[i], t = it && it.talles[j]; if (!t) return;
    const tr = document.querySelector(`#ingContent tr[data-row="${i}-${j}"]`); if (!tr) return;
    const r = repartir(t), ds = deps();
    ds.forEach(d => {
      const o = tr.querySelector(`[data-o="rep:${d}"]`); if (o) o.textContent = r[d] || 0;
      const q = tr.querySelector(`[data-o="queda:${d}"]`); if (q) q.textContent = 'queda ' + (hoyEn(d, t.key) + (r[d] || 0));
      const inpRep = tr.querySelector(`input[data-f="rep:${d}"]`); if (inpRep && document.activeElement !== inpRep && String(r[d] || '') !== inpRep.value) inpRep.value = r[d] || '';
    });
    const tot = tr.querySelector('[data-o="total"]'); if (tot) tot.innerHTML = '<b>' + (ds.reduce((s, d) => s + hoyEn(d, t.key), 0) + base(t)) + '</b>';
    const df = tr.querySelector('[data-o="dif"]');
    if (df) { const dif = t.recibido == null ? '' : t.recibido - t.esperado; df.className = dif === '' || dif === 0 ? '' : dif < 0 ? 'ing-falta' : 'ing-sobra'; df.textContent = dif === '' ? '' : dif === 0 ? '✓' : dif < 0 ? '⬇️ ' + dif : '⬆️ +' + dif; }
    const it2 = el('ingItTot' + i); if (it2) it2.textContent = htmlItemTot(it);
    const tt = el('ingTotales'); if (tt) tt.innerHTML = htmlTotales(totales(actual));
  }

  // ── Acciones ──
  function nuevoIngreso() {
    archivoNuevo = null; lectura = null;
    actual = { _nuevo: true, id: nuevoId('ing_'), fecha: hoyISO(), factura: '', proveedor: '', transporte: '', obs: '', items: [], estado: 'pendiente' };
    vista = 'editar'; buscarEn = null; render();
  }
  function abrir(id) {
    const x = lista.find(y => y.id === id); if (!x) return;
    marcadoControl = null; archivoNuevo = null; lectura = null;
    actual = JSON.parse(JSON.stringify(x));
    vista = x.estado === 'controlado' ? 'ver' : 'controlar';
    render();
  }
  function agregarItem(tipo) {
    actual.items.push({ id: nuevoId('it_'), tipo, nombre: '', talles: [] });
    buscarEn = tipo === 'repo' ? actual.items.length - 1 : null; buscarTxt = '';
    render();
    const f = document.querySelector(tipo === 'repo' ? `[data-ib="${actual.items.length - 1}"]` : `[data-ii="${actual.items.length - 1}"][data-f="nombre"]`); if (f) f.focus();
  }
  function elegirProducto(i, k) {
    const g = buscarProductos(buscarTxt)[k]; if (!g) return;
    const it = actual.items[i];
    it.nombre = g.nombre; it.talles = g.vars.slice().sort((a, b) => talleCmp(a.talle, b.talle)).map(v => ({ talle: v.talle || '(sin talle)', key: v.key, sku: v.sku, esperado: 0, recibido: null, reparto: {} }));
    buscarEn = null; buscarTxt = '';
    render();
  }
  function agregarTalles(i) {
    const it = actual.items[i], inp = document.querySelector(`[data-it="${i}"]`); if (!it || !inp) return;
    const nuevos = parsearTalles(inp.value).filter(t => !it.talles.some(x => norm(x.talle) === norm(t)));
    if (!nuevos.length) { toast('Escribí los talles (ej. 38 39 40 o 38-44)', 'err'); return; }
    const cat = indice().find(g => g.nombre === it.nombre);
    nuevos.forEach(t => { const v = cat && cat.vars.find(x => norm(x.talle) === norm(t)); it.talles.push({ talle: t, key: v ? v.key : null, sku: v ? v.sku : '', esperado: 0, recibido: vista === 'controlar' ? 0 : null, reparto: {} }); });
    it.talles.sort((a, b) => talleCmp(a.talle, b.talle));
    render();
  }
  function problemasCarga(a) {
    const p = [];
    if (!String(a.factura || '').trim()) p.push('Falta el N° de factura');
    if (!String(a.proveedor || '').trim()) p.push('Falta el proveedor');
    if (!a.items.length) p.push('Agregá al menos un producto');
    a.items.forEach((it, i) => {
      if (!it.nombre) p.push(`Producto ${i + 1}: ${it.tipo === 'repo' ? 'elegí el producto' : 'falta el nombre'}`);
      else if (!it.talles.some(t => t.esperado > 0)) p.push(`${it.nombre}: cargá cuántas unidades llegan`);
    });
    return p;
  }
  function limpiarParaGuardar(a) {
    const o = JSON.parse(JSON.stringify(a)); delete o._nuevo; delete o._obsControl; delete o._deLectura;
    o.items = o.items.map(it => ({ ...it, talles: it.talles.filter(t => t.esperado > 0 || (t.recibido != null && t.recibido > 0)).map(t => { repartir(t); return t; }) })).filter(it => it.talles.length);
    o.conDif = conDiferencias(o);
    o.totales = totales(o);
    return o;
  }
  async function guardarCarga() {
    const p = problemasCarga(actual);
    if (p.length) { toast(p[0], 'err'); return; }
    guardando = true; render();
    const ahora = new Date().toISOString(), yo = H.nombre();
    const o = limpiarParaGuardar(actual);
    const esNuevo = !!actual._nuevo;
    if (esNuevo) { o.creado = ahora; o.creadoPor = yo; o.creadoPorUid = miUid(); } else { o.editado = ahora; o.editadoPor = yo; }
    const archViejo = archivoNuevo && actual.archivo ? actual.archivo.id : null;
    if (archivoNuevo && window.FacturaIngreso) {
      try { o.archivo = await window.FacturaIngreso.subir(H.fb(), nuevoId('arch_'), o.id, archivoNuevo, yo); }
      catch (e) { console.error(e); toast('No se pudo subir la factura: ' + (e.message || e) + '. Probá de nuevo.', 'err'); guardando = false; render(); return; }
    }
    try {
      await guardarDoc(o);
      archivoNuevo = null; lectura = null;
      if (archViejo) window.FacturaIngreso.borrar(H.fb(), archViejo).catch(() => {});
      await sumarALista('proveedores', o.proveedor); await sumarALista('transportes', o.transporte);
      toast(esNuevo ? '📥 Ingreso cargado: queda pendiente de control' : '💾 Cambios guardados', 'ok');
      if (esNuevo) avisar(o.id, 'nuevo');
      actual = null; vista = 'lista'; filtro = 'pendiente';
    } catch (e) { console.error(e); toast('No se pudo guardar: ' + (e.code || e.message || e), 'err'); }
    guardando = false; render();
  }
  async function guardarControl(confirmar) {
    const faltan = [];
    actual.items.forEach(it => it.talles.forEach(t => { if (t.recibido == null) faltan.push(it.nombre + ' T' + t.talle); }));
    if (confirmar && faltan.length) { toast(`Falta cargar lo que llegó en ${faltan.length} talle${faltan.length === 1 ? '' : 's'} (ej. ${faltan[0]})`, 'err'); return; }
    const o = limpiarParaGuardar(actual);
    if (confirmar) {
      const msg = o.conDif ? '¿Confirmar el control? Hay diferencias con lo esperado: quedan registradas en el comprobante.' : '¿Confirmar el control? Todo coincide con lo esperado.';
      if (!confirm(msg)) return;
      o.estado = 'controlado';
      o.control = { por: H.nombre(), porUid: miUid(), fecha: new Date().toISOString(), obs: String(obsControlDe(actual)).trim() };
      o.enControl = null;
    } else {
      if (actual._obsControl != null) o.control = { ...(o.control || {}), obsBorrador: actual._obsControl };
      if (!o.enControl || o.enControl.uid !== miUid()) o.enControl = { por: H.nombre(), uid: miUid(), desde: new Date().toISOString() };
    }
    guardando = true; render();
    try {
      await guardarDoc(o);
      toast(confirmar ? (o.conDif ? '⚠️ Control confirmado con diferencias: se le avisa a Compras' : '✅ Control confirmado: todo OK') : '💾 Conteo guardado', 'ok');
      if (confirmar && o.conDif) avisar(o.id, 'diferencias');
      if (confirmar) { actual = JSON.parse(JSON.stringify(o)); vista = 'ver'; } else { actual = JSON.parse(JSON.stringify(o)); }
    } catch (e) { console.error(e); toast('No se pudo guardar: ' + (e.code || e.message || e), 'err'); }
    guardando = false; render();
  }
  async function reabrir() {
    if (!H.isAdmin() || !confirm('¿Reabrir este ingreso? Vuelve a "pendiente de control" y se conserva lo contado.')) return;
    const o = JSON.parse(JSON.stringify(actual)); o.estado = 'pendiente'; o.reabiertoPor = H.nombre(); o.reabierto = new Date().toISOString();
    try { await guardarDoc(o); actual = o; vista = 'controlar'; toast('Ingreso reabierto', 'ok'); render(); } catch (e) { toast('No se pudo reabrir', 'err'); }
  }
  async function eliminar() {
    if (actual.estado === 'controlado' && !H.isAdmin()) return;
    if (!confirm(`¿Eliminar el ingreso de la factura ${actual.factura || '—'} (${actual.proveedor || '—'})? No se puede deshacer.`)) return;
    try { const { db, doc, deleteDoc } = H.fb(); await deleteDoc(doc(db, 'ingresos', actual.id));
      if (actual.archivo && window.FacturaIngreso) window.FacturaIngreso.borrar(H.fb(), actual.archivo.id).catch(() => {}); lista = lista.filter(x => x.id !== actual.id); actual = null; vista = 'lista'; toast('Ingreso eliminado', 'ok'); render(); }
    catch (e) { console.error(e); toast('No se pudo eliminar', 'err'); }
  }

  // ── Impresión (hoja A4) ──
  function cabeceraImp(a, titulo) {
    return `<h1>${esc(titulo)}</h1><table class="cab"><tr><td><b>Factura:</b> ${esc(a.factura || '—')}</td><td><b>Proveedor:</b> ${esc(a.proveedor || '—')}</td></tr>
      <tr><td><b>Fecha:</b> ${esc(fechaAR(a.fecha))}</td><td><b>Transporte:</b> ${esc(a.transporte || '—')}</td></tr>
      <tr><td colspan="2"><b>Cargó:</b> ${esc(a.creadoPor || '—')}${a.creado ? ' · ' + esc(fechaHoraAR(a.creado)) : ''}${a.control ? ` &nbsp; <b>Controló:</b> ${esc(a.control.por)} · ${esc(fechaHoraAR(a.control.fecha))}` : ''}</td></tr></table>`;
  }
  const CSS_IMP = `body{font-family:Arial,sans-serif;margin:18px;color:#111;font-size:12px}h1{font-size:18px;margin:0 0 8px}h2{font-size:14px;margin:14px 0 4px}
    table{border-collapse:collapse;width:100%}.cab td{padding:2px 4px;font-size:12px}.t th{background:#eee;border:1px solid #999;padding:4px 6px;font-size:11px}.t td{border:1px solid #999;padding:4px 6px;text-align:center}
    .t td.n{text-align:left}.vacia{width:70px}.falta{background:#fde2e2;font-weight:700}.sobra{background:#fff3cd;font-weight:700}.tot td{font-weight:700;background:#f6f6f6}
    .firma{margin-top:30px;display:flex;gap:40px}.firma div{flex:1;border-top:1px solid #333;padding-top:4px;text-align:center}.obs{margin-top:12px;border:1px solid #999;min-height:60px;padding:6px}
    .salto{page-break-before:always}.pie{margin-top:14px;font-size:10px;color:#777}.no-print{margin-bottom:10px}@media print{.no-print{display:none}body{margin:8mm}tr{page-break-inside:avoid}thead{display:table-header-group}}`;
  function htmlHojaControl(a) {
    const prods = a.items.map(it => {
      const filas = it.talles.map(t => `<tr><td class="n">${esc(t.talle)}</td><td>${t.esperado}</td><td class="vacia"></td><td class="vacia"></td></tr>`).join('');
      const tot = it.talles.reduce((s, t) => s + t.esperado, 0);
      return `<h2>${esc(it.nombre)} <span style="font-weight:400;font-size:11px;">(${it.tipo === 'nuevo' ? 'ingreso nuevo' : 'reposición'})</span></h2>
        <table class="t"><thead><tr><th style="text-align:left">Talle</th><th>Esperado</th><th>Llegó</th><th>Dif.</th></tr></thead><tbody>${filas}<tr class="tot"><td class="n">Total</td><td>${tot}</td><td></td><td></td></tr></tbody></table>`;
    }).join('');
    return cabeceraImp(a, 'Hoja de control de ingreso') + prods + `<div class="obs"><b>Observaciones:</b> ${esc(a.obs || '')}</div>
      <div class="firma"><div>Controló (nombre y firma)</div><div>Fecha y hora</div></div>`;
  }
  function htmlHojaReparto(a) {
    const ds = deps(), controlado = a.estado === 'controlado', contado = a.items.some(it => it.talles.some(t => t.recibido != null));
    return ds.map((d, k) => {
      let total = 0;
      const bloques = a.items.map(it => {
        const filas = it.talles.map(t => { const n = (repartir(t)[d]) || 0; total += n; return n ? `<tr><td class="n">${esc(t.talle)}</td><td>${n}</td><td class="vacia"></td></tr>` : ''; }).join('');
        return filas ? `<h2>${esc(it.nombre)}</h2><table class="t"><thead><tr><th style="text-align:left">Talle</th><th>Cantidad</th><th>✓</th></tr></thead><tbody>${filas}</tbody></table>` : '';
      }).join('');
      return `<div class="${k ? 'salto' : ''}">${cabeceraImp(a, 'Reparto → ' + nomDep(d))}
        <div style="font-size:11px;margin-bottom:4px;">${controlado ? 'Según lo que llegó (controlado).' : contado ? 'Según lo contado hasta ahora (el control todavía no se confirmó).' : 'Según lo esperado: todavía no se controló lo que llegó.'}</div>
        ${bloques || '<p>No va nada a este depósito.</p>'}<h2>Total para ${esc(nomDep(d))}: ${total} unidades</h2></div>`;
    }).join('');
  }
  function htmlComprobante(a) {
    const ds = deps(); let difs = 0;
    const prods = a.items.map(it => {
      let te = 0, tr = 0;
      const filas = it.talles.map(t => {
        const r = repartir(t), rec = t.recibido == null ? 0 : t.recibido, dif = rec - t.esperado; te += t.esperado; tr += rec; if (dif) difs++;
        return `<tr><td class="n">${esc(t.talle)}</td><td>${t.esperado}</td><td>${rec}</td><td class="${dif < 0 ? 'falta' : dif > 0 ? 'sobra' : ''}">${dif === 0 ? '✓' : dif > 0 ? '+' + dif : dif}</td>${ds.map(d => `<td>${r[d] || 0}</td>`).join('')}</tr>`;
      }).join('');
      return `<h2>${esc(it.nombre)} <span style="font-weight:400;font-size:11px;">(${it.tipo === 'nuevo' ? 'ingreso nuevo' : 'reposición'})</span></h2>
        <table class="t"><thead><tr><th style="text-align:left">Talle</th><th>Esperado</th><th>Recibido</th><th>Dif.</th>${ds.map(d => `<th>→ ${esc(corto(d))}</th>`).join('')}</tr></thead>
        <tbody>${filas}<tr class="tot"><td class="n">Total</td><td>${te}</td><td>${tr}</td><td>${tr - te === 0 ? '✓' : tr - te > 0 ? '+' + (tr - te) : tr - te}</td>${ds.map(() => '<td></td>').join('')}</tr></tbody></table>`;
    }).join('');
    const tt = totales(a);
    return cabeceraImp(a, 'Comprobante de ingreso controlado') +
      `<p style="font-size:13px;"><b>${a.conDif ? '⚠️ Controlado con diferencias' : '✅ Controlado OK: todo coincide'}</b> · Esperado ${tt.esperado} u. · Recibido ${tt.recibido == null ? 0 : tt.recibido} u.${difs ? ` · ${difs} talle${difs === 1 ? '' : 's'} con diferencia` : ''}</p>` +
      prods + (a.obs ? `<div class="obs"><b>Observaciones de Compras:</b> ${esc(a.obs)}</div>` : '') + (a.control && a.control.obs ? `<div class="obs"><b>Observaciones del control:</b> ${esc(a.control.obs)}</div>` : '');
  }
  function imprimir(tipo) {
    const a = actual; if (!a) return;
    if (tipo === 'comprobante' && a.estado !== 'controlado') { toast('El comprobante sale cuando el ingreso está controlado', 'err'); return; }
    const cuerpo = tipo === 'control' ? htmlHojaControl(a) : tipo === 'reparto' ? htmlHojaReparto(a) : htmlComprobante(a);
    const titulo = (tipo === 'control' ? 'Control' : tipo === 'reparto' ? 'Reparto' : 'Comprobante') + ' factura ' + (a.factura || '');
    const html = `<!DOCTYPE html><html lang="es"><head><meta charset="UTF-8"><title>${esc(titulo)}</title><style>${CSS_IMP}</style></head><body>
      <div class="no-print"><button onclick="window.print()">🖨️ Imprimir</button></div>${cuerpo}<div class="pie">Todo Tenis &amp; Running · impreso ${esc(fechaHoraAR(new Date().toISOString()))}</div>
      <script>window.onload=function(){setTimeout(function(){window.print();},300);};<\/script></body></html>`;
    const w = window.open('', '_blank');
    if (!w) { toast('El navegador bloqueó la ventana de impresión: permití las ventanas emergentes', 'err'); return html; }
    w.document.open(); w.document.write(html); w.document.close();
    return html;
  }

  // ── Eventos (delegados en el contenedor) ──
  function enlazar() {
    const box = el('ingContent'); if (!box || box._ing) return; box._ing = true;
    const tomarArchivo = f => {
      if (!f) return;
      if (!/^application\/pdf$|^image\//.test(f.type) && !/\.pdf$/i.test(f.name || '')) { toast('Tiene que ser un PDF o una foto', 'err'); return; }
      if (f.size > 8 * 1024 * 1024 && !/^image\//.test(f.type)) { toast('El archivo pesa más de 8 MB', 'err'); return; }
      elegirArchivo(f);
    };
    // Arrastrar y soltar la factura sobre el recuadro de adjuntar (se marca mientras se arrastra encima)
    const zona = e => e.target.closest && e.target.closest('[data-isoltar]');
    box.addEventListener('dragover', e => { const z = zona(e); if (!z) return; e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; z.style.borderColor = 'var(--accent, #22c55e)'; z.style.background = 'rgba(34,197,94,.08)'; });
    box.addEventListener('dragleave', e => { const z = zona(e); if (z && !z.contains(e.relatedTarget)) { z.style.borderColor = ''; z.style.background = ''; } });
    box.addEventListener('drop', e => { const z = zona(e); if (!z) return; e.preventDefault(); z.style.borderColor = ''; z.style.background = ''; tomarArchivo(e.dataTransfer.files && e.dataTransfer.files[0]); });
    box.addEventListener('change', e => {
      const t = e.target;
      if (t.dataset && t.dataset.iarch) { tomarArchivo(t.files && t.files[0]); return; }
      if (!t.dataset || !t.dataset.av || !misAvisos) return;
      misAvisos = { ...misAvisos, [t.dataset.av]: t.checked }; guardarMisAvisos();
    });
    box.addEventListener('click', e => {
      const b = e.target.closest('[data-ia]'); if (!b || !box.contains(b)) return;
      const a = b.dataset.ia, i = +b.dataset.i, v = b.dataset.v;
      if (a === 'nuevo') nuevoIngreso();
      else if (a === 'filtro') { filtro = v; render(); }
      else if (a === 'abrir') abrir(b.dataset.id);
      else if (a === 'volver') { if (vista === 'editar' && actual && actual._nuevo && actual.items.length && !confirm('¿Salir sin guardar este ingreso?')) return; actual = null; vista = 'lista'; render(); }
      else if (a === 'avisos') { panelAvisos = !panelAvisos; const p = el('ingPanelAvisos'); if (p) p.innerHTML = panelAvisos ? htmlAvisos() : ''; if (panelAvisos && !misAvisos) cargarMisAvisos().then(() => { const q = el('ingPanelAvisos'); if (q && panelAvisos) q.innerHTML = htmlAvisos(); }); }
      else if (a === 'listas') { const p = el('ingPanelListas'); if (p) p.innerHTML = p.innerHTML ? '' : htmlListas(); }
      else if (a === 'quitarLista') { if (confirm(`¿Quitar "${v}" de la lista?`)) quitarDeLista(b.dataset.c, v).then(() => { const p = el('ingPanelListas'); if (p) p.innerHTML = htmlListas(); }); }
      else if (a === 'agregar') agregarItem(v);
      else if (a === 'elegir') elegirProducto(i, +b.dataset.k);
      else if (a === 'cambiarProd') { actual.items[i].nombre = ''; actual.items[i].talles = []; buscarEn = i; buscarTxt = ''; render(); }
      else if (a === 'quitarItem') { if (confirm('¿Quitar este producto del ingreso?')) { actual.items.splice(i, 1); buscarEn = null; render(); } }
      else if (a === 'quitarTalle') { actual.items[i].talles.splice(+b.dataset.j, 1); render(); }
      else if (a === 'talles') agregarTalles(i);
      else if (a === 'todoA') { const ds = deps(); actual.items[i].talles.forEach(t => { const r = {}; ds.forEach(d => { r[d] = d === v ? base(t) : 0; }); t.reparto = r; }); render(); }
      else if (a === 'guardar') guardarCarga();
      else if (a === 'todoBien') { actual.items.forEach(it => it.talles.forEach(t => { t.recibido = t.esperado; })); marcarEnControl(); render(); }
      else if (a === 'confirmar') guardarControl(true);
      else if (a === 'guardarConteo') guardarControl(false);
      else if (a === 'ir') { vista = v; render(); }
      else if (a === 'reabrir') reabrir();
      else if (a === 'eliminar') eliminar();
      else if (a === 'imprimir') imprimir(v);
      else if (a === 'aplicarLectura') aplicarLectura();
      else if (a === 'cerrarLectura') { lectura = null; render(); }
      else if (a === 'verFactura') { if (actual && actual.archivo && window.FacturaIngreso) window.FacturaIngreso.ver(H.fb(), actual.archivo.id).catch(err => toast('No se pudo abrir la factura: ' + (err.message || err), 'err')); }
    });
    box.addEventListener('input', e => {
      const t = e.target;
      if (t.id === 'ingBuscarLista') { busqueda = t.value; const pos = t.selectionStart; render(); const n = el('ingBuscarLista'); if (n) { n.focus(); try { n.setSelectionRange(pos, pos); } catch (x) {} } return; }
      if (t.dataset.ic && actual) { if (t.dataset.ic === 'obsControl') actual._obsControl = t.value; else actual[t.dataset.ic] = t.value; return; }
      if (t.dataset.ib != null && actual) { buscarEn = +t.dataset.ib; buscarTxt = t.value; const r = el('ingRes' + buscarEn); if (r) r.innerHTML = htmlResultados(buscarEn); return; }
      if (t.dataset.ii != null && actual) {
        const it = actual.items[+t.dataset.ii]; if (!it) return;
        const f = t.dataset.f;
        if (f === 'nombre') { it.nombre = t.value; return; }
        const tl = it.talles[+t.dataset.ij]; if (!tl) return;
        if (f === 'esp') tl.esperado = ent(t.value);
        else if (f === 'rec') { tl.recibido = String(t.value).trim() === '' ? null : ent(t.value); marcarEnControl(); }
        else if (f.startsWith('rep:')) { tl.reparto = { ...(tl.reparto || {}), [f.slice(4)]: ent(t.value) }; }
        actualizarFila(+t.dataset.ii, +t.dataset.ij);
      }
    });
    box.addEventListener('keydown', e => {
      if (e.key !== 'Enter') return;
      const t = e.target;
      if (t.dataset.it != null) { e.preventDefault(); agregarTalles(+t.dataset.it); }
      else if (t.dataset.ib != null) { e.preventDefault(); if (buscarProductos(buscarTxt).length === 1) elegirProducto(+t.dataset.ib, 0); }
    });
  }
  function estilo() {
    if (document.getElementById('ingEstilo')) return;
    const s = document.createElement('style'); s.id = 'ingEstilo';
    s.textContent = '.ing-tbl{border-collapse:collapse;width:100%;font-size:.82rem}.ing-tbl th{font-size:.68rem;color:var(--muted);font-weight:700;padding:4px 5px;text-align:center;white-space:nowrap;border-bottom:1px solid var(--border)}' +
      '.ing-tbl td{padding:4px 5px;text-align:center;border-bottom:1px solid var(--border);vertical-align:top}.ing-n{width:62px;padding:6px 4px!important;text-align:center}' +
      '.ing-hoy{color:var(--muted)}.ing-queda{font-size:.62rem;color:var(--muted);white-space:nowrap}.ing-falta{color:var(--red-text,#c0392b);font-weight:700}.ing-sobra{color:var(--amber-text,#b7791f);font-weight:700}' +
      '.ing-x{border:none;background:none;color:var(--muted);cursor:pointer;font-size:.8rem;padding:0 2px}';
    document.head.appendChild(s);
  }

  window.Ingresos = {
    iniciar(h) { H = h; estilo(); enlazar(); escucharPendientes(); },
    render() { if (!H) return; estilo(); enlazar(); render(); },
    detener,
    // Hay un ingreso abierto cargándose o controlándose (la app no se recarga sola en ese momento)
    enEdicion: () => !!actual && (vista === 'editar' || vista === 'controlar'),
    _factura: { elegirArchivo, aplicarLectura, get lectura() { return lectura; }, get actual() { return actual; }, nuevo: () => nuevoIngreso() },
    // Cantidad de ingresos pendientes de control (lo que muestra la pestaña)
    pendientes: () => pend.length,
    // Al tocar un aviso de ingreso: abre la pestaña (y el ingreso, si se sabe cuál)
    abrirDesdeAviso(id) {
      id = String(id || '').replace(/[^A-Za-z0-9_]/g, '');
      if (id && !lista.some(y => y.id === id)) abrirAlCargar = id; // todavía no llegó la lista: se abre cuando llegue
      window.switchTab && window.switchTab('ingresos');
      if (id && lista.some(y => y.id === id)) abrir(id);
    },
    _test: {
      talleCmp, parsearTalles, repartir, totales, conDiferencias, buscarProductos, problemasCarga, limpiarParaGuardar,
      htmlHojaControl, htmlHojaReparto, htmlComprobante,
      set(o) { if ('lista' in o) { lista = o.lista; cargado = true; } if ('actual' in o) actual = o.actual; if ('vista' in o) vista = o.vista; if ('listas' in o) listas = o.listas; },
      get: () => ({ lista, actual, vista, listas, pend }),
      setPend(p) { pend = p; actualizarContador(); },
    },
  };
})();
