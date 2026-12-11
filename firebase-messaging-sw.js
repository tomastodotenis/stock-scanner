// Service worker de notificaciones push (Firebase Cloud Messaging) para Stock Scanner.
// Tiene que estar en la MISMA carpeta que index.html (raíz del repo stock-scanner).
// No guarda nada en caché: solo recibe los avisos de mensajes nuevos cuando la app está cerrada.
importScripts('https://www.gstatic.com/firebasejs/10.12.0/firebase-app-compat.js');
importScripts('https://www.gstatic.com/firebasejs/10.12.0/firebase-messaging-compat.js');

firebase.initializeApp({
  apiKey: "AIzaSyC4rhZK1tuhJChMrChr01ukMeGs6tM3x_8",
  authDomain: "stock-scanner-d7c67.firebaseapp.com",
  projectId: "stock-scanner-d7c67",
  storageBucket: "stock-scanner-d7c67.firebasestorage.app",
  messagingSenderId: "267705854754",
  appId: "1:267705854754:web:15c9408a27846e3954137b"
});

// Al tocar el aviso: si la app ya está abierta, la trae al frente en Mensajes; si no, la abre.
self.addEventListener('notificationclick', event => {
  event.stopImmediatePropagation(); // se registra antes que el de Firebase para que no abra dos ventanas
  event.notification.close();
  const esPreg = event.notification.tag === 'preguntas';
  const esIng = event.notification.tag === 'ingresos';
  const ingId = esIng && event.notification.data && event.notification.data.FCM_MSG && event.notification.data.FCM_MSG.data ? event.notification.data.FCM_MSG.data.id || '' : '';
  const destino = new URL(esIng ? './#ingresos=' + ingId : esPreg ? './#preguntas' : './#mensajes', self.registration.scope).href;
  event.waitUntil((async () => {
    const ventanas = await clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const c of ventanas) {
      if (c.url.startsWith(self.registration.scope)) {
        try { c.postMessage(esIng ? { tipo: 'abrir-ingresos', id: ingId } : { tipo: esPreg ? 'abrir-preguntas' : 'abrir-mensajes' }); } catch (e) {}
        return c.focus();
      }
    }
    return clients.openWindow(destino);
  })());
});

// Globito con la cantidad de mensajes nuevos en el ícono (como WhatsApp) aunque la app esté cerrada.
// La app guarda en el caché "ss-badge" cuántos chats sin leer hay; cada aviso que llega suma uno.
self.addEventListener('push', event => {
  event.waitUntil((async () => {
    try {
      const ventanas = await clients.matchAll({ type: 'window', includeUncontrolled: true });
      if (ventanas.some(c => c.visibilityState === 'visible')) return; // la app abierta ya actualiza el número
      const c = await caches.open('ss-badge');
      const r = await c.match('/n');
      const n = (r ? parseInt(await r.text(), 10) || 0 : 0) + 1;
      await c.put('/n', new Response(String(n)));
      if (self.navigator && self.navigator.setAppBadge) await self.navigator.setAppBadge(n);
    } catch (e) {}
  })());
});

// Los avisos llegan con "notification" armado desde el Worker, así que Firebase los muestra solo.
firebase.messaging();
