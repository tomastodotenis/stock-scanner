// Menú por grupos: en vez de 17 pestañas sueltas, 5 grupos arriba y, al tocar uno, sus pestañas.
// El admin (con PIN) ve todo. Cada aparato puede mostrar solo los grupos que el admin le habilite.
// Módulo aislado: no cambia las pestañas ni las pantallas, solo cuáles se ven. Lo que necesita se lo pasa index.html.
(function () {
  'use strict';
  const GRUPOS = [
    { id: 'deposito', nom: '📦 Depósito', tabs: ['stock', 'mapa', 'traslados', 'solicitudes', 'sectores', 'deposito'] },
    { id: 'ventas', nom: '🛒 Ventas', tabs: ['ventas', 'planilla', 'promos', 'meli'] },
    { id: 'comunicacion', nom: '💬 Comunicación', tabs: ['mensajes', 'historial'] },
    { id: 'analisis', nom: '📊 Análisis', tabs: ['ranking', 'auditoria', 'import'] },
    { id: 'admin', nom: '⚙️ Administración', tabs: ['empleados', 'alertas'] },
  ];
  const SOLO_ADMIN = ['empleados', 'alertas', 'auditoria', 'meli', 'deposito'];
  const K = 'ss_menu_grupos';
  let H = null, bar = null, modal = null, actual = null;
  const ultima = {};

  const get = () => { try { return localStorage.getItem(K); } catch (e) { return null; } };
  const habilitados = () => { try { const v = JSON.parse(get()); return Array.isArray(v) ? v : null; } catch (e) { return null; } }; // null = todos
  const grupoDe = tab => GRUPOS.find(g => g.tabs.includes(tab)) || null;
  const grupoOk = g => H.isAdmin() || !habilitados() || habilitados().includes(g.id);
  const tabOk = t => H.isAdmin() || !SOLO_ADMIN.includes(t);
  const tabsVisiblesDe = g => g.tabs.filter(tabOk);
  const gruposDisponibles = () => GRUPOS.filter(g => grupoOk(g) && tabsVisiblesDe(g).length);

  // ¿Esta pestaña se puede abrir en este aparato? (Escanear siempre sí.)
  function puede(tab) { if (!H) return true; const g = grupoDe(tab); return !g || H.isAdmin() || grupoOk(g); }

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
      if (actual === g.id) { actual = null; aplicar(); window.switchTab('scanner'); return; } // tocar de nuevo el grupo abierto: se contrae el menú y vuelve a Escanear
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
      g.tabs.forEach(t => { const el = document.querySelector('.tab[data-tab="' + t + '"]'); const m = el && /\((\d+)\)/.exec(el.textContent); if (m) n += +m[1]; });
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
      t.classList.toggle('tab-oculta', !!pertenece && !(g && g.tabs.includes(n)));
      t.style.order = pertenece ? String(pertenece.tabs.indexOf(n) + 1) : '0'; // dentro del grupo, en el orden definido arriba
    });
    contadores();
  }
  // Cada vez que se cambia de pestaña (también por avisos, atajos, etc.), el grupo acompaña.
  function alCambiarTab(tab) {
    if (!H) return;
    const g = grupoDe(tab);
    actual = g ? g.id : null;
    if (g) ultima[g.id] = tab;
    aplicar();
  }

  // ── Configuración por aparato (solo admin) ──
  function configurar() {
    if (!H || !H.isAdmin()) return;
    if (!modal) { modal = document.createElement('div'); modal.className = 'profile-modal'; modal.id = 'menuModal'; document.body.appendChild(modal); }
    const hab = habilitados();
    modal.innerHTML = `<div class="profile-card"><h2 style="font-size:1.05rem;font-weight:700;text-align:center;">🧭 Qué ve este aparato</h2>
      <div style="font-size:.76rem;color:var(--muted);">Marcá los grupos que van a ver las personas que usen este aparato. Vos, con tu PIN de admin, siempre ves todo.</div>
      ${GRUPOS.filter(g => g.id !== 'admin').map(g => `<label style="display:flex;gap:10px;align-items:center;font-size:.95rem;padding:6px 0;"><input type="checkbox" data-gid="${g.id}" ${!hab || hab.includes(g.id) ? 'checked' : ''} style="width:20px;height:20px;"> ${g.nom}</label>`).join('')}
      <div style="display:flex;gap:8px;"><button class="btn btn-primary btn-sm" id="menuOk" style="flex:1;justify-content:center;">Guardar</button><button class="btn btn-ghost btn-sm" id="menuNo" style="flex:1;justify-content:center;">Cancelar</button></div></div>`;
    modal.querySelector('#menuNo').onclick = () => modal.classList.remove('show');
    modal.querySelector('#menuOk').onclick = () => {
      const ids = [...modal.querySelectorAll('[data-gid]')].filter(c => c.checked).map(c => c.dataset.gid);
      try { if (ids.length === GRUPOS.length - 1) localStorage.removeItem(K); else localStorage.setItem(K, JSON.stringify(ids)); } catch (e) {}
      modal.classList.remove('show'); aplicar(); H.toast('Guardado: así se ve este aparato para los demás', 'ok');
    };
    modal.classList.add('show');
  }

  window.Menu = { iniciar(h) { H = h; aplicar(); }, aplicar, alCambiarTab, puede, configurar, _test: { GRUPOS, habilitados } };
})();
