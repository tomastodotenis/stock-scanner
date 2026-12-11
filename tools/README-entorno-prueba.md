# Versión de prueba (para probar antes de actualizar la app real)

Son **dos aplicaciones iguales con bases de datos distintas**:

| | App real | App de prueba |
|---|---|---|
| Repositorio | `stock-scanner` | `stock-scanner-prueba` |
| Dirección | `tomastodotenis.github.io/stock-scanner/` | `tomastodotenis.github.io/stock-scanner-prueba/` |
| Datos | los de verdad | una base aparte (Firebase `stock-scanner-prueba`) |
| Mercado Libre | funciona | **no se envía nada** (bloqueado) |

## Cómo se trabaja siempre
1. Los cambios nuevos se suben **primero al repositorio de prueba** y se prueban en su dirección.
2. Cuando está todo bien, **los mismos archivos** se suben al repositorio real.
3. No se copian estos dos archivos de la prueba a la real: `entorno.js` y `manifest.json` (en la carpeta `tools/prueba/` está la versión de prueba de cada uno; la real conserva los suyos).

## Puesta en marcha (una sola vez)
1. **Firebase**: Agregar proyecto → `stock-scanner-prueba` (sin Analytics, plan gratis). Authentication → activar *Correo/contraseña* y crear un usuario. Firestore Database → crear (modo producción). En *Reglas* pegar el contenido de `firestore.rules` y publicar.
2. ⚙️ Configuración → *Tus apps* → **Web (</>)** → registrar. Copiar el bloque `firebaseConfig` (no es secreto) y pasárselo a Claude, o pegarlo en `entorno.js` del repo de prueba reemplazando `window.FIREBASE_PRUEBA = null;`.
3. **GitHub**: crear el repositorio `stock-scanner-prueba` (público), subir el contenido del paquete de prueba, y en *Settings → Pages → Source* elegir **GitHub Actions**.
4. Entrar a `https://tomastodotenis.github.io/stock-scanner-prueba/`: arriba de todo aparece una franja amarilla “ENTORNO DE PRUEBA”.

La base de prueba empieza vacía. Para llenarla con datos reales de ejemplo se puede restaurar un backup (ver `README-backups.md`) apuntando a ese proyecto.

## Detalles
- Se puede instalar como app aparte: se llama “Tomidoo PRUEBA”.
- Las dos direcciones comparten el mismo sitio de GitHub, así que el navegador mezcla algunos ajustes chicos (por ejemplo el nombre de usuario guardado). No afecta a los datos.
- El copia “backup diario” **no** va en el repositorio de prueba.
