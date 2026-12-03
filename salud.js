// Panel de salud del sistema (solo admin): junta en una pantalla si la sincronización con Odoo, las copias de
// seguridad, los avisos, las llamadas y los errores registrados están bien.
// Módulo aislado: no usa variables globales de la app; todo lo que necesita se lo pasa index.html en `iniciar`.
(function () {
  'use strict';
  const HORA = 36e5, DIA = 24 * HORA;
  let H = null;

  const esc = x => String(x == null ? '' : x).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const aMs = v => { if (!v) return null; if (v.toMillis) return v.toMillis(); const t = new Date(v).getTime(); return isNaN(t) ? null : t; };
  function hace(ms) {
    if (ms == null) return 'nunca';
    if (ms < 90 * 1000) return 'recién';
    if (ms < HORA) return Math.round(ms / 60000) + ' min';
    if (ms < DIA) return Math.round(ms / HORA) + ' h';
    return Math.round(ms / DIA) + ' d';
  }

  // Agrupa los errores iguales (mismo tipo y mensaje) para que 40 avisos iguales sean una sola línea.
  function agruparErrores(lista, ahora) {
    const g = {};
    lista.forEach(e => {
      const k = (e.tipo || '') + '|' + (e.mensaje || '');
      const f = aMs(e.fecha);
      const x = g[k] || (g[k] = { tipo: e.tipo || '', mensaje: e.mensaje || '', veces: 0, ultima: 0, builds: new Set(), usuarios: new Set() });
      x.veces++; if (f && f > x.ultima) x.ultima = f;
      if (e.build) x.builds.add(e.build); if (e.usuario) x.usuarios.add(e.usuario);
    });
    return Object.values(g).sort((a, b) => b.ultima - a.ultima)
      .map(x => ({ tipo: x.tipo, mensaje: x.mensaje, veces: x.veces, hace: hace(ahora - x.ultima), builds: [...x.builds], usuarios: [...x.usuarios] }));
  }

  // Convierte los datos crudos en una lista de controles con estado: ok, aviso o error.
  // `d` = { catMeta, stock:{depId:{upd}}, bkMeta, backups, meli, perfiles:[{pushTokens}], errores:[], llamadas:'activa'|... }
  function evaluar(d, ahora) {
    const c = [];
    const add = (nombre, estado, detalle) => c.push({ nombre, estado, detalle });
    const edad = (iso) => { const t = aMs(iso); return t == null ? null : ahora - t; };

    // Odoo / catálogo
    const eCat = edad(d.catMeta && d.catMeta.upd);
    if (!d.catMeta) add('Catálogo en la nube', 'error', 'No se encontró el catálogo guardado.');
    else add('Catálogo en la nube', eCat > 7 * DIA ? 'error' : eCat > 2 * DIA ? 'aviso' : 'ok',
      `${(d.catMeta.count || 0).toLocaleString('es-AR')} productos · última sincronización con Odoo hace ${hace(eCat)}`);

    // Stock por depósito
    Object.keys(d.stock || {}).forEach(dep => {
      const e = edad(d.stock[dep] && d.stock[dep].upd);
      add('Stock · ' + dep, e == null ? 'aviso' : e > 14 * DIA ? 'aviso' : 'ok', e == null ? 'Sin fecha de última actualización.' : 'Última actualización hace ' + hace(e));
    });

    // Copias de seguridad (del catálogo, dentro de la app) y backups completos (proceso programado)
    const slots = (d.bkMeta && d.bkMeta.slots) || [];
    const ultSlot = slots.reduce((m, s) => Math.max(m, aMs(s && s.upd) || 0), 0);
    add('Copias del catálogo', !slots.length ? 'aviso' : ahora - ultSlot > 30 * DIA ? 'aviso' : 'ok',
      !slots.length ? 'Todavía no hay copias guardadas.' : `${slots.length} copia(s) · la última hace ${hace(ahora - ultSlot)}`);
    const eB = edad(d.backups && d.backups.upd);
    add('Backup completo diario', !d.backups ? 'aviso' : eB > 3 * DIA ? 'error' : eB > 36 * HORA ? 'aviso' : 'ok',
      !d.backups ? 'Sin configurar todavía (ver tools/README-backups.md).' : `Último backup hace ${hace(eB)}${d.backups.docs ? ' · ' + d.backups.docs.toLocaleString('es-AR') + ' documentos' : ''}`);

    // MeLi
    const eM = edad(d.meli && d.meli.upd);
    add('Mercado Libre (configuración)', !d.meli ? 'aviso' : 'ok', !d.meli ? 'Sin configuración guardada.' : 'Configuración guardada hace ' + hace(eM));

    // Avisos
    const conAvisos = (d.perfiles || []).filter(p => (p.pushTokens || []).length).length;
    add('Avisos en aparatos', conAvisos ? 'ok' : 'aviso', conAvisos ? conAvisos + ' persona(s) con avisos activados' : 'Nadie tiene avisos activados.');

    // Llamadas (de este aparato)
    add('Llamadas en este aparato', d.llamadas === 'activa' ? 'ok' : 'aviso', d.llamadas === 'activa' ? 'Listo para recibir llamadas.' : 'Estado: ' + (d.llamadas || 'sin datos'));

    // Errores de las últimas 24 h
    const rec = (d.errores || []).filter(e => { const t = aMs(e.fecha); return t && ahora - t < DIA; });
    add('Errores de las últimas 24 h', rec.length === 0 ? 'ok' : rec.length <= 5 ? 'aviso' : 'error', rec.length === 0 ? 'Sin errores registrados.' : rec.length + ' error(es) registrados');

    return { controles: c, errores: agruparErrores(d.errores || [], ahora) };
  }

  async function leer() {
    const { db, doc, getDoc, collection, getDocs, query, orderBy, limit } = H.fb();
    const g = async (col, id) => { try { const s = await getDoc(doc(db, col, id)); return s.exists() ? s.data() : null; } catch (e) { return null; } };
    const d = { stock: {} };
    const deps = H.depositos ? H.depositos() : ['dep_a', 'dep_b'];
    const r = await Promise.all([g('config', 'catalogo_meta'), g('config', 'catalogo_bk_meta'), g('config', 'backups'), g('config', 'meli')]);
    [d.catMeta, d.bkMeta, d.backups, d.meli] = r;
    await Promise.all(deps.map(async dep => { const s = await g('stock', dep); d.stock[dep] = s ? { upd: s.upd } : null; }));
    try { d.perfiles = (await getDocs(collection(db, 'perfiles'))).docs.map(x => x.data()); } catch (e) { d.perfiles = []; }
    try { d.errores = (await getDocs(query(collection(db, 'errores'), orderBy('fecha', 'desc'), limit(200)))).docs.map(x => x.data()); } catch (e) { d.errores = []; d.erroresFallo = true; }
    d.llamadas = window.Llamadas ? window.Llamadas.estado() : 'no cargado';
    return d;
  }

  const ICONO = { ok: '✔', aviso: '⚠', error: '✖' };
  const ROTULO = { ok: 'Bien', aviso: 'Atención', error: 'Problema' };
  function html(res, d) {
    const filas = res.controles.map(c => `<div style="display:flex;gap:8px;padding:7px 0;border-bottom:1px solid var(--border);">
      <div style="flex:none;width:76px;font-weight:700;">${ICONO[c.estado]} ${ROTULO[c.estado]}</div>
      <div style="min-width:0;"><div style="font-weight:700;">${esc(c.nombre)}</div><div style="color:var(--muted);">${esc(c.detalle)}</div></div></div>`).join('');
    const errs = res.errores.slice(0, 15).map(e => `<div style="padding:6px 0;border-bottom:1px solid var(--border);">
      <div><b>${esc(e.tipo)}</b> · ${e.veces} vez/veces · última hace ${esc(e.hace)}</div>
      <div style="color:var(--muted);word-break:break-word;">${esc(e.mensaje)}</div>
      <div style="color:var(--muted);font-size:.7rem;">Versión ${esc(e.builds.join(', ') || '—')} · ${esc(e.usuarios.join(', ') || '—')}</div></div>`).join('');
    return filas + `<div style="font-weight:700;margin:12px 0 4px;">Errores recientes (agrupados)</div>` +
      (d.erroresFallo ? '<div style="color:var(--muted);">No se pudieron leer los errores (revisá los permisos de la colección "errores").</div>'
        : errs || '<div style="color:var(--muted);">Sin errores.</div>');
  }

  async function mostrar(destino) {
    if (!H || !destino) return;
    destino.innerHTML = '<div style="color:var(--muted);">Revisando…</div>';
    try {
      const d = await leer();
      const res = evaluar(d, Date.now());
      destino.innerHTML = html(res, d);
    } catch (e) { destino.innerHTML = '<div>No se pudo revisar: ' + esc(e.message || e) + '</div>'; }
  }

  window.Salud = { iniciar(h) { H = h; }, mostrar, _test: { evaluar, agruparErrores, hace } };
})();
