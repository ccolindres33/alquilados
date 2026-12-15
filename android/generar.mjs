// Crea el proyecto Android (Trusted Web Activity) a partir de manifest.webmanifest.
// El APK abre la misma página web en Chrome a pantalla completa: hay una sola
// base de código, y cada cambio publicado en GitHub Pages aparece en el APK sin reinstalar.
//
// Variables de entorno:
//   APP_URL        dirección de la app web (por defecto la de GitHub Pages)
//   ICON_BASE      de dónde descargar íconos y manifest (por defecto APP_URL)
//   VERSION_CODE   número de versión entero, sube en cada compilación
//   SALIDA         carpeta donde se crea el proyecto (por defecto ./proyecto)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { TwaManifest, TwaGenerator, ConsoleLog } from '@bubblewrap/core';

const aqui = path.dirname(fileURLToPath(import.meta.url));
const APP_URL = (process.env.APP_URL || 'https://ccolindres33.github.io/alquilados/').replace(/\/?$/, '/');
const ICON_BASE = (process.env.ICON_BASE || APP_URL).replace(/\/?$/, '/');
const VERSION_CODE = parseInt(process.env.VERSION_CODE || '1', 10);
const SALIDA = path.resolve(process.env.SALIDA || path.join(aqui, 'proyecto'));

const webManifest = JSON.parse(fs.readFileSync(path.join(aqui, '..', 'manifest.webmanifest'), 'utf8'));
const tm = TwaManifest.fromWebManifestJson(new URL('manifest.webmanifest', APP_URL), webManifest);

tm.packageId = 'com.isa1890.alquilados';
tm.launcherName = 'Alquilados';
tm.iconUrl = ICON_BASE + 'icons/icon-512.png';
tm.maskableIconUrl = ICON_BASE + 'icons/maskable-512.png';
tm.monochromeIconUrl = undefined;
tm.webManifestUrl = new URL('manifest.webmanifest', ICON_BASE);
tm.fallbackType = 'customtabs';
tm.enableNotifications = false;
tm.appVersionCode = VERSION_CODE;
tm.appVersionName = '1.0.' + VERSION_CODE;
tm.signingKey = { path: path.join(aqui, 'llave.keystore'), alias: 'alquilados' };

fs.rmSync(SALIDA, { recursive: true, force: true });
fs.mkdirSync(SALIDA, { recursive: true });
await new TwaGenerator().createTwaProject(SALIDA, tm, new ConsoleLog('generar'));
fs.writeFileSync(path.join(SALIDA, 'twa-manifest.json'), JSON.stringify(tm.toJson(), null, 2));
console.log('Proyecto Android creado en', SALIDA, '| inicio:', tm.host + tm.startUrl, '| versión', tm.appVersionName);
