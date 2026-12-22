// Publicaciones para MeLi: lista de las carpetas de fotos que ya están editadas y subidas a Drive ("Fotos subidas a Drive").
// Quien la ve arma la ficha técnica impresa (talles, color, género, SKU, tipo…) y la tilda: pasa a "Listas para publicar".
// Tomi arrastra las carpetas (o las elige, o pega los nombres) y solo se toma el NOMBRE de cada carpeta: las fotos siguen en Drive.
// Al tildarla queda tachada con quién y cuándo. Cada una puede tener una nota y marcarse como urgente.
// Firestore: publicaciones/{id} = { titulo, nota, urgente, creadoPor, creadoEn(ms), publicado, publicadoPor, publicadoEn(ms) }
// (la regla general de la base ya permite a cualquier cuenta habilitada).
// Módulo aislado: lo que necesita de index.html llega por iniciar({...}).
(function () {
  'use strict';
  let H = null, unsub = null, datos = {}, listo = false, montado = false;
  const MAX_PUBLICADAS = 40; // las ya publicadas que se siguen mostrando (las más nuevas)

  const esc = x => (H && H.esc ? H.esc(x) : String(x == null ? '' : x).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])));
  const norm = t => String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim();
  const pagina = () => document.getElementById('page-publicaciones');
  const activa = () => !!pagina()?.classList.contains('active');
  const cuando = ms => {
    if (!ms) return '';
    const d = new Date(ms), hoy = new Date();
    const hora = d.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' });
    return d.toDateString() === hoy.toDateString() ? 'hoy ' + hora : d.toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit' }) + ' ' + hora;
  };
  const pendientes = () => Object.values(datos).filter(p => !p.publicado);

  // ── Firestore ──
  function escuchar() {
    detener();
    const { db, collection, query, orderBy, limit, onSnapshot } = H.fb();
    unsub = onSnapshot(query(collection(db, 'publicaciones'), orderBy('creadoEn', 'desc'), limit(400)), snap => {
      datos = {}; snap.docs.forEach(d => { datos[d.id] = { ...d.data(), id: d.id }; });
      listo = true; badge(); if (activa()) render();
    }, err => { console.error('publicaciones', err); if (H.logError) H.logError('publicaciones-listen', err && err.message); });
  }
  function detener() { try { if (unsub) unsub(); } catch (e) { } unsub = null; datos = {}; listo = false; badge(); }
  async function guardar(id, campos) {
    const { db, doc, setDoc } = H.fb();
    datos[id] = { ...(datos[id] || {}), ...campos, id }; render(); badge(); // se ve al instante; Firestore confirma después
    try { await setDoc(doc(db, 'publicaciones', id), campos, { merge: true }); }
    catch (e) { H.toast('No se pudo guardar: ' + (e.message || e), 'err'); }
  }
  const nuevoId = () => 'pub_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

  // ── Agregar carpetas (solo el nombre) ──
  async function agregar(nombres) {
    const ya = new Set(pendientes().map(p => norm(p.titulo)));
    const vistos = new Set(), nuevos = [], repetidos = [];
    for (const n of nombres) {
      const t = String(n || '').replace(/\s+/g, ' ').trim(); if (!t) continue;
      const k = norm(t); if (vistos.has(k)) continue; vistos.add(k);
      if (ya.has(k)) repetidos.push(t); else nuevos.push(t);
    }
    if (!nuevos.length) { H.toast(repetidos.length ? 'Esas carpetas ya están en Fotos subidas a Drive' : 'No se encontraron carpetas', 'err'); return 0; }
    const ahora = Date.now(), quien = H.nombreYo();
    const { db, doc, writeBatch, setDoc } = H.fb();
    const filas = nuevos.map((titulo, i) => ({ id: nuevoId() + i, titulo, nota: '', urgente: false, creadoPor: quien, creadoEn: ahora + i, publicado: false }));
    filas.forEach(f => { datos[f.id] = f; }); render(); badge();
    try {
      if (writeBatch) { const b = writeBatch(db); filas.forEach(({ id, ...f }) => b.set(doc(db, 'publicaciones', id), f)); await b.commit(); }
      else await Promise.all(filas.map(({ id, ...f }) => setDoc(doc(db, 'publicaciones', id), f)));
      H.toast(`📸 ${filas.length} ${filas.length === 1 ? 'carpeta agregada' : 'carpetas agregadas'} a Fotos subidas a Drive` + (repetidos.length ? ` (${repetidos.length} ya estaban)` : ''), 'ok');
    } catch (e) { H.toast('No se pudieron guardar: ' + (e.message || e), 'err'); }
    return filas.length;
  }
  // Carpetas soltadas: se toman los nombres de las carpetas (si se suelta una carpeta que solo tiene carpetas adentro, se toman esas)
  async function nombresDeSoltar(dt) {
    const items = [...(dt.items || [])].map(i => i.webkitGetAsEntry ? i.webkitGetAsEntry() : null).filter(Boolean);
    const carpetas = items.filter(e => e.isDirectory);
    if (!carpetas.length) return [];
    if (carpetas.length === 1) {
      const hijos = await leerHijos(carpetas[0]);
      const sub = hijos.filter(e => e.isDirectory);
      if (sub.length && sub.length === hijos.filter(e => !/^\./.test(e.name)).length) return sub.map(e => e.name); // carpeta "madre"
    }
    return carpetas.map(e => e.name);
  }
  function leerHijos(dir) {
    return new Promise(res => {
      const r = dir.createReader(), todos = [];
      const leer = () => r.readEntries(lote => { if (!lote.length) return res(todos); todos.push(...lote); leer(); }, () => res(todos));
      leer();
    });
  }
  // Carpeta elegida con el botón: si las fotos están en subcarpetas, cada subcarpeta es una publicación; si no, la carpeta misma
  function nombresDeInput(files) {
    const rutas = [...files].map(f => String(f.webkitRelativePath || '').split('/')).filter(p => p.length > 1);
    if (!rutas.length) return [];
    const sub = [...new Set(rutas.filter(p => p.length > 2).map(p => p[1]))];
    return sub.length ? sub : [rutas[0][0]];
  }

  // ── Acciones ──
  function tildar(id) {
    const p = datos[id]; if (!p) return;
    if (p.publicado) guardar(id, { publicado: false, publicadoPor: null, publicadoEn: null });
    else guardar(id, { publicado: true, publicadoPor: H.nombreYo(), publicadoEn: Date.now() });
  }
  function urgente(id) { const p = datos[id]; if (p) guardar(id, { urgente: !p.urgente }); }
  function nota(id) {
    const p = datos[id]; if (!p) return;
    const t = window.prompt('Nota para "' + p.titulo + '" (vacío para borrarla):', p.nota || '');
    if (t === null) return;
    guardar(id, { nota: t.trim() });
  }
  async function copiar(id) {
    const p = datos[id]; if (!p) return;
    try { await navigator.clipboard.writeText(p.titulo); H.toast('📋 Copiado: ' + p.titulo + ' (para buscarla en Drive)', 'ok'); }
    catch (e) { H.toast('No se pudo copiar', 'err'); }
  }
  async function borrar(id) {
    const p = datos[id]; if (!p) return;
    const yo = H.nombreYo();
    if (!H.isAdmin() && p.creadoPor !== yo) { H.toast('Solo quien la cargó o el admin la pueden borrar', 'err'); return; }
    if (!window.confirm('¿Borrar "' + p.titulo + '" de la lista?')) return;
    delete datos[id]; render(); badge();
    try { const { db, doc, deleteDoc } = H.fb(); await deleteDoc(doc(db, 'publicaciones', id)); }
    catch (e) { H.toast('No se pudo borrar: ' + (e.message || e), 'err'); }
  }
  // Vaciar "Listas para publicar": lo hace quien ya pasó las fichas (cualquier usuario)
  async function borrarPublicadas() {
    const pubs = Object.values(datos).filter(p => p.publicado);
    if (!pubs.length || !window.confirm(`¿Vaciar "Listas para publicar"? Se borran ${pubs.length === 1 ? 'la que está' : 'las ' + pubs.length + ' que están'} en esa lista.`)) return;
    const { db, doc, deleteDoc } = H.fb();
    pubs.forEach(p => delete datos[p.id]); render(); badge();
    await Promise.all(pubs.map(p => deleteDoc(doc(db, 'publicaciones', p.id)).catch(() => { })));
    H.toast(`🧹 Listas para publicar vacía (${pubs.length})`, 'ok');
  }

  // ── Pantalla ──
  function montar() {
    if (montado) return; const box = pagina(); if (!box) return; montado = true;
    box.innerHTML = `<div style="padding:13px 15px;display:flex;flex-direction:column;gap:11px;">
      <div class="card pub-zona" id="pubZona" style="padding:10px 13px;border:1px dashed var(--border);display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
        <span style="font-size:.8rem;flex:1;min-width:180px;">📂 Arrastrá acá las carpetas de fotos que ya subiste a Drive (se toma solo el nombre; las fotos siguen en Drive)</span>
        <label class="btn btn-ghost btn-sm" style="cursor:pointer;">📁 Elegir carpeta<input type="file" id="pubInput" webkitdirectory directory multiple style="display:none;"></label>
        <button class="btn btn-ghost btn-sm" data-pa="pegar">✍️ Escribir nombres</button>
      </div>
      <div id="pubPegar" style="display:none;flex-direction:column;gap:6px;">
        <textarea id="pubTexto" class="inp" rows="4" placeholder="Un nombre de carpeta por renglón"></textarea>
        <div style="display:flex;gap:8px;"><button class="btn btn-primary btn-sm" data-pa="agregarTexto" style="flex:1;justify-content:center;">➕ Agregar a la lista</button><button class="btn btn-ghost btn-sm" data-pa="pegar" style="flex:none;">Cerrar</button></div>
      </div>
      <div style="display:flex;gap:8px;align-items:center;">
        <div style="position:relative;flex:1;"><span style="position:absolute;left:12px;top:50%;transform:translateY(-50%);color:var(--muted);">🔍</span>
        <input type="text" id="pubBuscar" class="inp" placeholder="Buscar…" style="padding-left:36px;"></div>
      </div>
      <div class="stbl"><div style="padding:9px 13px;border-bottom:1px solid var(--border);"><span class="slabel" id="pubTitPend">📸 Fotos subidas a Drive</span></div><div id="pubPend"></div></div>
      <div class="stbl"><div style="padding:9px 13px;border-bottom:1px solid var(--border);display:flex;justify-content:space-between;align-items:center;gap:8px;"><span class="slabel" id="pubTitListas">✅ Listas para publicar</span><button class="btn btn-ghost btn-sm" data-pa="limpiar" id="pubLimpiar" style="display:none;" title="Borrar todas las de esta lista (cuando ya se pasaron las fichas)">🧹 Vaciar Listas para publicar</button></div><div id="pubHechas"></div></div>
    </div>`;
    if (!document.getElementById('pubEstilo')) {
      const s = document.createElement('style'); s.id = 'pubEstilo';
      s.textContent = '.pub-fila{display:flex;align-items:flex-start;gap:10px;padding:10px 13px;border-bottom:1px solid var(--border)}.pub-fila:last-child{border-bottom:none}' +
        '.pub-chk{width:22px;height:22px;flex:none;margin-top:1px;cursor:pointer;accent-color:var(--accent,#22c55e)}.pub-tit{font-weight:700;font-size:.9rem;word-break:break-word}' +
        '.pub-hecha .pub-tit{text-decoration:line-through;color:var(--muted);font-weight:600}.pub-meta{font-size:.7rem;color:var(--muted);margin-top:2px}' +
        '.pub-nota{font-size:.76rem;margin-top:3px}.pub-acc{display:flex;gap:4px;flex:none}.pub-acc button{border:1px solid var(--border);background:var(--surface);border-radius:7px;padding:3px 7px;cursor:pointer;font-size:.8rem}' +
        '.pub-urg{border-left:4px solid #dc2626}.pub-urg-tag{display:inline-block;background:#dc2626;color:#fff;border-radius:6px;padding:0 6px;font-size:.66rem;margin-right:5px;vertical-align:1px}' +
        '.pub-zona.pub-sobre{border-color:var(--accent,#22c55e)!important;background:rgba(34,197,94,.08)}';
      document.head.appendChild(s);
    }
    box.addEventListener('click', e => {
      const b = e.target.closest('[data-pa]'); if (!b) return;
      const a = b.dataset.pa, id = b.dataset.id;
      if (a === 'pegar') { const p = document.getElementById('pubPegar'); p.style.display = p.style.display === 'none' ? 'flex' : 'none'; if (p.style.display === 'flex') document.getElementById('pubTexto').focus(); }
      else if (a === 'agregarTexto') { const t = document.getElementById('pubTexto'); agregar(t.value.split(/\r?\n/)).then(n => { if (n) { t.value = ''; document.getElementById('pubPegar').style.display = 'none'; } }); }
      else if (a === 'urg') urgente(id); else if (a === 'nota') nota(id); else if (a === 'copiar') copiar(id); else if (a === 'borrar') borrar(id);
      else if (a === 'limpiar') borrarPublicadas();
    });
    box.addEventListener('change', e => {
      if (e.target.matches('.pub-chk')) { tildar(e.target.dataset.id); return; }
      if (e.target.id === 'pubInput') { const n = nombresDeInput(e.target.files || []); e.target.value = ''; if (n.length) agregar(n); else H.toast('No se encontraron carpetas', 'err'); }
    });
    box.addEventListener('input', e => { if (e.target.id === 'pubBuscar') render(); });
    const zona = () => document.getElementById('pubZona');
    box.addEventListener('dragover', e => { if (!e.dataTransfer || ![...(e.dataTransfer.types || [])].includes('Files')) return; e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; zona().classList.add('pub-sobre'); });
    box.addEventListener('dragleave', e => { if (!box.contains(e.relatedTarget)) zona().classList.remove('pub-sobre'); });
    box.addEventListener('drop', async e => {
      if (!e.dataTransfer) return; e.preventDefault(); zona().classList.remove('pub-sobre');
      const n = await nombresDeSoltar(e.dataTransfer);
      if (n.length) agregar(n); else H.toast('Soltá carpetas (no fotos sueltas)', 'err');
    });
  }
  function fila(p) {
    const meta = p.publicado ? `✅ ${esc(p.publicadoPor || '')} · ${esc(cuando(p.publicadoEn))}` : `Cargada por ${esc(p.creadoPor || '')} · ${esc(cuando(p.creadoEn))}`;
    const acc = p.publicado ? '' : `<button data-pa="urg" data-id="${esc(p.id)}" title="${p.urgente ? 'Sacar urgente' : 'Marcar como urgente'}">${p.urgente ? '🔴' : '⚪'}</button><button data-pa="nota" data-id="${esc(p.id)}" title="Nota">📝</button>`;
    return `<div class="pub-fila${p.publicado ? ' pub-hecha' : ''}${p.urgente && !p.publicado ? ' pub-urg' : ''}" data-pub="${esc(p.id)}">
      <input type="checkbox" class="pub-chk" data-id="${esc(p.id)}" ${p.publicado ? 'checked' : ''} title="${p.publicado ? 'Destildar (vuelve a Fotos subidas a Drive)' : 'Marcar como lista para publicar (ya tiene su ficha)'}">
      <div style="flex:1;min-width:0;"><div class="pub-tit">${p.urgente && !p.publicado ? '<span class="pub-urg-tag">URGENTE</span>' : ''}${esc(p.titulo)}</div>
        ${p.nota ? `<div class="pub-nota">📝 ${esc(p.nota)}</div>` : ''}<div class="pub-meta">${meta}</div></div>
      <div class="pub-acc">${acc}<button data-pa="copiar" data-id="${esc(p.id)}" title="Copiar el nombre (para buscarla en Drive)">📋</button><button data-pa="borrar" data-id="${esc(p.id)}" title="Borrar de la lista">🗑</button></div></div>`;
  }
  function render() {
    if (!H) return; montar(); if (!activa()) return;
    const q = norm(document.getElementById('pubBuscar')?.value || '');
    const todas = Object.values(datos).filter(p => !q || norm(p.titulo).includes(q) || norm(p.nota).includes(q));
    // urgentes primero; después en el orden en que se cargaron (lo más viejo arriba)
    const pend = todas.filter(p => !p.publicado).sort((a, b) => (!!b.urgente - !!a.urgente) || (a.creadoEn || 0) - (b.creadoEn || 0));
    const hechas = todas.filter(p => p.publicado).sort((a, b) => (b.publicadoEn || 0) - (a.publicadoEn || 0)).slice(0, MAX_PUBLICADAS);
    const tp = document.getElementById('pubTitPend'); if (tp) tp.textContent = `📸 Fotos subidas a Drive (${pend.length})`;
    const tl = document.getElementById('pubTitListas'); if (tl) tl.textContent = `✅ Listas para publicar (${todas.filter(p => p.publicado).length})`;
    document.getElementById('pubPend').innerHTML = !listo ? '<div class="empty"><p>Cargando…</p></div>' : pend.length ? pend.map(fila).join('') : '<div class="empty"><div class="icon">✅</div><p>No hay fotos pendientes.</p></div>';
    document.getElementById('pubHechas').innerHTML = hechas.length ? hechas.map(fila).join('') : '<div class="empty"><p>Todavía no hay ninguna lista para publicar.</p></div>';
    const lim = document.getElementById('pubLimpiar'); if (lim) lim.style.display = Object.values(datos).some(p => p.publicado) ? '' : 'none';
  }
  function badge() {
    const t = document.querySelector('.tab[data-tab="publicaciones"]'); if (!t) return;
    const n = pendientes().length;
    t.textContent = n ? `📸 Publicaciones (${n})` : '📸 Publicaciones';
  }

  window.Publicaciones = {
    iniciar(deps) { H = deps; escuchar(); },
    detener,
    render,
    _test: { agregar, nombresDeInput, nombresDeSoltar, tildar, get datos() { return datos; }, set datos(v) { datos = v; listo = true; } },
  };
})();
