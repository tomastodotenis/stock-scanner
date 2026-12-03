// Avisos de la app: sonido de mensajes, permiso de notificaciones, registro del aparato para recibir avisos
// con la app cerrada (push), globito con la cantidad de mensajes, y la revisión "🩺 Revisar avisos".
// Módulo aislado: lo que necesita de la app se lo pasa index.html en `iniciar`.
(function () {
  'use strict';
  let H = {
    fb: () => window._fb, user: () => null, toast: () => {}, esc: s => String(s == null ? '' : s),
    audio: () => (typeof window.ensureAudioCtx === 'function' ? window.ensureAudioCtx() : null),
    logError: () => {}, vapid: '', worker: '', prueba: () => !!window.ENTORNO_PRUEBA, refrescarBadge: () => {}
  };

  // ── Sonido de los mensajes (distinto al beep de escaneo). Se elige en Mensajes y queda en este aparato. ──
  const MSG_TONOS = {
    campanita: { n: 'Campanita', t: [[988, 0, .5, 'sine'], [1319, .13, .6, 'sine']] },
    gota: { n: 'Gota', t: [[1400, 0, .18, 'sine', 520], [900, .2, .25, 'sine', 420]] },
    doble: { n: 'Doble toque', t: [[740, 0, .2, 'triangle'], [740, .17, .28, 'triangle']] },
    suave: { n: 'Suave', t: [[523, 0, .35, 'sine'], [659, .1, .35, 'sine'], [784, .2, .55, 'sine']] }
  };
  function tonoActual() { let t = 'campanita'; try { t = localStorage.getItem('ss_msgTono') || t; } catch (e) {} return MSG_TONOS[t] ? t : 'campanita'; }
  function tono(nombre) {
    try {
      const ctx = H.audio(); if (!ctx) return;
      const def = MSG_TONOS[nombre || tonoActual()];
      const tocar = () => {
        try {
          const t0 = ctx.currentTime;
          def.t.forEach(([f, d, dur, tipo, fin]) => {
            const o = ctx.createOscillator(), g = ctx.createGain();
            o.type = tipo; o.connect(g); g.connect(ctx.destination);
            o.frequency.setValueAtTime(f, t0 + d); if (fin) o.frequency.exponentialRampToValueAtTime(fin, t0 + d + dur);
            g.gain.setValueAtTime(.0001, t0 + d); g.gain.exponentialRampToValueAtTime(.35, t0 + d + .015); g.gain.exponentialRampToValueAtTime(.0001, t0 + d + dur);
            o.start(t0 + d); o.stop(t0 + d + dur + .02);
          });
        } catch (e) {}
      };
      if (ctx.state === 'running') { tocar(); return; }
      const ini = Date.now(), p = ctx.resume && ctx.resume();
      if (p && p.then) p.then(() => { if (Date.now() - ini < 1200 && ctx.state === 'running') tocar(); }).catch(() => {});
    } catch (e) {}
  }
  function elegirTono(v) { try { localStorage.setItem('ss_msgTono', v); } catch (e) {} tono(v); }

  // ── Aviso del sistema cuando llega un mensaje y la app está en segundo plano ──
  function mostrar(titulo, texto, tag) {
    if (!document.hidden || !('Notification' in window) || Notification.permission !== 'granted') return;
    const opts = { body: String(texto || '').slice(0, 140), tag, icon: 'favicon.png', renotify: true, vibrate: [120, 60, 120], silent: false };
    const directa = () => { try { new Notification(titulo, opts); } catch (e) {} };
    try {
      if (navigator.serviceWorker && navigator.serviceWorker.getRegistration) {
        navigator.serviceWorker.getRegistration().then(r => { if (r) r.showNotification(titulo, opts); else directa(); }).catch(directa);
      } else directa();
    } catch (e) {}
  }

  // ── Globito con la cantidad de mensajes sin leer ──
  function badge(n) {
    try { if (navigator.setAppBadge) { (n ? navigator.setAppBadge(n) : navigator.clearAppBadge()).catch(() => {}); } } catch (e) {}
    document.title = (n ? '(' + n + ') ' : '') + document.title.replace(/^\(\d+\)\s*/, '');
    // El service worker usa este número como base para seguir contando cuando llegan avisos con la app cerrada.
    try { if (window.caches) caches.open('ss-badge').then(c => c.put('/n', new window.Response(String(n)))).catch(() => {}); } catch (e) {}
  }

  // ── Permiso y registro del aparato para recibir avisos con la app cerrada ──
  function pintarBotonPermiso() {
    const b = document.getElementById('msgNotifBox'); if (!b) return;
    if (!('Notification' in window) || Notification.permission === 'granted') { b.style.display = 'none'; return; }
    b.style.display = 'block';
    b.innerHTML = Notification.permission === 'denied'
      ? '🔕 Los avisos están bloqueados para esta app. Activalos desde los ajustes del celular o del navegador.'
      : '<div style="display:flex;align-items:center;gap:8px;justify-content:space-between;"><span>🔔 Activá los avisos para enterarte de los mensajes nuevos.</span><button class="btn btn-primary btn-sm" onclick="msgPedirPermiso()">Activar</button></div>';
  }
  async function pedirPermiso() {
    try { await Notification.requestPermission(); } catch (e) {}
    pintarBotonPermiso();
    if (Notification.permission === 'granted') {
      const ok = await registrarPush();
      H.toast(ok ? '🔔 Avisos activados en este aparato' : 'Avisos activados solo con la app abierta (este navegador no permite push)', ok ? 'ok' : 'err');
    }
  }
  async function registrarPush() {
    try {
      const u = H.user();
      if (!u || !('Notification' in window) || Notification.permission !== 'granted' || !('serviceWorker' in navigator)) return false;
      if (H.prueba()) return false; // los avisos del entorno de prueba no se registran
      if (!H.vapid || H.vapid.startsWith('__')) return false;
      const f = H.fb();
      if (!(await f.isSupported())) return false;
      const reg = await navigator.serviceWorker.register('firebase-messaging-sw.js');
      await navigator.serviceWorker.ready;
      const token = await f.getToken(f.getMessaging(), { vapidKey: H.vapid, serviceWorkerRegistration: reg });
      if (!token) return false;
      const prev = localStorage.getItem('ss_pushToken'), prevUid = localStorage.getItem('ss_pushUid');
      if (prev !== token || prevUid !== u.uid) {
        const { db, doc, setDoc, arrayUnion, arrayRemove } = f;
        await setDoc(doc(db, 'perfiles', u.uid), { pushTokens: arrayUnion(token) }, { merge: true });
        if (prev && prev !== token && prevUid === u.uid) setDoc(doc(db, 'perfiles', u.uid), { pushTokens: arrayRemove(prev) }, { merge: true }).catch(() => {});
        localStorage.setItem('ss_pushToken', token); localStorage.setItem('ss_pushUid', u.uid);
      }
      return true;
    } catch (e) { console.error('push', e); H.logError('push-registro', e && e.message || String(e)); return false; }
  }
  async function quitarPushToken() {
    try {
      const u = H.user(), t = localStorage.getItem('ss_pushToken');
      if (!t || !u || localStorage.getItem('ss_pushUid') !== u.uid) return;
      const { db, doc, setDoc, arrayRemove } = H.fb();
      await setDoc(doc(db, 'perfiles', u.uid), { pushTokens: arrayRemove(t) }, { merge: true });
      localStorage.removeItem('ss_pushToken'); localStorage.removeItem('ss_pushUid');
    } catch (e) { console.error(e); }
  }
  async function notificarPush(chatId) {
    try {
      const idToken = await H.user().getIdToken();
      await fetch(H.worker + '/push/mensaje', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + idToken }, body: JSON.stringify({ chatId }) });
    } catch (e) { console.error('push aviso', e); }
  }

  // ── "🩺 Revisar avisos": qué le falta a este aparato y pruebas ──
  async function diagnostico() {
    const box = document.getElementById('msgDiagBox'); if (!box) return;
    if (box.style.display === 'block') { box.style.display = 'none'; return; } // segundo toque: se esconde
    box.style.display = 'block'; box.textContent = 'Revisando...';
    const ok = b => b ? '✔' : '✖', L = [];
    const perm = ('Notification' in window) ? Notification.permission : 'no disponible';
    L.push([perm === 'granted', 'Permiso de avisos: ' + ({ granted: 'activado', denied: 'BLOQUEADO (activalo en los ajustes del celular/navegador)', default: 'sin decidir' }[perm] || perm)]);
    const inst = (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true;
    L.push([inst, 'App instalada en el inicio: ' + (inst ? 'sí' : 'no (abierta en el navegador; el globito del ícono solo anda instalada)')]);
    let reg = null; try { reg = await navigator.serviceWorker.getRegistration(); } catch (e) {}
    L.push([!!(reg && reg.active), 'Servicio de avisos: ' + (reg && reg.active ? 'activo' : 'no registrado')]);
    const tok = localStorage.getItem('ss_pushToken'); let enPerfil = false;
    try {
      const u = H.user();
      if (tok && u) { const { db, doc, getDoc } = H.fb(); const d = await getDoc(doc(db, 'perfiles', u.uid)); enPerfil = ((d.data() || {}).pushTokens || []).includes(tok); }
    } catch (e) {}
    L.push([enPerfil, 'Este aparato registrado para recibir avisos: ' + (enPerfil ? 'sí' : 'no')]);
    const ll = window.Llamadas ? window.Llamadas.estado() : 'no cargado';
    L.push([ll === 'activa', 'Recibir llamadas: ' + (ll === 'activa' ? 'activo' : ll === 'no cargado' ? 'falta cargar llamadas.js' : ll)]);
    L.push([!!navigator.setAppBadge, 'Globito con número en el ícono: ' + (navigator.setAppBadge ? 'lo permite este aparato' : 'no lo permite este aparato/navegador')]);
    box.innerHTML = L.map(([b, t]) => `<div>${ok(b)} ${H.esc(t)}</div>`).join('') +
      '<div style="display:flex;gap:7px;flex-wrap:wrap;margin-top:6px;"><button class="btn btn-primary btn-sm" onclick="msgReactivarAvisos()">🔔 Reactivar avisos</button><button class="btn btn-ghost btn-sm" onclick="msgProbarAviso()">📣 Probar aviso con sonido</button></div>' +
      '<div style="color:var(--muted);margin-top:5px;">Si todo está en ✔ y igual no suena con la pantalla bloqueada, mirá en los ajustes del celular que las notificaciones de esta app tengan sonido activado y que no esté en ahorro de batería.</div>';
  }
  async function reactivar() {
    try { if ('Notification' in window && Notification.permission === 'default') await Notification.requestPermission(); } catch (e) {}
    localStorage.removeItem('ss_pushToken');
    const ok = await registrarPush();
    H.toast(ok ? '🔔 Avisos reactivados en este aparato' : 'No se pudo (revisá el permiso de avisos)', ok ? 'ok' : 'err');
    diagnostico();
  }
  async function probarAviso() {
    try {
      const reg = await navigator.serviceWorker.getRegistration();
      if (!reg || Notification.permission !== 'granted') { H.toast('Primero activá el permiso de avisos', 'err'); return; }
      await reg.showNotification('🔔 Prueba de aviso', { body: 'Si lo ves y suena, este aparato está bien configurado.', tag: 'prueba', icon: 'favicon.png', vibrate: [200, 100, 200], renotify: true, silent: false });
      try { if (navigator.setAppBadge) { navigator.setAppBadge(1); setTimeout(H.refrescarBadge, 8000); } } catch (e) {}
    } catch (e) { H.toast('No se pudo mostrar el aviso de prueba', 'err'); }
  }

  // El selector de sonido se llena solo al cargar la página.
  function llenarSelector() {
    const sel = document.getElementById('msgTonoSel'); if (!sel) return;
    sel.innerHTML = Object.entries(MSG_TONOS).map(([k, v]) => `<option value="${k}">${v.n}</option>`).join('');
    sel.value = tonoActual();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', llenarSelector); else llenarSelector();

  // Nombres que usan los botones del HTML.
  window.msgElegirTono = elegirTono; window.msgProbarTono = () => tono();
  window.msgPedirPermiso = pedirPermiso; window.msgDiagnostico = diagnostico;
  window.msgReactivarAvisos = reactivar; window.msgProbarAviso = probarAviso;

  window.Avisos = {
    iniciar(h) { H = Object.assign(H, h); },
    tono, mostrar, badge, pintarBotonPermiso, registrarPush, quitarPushToken, notificarPush,
    _test: { MSG_TONOS, tonoActual }
  };
})();
