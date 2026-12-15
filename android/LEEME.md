# App Android (APK) de Alquilados

El APK **no es otra app**: abre la misma página web (GitHub Pages) a pantalla completa, usando Chrome por dentro.
Por eso hay una sola base de código. Cuando se cambia la web, el APK muestra el cambio sin reinstalar.
Solo hay que crear un APK nuevo si cambia el nombre, el ícono o los colores de la app.

Todo es gratis: se compila con GitHub Actions y no usa nada de pago de Firebase.

## Dos formas de instalarla en un teléfono

**A. Sin APK (la más rápida).** En Android, abrir la página en Chrome, menú ⋮ > **Instalar app** (o "Agregar a la pantalla principal").
En iPhone, abrir en Safari > Compartir > **Agregar a inicio**. Queda un ícono igual al de una app.

**B. Con APK.** Para quien prefiera descargar un archivo e instalarlo. Pasos abajo.

---

## 1. Guardar la llave de firma en GitHub (una sola vez)

La llave hace que cada APK nuevo se instale **encima** del anterior. Sin ella, cada versión pide desinstalar la anterior.
Los dos valores están en la carpeta `apk/` de los archivos del proyecto en Claude (no en este repositorio, porque es público).

1. En GitHub, abrir el repositorio **alquilados** > **Settings** > **Secrets and variables** > **Actions**.
2. Clic en **New repository secret**.
   - Name: `ANDROID_KEYSTORE_BASE64`
   - Secret: pegar todo el texto del archivo `ANDROID_KEYSTORE_BASE64.txt`.
   - Clic en **Add secret**.
3. Otra vez **New repository secret**.
   - Name: `ANDROID_KEYSTORE_PASSWORD`
   - Secret: pegar el texto del archivo `ANDROID_KEYSTORE_PASSWORD.txt`.
   - Clic en **Add secret**.

Guarda también una copia de `llave-alquilados.keystore` en un lugar seguro (Drive de la empresa).

## 2. Crear el APK

1. En GitHub, abrir la pestaña **Actions**.
2. A la izquierda, elegir **Crear APK**.
3. Clic en **Run workflow** > **Run workflow** (botón verde).
4. Esperar unos 5 minutos hasta que aparezca la marca verde ✓.

El APK queda publicado en **Releases** (columna derecha de la página principal del repositorio).
Enlace fijo que siempre descarga la última versión, para compartir por WhatsApp o correo:

https://github.com/ccolindres33/alquilados/releases/latest/download/alquilados.apk

## 3. Instalar el APK en un teléfono Android

1. Abrir el enlace de arriba en el teléfono. Se descarga `alquilados.apk`.
2. Tocar la descarga para abrirla.
3. Si Android avisa "Por tu seguridad, el teléfono no puede instalar apps desconocidas", tocar **Configuración** y activar **Permitir de esta fuente**. Volver atrás.
4. Tocar **Instalar**. Si aparece "Play Protect no reconoce esta app", tocar **Más detalles** > **Instalar de todas formas**. (Sale porque la app no está en Play Store, es normal.)
5. Abrir **Alquilados** e iniciar sesión con Google o con correo y contraseña, igual que en la web.

El teléfono necesita **Google Chrome** instalado y actualizado (casi todos los Android lo traen).

## 4. Quitar la barra de dirección de arriba (opcional, una sola vez)

Al principio, la app puede mostrar una barra delgada con la dirección `ccolindres33.github.io`. Funciona igual.
Para quitarla, Android necesita comprobar que la página y el APK son del mismo dueño:

1. En GitHub, clic en **+** (arriba a la derecha) > **New repository**.
2. Repository name: `ccolindres33.github.io` (exacto). Marcar **Public**. Marcar **Add a README file**. Clic en **Create repository**.
3. Clic en **Add file** > **Create new file**. Nombre: `.nojekyll` (vacío). Clic en **Commit changes**.
4. Otra vez **Add file** > **Create new file**. Nombre: `.well-known/assetlinks.json`. Pegar esto y clic en **Commit changes**:

```json
[{
  "relation": ["delegate_permission/common.handle_all_urls"],
  "target": {
    "namespace": "android_app",
    "package_name": "com.isa1890.alquilados",
    "sha256_cert_fingerprints": ["AC:D3:FD:D2:5F:DD:7D:F2:87:4C:60:A2:8F:9C:4F:CA:E9:74:D1:60:63:21:7A:57:7F:42:FD:55:34:37:2F:BA"]
  }
}]
```

5. En ese repositorio, **Settings** > **Pages** > Source: **Deploy from a branch**, rama `main`, carpeta `/ (root)` > **Save**.

Tras unos minutos, cerrar y abrir la app: la barra desaparece. Esta huella corresponde a la llave del paso 1.
Si se compiló sin esa llave, la huella correcta está en el archivo `assetlinks.json` que acompaña cada versión en Releases.

## Para quien programe

- `manifest.webmanifest`, `sw.js`, `offline.html` e `icons/` hacen que la web sea instalable (PWA).
- `android/generar.mjs` crea el proyecto Android (Trusted Web Activity) con `@bubblewrap/core`.
- `.github/workflows/apk.yml` compila, firma y publica. En cada PR que toque estos archivos compila un APK de prueba (Artifacts), sin publicarlo.
- Paquete Android: `com.isa1890.alquilados`. La versión sube sola con cada ejecución.
