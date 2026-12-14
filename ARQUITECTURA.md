# Arquitectura de Stock Scanner

App web instalable (PWA) para Todo Tenis & Running. Datos en Firebase (Firestore + Auth + avisos), publicada con GitHub Pages. Servidores propios en Cloudflare Workers: `meli-proxy` (Mercado Libre) y `odoo-proxy` (Odoo).

## Cómo está armada hoy
- `index.html`: la app principal (pantallas, lógica y estilos). Es lo que se está sacando de a partes.
- **Módulos aislados** (cada uno en su archivo, sin variables globales de la app; reciben lo que necesitan desde `index.html`):
  - `deposito-drive.js`: fotos de publicaciones desde Google Drive.
  - `mensajes.js`: chat interno (chats 1 a 1 y canal "Todos"): lista, conversación, envío, no leídos y avisos de mensaje nuevo. La pantalla (HTML y estilos) sigue en `index.html`. En pruebas: `Mensajes._test`.
  - `llamadas.js`: llamadas de voz uno a uno (WebRTC; la señal viaja por Firestore, colección `llamadas`).
  - `avisos.js`: sonido de mensajes, permiso y registro de avisos (push), globito con número y "Revisar avisos".
  - `planilla.js`: Planilla de búsqueda (importar ventas de MeLi, orden, impresión, juntado y descuento de stock). Prueba con `Planilla._test`.
  - `ingresos.js`: Ingresos de mercadería (grupo Depósito, pestaña 📥 Ingresos). Compras carga factura, proveedor, transporte y productos (reposición o ingreso nuevo) con cantidades por talle y el reparto entre depósitos viendo el stock actual; Depósito controla lo que llegó y confirma. Imprime hoja de control, hoja de reparto y comprobante (A4). NO toca el stock. En pruebas: `Ingresos._test`.
  - `deposito.js`: Depósito (alta de productos, ingreso de mercadería, pendientes de publicar). En pruebas: `Deposito._test.exponer()`.
  - `operador.js`: aparato compartido (una cuenta, varias personas): cambio de persona con la llave o un botón; los movimientos salen a nombre de la persona activa.
  - `menu.js`: menú por grupos: Depósito (Escanear, Stock —con Saldo y Mi historial: cada usuario ve lo suyo y el admin todo—, Mapa, Traslados, Sectores, Ingresos, Depósito), Ventas (Ventas Local, Ventas MeLi —con Planilla y Para preparar—, Stock), Comunicación (Mensajes, Solicitudes), Análisis (Ranking, Promos MeLi, Importar) y Administración (Usuarios —usuarios de la app y autorizados a traslados—, Config. Alertas, Auditoría, MeLi Sync; solo con PIN). Stock está en dos grupos (una sola casilla al configurar); un grupo aparece solo si tiene alguna pestaña propia habilitada. El admin ve todo y elige qué pestañas ve cada aparato (se guarda en el aparato: `ss_menu_tabs`; la forma vieja por grupos, `ss_menu_grupos`, se sigue leyendo). El menú se arma apenas aparece la app, antes de cargar datos.
  - `salud.js`: panel de salud del sistema (solo admin).
  - `entorno.js`: entorno de prueba (otra base de datos, sin envíos a Mercado Libre).
- `firebase-messaging-sw.js`: avisos con la app cerrada y número en el ícono.
- `tools/`: backups y restauración de Firestore (no se publican).
- `tests/`: pruebas automáticas. Corren solas antes de publicar; si falla una, la versión publicada no cambia.

## Reglas para sumar algo nuevo
1. Si es una función nueva y grande, va en un archivo propio con `window.Modulo = {...}` y recibe sus dependencias con `iniciar({...})`, como `llamadas.js`. No lo agregues dentro de `index.html`.
2. Cada módulo nuevo lleva su prueba en `tests/` y no usa variables globales de la app.
3. Cualquier cosa que escriba en Mercado Libre pasa por `meli-proxy` (en el entorno de prueba queda bloqueada).
4. Cambió la forma de guardar algo en Firestore: avisar en este archivo y revisar `firestore.rules` y los backups.
5. Antes de subir: `npm run revisar` (revisión + pruebas).

## Colecciones de Firestore (resumen)
`stock/{dep}` stock por depósito · `movimientos` historial · `catalogo_chunks` y `config/catalogo_meta` catálogo propio · `catalogo_bk` copias · `config/*` configuraciones (planilla, MeLi, depósitos, sectores, mapas, backups, driveFotos…) · `ingresos` ingresos de mercadería (uno por factura) y `config/ingresos_listas` proveedores y transportes · `chats` y `chats/{id}/mensajes` mensajes · `llamadas` señales de llamadas (temporales) · `perfiles` usuarios y avisos · `errores` errores registrados.

## Próximos pasos del plan
Sacar de `index.html`, de a un módulo por vez y con sus pruebas: Planilla, Depósito, Odoo, MeLi, Escáner (Mensajes ya está afuera, en `mensajes.js`). Cuando la mitad esté afuera, pasar a Vite + TypeScript.

## Control de acceso (seguridad)
- `acceso/lista` = `{emails, admins, pinAdmin}`: solo entran las cuentas de `emails`; el modo admin pide el PIN **y** una cuenta de `admins`. El PIN se guarda cifrado (ya no está en el código). Se maneja en Usuarios → Control de acceso. Si el documento no existe, entra cualquier cuenta con sesión (como antes).
- Lo mismo controlan las reglas de Firestore (`firestore.rules`, se publican a mano en la consola de Firebase) y el Worker de MeLi (toda consulta lleva la sesión de la app; la app la agrega sola en `fetch`). Las herramientas del Worker que se abren a mano en el navegador piden `?key=PROMOS_KEY`.

## Etiquetas de envío e impresión a distancia
- Worker `GET /etiquetas?ids=…` trae las etiquetas de MeLi en ZPL (Zebra) y las descomprime. MeLi las marca como impresas.
- En un aparato marcado como impresora (`localStorage ss_estacion_zebra = 1`, la PC con la Zebra), los botones 🏷️ mandan el ZPL a Zebra Browser Print (127.0.0.1:9100 / 9101).
- En cualquier otro aparato, los botones dejan un pedido en `impresiones/{id}` (`ships`, `estado: pendiente`). La PC impresora escucha los pendientes, imprime y pone `impresa` o `error`; los de más de 2 h quedan `vencida`.
- La PC impresora avisa que está prendida cada 2 min en `config/impresora` (`nombre`, `uid`, `visto`); se toma como conectada si avisó en los últimos 5 min.
