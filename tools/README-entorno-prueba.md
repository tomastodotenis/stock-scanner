# Entorno de prueba

Una segunda base de datos con datos de ejemplo, para probar cambios sin tocar lo que usa el equipo. La app es la misma: se entra con `?entorno=prueba` y se vuelve con `?entorno=real`. En prueba aparece una franja amarilla y negra abajo, y **no se envía nada a Mercado Libre** (el stock de prueba nunca llega a publicaciones reales) ni se registran avisos.

## Puesta en marcha (una sola vez, ~15 minutos)

1. Firebase Console → **Agregar proyecto** → nombre `stock-scanner-prueba` (sin Analytics). Plan gratis.
2. En ese proyecto: **Authentication** → *Comenzar* → activar *Correo electrónico/contraseña* → crear un usuario de prueba (el tuyo con otra clave, o uno nuevo).
3. **Firestore Database** → *Crear base de datos* (modo producción, región cercana). Cuando tengamos el archivo `firestore.rules`, se pega en la pestaña *Reglas*.
4. ⚙️ Configuración del proyecto → *Tus apps* → **Web (</>)** → registrar la app. Firebase muestra un bloque `firebaseConfig`. Esos datos no son secretos.
5. Pegá ese bloque en `entorno.js`, reemplazando `window.FIREBASE_PRUEBA = null;` y subí el archivo.
6. Entrá a `https://tomastodotenis.github.io/stock-scanner/?entorno=prueba` e iniciá sesión con el usuario de prueba.

La base de prueba empieza vacía. Para llenarla con datos reales de ejemplo se puede restaurar un backup (ver `README-backups.md`) apuntando a ese proyecto.
