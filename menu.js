// Menú por grupos: en vez de 17 pestañas sueltas, 5 grupos arriba y, al tocar uno, sus pestañas.
// El admin (con PIN) ve todo. Desde Usuarios, el admin elige qué pestañas ve cada usuario (los grupos sin pestañas habilitadas no aparecen).
// Si un usuario no tiene nada elegido, se usa la configuración vieja de este aparato (si la hay) y si no, ve todo.
// Módulo aislado: no cambia las pestañas ni las pantallas, solo cuáles se ven. Lo que necesita se lo pasa index.html.
(function () {
  'use strict';
  const GRUPOS = [
    { id: 'deposito', nom: '📦 Depósito', tabs: ['scanner', 'stock', 'mapa', 'traslados', 'sectores', 'ingresos', 'deposito'] },
    { id: 'ventas', nom: '🛒 Ventas', tabs: ['ventas', 'planilla', 'stock'] }, // Stock también acá: los que venden lo consultan
    { id: 'comunicacion', nom: '💬 Comunicación', tabs: ['mensajes', 'solicitudes', 'publicaciones'] },
    { id: 'analisis', nom: '📊 Análisis', tabs: ['ranking', 'alertas', 'promos', 'import'] },
    { id: 'admin', nom: '⚙️ Administración', tabs: ['empleados', 'auditoria', 'meli'] },
  ];
  const SOLO_ADMIN = ['empleados', 'auditoria', 'meli', 'deposito']; // 'alertas' (Stock bajo y frenados) la ve cualquiera; su configuración sigue siendo solo admin
  const K = 'ss_menu_grupos'; // forma vieja (grupos enteros); se sigue leyendo para no perder lo configurado
  const KT = 'ss_menu_tabs';  // pestañas habilitadas en este aparato (sin la clave: todas)
  let H = null, bar = null, modal = null, actual = null;
  const ultima = {};

  const leer = k => { try { const v = JSON.parse(localStorage.getItem(k)); return Array.isArray(v) ? v : null; } catch (e) { return null; } };
  // Pestañas habilitadas (null = todas): primero las del usuario (las elige el admin en Usuarios); si no tiene, las de este
  // aparato (configuración vieja). Si solo hay la configuración más vieja por grupos, se traduce a sus pestañas.
  function permitidas() {
    const u = H && H.permisosUsuario ? H.permisosUsuario() : null;
    if (Array.isArray(u) && u.length) return u;
    const t = leer(KT); if (t) return t;
    const g = leer(K); if (g) return GRUPOS.filter(x => g.includes(x.id)).flatMap(x => x.tabs);
    return null;
  }
  const grupoDe = tab => GRUPOS.find(g => g.tabs.includes(tab)) || null; // el primero (el "dueño" de la pestaña)
  const compartida = tab => GRUPOS.filter(g => g.tabs.includes(tab)).length > 1; // ej. Stock: está en Depósito y en Ventas
  const tabOk = t => H.isAdmin() || (!SOLO_ADMIN.includes(t) && (!permitidas() || permitidas().includes(t)));
  const tabsVisiblesDe = g => g.tabs.filter(tabOk);
  // Un grupo aparece si tiene alguna pestaña propia habilitada. Las compartidas (Stock) no alcanzan solas:
  // así un aparato de caja con Ventas Local + Stock ve solo el grupo Ventas, y no un Depósito con Stock solo.
  function gruposDisponibles() {
    const conPropias = GRUPOS.filter(g => tabsVisiblesDe(g).some(t => !compartida(t)));
    return conPropias.length ? conPropias : GRUPOS.filter(g => tabsVisiblesDe(g).length).slice(0, 1);
  }

  // ¿Esta pestaña se puede abrir en este aparato?
  function puede(tab) { if (!H) return true; return !grupoDe(tab) || tabOk(tab); }
  // Primera pestaña que este aparato puede abrir (para cuando la actual no está habilitada).
  function primeraDisponible() { const g = gruposDisponibles()[0]; return g ? tabsVisiblesDe(g)[0] : null; }
  function tabActual() { const t = document.querySelector('.tab.active'); return t ? t.dataset.tab : null; }
  // Si la pestaña que está abierta no corresponde a este aparato, pasa a la primera que sí; si corresponde, abre su grupo.
  function asegurar() {
    const t = tabActual();
    if (t && !puede(t)) { const d = primeraDisponible(); if (d) { window.switchTab(d); return; } }
    if (t) alCambiarTab(t); else aplicar();
  }

  function estilo() {
    if (document.getElementById('menuEstilo')) return;
    const s = document.createElement('style'); s.id = 'menuEstilo';
    s.textContent = '.tab.tab-oculta{display:none!important}.grupos{display:flex;gap:6px;padding:8px 12px 0;overflow-x:auto;scrollbar-width:none;background:var(--surface);}.grupos::-webkit-scrollbar{display:none}' +
      '.grupo-btn{flex:0 0 auto;border:1px solid var(--border);border-radius:10px;padding:9px 13px;background:var(--surface);color:var(--text);font-size:.82rem;font-weight:700;cursor:pointer;white-space:nowrap;position:relative}' +
      '.grupo-btn.activo{background:var(--accent);color:var(--on-accent);border-color:var(--accent)}.grupo-btn .gpt{display:inline-block;min-width:16px;padding:0 5px;margin-left:6px;border-radius:999px;background:#dc2626;color:#fff;font-size:.68rem;line-height:16px;text-align:center}';
    document.head.appendChild(s);
  }
  function armarBarra() {
    if (bar) return;
    estilo();
    bar = document.createElement('div'); bar.className = 'grupos'; bar.id = 'grupoBar';
    const tabs = document.querySelector('.tabs'); tabs.parentElement.insertBefore(bar, tabs);
    bar.addEventListener('click', e => {
      const b = e.target.closest('[data-g]'); if (!b) return;
      const g = GRUPOS.find(x => x.id === b.dataset.g); if (!g) return;
      if (actual === g.id) { actual = null; aplicar(); return; } // tocar de nuevo el grupo abierto: se contrae el menú y se queda en la pantalla actual
      const dest = (ultima[g.id] && tabOk(ultima[g.id])) ? ultima[g.id] : tabsVisiblesDe(g)[0];
      actual = g.id; aplicar(); if (dest) window.switchTab(dest);
    });
    new MutationObserver(() => contadores()).observe(document.querySelector('.tabs'), { childList: true, subtree: true, characterData: true });
  }
  // Los numeritos de mensajes/solicitudes sin leer también se ven en el grupo (aunque su pestaña esté escondida).
  function contadores() {
    if (!bar) return;
    GRUPOS.forEach(g => {
      const b = bar.querySelector('[data-g="' + g.id + '"]'); if (!b) return;
      let n = 0;
      g.tabs.filter(t => !compartida(t)).forEach(t => { const el = document.querySelector('.tab[data-tab="' + t + '"]'); const m = el && /\((\d+)\)/.exec(el.textContent); if (m) n += +m[1]; });
      let p = b.querySelector('.gpt');
      if (n && !p) { p = document.createElement('span'); p.className = 'gpt'; b.appendChild(p); }
      if (p) { if (n) p.textContent = n; else p.remove(); }
    });
  }
  function aplicar() {
    if (!H) return; armarBarra();
    const disp = gruposDisponibles();
    if (actual && !disp.some(g => g.id === actual)) actual = null;
    bar.innerHTML = disp.map(g => `<button class="grupo-btn${g.id === actual ? ' activo' : ''}" data-g="${g.id}">${g.nom}</button>`).join('');
    const g = GRUPOS.find(x => x.id === actual);
    document.querySelectorAll('.tab').forEach(t => {
      const n = t.dataset.tab, pertenece = grupoDe(n);
      t.classList.toggle('tab-oculta', !!pertenece && !(g && g.tabs.includes(n) && tabOk(n))); // fuera del grupo abierto o no habilitada en este aparato
      const orden = g && g.tabs.includes(n) ? g : pertenece;
      t.style.order = orden ? String(orden.tabs.indexOf(n) + 1) : '0'; // dentro del grupo, en el orden definido arriba
    });
    const barra = document.querySelector('.tabs'); if (barra) barra.style.display = g ? '' : 'none'; // sin grupo abierto no queda una barra vacía
    contadores();
  }
  // Cada vez que se cambia de pestaña (también por avisos, atajos, etc.), el grupo acompaña.
  function alCambiarTab(tab) {
    if (!H) return;
    // Si la pestaña está en el grupo que ya está abierto (ej. Stock desde Ventas), se queda en ese grupo.
    const disp = gruposDisponibles();
    const abierto = disp.find(x => x.id === actual && x.tabs.includes(tab));
    const g = abierto || disp.find(x => x.tabs.includes(tab)) || grupoDe(tab);
    actual = g ? g.id : null;
    if (g) ultima[g.id] = tab;
    aplicar();
  }

  // ── Configuración de pestañas (solo admin): por usuario (desde Usuarios) o, la forma vieja, por aparato ──
  function nombreTab(t) { const el = document.querySelector('.tab[data-tab="' + t + '"]'); return el ? el.textContent.replace(/\s*\(\d+\)\s*$/, '').trim() : t; }
  // Pestañas que se pueden habilitar o no (las de admin quedan siempre fuera: solo con PIN)
  function elegibles() { return GRUPOS.filter(g => g.id !== 'admin').flatMap(g => g.tabs.filter(t => !SOLO_ADMIN.includes(t) && grupoDe(t) === g)); }
  function configurarUsuario(nombre, actuales, guardar) {
    if (!H || !H.isAdmin()) return;
    abrirModal({
      titulo: `🧭 Qué ve ${nombre}`,
      texto: `Marcá las pestañas que ve <b>${nombre}</b> en cualquier aparato donde entre con su cuenta. Si un grupo queda sin ninguna, no aparece. Lo de Administración solo se ve con el PIN de admin.`,
      perm: Array.isArray(actuales) && actuales.length ? actuales : null,
      ok: async ids => { await guardar(ids.length === elegibles().length ? null : ids); },
    });
  }
  function configurar() {
    if (!H || !H.isAdmin()) return;
    abrirModal({
      titulo: '🧭 Qué ve este aparato',
      texto: 'Marcá las pestañas que van a ver las personas que usen este aparato. Si un grupo queda sin ninguna, no aparece. Vos, con tu PIN de admin, siempre ves todo.',
      perm: (() => { const t = leer(KT); if (t) return t; const g = leer(K); return g ? GRUPOS.filter(x => g.includes(x.id)).flatMap(x => x.tabs) : null; })(),
      ok: async (ids, todas) => {
        try {
          localStorage.removeItem(K);
          if (todas) localStorage.removeItem(KT); else localStorage.setItem(KT, JSON.stringify(ids));
        } catch (e) {}
        asegurar(); H.toast('Guardado: así se ve este aparato para los demás', 'ok');
      },
    });
  }
  function abrirModal(o) {
    if (!modal) { modal = document.createElement('div'); modal.className = 'profile-modal'; modal.id = 'menuModal'; document.body.appendChild(modal); }
    const perm = o.perm;
    const grupos = GRUPOS.filter(g => g.id !== 'admin').map(g => ({ g, tabs: g.tabs.filter(t => !SOLO_ADMIN.includes(t) && grupoDe(t) === g) })).filter(x => x.tabs.length);
    modal.innerHTML = `<div class="profile-card" style="max-height:88vh;overflow-y:auto;"><h2 style="font-size:1.05rem;font-weight:700;text-align:center;">${o.titulo}</h2>
      <div style="font-size:.76rem;color:var(--muted);">${o.texto}</div>
      <div style="display:flex;gap:6px;"><button class="btn btn-ghost btn-sm" id="menuTodas" style="flex:1;justify-content:center;">Marcar todas</button><button class="btn btn-ghost btn-sm" id="menuNinguna" style="flex:1;justify-content:center;">Desmarcar todas</button></div>
      ${grupos.map(({ g, tabs }) => `<div style="padding:4px 0;"><div style="font-weight:700;font-size:.9rem;margin-bottom:2px;">${g.nom}</div>
        ${tabs.map(t => `<label style="display:flex;gap:10px;align-items:center;font-size:.92rem;padding:5px 0 5px 14px;"><input type="checkbox" data-tid="${t}" ${!perm || perm.includes(t) ? 'checked' : ''} style="width:20px;height:20px;"> ${nombreTab(t)}${compartida(t) ? ` <span style="font-size:.72rem;color:var(--muted);">(también en ${GRUPOS.filter(x => x.tabs.includes(t) && x !== g).map(x => x.nom.replace(/^\S+\s/, '')).join(', ')})</span>` : ''}</label>`).join('')}</div>`).join('')}
      <div style="display:flex;gap:8px;"><button class="btn btn-primary btn-sm" id="menuOk" style="flex:1;justify-content:center;">Guardar</button><button class="btn btn-ghost btn-sm" id="menuNo" style="flex:1;justify-content:center;">Cancelar</button></div></div>`;
    modal.querySelector('#menuNo').onclick = () => modal.classList.remove('show');
    modal.querySelector('#menuTodas').onclick = () => modal.querySelectorAll('[data-tid]').forEach(c => { c.checked = true; });
    modal.querySelector('#menuNinguna').onclick = () => modal.querySelectorAll('[data-tid]').forEach(c => { c.checked = false; });
    modal.querySelector('#menuOk').onclick = async () => {
      const cajas = [...modal.querySelectorAll('[data-tid]')], ids = cajas.filter(c => c.checked).map(c => c.dataset.tid);
      if (!ids.length) { H.toast('Marcá al menos una pestaña', 'err'); return; }
      modal.classList.remove('show');
      await o.ok(ids, ids.length === cajas.length);
    };
    modal.classList.add('show');
  }

  // Resumen para la lista de Usuarios: "todo" o "6 de 14"
  function resumen(perm) { const e = elegibles(); const p = Array.isArray(perm) && perm.length ? perm.filter(t => e.includes(t)) : null; return !p || p.length === e.length ? 'Ve todas las pestañas' : `Ve ${p.length} de ${e.length} pestañas`; }

  window.Menu = { iniciar(h) { H = h; asegurar(); }, aplicar, asegurar, alCambiarTab, puede, configurar, configurarUsuario, resumen, _test: { GRUPOS, permitidas, elegibles } };
})();
