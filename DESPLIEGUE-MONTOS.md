# Cómo instalar la protección de montos

Esta mejora hace tres cosas, todas dentro del plan gratuito de Firebase:

1. **Tarifas oficiales:** al asignar, finalizar o editar un servicio, la página vuelve a leer las tarifas del catálogo en ese momento. Solo el administrador puede cambiarlas.
2. **Reglas de Firebase:** Firebase recalcula cada monto con las tarifas del catálogo y rechaza el cambio si no cuadra:
   - Por kilómetro: km recorridos × tarifa
   - Por día: días × tarifa
   - Volquete (por m³ por km): m³ cargados × km recorridos × tarifa (C$8)
3. **Hoja de reportes:** cada copia recalcula los montos. Pinta de **rojo** los que no cuadran y de **amarillo** los que se cobraron con una tarifa distinta a la vigente.

Haz los pasos **en este orden**. Si cambias el orden, Firebase puede rechazar los servicios que se cierren mientras tanto. Cuenta con unos 15 minutos.

---

## Paso 1: cambiar la tarifa del volquete a 8

Las reglas comparan contra el catálogo, así que primero el catálogo debe decir 8.

1. Entra a la plataforma como administrador.
2. Abre **Catálogos > Tarifas**.
3. Busca la fila **Volquete, Por m³ por km** (hoy dice 7.5).
4. Cambia la tarifa a **8** y guarda.

## Paso 2: publicar la página nueva

1. Abre el pull request en GitHub y pulsa **Merge pull request** y luego **Confirm merge**.
2. Espera 2 minutos. GitHub Pages publica sola la versión nueva.
3. Abre la plataforma y recarga con **Ctrl+F5** (en el celular, cierra la pestaña y ábrela de nuevo).

## Paso 3: publicar las reglas en Firebase

1. En GitHub, abre el archivo **firestore.rules** del repositorio y pulsa el botón **Copy raw file** (el ícono de dos hojas, arriba a la derecha del archivo).
2. Entra a [console.firebase.google.com](https://console.firebase.google.com), abre el proyecto **alquilados-14574**.
3. En el menú izquierdo: **Compilación > Firestore Database > pestaña Reglas**.
4. Borra todo lo que aparece (Ctrl+A, Suprimir) y pega lo copiado (Ctrl+V).
5. Pulsa **Publicar**. Si Firebase marca un error en rojo, no publiques y manda una captura.

Las reglas tardan hasta un minuto en aplicarse.

## Paso 4: actualizar la hoja de reportes

1. Abre la hoja **Alquilados - Reportes**.
2. **Extensiones > Apps Script**.
3. En GitHub, abre **hoja-reportes/Exportar.gs** y pulsa **Copy raw file**.
4. En Apps Script, abre **Código.gs** (o el archivo donde está el script), borra todo y pega. El ID del proyecto ya viene escrito. Guarda con **Ctrl+S**.
5. Vuelve a la hoja y recárgala. En el menú **Alquilados** pulsa **Revisar todos los montos**. Esto vuelve a copiar todo y pinta las filas.

La copia automática cada 15 minutos sigue funcionando; no hay que volver a activarla.

**Qué vas a ver:**

| Pestaña | Columna nueva | Qué significa |
| --- | --- | --- |
| Solicitudes | Monto recalculado | El monto que da el cálculo con las tarifas guardadas |
| Solicitudes | Revisión del monto | "OK", o qué no cuadra. Fila roja: el monto está mal. Fila amarilla: se cobró con otra tarifa |
| Cargos | Tarifa del catálogo | La tarifa vigente hoy |
| Cargos | Revisión | Lo mismo, tarifa por tarifa |

Es normal ver en **amarillo** los volquetes cerrados antes del cambio a 8: se cobraron a 7.5. Si deben pagarse a 8, edítalos en la plataforma.

---

## Prueba rápida (5 minutos)

1. Como distribuidor, finaliza un servicio de volquete con, por ejemplo, 10 m³ y 20 km. El monto debe ser **C$1,600** (10 × 20 × 8) y debe guardarse sin error.
2. En la hoja, pulsa **Alquilados > Copiar cambios ahora**. Esa solicitud debe decir **OK**.

Si al guardar sale "No tienes permiso para esta acción, o el monto no cuadra…", recarga la página y vuelve a intentar. Si sigue, manda una captura.

## Qué cambia para el distribuidor

- Nada en la pantalla. Sigue escribiendo km, días o m³ igual que antes.
- Si el administrador cambia una tarifa mientras el distribuidor tiene la página abierta, el servicio se guarda con la tarifa nueva.
- Un servicio puede llevar como máximo 6 tarifas.
- Un servicio ya cerrado se puede corregir conservando la tarifa con la que se cobró.

## Si algo sale mal

Para volver atrás, en Firebase > Reglas abre la pestaña de **historial** de reglas (a la izquierda del editor) y restaura la versión anterior. La página y la hoja funcionan igual con las reglas anteriores.
