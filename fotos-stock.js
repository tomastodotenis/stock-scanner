// Fotos de los productos en la pantalla Stock, y el título que lleva a la publicación de MeLi.
// La foto sale de la publicación de MeLi del SKU (la de la variante/color si tiene), vía el Worker (/fotos/sku).
// Se piden solo las de las filas que aparecen en pantalla, de a tandas de 40, y quedan guardadas en el aparato
// (14 días; las que no tienen publicación, 2 horas) para no volver a pedirlas cada vez que se abre Stock.
(function () {
  'use strict';
  const LS = 'ss_fotos_sku4'; // (v4: links a publicaciones pausadas → ahora a la activa) // (v2: se descartan las "sin publicación" guardadas por error el 16/12)
  try { localStorage.removeItem('ss_fotos_sku'); localStorage.removeItem('ss_fotos_sku2'); localStorage.removeItem('ss_fotos_sku3'); } catch (e) {}
  const MAX_INT = 5, ESPERAS = [3000, 8000, 20000, 45000];
  const VENCE_OK = 14 * 864e5, VENCE_SIN = 2 * 3600e3, TANDA = 20; // 20 = una sola consulta a MeLi por tanda (más confiable)
  let H = { worker: () => '', esc: s => String(s == null ? '' : s), hermanos: () => [] };
  let cache = {}; // sku -> {f, g, t}
  try { cache = JSON.parse(localStorage.getItem(LS) || '{}') || {}; } catch (e) { cache = {}; }
  let guardarT = null;
  function guardar() {
    clearTimeout(guardarT);
    guardarT = setTimeout(() => {
      try {
        const ahora = Date.now();
        for (const [k, v] of Object.entries(cache)) if (!v || ahora - v.t > (v.f ? VENCE_OK : VENCE_SIN)) delete cache[k];
        localStorage.setItem(LS, JSON.stringify(cache));
      } catch (e) { /* sin lugar: se sigue con lo que hay en memoria */ }
    }, 800);
  }
  function vigente(sku) {
    const v = cache[sku];
    if (!v) return null;
    if (Date.now() - v.t > (v.f ? VENCE_OK : VENCE_SIN)) return null;
    return v;
  }
  const attr = s => H.esc(s).replace(/"/g, '&quot;');

  // HTML de la foto de una fila. Si todavía no se sabe, queda un lugar "pendiente" que se completa al verse.
  function html(sku) {
    if (!sku) return '<span class="sf sf-vacia">📦</span>';
    const v = vigente(sku);
    if (v && v.f) return `<img class="sf" src="${attr(v.f)}" data-sku="${attr(sku)}" alt="" loading="lazy" onclick="FotosStock.ver(this)" onerror="FotosStock.error(this)" title="Tocá para agrandar">`;
    if (v) return '<span class="sf sf-vacia" title="Sin foto en MeLi">📦</span>';
    return `<span class="sf sf-vacia sf-pend" data-sku="${attr(sku)}">📦</span>`;
  }

  // Pedidos al Worker
  const cola = new Set(), enCurso = new Set(), intentos = {};
  let flushT = null;
  function pedir(sku) {
    if (!sku || enCurso.has(sku) || vigente(sku)) return;
    if ((intentos[sku] || 0) >= MAX_INT) return;
    cola.add(sku);
    clearTimeout(flushT); flushT = setTimeout(flush, 250);
  }
  async function flush() {
    const base = H.worker(); if (!base || !cola.size) return;
    const lote = [...cola].slice(0, TANDA); lote.forEach(s => { cola.delete(s); enCurso.add(s); intentos[s] = (intentos[s] || 0) + 1; });
    try {
      const r = await fetch(`${base}/fotos/sku?skus=${lote.map(encodeURIComponent).join(',')}`);
      const d = r.ok ? await r.json() : null;
      const fotos = (d && d.fotos) || {};
      const ahora = Date.now();
      for (const sku of lote) {
        const f = fotos[sku];
        if (!f) continue; // MeLi no contestó por esta: se reintenta abajo
        if (f.foto) {
          cache[sku] = { f: f.foto, g: f.grande || '', l: f.link || '', t: ahora }; pintar(sku);
          // otros talles del mismo producto que estaban esperando esta foto
          for (const [otro, deQuien] of Object.entries(esperanHermano)) if (deQuien.includes(sku)) { prestar(otro, sku); delete esperanHermano[otro]; }
        } else {
          // Este talle no tiene publicación propia: se usa la foto de otro talle del mismo producto (mismo nombre).
          // Si este mismo se pidió como "hermano" de otro, no se sigue buscando en cadena: queda sin foto.
          const esHermano = Object.values(esperanHermano).some(hs => hs.includes(sku));
          if (esHermano || esperanHermano[sku] || !prestarDeHermano(sku)) { cache[sku] = { f: '', g: '', l: f.link || '', t: ahora }; delete esperanHermano[sku]; }
          pintar(sku);
        }
      }
      // si todos los hermanos que se pidieron tampoco tienen foto, queda sin foto
      for (const [otro, hs] of Object.entries(esperanHermano)) {
        if (hs.every(h => { const v = vigente(h); return (v && !v.f) || (!v && (intentos[h] || 0) >= MAX_INT && !enCurso.has(h) && !cola.has(h)); })) { cache[otro] = { f: '', g: '', l: '', t: ahora }; delete esperanHermano[otro]; pintar(otro); }
      }
      guardar();
    } catch (e) { /* se reintenta abajo */ }
    finally {
      lote.forEach(s => enCurso.delete(s));
      // las que MeLi no contestó (pasa de a ratos, sobre todo con muchas seguidas): se vuelven a pedir,
      // esperando cada vez más (3 s, 8 s, 20 s, 45 s), hasta 5 veces
      const sinRespuesta = lote.filter(s => !cache[s] && !esperanHermano[s] && (intentos[s] || 0) < MAX_INT);
      if (sinRespuesta.length) setTimeout(() => sinRespuesta.forEach(pedir), ESPERAS[Math.min((intentos[sinRespuesta[0]] || 1) - 1, ESPERAS.length - 1)]);
      if (cola.size) flushT = setTimeout(flush, 150);
    }
  }
  const esperanHermano = {}; // sku sin publicación -> skus hermanos que se pidieron para prestarle la foto
  function prestar(sku, de) {
    const v = cache[de]; if (!v || !v.f) return false;
    cache[sku] = { f: v.f, g: v.g, l: v.l, t: Date.now(), de }; pintar(sku); return true;
  }
  function prestarDeHermano(sku) {
    const hs = (H.hermanos(sku) || []).filter(h => h && h !== sku);
    const conFoto = hs.find(h => { const v = vigente(h); return v && v.f; });
    if (conFoto) return prestar(sku, conFoto);
    const aPedir = hs.filter(h => !vigente(h)).slice(0, 12); // todos los talles (hasta 12)
    if (aPedir.length) { esperanHermano[sku] = aPedir; aPedir.forEach(pedir); return true; }
    return false;
  }
  function pintar(sku) {
    document.querySelectorAll('.sf-pend').forEach(el => {
      if (el.getAttribute('data-sku') !== sku) return;
      el.outerHTML = html(sku);
    });
  }

  // Se piden solo las que están (o están por estar) a la vista
  let obs = null;
  function observar(cont) {
    if (!cont) return;
    const pend = cont.querySelectorAll('.sf-pend');
    if (!pend.length) return;
    if (!('IntersectionObserver' in window)) { pend.forEach(el => pedir(el.getAttribute('data-sku'))); return; }
    if (!obs) obs = new IntersectionObserver(ents => {
      ents.forEach(e => { if (e.isIntersecting) { obs.unobserve(e.target); pedir(e.target.getAttribute('data-sku')); } });
    }, { rootMargin: '400px 0px' });
    pend.forEach(el => obs.observe(el));
  }

  function ver(img) {
    const sku = img.getAttribute('data-sku'), v = cache[sku] || {};
    const fila = img.closest('.stbl-row'), nombre = fila && fila.querySelector('.rname') ? fila.querySelector('.rname').textContent : '';
    const ov = document.createElement('div');
    ov.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.82);z-index:9999;display:flex;flex-direction:column;align-items:center;justify-content:center;padding:16px;gap:10px;cursor:zoom-out;';
    const g = document.createElement('img'); g.src = v.g || img.src; g.alt = '';
    g.style.cssText = 'max-width:100%;max-height:78vh;border-radius:10px;background:#fff;object-fit:contain;';
    const t = document.createElement('div'); t.style.cssText = 'color:#fff;font-size:.9rem;text-align:center;max-width:600px;';
    t.textContent = nombre + (sku ? ' · ' + sku : '');
    ov.append(g, t); ov.onclick = () => ov.remove(); document.body.appendChild(ov);
  }
  // Si la miniatura no carga, prueba con la grande; si tampoco, queda la caja
  function error(img) {
    const v = cache[img.getAttribute('data-sku')] || {};
    if (v.g && img.src !== v.g && !img.dataset.prob) { img.dataset.prob = '1'; img.src = v.g; return; }
    const s = document.createElement('span'); s.className = 'sf sf-vacia'; s.textContent = '📦'; img.replaceWith(s);
  }

  // Tocar el título abre la publicación de MeLi (la busca si todavía no se sabe cuál es)
  async function abrir(sku) {
    if (!sku) return;
    const v = vigente(sku);
    if (v && v.l) { window.open(v.l, '_blank', 'noopener'); return; }
    // si antes figuró "sin publicación", se vuelve a buscar (puede haberse publicado o mapeado después)
    const w = window.open('', '_blank'); // se abre ya (si no, el celular la bloquea) y se completa al saber la dirección
    try {
      const r = await fetch(`${H.worker()}/fotos/sku?skus=${encodeURIComponent(sku)}`);
      const f = ((r.ok ? await r.json() : {}).fotos || {})[sku];
      if (f) { cache[sku] = { f: f.foto || '', g: f.grande || '', l: f.link || '', t: Date.now() }; guardar(); pintar(sku); }
      let link = f && f.link;
      if (f && !link) { // este talle no tiene publicación propia: la de otro talle del mismo modelo
        const hs = (H.hermanos(sku) || []).filter(h => h && h !== sku).slice(0, 20);
        const conLink = hs.find(h => { const v = vigente(h); return v && v.l; });
        if (conLink) link = cache[conLink].l;
        else if (hs.length) {
          const r2 = await fetch(`${H.worker()}/fotos/sku?skus=${hs.map(encodeURIComponent).join(',')}`);
          const f2 = (r2.ok ? await r2.json() : {}).fotos || {};
          const h = hs.find(x => f2[x] && f2[x].link);
          if (h) { link = f2[h].link; if (!cache[sku] || !cache[sku].f) { cache[sku] = { f: f2[h].foto || '', g: f2[h].grande || '', l: link, t: Date.now(), de: h }; guardar(); pintar(sku); } }
        }
      }
      if (link) { if (w) w.location.href = link; else location.href = link; return; }
      if (w) w.close();
      (window.showToast || (() => {}))(f ? 'Este producto no tiene publicación en MeLi' : 'No se pudo buscar la publicación, probá de nuevo', 'err');
    } catch (e) { if (w) w.close(); (window.showToast || (() => {}))('No se pudo buscar la publicación, probá de nuevo', 'err'); }
  }

  function iniciar(h) { H = Object.assign(H, h || {}); }
  window.FotosStock = { iniciar, html, observar, ver, error, abrir, _test: { get cache() { return cache; }, flush } };
})();
