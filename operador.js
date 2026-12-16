// Aparato compartido: una sola cuenta, varias personas. Quien está usando la app se cambia con un botón
// o escaneando su "llave" (el código personal que se carga en Usuarios → Autorizados a traslados). Cada movimiento queda a nombre
// de la persona activa. Módulo aislado: lo que necesita se lo pasa index.html en `iniciar`.
(function () {
  'use strict';
  let H = null, modal = null;
  const K_COMP = 'ss_compartido', K_OP = 'ss_operador';
  const get = k => { try { return localStorage.getItem(k); } catch (e) { return null; } };
  const set = (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch (e) {} };

  const compartido = () => get(K_COMP) === '1';
  // Nombre de la persona activa (solo si el aparato está en modo compartido y hay alguien elegido).
  const actual = () => (compartido() && get(K_OP)) || null;
  const autorizados = () => Object.values(H.empleados() || {});
  // Para elegir quién usa el aparato: los autorizados a traslados (tienen llave) + los demás usuarios de la app.
  // Un usuario de la app que ya está como autorizado (aunque con otro largo de nombre: "Vero" / "Veronica") no se repite.
  const norm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
  const mismo = (a, b) => { a = norm(a); b = norm(b); return !!a && !!b && (a === b || a.startsWith(b) || b.startsWith(a)); };
  function lista() {
    const aut = autorizados().map(e => ({ ...e, llave: true }));
    const yo = H.miNombre ? H.miNombre() : '';
    const extra = [];
    for (const n of (H.usuariosApp ? H.usuariosApp() : [])) {
      if (!n || (yo && mismo(n, yo))) continue; // la cuenta del aparato no se elige a sí misma
      if (aut.some(e => mismo(e.nombre, n)) || extra.some(e => mismo(e.nombre, n))) continue;
      extra.push({ nombre: n, llave: false });
    }
    return aut.concat(extra).sort((a, b) => String(a.nombre).localeCompare(String(b.nombre), 'es'));
  }
  const porCodigo = c => autorizados().find(e => String(e.codigo).trim() === String(c || '').trim()) || null;

  function elegir(nombre) {
    set(K_OP, nombre); H.refrescar(); publicar(nombre); cerrar();
    H.toast('👤 Ahora está usando la app: ' + nombre, 'ok');
  }
  // La app llama a esto con cada código escaneado: si es una llave, cambia de persona y devuelve true.
  // Avisa en la nube quién está usando este aparato, para que en Mensajes y Llamadas figure con SU nombre
  // (las llamadas y chats siguen yendo a la cuenta del aparato, pero se ve a quién se está llamando).
  function publicar(nombre) { try { if (H.publicar) H.publicar(nombre || null); } catch (e) {} }
  function intentar(code) {
    if (!H || !compartido()) return false;
    const e = porCodigo(code); if (!e) return false;
    if (H.beep) H.beep(true);
    elegir(e.nombre); return true;
  }
  function armar() {
    if (modal) return;
    modal = document.createElement('div'); modal.className = 'profile-modal'; modal.id = 'opModal';
    modal.addEventListener('click', ev => { if (ev.target === modal && actual()) cerrar(); });
    document.body.appendChild(modal);
  }
  function pintar() {
    const act = actual(), admin = H.esAdmin();
    const btns = lista().map(e => `<button class="btn ${e.nombre === act ? 'btn-primary' : 'btn-ghost'}" data-op="${H.esc(e.nombre)}" style="justify-content:center;padding:14px 10px;font-size:1rem;">👤 ${H.esc(e.nombre)}${e.llave ? '' : ' <span style="font-size:.7rem;opacity:.65;">(sin llave)</span>'}</button>`).join('')
      || '<div style="color:var(--muted);font-size:.8rem;text-align:center;">Todavía no hay autorizados cargados (se cargan en Usuarios → Autorizados a traslados).</div>';
    modal.innerHTML = `<div class="profile-card"><h2 style="font-size:1.05rem;font-weight:700;text-align:center;">¿Quién está usando la app?</h2>
      <div style="display:flex;flex-direction:column;gap:8px;max-height:45vh;overflow:auto;">${btns}</div>
      ${act ? '<button class="btn btn-ghost btn-sm" id="opCerrar" style="justify-content:center;">Cerrar</button>' : ''}
      ${admin ? '<button class="btn btn-ghost btn-sm" id="opMenu" style="justify-content:center;font-size:.8rem;">🧭 Qué pestañas ve este aparato</button>' : ''}
      ${admin ? '<button class="btn btn-ghost btn-sm" id="opDejar" style="justify-content:center;font-size:.72rem;color:var(--muted);">Dejar de compartir este aparato (admin)</button>' : ''}</div>`;
    modal.querySelectorAll('[data-op]').forEach(b => b.addEventListener('click', () => elegir(b.dataset.op)));
    const c = modal.querySelector('#opCerrar'); if (c) c.addEventListener('click', cerrar);
    const mn = modal.querySelector('#opMenu'); if (mn) mn.addEventListener('click', () => { cerrar(); if (window.Menu) window.Menu.configurar(); });
    const d = modal.querySelector('#opDejar'); if (d) d.addEventListener('click', () => { if (confirm('¿Dejar de compartir este aparato? Volverá a usarse con el nombre de la cuenta.')) setCompartido(false); });
  }
  function abrir() { if (!H) return; armar(); pintar(); modal.classList.add('show'); }
  function cerrar() { if (modal) modal.classList.remove('show'); }
  function setCompartido(on) {
    set(K_COMP, on ? '1' : null);
    if (!on) { set(K_OP, null); publicar(null); }
    cerrar(); H.refrescar();
    H.toast(on ? 'Este aparato ahora es compartido: cada persona se identifica con su llave' : 'Este aparato ya no es compartido', 'ok');
    if (on) abrir();
  }
  // Al iniciar sesión en un aparato compartido sin persona elegida, se pregunta quién es.
  function alIniciarSesion() { if (!H || !compartido()) return; if (actual()) publicar(actual()); else abrir(); }
  function alCerrarSesion() { set(K_OP, null); if (H) publicar(null); }

  window.Operador = { iniciar(h) { H = h; }, compartido, actual, intentar, abrir, cerrar, setCompartido, alIniciarSesion, alCerrarSesion, _test: { porCodigo } };
})();
