// Entorno de PRUEBA: la misma app, pero conectada a otra base de datos con datos de ejemplo,
// para probar cambios sin tocar lo que usa el equipo.
//
//  · Para entrar:  https://tomastodotenis.github.io/stock-scanner/?entorno=prueba
//  · Para volver:  https://tomastodotenis.github.io/stock-scanner/?entorno=real
//
// Para activarlo hay que crear un segundo proyecto de Firebase y pegar acá su configuración
// (ver tools/README-entorno-prueba.md). Mientras FIREBASE_PRUEBA sea null, la app siempre usa los datos reales.
window.FIREBASE_PRUEBA = null;
window.FORZAR_PRUEBA = false; // solo true en la copia "stock-scanner-prueba": ahí la app SIEMPRE usa la base de prueba
/* Ejemplo de cómo queda cuando esté creado:
window.FIREBASE_PRUEBA = {
  apiKey: "...", authDomain: "stock-scanner-prueba.firebaseapp.com", projectId: "stock-scanner-prueba",
  storageBucket: "stock-scanner-prueba.firebasestorage.app", messagingSenderId: "...", appId: "..."
};
*/
(function () {
  let pedido = false;
  try {
    const q = new URLSearchParams(location.search).get('entorno');
    if (q === 'prueba') localStorage.setItem('ss_entorno', 'prueba');
    if (q === 'real') localStorage.removeItem('ss_entorno');
    pedido = localStorage.getItem('ss_entorno') === 'prueba';
  } catch (e) {}
  if (window.FORZAR_PRUEBA === true) pedido = true;
  window.ENTORNO_PRUEBA = pedido && !!window.FIREBASE_PRUEBA;
  const sinConfig = pedido && !window.FIREBASE_PRUEBA;

  document.addEventListener('DOMContentLoaded', () => {
    if (!window.ENTORNO_PRUEBA && !sinConfig) return;
    const b = document.createElement('div');
    b.style.cssText = 'position:fixed;left:0;right:0;bottom:0;z-index:100000;padding:6px 10px;text-align:center;font:700 .78rem system-ui,sans-serif;color:#000;background:repeating-linear-gradient(45deg,#ffd400,#ffd400 12px,#fff 12px,#fff 24px);border-top:2px solid #000;';
    b.textContent = window.ENTORNO_PRUEBA
      ? '🧪 ENTORNO DE PRUEBA · datos de ejemplo · no se envía nada a Mercado Libre' + (window.FORZAR_PRUEBA ? '' : ' · ?entorno=real para volver')
      : '⚠ Pediste el entorno de prueba pero todavía no está configurado: estás usando los datos REALES';
    document.body.appendChild(b);
  });

  // En prueba, ningún pedido que escriba (POST, PUT…) llega al servidor de Mercado Libre.
  // Así un stock de prueba nunca se manda a publicaciones reales.
  if (window.ENTORNO_PRUEBA) {
    const real = window.fetch.bind(window);
    window.fetch = (url, opts) => {
      const u = String(url && url.url || url), m = String((opts && opts.method) || (url && url.method) || 'GET').toUpperCase();
      if (u.includes('meli-proxy') && m !== 'GET') {
        return Promise.resolve(new Response(JSON.stringify({ error: 'Bloqueado: estás en el entorno de prueba' }), { status: 403, headers: { 'Content-Type': 'application/json' } }));
      }
      return real(url, opts);
    };
  }
})();
