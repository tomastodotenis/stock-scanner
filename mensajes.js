// Mensajería interna de Stock Scanner: chats 1 a 1 y el canal "Todos".
// chats/{chatId}: chat 1 a 1 → id = los dos uid ordenados y unidos con "_" (solo lo leen esos dos; lo garantizan las reglas de Firestore).
// chats/todos: canal general que ve todo el equipo. Los mensajes viven en chats/{chatId}/mensajes.
// Módulo aislado: no usa variables de index.html. Lo que necesita (sesión, Firebase, avisos, sonido, presencia) llega por iniciar({...}).
// La pantalla (HTML y estilos .msg-*) sigue en index.html; acá está la lógica.
// Confirmaciones (como WhatsApp), en el documento del chat: entregado.{uid} = hasta cuándo le llegaron los mensajes a su app,
// leido.{uid} = hasta cuándo los vio con el chat abierto. En mis mensajes: 🕓 enviando · ✓ enviado · ✓✓ entregado · ✓✓ azul leído.
(function () {
  'use strict';
  let H = null;
  let usuariosDB = {}, chatsDB = {}, chatAbierto = null, chatOtroUid = null;
  let unsubPerfiles = null, unsubChats = null, unsubTodos = null, unsubHilo = null;
  let mensajesChat = [], ultimoVisto = {}, listo = { dm: false, todos: false };

  const esc = x => (H && H.esc ? H.esc(x) : String(x == null ? '' : x).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])));
  const tsMs = t => (t && t.toMillis ? t.toMillis() : (typeof t === 'number' ? t : 0));
  const pagina = () => document.getElementById('page-mensajes');
  const paginaActiva = () => !!pagina()?.classList.contains('active');

  function miUid() { const u = H && H.usuario(); return u ? u.uid : null; }
  function dmId(otroUid) { return [miUid(), otroUid].sort().join('_'); }
  function noLeido(chat) {
    const yo = miUid();
    if (!chat || !yo || !chat.ultimoDe || chat.ultimoDe === yo) return false;
    return tsMs(chat.ultimoAt) > tsMs((chat.leido || {})[yo]);
  }
  function enLinea(uid) { return !!(H && H.enLinea && H.enLinea(uid)); }
  function nombre(uid) { const u = usuariosDB[uid]; return (u && (u.operador || u.nombre || (u.email || '').split('@')[0])) || 'Usuario'; }
  function viendo(chatId) { return chatAbierto === chatId && !document.hidden && paginaActiva(); }
  function cuando(t) {
    const ms = tsMs(t); if (!ms) return '';
    const d = new Date(ms);
    return d.toDateString() === new Date().toDateString()
      ? d.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' })
      : d.toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit' });
  }

  // ── Llegada de mensajes y avisos ──
  function procesarChat(id, data, inicial) {
    const prev = ultimoVisto[id] || 0;
    const ms = tsMs(data.ultimoAt);
    chatsDB[id] = { id, ...data };
    ultimoVisto[id] = Math.max(prev, ms);
    if (!inicial && ms > prev && data.ultimoDe && data.ultimoDe !== miUid()) {
      if (viendo(id)) marcarLeido(id);
      else avisar(id, data);
    }
    // Me llegó un mensaje que todavía no figuraba como entregado (también los que llegaron con la app cerrada)
    if (data.ultimoDe && data.ultimoDe !== miUid() && !viendo(id)) {
      const yo = miUid();
      if (ms && ms > tsMs((data.entregado || {})[yo]) && ms > tsMs((data.leido || {})[yo])) marcarEntregado(id);
    }
  }
  async function marcarEntregado(chatId) {
    const yo = miUid(), chat = chatsDB[chatId];
    if (!yo || !chat) return;
    chat.entregado = { ...(chat.entregado || {}), [yo]: Math.max(Date.now(), tsMs(chat.ultimoAt)) };
    try { const { db, doc, setDoc, serverTimestamp } = H.fb(); await setDoc(doc(db, 'chats', chatId), { entregado: { [yo]: serverTimestamp() } }, { merge: true }); }
    catch (e) { console.error(e); }
  }
  function avisar(id, data) {
    const de = data.ultimoDeNombre || nombre(data.ultimoDe);
    const titulo = id === 'todos' ? `💬 ${de} en Todos` : `💬 ${de}`;
    const texto = String(data.ultimoMsg || '');
    H.toast(`${titulo}: ${texto.length > 45 ? texto.slice(0, 45) + '…' : texto}`, 'ok');
    try { H.tono && H.tono(); } catch (e) { /* sin sonido */ }
    try { H.vibrar && H.vibrar(true); } catch (e) { /* sin vibración */ }
    if (window.Avisos) window.Avisos.mostrar(titulo, texto, 'chat_' + id);
  }
  function cantidadNoLeidos() { return Object.values(chatsDB).filter(noLeido).length; }
  function badge() {
    const n = cantidadNoLeidos();
    const tab = document.querySelector('.tab[data-tab="mensajes"]');
    if (tab) tab.textContent = n ? `💬 Mensajes (${n})` : '💬 Mensajes';
    if (window.Avisos) window.Avisos.badge(n);
  }
  async function marcarLeido(chatId) {
    const yo = miUid(), chat = chatsDB[chatId];
    if (!yo || !chat) return;
    // marca local al instante (evita escrituras repetidas mientras llega la confirmación)
    chat.leido = { ...(chat.leido || {}), [yo]: Math.max(Date.now(), tsMs(chat.ultimoAt)) };
    badge();
    try { const { db, doc, setDoc, serverTimestamp } = H.fb(); await setDoc(doc(db, 'chats', chatId), { leido: { [yo]: serverTimestamp() }, entregado: { [yo]: serverTimestamp() } }, { merge: true }); }
    catch (e) { console.error(e); }
  }

  // ── Confirmaciones de entrega y lectura de mis mensajes ──
  // Devuelve {estado: 'enviando'|'enviado'|'entregado'|'leido', vieron:[nombres], llegaron:[nombres], total}
  function estadoMensaje(chatId, m) {
    const chat = chatsDB[chatId] || {}, at = tsMs(m.at);
    if (m.pendiente || !at) return { estado: 'enviando', vieron: [], llegaron: [], total: 0 };
    const yo = miUid();
    const otros = chatId === 'todos' ? Object.keys(usuariosDB).filter(u => u !== yo) : chatId.split('_').filter(u => u !== yo);
    const leyo = u => tsMs((chat.leido || {})[u]) >= at;
    const llego = u => leyo(u) || tsMs((chat.entregado || {})[u]) >= at;
    const vieron = otros.filter(leyo), llegaron = otros.filter(llego);
    const estado = otros.length && vieron.length === otros.length ? 'leido' : otros.length && llegaron.length === otros.length ? 'entregado' : 'enviado';
    return { estado, vieron: vieron.map(nombre), llegaron: llegaron.map(nombre), total: otros.length };
  }
  function ticksHTML(e) {
    if (e.estado === 'enviando') return '<span class="msg-tick" title="Enviando">🕓</span>';
    if (e.estado === 'enviado') return '<span class="msg-tick" title="Enviado">✓</span>';
    return `<span class="msg-tick${e.estado === 'leido' ? ' leido' : ''}" title="${e.estado === 'leido' ? 'Leído' : 'Entregado'}">✓✓</span>`;
  }

  // ── Escucha de Firestore ──
  function iniciar(h) {
    H = h;
    conectarCaja();
    if (!miUid()) return;
    detener();
    const { db, collection, doc, query, where, onSnapshot } = H.fb();
    listo = { dm: false, todos: false };
    unsubPerfiles = onSnapshot(collection(db, 'perfiles'), snap => {
      usuariosDB = {};
      snap.forEach(d => { usuariosDB[d.id] = { uid: d.id, ...d.data() }; });
      render();
    }, err => console.error('perfiles', err));
    unsubChats = onSnapshot(query(collection(db, 'chats'), where('miembros', 'array-contains', miUid())), snap => {
      const inicial = !listo.dm;
      snap.docs.forEach(d => procesarChat(d.id, d.data({ serverTimestamps: 'estimate' }), inicial));
      listo.dm = true;
      badge(); render();
      if (chatAbierto && chatAbierto !== 'todos' && paginaActiva()) renderHilo(); // actualiza los ✓✓
    }, err => { console.error('chats', err); H.logError('mensajes-chats', err && err.message); });
    unsubTodos = onSnapshot(doc(db, 'chats', 'todos'), snap => {
      const inicial = !listo.todos;
      if (snap.exists()) procesarChat('todos', snap.data({ serverTimestamps: 'estimate' }), inicial);
      listo.todos = true;
      badge(); render();
      if (chatAbierto === 'todos' && paginaActiva()) renderHilo();
    }, err => { console.error('todos', err); H.logError('mensajes-todos', err && err.message); });
  }
  function detener() {
    [unsubPerfiles, unsubChats, unsubTodos, unsubHilo].forEach(f => { try { if (f) f(); } catch (e) { /* ya cerrado */ } });
    unsubPerfiles = unsubChats = unsubTodos = unsubHilo = null;
    usuariosDB = {}; chatsDB = {}; chatAbierto = null; chatOtroUid = null; mensajesChat = []; ultimoVisto = {};
    badge();
  }

  // ── Pantalla ──
  function render() {
    if (!H || !paginaActiva()) return;
    const lista = document.getElementById('msgListaView'), conv = document.getElementById('msgConvView');
    if (!lista || !conv) return;
    if (chatAbierto) {
      lista.style.display = 'none'; conv.style.display = 'flex';
      renderConv();
      if (viendo(chatAbierto) && noLeido(chatsDB[chatAbierto])) marcarLeido(chatAbierto);
    } else {
      lista.style.display = 'block'; conv.style.display = 'none';
      renderLista();
    }
    if (window.Avisos) window.Avisos.pintarBotonPermiso();
  }
  function filaHTML(onclick, avatar, avatarCls, online, nom, prev, hora, sinLeer, ticks) {
    return `<div class="msg-fila${sinLeer ? ' no-leido' : ''}" onclick="${onclick}">
    <div class="msg-avatar ${avatarCls}">${avatar}${online === null ? '' : `<span class="msg-dot${online ? ' on' : ''}"></span>`}</div>
    <div style="flex:1;min-width:0;">
      <div class="msg-fila-top"><b style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(nom)}</b><span class="msg-hora">${hora}</span></div>
      <div class="msg-prev">${ticks || ''}${esc(prev)}</div>
    </div>
    ${sinLeer ? '<span class="msg-unread"></span>' : ''}
  </div>`;
  }
  function preview(chat, esTodos) {
    if (!chat || !chat.ultimoMsg) return esTodos ? 'Avisos para todo el equipo' : 'Sin mensajes todavía';
    const yo = miUid();
    const quien = chat.ultimoDe === yo ? 'Vos: ' : (esTodos ? (chat.ultimoDeNombre || nombre(chat.ultimoDe)) + ': ' : '');
    return quien + chat.ultimoMsg;
  }
  function previewTicks(chat) {
    if (!chat || !chat.ultimoMsg || chat.ultimoDe !== miUid()) return '';
    return ticksHTML(estadoMensaje(chat.id, { at: chat.ultimoAt })) + ' ';
  }
  function renderLista() {
    const cont = document.getElementById('msgLista'); if (!cont) return;
    const yo = miUid();
    const t = chatsDB.todos;
    let html = filaHTML("msgAbrir('todos')", '📢', 'todos', null, 'Todos', preview(t, true), cuando(t && t.ultimoAt), noLeido(t), previewTicks(t));
    const otros = Object.values(usuariosDB).filter(u => u.uid !== yo).map(u => ({ u, chat: chatsDB[dmId(u.uid)] }));
    otros.sort((a, b) => (noLeido(b.chat) - noLeido(a.chat)) || (tsMs(b.chat && b.chat.ultimoAt) - tsMs(a.chat && a.chat.ultimoAt)) || nombre(a.u.uid).localeCompare(nombre(b.u.uid)));
    html += otros.map(({ u, chat }) => {
      const nom = nombre(u.uid);
      return filaHTML(`msgAbrir('${dmId(u.uid)}','${u.uid}')`, esc(nom.charAt(0).toUpperCase()), '', enLinea(u.uid), nom, preview(chat, false), cuando(chat && chat.ultimoAt), noLeido(chat), previewTicks(chat));
    }).join('');
    if (!otros.length) html += '<div class="empty" style="padding:18px;"><p>Cuando otros usuarios entren a la app, van a aparecer acá.</p></div>';
    cont.innerHTML = html;
  }
  function renderConv() {
    const t = document.getElementById('msgConvTitulo'), s = document.getElementById('msgConvSub');
    if (!t || !s) return;
    const lb = document.getElementById('msgLlamarBtn'); if (lb) lb.style.display = chatAbierto === 'todos' ? 'none' : '';
    if (chatAbierto === 'todos') { t.textContent = '📢 Todos'; s.textContent = 'Canal general · lo ve todo el equipo'; }
    else {
      t.textContent = nombre(chatOtroUid);
      const on = enLinea(chatOtroUid);
      s.innerHTML = `<span style="color:${on ? '#22c55e' : 'var(--muted)'};">${on ? '● En línea' : '○ Sin conexión'}</span> · 🔒 Privado`;
    }
  }
  function renderHilo() {
    const h = document.getElementById('msgHilo'); if (!h) return;
    const yo = miUid();
    if (!mensajesChat.length) {
      h.innerHTML = `<div class="empty"><div class="icon">💬</div><p>${chatAbierto === 'todos' ? 'Todavía no hay avisos en el canal general.' : 'Todavía no hay mensajes. Escribí el primero.'}</p></div>`;
      return;
    }
    let ultDia = '';
    h.innerHTML = mensajesChat.map(m => {
      const mio = m.de === yo;
      const d = new Date(tsMs(m.at) || Date.now());
      const dia = d.toLocaleDateString('es-AR', { weekday: 'long', day: 'numeric', month: 'long' });
      let sep = ''; if (dia !== ultDia) { ultDia = dia; sep = `<div class="msg-dia">${dia}</div>`; }
      const hora = d.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' });
      const autor = (!mio && chatAbierto === 'todos') ? `<div class="msg-autor">${esc(m.deNombre || nombre(m.de))}</div>` : '';
      let pie = hora;
      if (mio) {
        const e = estadoMensaje(chatAbierto, m);
        const visto = chatAbierto === 'todos' && e.total && e.estado !== 'enviando' ? ` <span class="msg-vistos">👁 ${e.vieron.length}/${e.total}</span>` : '';
        pie = `${hora}${visto} ${ticksHTML(e)}`;
      }
      const toque = mio && m.id ? ` onclick="msgInfo('${esc(m.id)}')" style="cursor:pointer;"` : '';
      return sep + `<div class="msg-burbuja${mio ? ' mia' : ''}"${toque}>${autor}<div class="msg-texto">${esc(m.texto).replace(/\n/g, '<br>')}</div><div class="msg-hora-b">${pie}</div></div>`;
    }).join('');
    h.scrollTop = h.scrollHeight;
  }

  // ── Acciones (botones de la pantalla) ──
  function cerrarHilo() { if (unsubHilo) { try { unsubHilo(); } catch (e) { /* ya cerrado */ } unsubHilo = null; } }
  function abrir(chatId, otroUid) {
    if (!H) return;
    chatAbierto = chatId; chatOtroUid = otroUid || null; mensajesChat = [];
    cerrarHilo();
    const h = document.getElementById('msgHilo'); if (h) h.innerHTML = '<div class="empty"><p>Cargando...</p></div>';
    const { db, collection, query, orderBy, limit, onSnapshot } = H.fb();
    unsubHilo = onSnapshot(query(collection(db, 'chats', chatId, 'mensajes'), orderBy('at', 'desc'), limit(150)), snap => {
      if (chatAbierto !== chatId) return;
      mensajesChat = snap.docs.map(d => ({ id: d.id, ...d.data({ serverTimestamps: 'estimate' }), pendiente: !!(d.metadata && d.metadata.hasPendingWrites) })).reverse();
      renderHilo();
      if (viendo(chatId) && noLeido(chatsDB[chatId])) marcarLeido(chatId);
    }, err => {
      console.error(err); H.logError('mensajes-hilo', err && err.message);
      const hh = document.getElementById('msgHilo'); if (hh) hh.innerHTML = '<div class="empty"><p>No se pudieron cargar los mensajes.</p></div>';
    });
    render();
  }
  function volver() {
    chatAbierto = null; chatOtroUid = null; mensajesChat = [];
    cerrarHilo();
    render();
  }
  async function enviar() {
    const inp = document.getElementById('msgTexto');
    if (!inp || !H) return;
    const texto = (inp.value || '').trim();
    if (!texto || !chatAbierto || !miUid()) return;
    const yo = miUid(), chatId = chatAbierto, nom = H.nombreYo();
    inp.value = ''; ajustarAltura(inp);
    try {
      const { db, doc, setDoc, addDoc, collection, serverTimestamp } = H.fb();
      const envio = addDoc(collection(db, 'chats', chatId, 'mensajes'), { de: yo, deNombre: nom, texto: texto.slice(0, 2000), at: serverTimestamp() });
      const meta = { tipo: chatId === 'todos' ? 'todos' : 'dm', ultimoMsg: texto.slice(0, 140), ultimoDe: yo, ultimoDeNombre: nom, ultimoAt: serverTimestamp(), leido: { [yo]: serverTimestamp() } };
      if (chatId !== 'todos') meta.miembros = chatId.split('_');
      await Promise.all([envio, setDoc(doc(db, 'chats', chatId), meta, { merge: true })]);
      if (H.notificarPush) H.notificarPush(chatId); // push a los que tienen la app cerrada (no bloquea)
    } catch (e) {
      console.error(e); H.logError('mensajes-enviar', e && e.message || String(e));
      if (!inp.value) inp.value = texto;
      H.toast('⚠️ No se pudo enviar el mensaje', 'err');
    }
  }
  // Aviso en el chat 1 a 1 (lo usan las llamadas: así llega el push aunque la app esté cerrada).
  async function avisoChat(otroUid, texto) {
    try {
      const yo = miUid(), chatId = dmId(otroUid), nom = H.nombreYo();
      const { db, doc, setDoc, addDoc, collection, serverTimestamp } = H.fb();
      await Promise.all([addDoc(collection(db, 'chats', chatId, 'mensajes'), { de: yo, deNombre: nom, texto, at: serverTimestamp() }),
        setDoc(doc(db, 'chats', chatId), { tipo: 'dm', miembros: chatId.split('_'), ultimoMsg: texto, ultimoDe: yo, ultimoDeNombre: nom, ultimoAt: serverTimestamp(), leido: { [yo]: serverTimestamp() } }, { merge: true })]);
      if (H.notificarPush) H.notificarPush(chatId);
    } catch (e) { console.error('aviso llamada', e); }
  }
  // Tocar un mensaje mío: a quién le llegó y quién lo leyó
  function info(msgId) {
    const m = mensajesChat.find(x => x.id === msgId); if (!m || !H) return;
    const e = estadoMensaje(chatAbierto, m);
    if (e.estado === 'enviando') { H.toast('🕓 Enviando…', 'ok'); return; }
    if (chatAbierto !== 'todos') {
      H.toast(e.estado === 'leido' ? '✓✓ Leído' : e.estado === 'entregado' ? '✓✓ Entregado (todavía no lo leyó)' : '✓ Enviado (todavía no le llegó: no abrió la app)', 'ok');
      return;
    }
    const sinVer = e.llegaron.filter(n => !e.vieron.includes(n));
    H.toast(`👁 Lo vieron (${e.vieron.length}/${e.total}): ${e.vieron.join(', ') || 'nadie todavía'}${sinVer.length ? ` · Le llegó a: ${sinVer.join(', ')}` : ''}`, 'ok');
  }
  function llamar() {
    if (!window.Llamadas || !chatOtroUid) { if (H) H.toast('Las llamadas no están disponibles', 'err'); return; }
    window.Llamadas.llamar(chatOtroUid);
  }

  // ── Caja de texto: crece con el contenido; en compu Enter envía y Shift+Enter hace salto de línea ──
  function ajustarAltura(el) { if (!el) return; el.style.height = 'auto'; el.style.height = Math.min(el.scrollHeight, 120) + 'px'; }
  let cajaConectada = false;
  function conectarCaja() {
    const inp = document.getElementById('msgTexto');
    if (!inp || cajaConectada) return;
    cajaConectada = true;
    inp.addEventListener('input', () => ajustarAltura(inp));
    inp.addEventListener('keydown', e => {
      // En el celu Enter es salto de línea y se envía con el botón.
      if (e.key === 'Enter' && !e.shiftKey && !window.matchMedia('(pointer:coarse)').matches) { e.preventDefault(); enviar(); }
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', conectarCaja); else conectarCaja();
  document.addEventListener('visibilitychange', () => { if (!document.hidden) render(); });

  window.msgInfo = info;
  window.msgAbrir = abrir; window.msgVolver = volver; window.msgEnviar = enviar; window.msgLlamar = llamar;
  window.Mensajes = {
    iniciar, detener, render, badge, miUid, nombre, avisoChat, abrir, volver, enviar,
    noLeidos: cantidadNoLeidos,
    // Nombres de todas las cuentas de la app (los usa el selector de "¿Quién está usando la app?")
    usuarios: () => Object.values(usuariosDB).map(u => u.nombre).filter(Boolean),
    _test: { dmId, noLeido, estadoMensaje, chats: () => chatsDB, usuarios: () => usuariosDB, abierto: () => chatAbierto, mensajes: () => mensajesChat },
  };
})();
