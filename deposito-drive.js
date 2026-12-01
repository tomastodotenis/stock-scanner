// Depósito · Fotos desde Google Drive (solo lectura).
// Busca en la carpeta "FOTOS PUBLICACIONES" la carpeta del producto cuyo nombre coincide con el título cargado en la app
// y trae sus fotos para el borrador de la publicación. Se carga recién cuando se toca "Buscar fotos en Drive".
(function () {
  const ROOT_ID = '19la5aOcSJB0w_9fGLDOIR5m9e-9FXhVT'; // FOTOS PUBLICACIONES
  const SCOPE = 'https://www.googleapis.com/auth/drive.readonly';
  let token = null, tokenExp = 0, gisP = null, clientId = null;
  const thumbs = {}; // id de foto -> URL local de la miniatura
  let estado = { msg: '', cands: null, manual: '' };

  // ── Coincidencia de nombres (tolerante a mayúsculas, acentos y errores de tipeo chicos) ──
  const TIPOS = new Set(['zapatilla', 'zapatillas', 'sandalia', 'sandalias', 'bota', 'botas', 'botin', 'botines', 'ojota', 'ojotas', 'sueco', 'suecos', 'pancha', 'panchas', 'mocasin', 'chinela', 'chinelas', 'pantufla', 'calzado']);
  const GENEROS = ['hombre', 'mujer', 'kids', 'unisex', 'junior', 'ninos', 'nino', 'ninas', 'nina', 'infantil', 'bebe'];
  function norm(s) { return String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim(); }
  function toks(s) { return norm(s).split(' ').filter(Boolean); }
  // ¿a y b difieren en una letra como mucho?
  function lev1(a, b) {
    if (a === b) return true;
    if (Math.abs(a.length - b.length) > 1) return false;
    let i = 0, j = 0, d = 0;
    while (i < a.length && j < b.length) {
      if (a[i] === b[j]) { i++; j++; continue; }
      if (++d > 1) return false;
      if (a.length > b.length) i++; else if (b.length > a.length) j++; else { i++; j++; }
    }
    return d + (a.length - i) + (b.length - j) <= 1;
  }
  const igual = (a, b) => a === b || (a.length >= 5 && b.length >= 5 && lev1(a, b));
  const peso = t => TIPOS.has(t) ? 0.3 : (/^\d+$/.test(t) ? 1.2 : 1);
  // 1 = mismo nombre. El tipo (Zapatilla/Sandalia...) pesa poco; modelo, color y números pesan más; palabras de más restan un poco.
  function puntaje(consulta, nombre) {
    const q = toks(consulta), c = toks(nombre);
    if (!q.length || !c.length) return 0;
    const usados = new Set();
    let ok = 0, tot = 0;
    q.forEach(t => {
      tot += peso(t);
      const i = c.findIndex((x, k) => !usados.has(k) && igual(t, x));
      if (i >= 0) { usados.add(i); ok += peso(t); }
    });
    let extra = 0;
    c.forEach((x, k) => { if (!usados.has(k)) extra += peso(x) * 0.5; });
    return ok / (tot + extra);
  }
  function elegirAuto(cands) {
    if (!cands.length) return false;
    return cands[0].score >= 0.8 && (cands.length < 2 || cands[0].score - cands[1].score >= 0.12);
  }

  // ── Acceso a Google (solo lectura) ──
  async function getClientId() {
    if (clientId) return clientId;
    try {
      const { db, doc, getDoc } = fb();
      const s = await getDoc(doc(db, 'config', 'driveFotos'));
      if (s.exists() && s.data().clientId) { clientId = s.data().clientId; return clientId; }
    } catch (e) { /* se pide abajo */ }
    const v = prompt('Pegá el ID de cliente de Google (termina en .apps.googleusercontent.com). Se guarda una sola vez.');
    if (!v || !v.trim()) throw new Error('Falta el ID de cliente de Google');
    clientId = v.trim();
    try { const { db, doc, setDoc } = fb(); await setDoc(doc(db, 'config', 'driveFotos'), { clientId, upd: new Date().toISOString() }); } catch (e) { console.error(e); }
    return clientId;
  }
  function cargarGis() {
    if (window.google && window.google.accounts && window.google.accounts.oauth2) return Promise.resolve();
    if (gisP) return gisP;
    gisP = new Promise((ok, ko) => {
      const s = document.createElement('script');
      s.src = 'https://accounts.google.com/gsi/client'; s.async = true;
      s.onload = ok;
      s.onerror = () => { gisP = null; ko(new Error('No se pudo cargar el acceso a Google')); };
      document.head.appendChild(s);
    });
    return gisP;
  }
  async function pedirToken() {
    if (token && Date.now() < tokenExp - 60000) return token;
    await getClientId();
    await cargarGis();
    return new Promise((ok, ko) => {
      const tc = window.google.accounts.oauth2.initTokenClient({
        client_id: clientId, scope: SCOPE,
        callback: r => {
          if (r.error) return ko(new Error(r.error_description || r.error));
          token = r.access_token; tokenExp = Date.now() + (r.expires_in || 3600) * 1000; ok(token);
        },
        error_callback: e => ko(new Error('Acceso a Google cancelado' + (e && e.type ? ' (' + e.type + ')' : '')))
      });
      tc.requestAccessToken({ prompt: '' });
    });
  }
  async function api(path, params) {
    const t = await pedirToken();
    const u = new URL('https://www.googleapis.com/drive/v3/' + path);
    Object.entries(params || {}).forEach(([k, v]) => u.searchParams.set(k, v));
    const r = await fetch(u, { headers: { Authorization: 'Bearer ' + t } });
    if (r.status === 401) { token = null; throw new Error('La sesión de Google venció, probá de nuevo'); }
    if (!r.ok) throw new Error('Drive respondió ' + r.status + (r.status === 403 ? ' (¿está activada la API de Drive?)' : ''));
    return r;
  }
  // modo: 'carpetas' | 'imagenes'
  async function hijosDrive(id, modo) {
    let out = [], pt = '';
    do {
      const q = `'${id}' in parents and trashed=false` + (modo === 'carpetas' ? " and mimeType='application/vnd.google-apps.folder'" : " and mimeType contains 'image/'");
      const r = await api('files', Object.assign({ q, fields: 'nextPageToken,files(id,name,mimeType,thumbnailLink)', pageSize: '1000', orderBy: 'name', supportsAllDrives: 'true', includeItemsFromAllDrives: 'true' }, pt ? { pageToken: pt } : {}));
      const j = await r.json();
      out = out.concat(j.files || []); pt = j.nextPageToken || '';
    } while (pt);
    return out;
  }
  let hijos = hijosDrive; // reemplazable en las pruebas

  // ── Búsqueda: categoría → marca → (género) → carpetas de producto ──
  async function buscarCandidatas(f, consultaManual) {
    const consulta = consultaManual || depNombreDe(f);
    const cats = await hijos(ROOT_ID, 'carpetas');
    const segs = String(f.cat || '').split('/').map(x => x.trim()).filter(Boolean);
    let catsC = cats.map(c => ({ c, s: Math.max(0, ...segs.map(sg => puntaje(sg, c.name))) })).filter(x => x.s >= 0.5).sort((a, b) => b.s - a.s).map(x => x.c);
    if (!catsC.length) catsC = cats.filter(c => norm(c.name) !== 'para ordenar');
    const out = [];
    const esGenero = n => { const t = toks(n); return t.length === 1 && GENEROS.includes(t[0]); };
    for (const cat of catsC.slice(0, 6)) {
      const marcas = await hijos(cat.id, 'carpetas');
      const mc = marcas.map(m => ({ m, s: puntaje(f.marca, m.name) })).filter(x => x.s >= 0.6).sort((a, b) => b.s - a.s)[0];
      if (!mc) continue;
      const nivel = await hijos(mc.m.id, 'carpetas');
      nivel.filter(x => !esGenero(x.name)).forEach(x => out.push({ id: x.id, name: x.name, ruta: [cat.name, mc.m.name] }));
      let gens = nivel.filter(x => esGenero(x.name));
      const g0 = norm(f.genero);
      const propios = g0 ? gens.filter(x => igual(norm(x.name), g0)) : [];
      if (propios.length) gens = propios;
      for (const g of gens.slice(0, 4)) {
        const prods = await hijos(g.id, 'carpetas');
        prods.forEach(x => out.push({ id: x.id, name: x.name, ruta: [cat.name, mc.m.name, g.name] }));
      }
    }
    out.forEach(x => { x.score = puntaje(consulta, x.name); });
    return out.filter(x => x.score >= 0.35).sort((a, b) => b.score - a.score).slice(0, 5);
  }

  // ── Pantalla ──
  const box = () => document.getElementById('depFotosBox');
  const btn = (txt, fn, extra) => `<button class="btn btn-ghost btn-sm" onclick="${fn}" ${extra || ''}>${txt}</button>`;
  function html() {
    const f = depForm, fo = f.fotos;
    let h = '<div style="font-weight:600;font-size:.84rem;">📷 Fotos desde Drive</div>';
    if (fo && fo.items && fo.items.length) {
      h += `<div style="font-size:.78rem;color:var(--muted);">Carpeta: <b>${escHtml(fo.carpeta)}</b>${fo.ruta ? ' · ' + escHtml(fo.ruta) : ''} · ${fo.items.length} foto(s). La primera es la principal.</div>`;
      h += '<div style="display:flex;gap:6px;overflow-x:auto;padding:2px 0;">' + fo.items.map((x, i) => `<div style="flex:0 0 auto;text-align:center;"><img data-fid="${escHtml(x.id)}" alt="" style="width:78px;height:78px;object-fit:cover;border-radius:8px;border:2px solid ${i === 0 ? 'var(--accent-line)' : 'var(--border)'};background:var(--surface2);" /><div style="font-size:.62rem;color:var(--muted);max-width:78px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escHtml(x.name)}</div></div>`).join('') + '</div>';
      h += '<div style="display:flex;gap:7px;flex-wrap:wrap;">' + btn('🔄 Buscar otra carpeta', 'depFotosBuscar()') + btn('✖ Quitar fotos', 'depFotosQuitar()') + '</div>';
    } else {
      h += '<div style="font-size:.78rem;color:var(--muted);">Busca en tu carpeta "FOTOS PUBLICACIONES" la carpeta que se llame como este producto.</div>';
      h += btn('📷 Buscar fotos en Drive', 'depFotosBuscar()');
    }
    if (estado.msg) h += `<div style="font-size:.78rem;color:var(--amber-text);">${escHtml(estado.msg)}</div>`;
    if (estado.cands) {
      if (estado.cands.length) {
        h += '<div style="font-size:.78rem;">No estoy seguro de cuál es. Elegí la carpeta:</div>' + estado.cands.map((c, i) => `<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:5px 0;border-top:1px solid var(--border);"><div style="font-size:.78rem;"><b>${escHtml(c.name)}</b><div style="color:var(--muted);font-size:.7rem;">${escHtml(c.ruta.join(' / '))} · parecido ${Math.round(c.score * 100)}%</div></div>${btn('Usar', `depFotosElegir(${i})`)}</div>`).join('');
      }
      h += `<div style="display:flex;gap:6px;"><input class="inp" id="depFotosManual" placeholder="Probar con otro nombre..." value="${escHtml(estado.manual)}" /><button class="btn btn-ghost btn-sm" onclick="depFotosManual()">Buscar</button></div>`;
    }
    return h;
  }
  function pintar() {
    const b = box(); if (!b) return;
    b.innerHTML = html();
    b.querySelectorAll('img[data-fid]').forEach(cargarMini);
  }
  async function viaBlob(img, id) {
    try {
      const t = await pedirToken();
      const r = await fetch(`https://www.googleapis.com/drive/v3/files/${id}?alt=media&supportsAllDrives=true`, { headers: { Authorization: 'Bearer ' + t } });
      if (!r.ok) throw new Error('x');
      thumbs[id] = URL.createObjectURL(await r.blob()); img.src = thumbs[id];
    } catch (e) { img.alt = '⚠️'; }
  }
  function cargarMini(img) {
    const id = img.dataset.fid;
    if (thumbs[id]) { img.src = thumbs[id]; return; }
    const it = ((depForm.fotos || {}).items || []).find(x => x.id === id);
    if (it && it.thumb) { img.onerror = () => { img.onerror = null; viaBlob(img, id); }; img.src = it.thumb.replace(/=s\d+/, '=s240'); }
    else viaBlob(img, id);
  }
  async function usar(c) {
    const imgs = (await hijos(c.id, 'imagenes')).sort((a, b) => a.name.localeCompare(b.name, 'es', { numeric: true }));
    estado = { msg: '', cands: null, manual: '' };
    if (!imgs.length) { estado.msg = `La carpeta "${c.name}" no tiene fotos.`; pintar(); return; }
    depForm.fotos = { carpetaId: c.id, carpeta: c.name, ruta: c.ruta.join(' / '), items: imgs.map(i => ({ id: i.id, name: i.name, thumb: i.thumbnailLink || '' })) };
    pintar();
    depActualizarLive();
  }
  async function buscar(consultaManual) {
    const b = box(); if (!b) return;
    estado = { msg: 'Buscando en Drive...', cands: null, manual: consultaManual || '' };
    pintar();
    try {
      const cands = await buscarCandidatas(depForm, consultaManual);
      if (!cands.length) { estado = { msg: 'No encontré una carpeta parecida. Probá con otro nombre.', cands: [], manual: consultaManual || '' }; pintar(); return; }
      if (elegirAuto(cands)) { await usar(cands[0]); return; }
      estado = { msg: '', cands, manual: consultaManual || '' };
      pintar();
    } catch (e) {
      console.error(e);
      estado = { msg: 'No se pudo leer el Drive: ' + e.message, cands: null, manual: '' };
      pintar();
    }
  }
  window.depFotosElegir = function (i) { const c = estado.cands && estado.cands[i]; if (c) usar(c).catch(e => { estado.msg = e.message; pintar(); }); };
  window.depFotosManual = function () { const v = (document.getElementById('depFotosManual') || {}).value || ''; if (v.trim()) buscar(v.trim()); };
  window.depFotosQuitar = function () { depForm.fotos = null; estado = { msg: '', cands: null, manual: '' }; pintar(); depActualizarLive(); };

  window.DepDrive = {
    html, pintar, buscar,
    _test: { norm, puntaje, buscarCandidatas, elegirAuto, setHijos(fn) { hijos = fn; }, setClientId(v) { clientId = v; } }
  };
})();
