# Backups de Firestore

Todos los días a las 03:17 (hora de Argentina) GitHub copia toda la base de datos y la deja 90 días como archivo descargable.

## Puesta en marcha (una sola vez, ~10 minutos)

1. **Cuenta de servicio.** Firebase Console → proyecto `stock-scanner-d7c67` → ⚙️ Configuración del proyecto → *Cuentas de servicio* → **Generar nueva clave privada**. Baja un archivo `.json`. Es una clave privada: no la compartas con nadie, ni por chat.
2. **Secreto en GitHub.** Repo → Settings → *Secrets and variables* → *Actions* → **New repository secret**. Nombre: `FIREBASE_SERVICE_ACCOUNT`. Valor: pegá TODO el contenido del `.json`.
3. **Probar.** Pestaña *Actions* → "Backup diario de Firestore" → **Run workflow**. Cuando termine con el tilde verde, abajo aparece un archivo en *Artifacts*.
4. Borrá el `.json` de tu compu cuando termines.

El panel "Salud del sistema" de la app muestra cuándo fue el último backup.

## Bajar un backup
Actions → la ejecución del día → *Artifacts* → descargar. Adentro hay un `.json` por colección.

## Restaurar una colección
```
set FIREBASE_SERVICE_ACCOUNT=<contenido del json, en una línea>
node tools/restaurar-firestore.mjs <carpeta-del-backup> <coleccion>            (solo muestra qué haría)
node tools/restaurar-firestore.mjs <carpeta-del-backup> <coleccion> --aplicar  (restaura)
```
Restaurar **pisa** los documentos que existan con el mismo id. Hacelo de a una colección y primero en la versión de prueba.

## Qué se copia
Todas las colecciones, y los mensajes de cada chat. No se copia `llamadas` (son datos temporales).
