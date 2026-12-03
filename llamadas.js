// Llamadas de voz uno a uno dentro de Stock Scanner (WebRTC).
// La señalización (quién llama, la oferta, la respuesta y las rutas de red) viaja por Firestore, colección "llamadas".
// El audio va directo entre los dos aparatos. Para redes difíciles se pueden sumar servidores TURN en Firestore:
// documento config/llamadas con { iceServers: [ { urls:'turn:...', username:'...', credential:'...' } ] }.
(function () {
  'use strict';
  const ICE_BASE = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }];
  const SONANDO_MS = 45000;      // el que llama espera hasta 45 s
  const VIGENCIA_MS = 60000;     // llamadas más viejas que esto se ignoran
  let escucha = 'sin iniciar';
  let H = null, uid = null, unsubIn = null, cur = null, ring = null, ui = null;

  const ms = t => (t && t.toMillis ? t.toMillis() : (typeof t === 'number' ? t : Date.now()));
  const esc = x => String(x == null ? '' : x).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const mmss = s => String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0');

  async function iceServers() {
    let s = ICE_BASE.slice();
    try {
      const { db, doc, getDoc } = H.fb();
      const d = await getDoc(doc(db, 'config', 'llamadas'));
      if (d.exists() && Array.isArray(d.data().iceServers)) s = s.concat(d.data().iceServers);
    } catch (e) { /* sin TURN extra */ }
    return s;
  }

  // ── Sonidos y vibración ──
  function pararSonido() { if (ring) { clearInterval(ring); ring = null; } try { navigator.vibrate && navigator.vibrate(0); } catch (e) {} }
  function sonar(tipo) {
    pararSonido();
    const tocar = () => {
      try {
        const c = H.ctx(); if (!c) return;
        if (c.state !== 'running') { if (c.resume) c.resume().then(() => { if (ring && c.state === 'running') tocar1(c); }).catch(() => {}); return; }
        tocar1(c);
      } catch (e) { /* silencioso */ }
    };
    const tocar1 = c => {
      try {
        // Entrante: arpegio suave (do-mi-sol-do) repetido, con dos voces apenas desafinadas para que suene "lleno".
        // Saliente: tono de espera de línea (425 Hz, 1 s).
        const notas = tipo === 'entrante' ? [[523, 0, .38], [659, .2, .38], [784, .4, .38], [1047, .6, .7], [523, 1.0, .38], [659, 1.2, .38], [784, 1.4, .38], [1047, 1.6, .7]] : [[425, 0, 1]];
        const g0 = tipo === 'entrante' ? .42 : .22, t0 = c.currentTime;
        notas.forEach(([f, d, dur]) => {
          const g = c.createGain(); g.connect(c.destination);
          g.gain.setValueAtTime(.0001, t0 + d); g.gain.exponentialRampToValueAtTime(g0, t0 + d + .02); g.gain.exponentialRampToValueAtTime(.0001, t0 + d + dur);
          [[1, 'sine'], [1.004, 'triangle']].forEach(([k, ty]) => { const o = c.createOscillator(); o.type = ty; o.frequency.value = f * k; o.connect(g); o.start(t0 + d); o.stop(t0 + d + dur + .02); });
        });
        if (tipo === 'entrante') navigator.vibrate && navigator.vibrate([300, 150, 300]);
      } catch (e) { /* silencioso */ }
    };
    ring = setInterval(tocar, tipo === 'entrante' ? 3200 : 4000);
    tocar();
    // Si el navegador no deja sonar (nadie tocó la pantalla desde que se abrió la app), se ofrece un botón para destrabarlo.
    if (tipo === 'entrante') setTimeout(() => {
      try {
        const c = H.ctx();
        if (!ring || !ui || !c || c.state === 'running' || document.getElementById('llamadaSonido')) return;
        const b = document.createElement('button');
        b.id = 'llamadaSonido'; b.textContent = '🔈 Tocá para activar el sonido';
        b.style.cssText = 'border:2px solid #fff;border-radius:999px;padding:12px 18px;font-weight:700;color:#fff;background:#d97706;cursor:pointer;margin-top:8px;';
        b.onclick = () => { try { const x = H.ctx(); if (x && x.resume) x.resume().then(() => tocar()).catch(() => {}); } catch (e) {} b.remove(); };
        ui.appendChild(b);
      } catch (e) {}
    }, 700);
  }

  // ── Pantalla de llamada ──
  function btn(id, txt, fondo, onclick) {
    return `<button id="${id}" onclick="${onclick}" style="border:2px solid #fff;border-radius:999px;padding:14px 22px;font-size:1rem;font-weight:700;color:#fff;background:${fondo};min-width:130px;cursor:pointer;">${txt}</button>`;
  }
  function pintar(nombre, estado, botones) {
    if (!ui) {
      ui = document.createElement('div');
      ui.id = 'llamadaOvl';
      ui.style.cssText = 'position:fixed;inset:0;z-index:99999;background:rgba(10,21,32,.97);display:flex;flex-direction:column;align-items:center;justify-content:center;gap:18px;color:#fff;font-family:inherit;text-align:center;padding:20px;';
      document.body.appendChild(ui);
    }
    ui.innerHTML = `<div style="width:96px;height:96px;border-radius:50%;background:#1e3a52;display:flex;align-items:center;justify-content:center;font-size:2.6rem;font-weight:700;">${esc((nombre || '?').charAt(0).toUpperCase())}</div>
      <div style="font-size:1.4rem;font-weight:700;">${esc(nombre)}</div>
      <div id="llamadaEstado" style="font-size:1rem;opacity:.85;">${esc(estado)}</div>
      <div style="display:flex;gap:16px;flex-wrap:wrap;justify-content:center;margin-top:10px;">${botones}</div>`;
  }
  const estadoTxt = t => { const e = document.getElementById('llamadaEstado'); if (e) e.textContent = t; };
  const botonesEnCurso = () =>
    btn('llamadaMute', cur && cur.mudo ? '🔇 Silenciado' : '🎤 Silenciar', '#374151', 'Llamadas.silenciar()') +
    btn('llamadaColgar', '✖ Colgar', '#b91c1c', 'Llamadas.colgar()');

  // Si el navegador no deja reproducir solo la voz del otro, se ofrece un botón para activarla con un toque.
  function ofrecerAudio() {
    if (!ui || !cur || document.getElementById('llamadaAudio')) return;
    const b = document.createElement('button');
    b.id = 'llamadaAudio'; b.textContent = '🔈 Tocá para activar el audio';
    b.style.cssText = 'border:2px solid #fff;border-radius:999px;padding:12px 18px;font-weight:700;color:#fff;background:#2563eb;cursor:pointer;';
    b.onclick = () => { try { cur.audio.play(); cur.audioBloqueado = false; b.remove(); } catch (e) {} };
    ui.appendChild(b);
  }
  // Mantiene la pantalla prendida durante la llamada y hace titilar el título de la pestaña si suena con la app en segundo plano.
  async function despierto(on) {
    try {
      if (on && navigator.wakeLock && !cur.wl) cur.wl = await navigator.wakeLock.request('screen');
      else if (!on && cur && cur.wl) { cur.wl.release(); cur.wl = null; }
    } catch (e) {}
  }
  let tTitulo = null, tituloOrig = '';
  function titilar(on, texto) {
    if (tTitulo) { clearInterval(tTitulo); tTitulo = null; document.title = tituloOrig || document.title; }
    if (!on) return;
    tituloOrig = document.title; let k = 0;
    tTitulo = setInterval(() => { document.title = (k++ % 2) ? tituloOrig : texto; }, 900);
  }

  function cerrarAviso() {
    try { navigator.serviceWorker.getRegistration().then(r => r && r.getNotifications({ tag: 'llamada' }).then(l => l.forEach(n => n.close()))); } catch (e) {}
  }
  function limpiar() {
    cerrarAviso(); titilar(false); try { cur && cur.wl && cur.wl.release(); } catch (e) {}
    pararSonido();
    if (!cur) { if (ui) { ui.remove(); ui = null; } return; }
    (cur.unsubs || []).forEach(u => { try { u(); } catch (e) {} });
    ['tTimeout', 'tReloj', 'tCorte'].forEach(k => { if (cur[k]) clearTimeout(cur[k]), clearInterval(cur[k]); });
    try { cur.pc && cur.pc.close(); } catch (e) {}
    try { cur.stream && cur.stream.getTracks().forEach(t => t.stop()); } catch (e) {}
    try { cur.audio && cur.audio.remove(); } catch (e) {}
    if (ui) { ui.remove(); ui = null; }
    cur = null;
  }

  async function marcar(id, estado) {
    try {
      const { db, doc, setDoc, serverTimestamp } = H.fb();
      await setDoc(doc(db, 'llamadas', id), { estado, fin: serverTimestamp() }, { merge: true });
    } catch (e) { console.error('llamada estado', e); }
  }

  // Termina la llamada actual. `motivo` se muestra como aviso; `estadoFinal` se guarda si todavía no hay uno.
  function fin(motivo, estadoFinal) {
    const c = cur; if (!c) return;
    const segs = c.t0 ? Math.round((Date.now() - c.t0) / 1000) : 0;
    if (estadoFinal && !c.cerrada) marcar(c.id, estadoFinal);
    c.cerrada = true;
    if (c.rol === 'llamante') {
      if (c.t0) H.aviso(c.otro, '📞 Llamada de voz · ' + mmss(segs));
      else if (estadoFinal === 'perdida') H.aviso(c.otro, '📞 Llamada perdida');
    }
    limpiar();
    if (motivo) H.toast(motivo, 'ok');
  }

  // ── Conexión ──
  function nuevaConexion(servers) {
    const pc = new RTCPeerConnection({ iceServers: servers });
    cur.pc = pc; cur.pend = [];
    cur.audio = document.createElement('audio');
    cur.audio.autoplay = true; cur.audio.setAttribute('playsinline', ''); cur.audio.style.display = 'none';
    document.body.appendChild(cur.audio);
    pc.ontrack = e => {
      cur.audio.srcObject = e.streams[0];
      const p = cur.audio.play();
      if (p && p.catch) p.catch(() => { cur.audioBloqueado = true; ofrecerAudio(); });
    };
    pc.onconnectionstatechange = () => {
      if (!cur || cur.pc !== pc) return;
      const s = pc.connectionState;
      if (s === 'connected') {
        if (cur.tCorte) { clearTimeout(cur.tCorte); cur.tCorte = null; }
        if (!cur.t0) {
          cur.t0 = Date.now(); pararSonido(); if (cur.tTimeout) { clearTimeout(cur.tTimeout); cur.tTimeout = null; }
          pintar(H.nombre(cur.otro), '00:00', botonesEnCurso());
          cur.tReloj = setInterval(() => estadoTxt(mmss(Math.round((Date.now() - cur.t0) / 1000))), 1000);
        }
      } else if (s === 'disconnected') {
        cur.tCorte = cur.tCorte || setTimeout(() => fin('Se cortó la conexión', 'terminada'), 10000);
      } else if (s === 'failed') {
        fin('No se pudo conectar la llamada (la red bloquea el audio directo)', 'terminada');
      }
    };
    return pc;
  }
  function limitarBitrate(pc) {
    try { pc.getSenders().forEach(se => { if (se.track && se.track.kind === 'audio') { const p = se.getParameters(); p.encodings = p.encodings && p.encodings.length ? p.encodings : [{}]; p.encodings[0].maxBitrate = 64000; se.setParameters(p).catch(() => {}); } }); } catch (e) {}
  }
  function agregarCandidato(c) {
    if (!cur || !cur.pc) return;
    if (cur.pc.remoteDescription) cur.pc.addIceCandidate(new RTCIceCandidate(c)).catch(() => {});
    else cur.pend.push(c);
  }
  function vaciarPendientes() { const p = cur.pend.splice(0); p.forEach(c => cur.pc.addIceCandidate(new RTCIceCandidate(c)).catch(() => {})); }
  function escucharCandidatos(sub) {
    const { db, collection, onSnapshot } = H.fb();
    return onSnapshot(collection(db, 'llamadas', cur.id, sub), snap => snap.docChanges().forEach(ch => { if (ch.type === 'added') agregarCandidato(ch.doc.data()); }));
  }
  // Opus a mayor calidad (voz más clara) y con corrección de pérdidas; sin cortar el audio en los silencios.
  function tunar(sdp) {
    const m = /a=rtpmap:(\d+) opus\/48000[^\r\n]*/.exec(sdp); if (!m) return sdp;
    const pt = m[1], extra = 'maxaveragebitrate=64000;stereo=0;sprop-stereo=0;useinbandfec=1;usedtx=0;minptime=10';
    const re = new RegExp('a=fmtp:' + pt + ' ([^\\r\\n]*)');
    if (re.test(sdp)) return sdp.replace(re, (all, v) => 'a=fmtp:' + pt + ' ' + v.split(';').filter(x => x && !/^(maxaveragebitrate|stereo|sprop-stereo|useinbandfec|usedtx|minptime)=/.test(x)).concat(extra).join(';'));
    return sdp.replace(m[0], m[0] + '\r\na=fmtp:' + pt + ' ' + extra);
  }
  async function microfono() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw new Error('Este navegador no permite usar el micrófono');
    try { return await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } }); }
    catch (e) { throw new Error('Necesito permiso para usar el micrófono'); }
  }

  // ── Llamar ──
  async function llamar(otroUid) {
    if (!H || !uid || !otroUid) return;
    if (cur) { H.toast('Ya hay una llamada en curso', 'err'); return; }
    H.ctx(); // desbloquea el audio con el toque del usuario
    const { db, doc, collection, setDoc, addDoc, serverTimestamp } = H.fb();
    const ref = doc(collection(db, 'llamadas'));
    cur = { id: ref.id, rol: 'llamante', otro: otroUid, unsubs: [] };
    const yo = cur;
    pintar(H.nombre(otroUid), 'Llamando…', btn('llamadaColgar', '✖ Cancelar', '#b91c1c', 'Llamadas.colgar()'));
    despierto(true);
    try {
      yo.stream = await microfono();
      if (cur !== yo) { yo.stream.getTracks().forEach(t => t.stop()); return; }
      const pc = nuevaConexion(await iceServers());
      yo.stream.getTracks().forEach(t => pc.addTrack(t, yo.stream));
      limitarBitrate(pc);
      // Las rutas de red se guardan recién cuando la llamada ya existe en la base (las reglas de seguridad lo exigen).
      const cola = []; let existe = false;
      const mandar = c => addDoc(collection(db, 'llamadas', yo.id, 'cand_de'), c).catch(() => {});
      pc.onicecandidate = e => { if (!e.candidate) return; const c = e.candidate.toJSON(); if (existe) mandar(c); else cola.push(c); };
      const offer = await pc.createOffer();
      offer.sdp = tunar(offer.sdp);
      await pc.setLocalDescription(offer);
      await setDoc(ref, { de: uid, deNombre: H.nombre(uid), para: otroUid, estado: 'sonando', offer: { type: offer.type, sdp: offer.sdp }, at: serverTimestamp() });
      existe = true; cola.splice(0).forEach(mandar);
      H.aviso(otroUid, '📞 ' + H.nombre(uid) + ' te está llamando');
      sonar('saliente');
      yo.tTimeout = setTimeout(() => { if (cur === yo && !yo.t0) fin('No atendió', 'perdida'); }, SONANDO_MS);
      yo.unsubs.push(escucharCandidatos('cand_para'));
      yo.unsubs.push(H.fb().onSnapshot(ref, async snap => {
        const d = snap.data(); if (!d || cur !== yo) return;
        if (d.answer && !yo.remoto) {
          yo.remoto = true;
          await pc.setRemoteDescription(d.answer);
          vaciarPendientes();
          if (!yo.t0) { pararSonido(); estadoTxt('Conectando…'); }
        }
        if (d.estado === 'rechazada') fin('Rechazó la llamada', null);
        else if (d.estado === 'ocupado') fin('Está en otra llamada', null);
        else if (d.estado === 'terminada' && !yo.cerrada) { yo.cerrada = true; fin('La otra persona cortó', null); }
      }));
    } catch (e) {
      console.error('llamar', e);
      const c = cur === yo; if (c) { yo.cerrada = true; limpiar(); }
      H.toast(e.message || 'No se pudo iniciar la llamada', 'err');
    }
  }

  // ── Recibir ──
  async function aceptar() {
    const c = cur; if (!c || c.rol !== 'receptor' || c.aceptada) return;
    c.aceptada = true; H.ctx(); pararSonido(); titilar(false); despierto(true);
    pintar(H.nombre(c.otro), 'Conectando…', btn('llamadaColgar', '✖ Colgar', '#b91c1c', 'Llamadas.colgar()'));
    try {
      const { db, doc, collection, setDoc, addDoc } = H.fb();
      c.stream = await microfono();
      if (cur !== c) { c.stream.getTracks().forEach(t => t.stop()); return; }
      const pc = nuevaConexion(await iceServers());
      c.stream.getTracks().forEach(t => pc.addTrack(t, c.stream));
      limitarBitrate(pc);
      pc.onicecandidate = e => { if (e.candidate) addDoc(collection(db, 'llamadas', c.id, 'cand_para'), e.candidate.toJSON()).catch(() => {}); };
      c.unsubs.push(escucharCandidatos('cand_de'));
      await pc.setRemoteDescription(c.data.offer);
      vaciarPendientes();
      const answer = await pc.createAnswer();
      answer.sdp = tunar(answer.sdp);
      await pc.setLocalDescription(answer);
      await setDoc(doc(db, 'llamadas', c.id), { answer: { type: answer.type, sdp: answer.sdp }, estado: 'aceptada' }, { merge: true });
      c.unsubs.push(H.fb().onSnapshot(doc(db, 'llamadas', c.id), snap => {
        const d = snap.data();
        if (d && d.estado === 'terminada' && cur === c && !c.cerrada) { c.cerrada = true; fin('La otra persona cortó', null); }
      }));
    } catch (e) {
      console.error('aceptar', e);
      if (cur === c) { marcar(c.id, 'terminada'); c.cerrada = true; limpiar(); }
      H.toast(e.message || 'No se pudo atender la llamada', 'err');
    }
  }
  function rechazar() {
    const c = cur; if (!c || c.rol !== 'receptor') return;
    marcar(c.id, 'rechazada'); c.cerrada = true; limpiar();
  }
  function entrante(id, d) {
    if (ms(d.at) < Date.now() - VIGENCIA_MS) return;
    if (cur) { marcar(id, 'ocupado'); return; }
    cur = { id, rol: 'receptor', otro: d.de, data: d, unsubs: [] };
    const yo = cur;
    H.ctx();
    pintar(d.deNombre || H.nombre(d.de), 'Llamada de voz entrante…',
      btn('llamadaRechazar', '✖ Rechazar', '#374151', 'Llamadas.rechazar()') + btn('llamadaAceptar', '📞 Aceptar', '#2563eb', 'Llamadas.aceptar()'));
    sonar('entrante');
    if (document.hidden) titilar(true, '📞 ' + (d.deNombre || H.nombre(d.de)) + ' te llama');
    yo.tTimeout = setTimeout(() => { if (cur === yo && !yo.aceptada) { yo.cerrada = true; limpiar(); } }, SONANDO_MS);
    if ('Notification' in window && Notification.permission === 'granted') {
      const t = '📞 ' + (d.deNombre || H.nombre(d.de)) + ' te está llamando', o = { tag: 'llamada', renotify: true, silent: false, icon: 'favicon.png', requireInteraction: true, vibrate: [300, 150, 300] };
      try { navigator.serviceWorker.getRegistration().then(r => r && r.showNotification(t, o)); } catch (e) {}
    }
  }

  function iniciar(h) {
    detener();
    H = h; uid = h.uid();
    if (!uid) return;
    const { db, collection, query, where, onSnapshot } = H.fb();
    unsubIn = onSnapshot(query(collection(db, 'llamadas'), where('para', '==', uid), where('estado', '==', 'sonando')), snap => {
      snap.docChanges().forEach(ch => {
        const d = ch.doc.data();
        if (ch.type === 'added') entrante(ch.doc.id, d);
        else if (ch.type === 'removed' && cur && cur.id === ch.doc.id && cur.rol === 'receptor' && !cur.aceptada) {
          const n = d.deNombre || H.nombre(d.de);
          cur.cerrada = true; limpiar(); H.toast('📞 Llamada perdida de ' + n, 'ok');
        }
      });
      escucha = 'activa';
    }, e => {
      console.error('llamadas', e);
      escucha = 'error: ' + (e && (e.code || e.message) || 'desconocido');
      H.toast('⚠️ Las llamadas no pueden recibirse en este aparato (' + (e && e.code || 'error') + '). Revisá las reglas de Firestore para "llamadas".', 'err');
    });
  }
  function detener() {
    if (unsubIn) { unsubIn(); unsubIn = null; }
    if (cur) { if (cur.id && !cur.cerrada && H) marcar(cur.id, 'terminada'); cur.cerrada = true; limpiar(); }
  }

  window.Llamadas = {
    iniciar, detener, llamar, aceptar, rechazar,
    colgar() { if (cur) fin(null, 'terminada'); },
    silenciar() {
      if (!cur || !cur.stream) return;
      cur.mudo = !cur.mudo;
      cur.stream.getAudioTracks().forEach(t => { t.enabled = !cur.mudo; });
      const b = document.getElementById('llamadaMute'); if (b) b.textContent = cur.mudo ? '🔇 Silenciado' : '🎤 Silenciar';
    },
    enCurso() { return !!cur; },
    estado() { return escucha; }
  };
})();
