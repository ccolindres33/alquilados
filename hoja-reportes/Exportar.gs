/**
 * ALQUILADOS - Copia de Firestore a esta hoja de Google, para reportes.
 *
 * 1. Escribe abajo el ID de tu proyecto de Firebase.
 * 2. Ejecuta "activarCopiaAutomatica" una vez (acepta los permisos).
 * Desde ahí copia los cambios cada 15 minutos. También puedes usar el menú Alquilados.
 *
 * Solo lee Firestore: nunca modifica la plataforma.
 */
var PROYECTO = 'alquilados-14574';

var PESTANAS = {
  solicitudes: {nombre: 'Solicitudes', cols: ['ID', 'N°', 'Pedido', 'Creada', 'Solicitante', 'Nombre solicitante', 'Servicio', 'Tipo de equipo',
    'Origen', 'Destinos', 'Regresa al origen', 'Fecha requerida', 'Detalle', 'Estado', 'Reparto (centro|%)', 'Distribuidor', 'Equipo', 'Proveedor',
    'Chofer', 'Teléfono del chofer', 'Km planificados', 'Km recorridos', 'Espera (min)', 'Observación', 'Monto', 'Inicio (chofer)', 'Fin (chofer)',
    'Odómetro inicial', 'Odómetro final', 'GPS inicio', 'GPS fin', 'Aviso', 'Última modificación', 'Monto recalculado', 'Revisión del monto']},
  reparto: {nombre: 'Reparto por centro de costo', cols: ['ID solicitud', 'N°', 'Pedido', 'Fecha requerida', 'Centro de costo', 'Nombre', 'Porcentaje', 'Monto', 'Estado']},
  cargos: {nombre: 'Cargos', cols: ['ID solicitud', 'N°', 'Fecha requerida', 'Equipo', 'Proveedor', 'ID tarifa', 'Tipo de pago', 'Actividad', 'Cantidad', 'Tarifa', 'Monto', 'Estado', 'Tarifa del catálogo', 'Revisión']},
  historial: {nombre: 'Historial', cols: ['ID solicitud', 'N°', 'Estado', 'Fecha', 'Usuario', 'Nota']},
  pedidos: {nombre: 'Pedidos', cols: ['Pedido', 'Creado', 'Solicitante', 'Nombre', 'Solicitudes', 'Detalle']},
  danos: {nombre: 'Daños', cols: ['Fecha', 'ID solicitud', 'N°', 'Equipo', 'Proveedor', 'Chofer', 'Descripción', 'Reportado por', 'Km antes del daño', 'Equipo de reemplazo', 'Proveedor de reemplazo']},
  usuarios: {nombre: 'Usuarios', cols: ['Correo', 'Nombre', 'Rol', 'Activo']},
  choferes: {nombre: 'Choferes', cols: ['ID', 'Proveedor', 'Chofer', 'Teléfono', 'Documento', 'Activo']}
};
var PAGO = {POR_DIA: 'Por día', POR_KM: 'Por kilómetro', POR_M3_KM: 'Por m³ por km'};

function onOpen() {
  SpreadsheetApp.getUi().createMenu('Alquilados')
    .addItem('Copiar cambios ahora', 'exportar')
    .addItem('Copiar todo de nuevo', 'exportarTodo')
    .addItem('Revisar todos los montos', 'revisarTodo')
    .addItem('Activar copia automática cada 15 minutos', 'activarCopiaAutomatica')
    .addToUi();
}

function activarCopiaAutomatica() {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'exportar') ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('exportar').timeBased().everyMinutes(15).create();
  exportar();
  try { SpreadsheetApp.getUi().alert('Listo. La hoja se actualizará cada 15 minutos.'); } catch (e) {}
}

function exportarTodo() {
  PropertiesService.getScriptProperties().deleteProperty('CURSOR_SOL');
  PropertiesService.getScriptProperties().deleteProperty('CURSOR_PED');
  exportar();
}

/* ---------------- Firestore por REST ---------------- */
function base_() {
  if (!PROYECTO || PROYECTO.indexOf('PEGAR') === 0) throw new Error('Escribe el ID del proyecto de Firebase en la variable PROYECTO.');
  return 'https://firestore.googleapis.com/v1/projects/' + PROYECTO + '/databases/(default)/documents';
}
function pedir_(url, cuerpo) {
  var op = {method: cuerpo ? 'post' : 'get', contentType: 'application/json', muteHttpExceptions: true,
    headers: {Authorization: 'Bearer ' + ScriptApp.getOAuthToken()}};
  if (cuerpo) op.payload = JSON.stringify(cuerpo);
  var r = UrlFetchApp.fetch(url, op), code = r.getResponseCode();
  if (code === 404) return null;
  if (code >= 300) throw new Error('Firestore respondió ' + code + ': ' + r.getContentText().slice(0, 300));
  return JSON.parse(r.getContentText());
}
function valor_(v) {
  if (!v) return null;
  if ('stringValue' in v) return v.stringValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return Number(v.doubleValue);
  if ('booleanValue' in v) return v.booleanValue;
  if ('timestampValue' in v) return new Date(v.timestampValue);
  if ('nullValue' in v) return null;
  if ('arrayValue' in v) return (v.arrayValue.values || []).map(valor_);
  if ('mapValue' in v) return campos_(v.mapValue.fields || {});
  return null;
}
function campos_(f) { var o = {}; for (var k in f) o[k] = valor_(f[k]); return o; }
function docId_(d) { return d.name.split('/').pop(); }
function leerDoc_(ruta) { var d = pedir_(base_() + '/' + ruta); return d ? campos_(d.fields || {}) : null; }
function listar_(coleccion) {
  var out = [], token = '';
  do {
    var r = pedir_(base_() + '/' + coleccion + '?pageSize=300' + (token ? '&pageToken=' + encodeURIComponent(token) : ''));
    (r && r.documents || []).forEach(function (d) { var o = campos_(d.fields || {}); o._id = docId_(d); out.push(o); });
    token = r && r.nextPageToken;
  } while (token);
  return out;
}
// Documentos modificados después del cursor, ordenados por el campo indicado
function cambiados_(coleccion, campo, clave) {
  var props = PropertiesService.getScriptProperties();
  var cursor = JSON.parse(props.getProperty(clave) || 'null'), out = [];
  for (var vuelta = 0; vuelta < 40; vuelta++) {
    var q = {structuredQuery: {from: [{collectionId: coleccion}],
      orderBy: [{field: {fieldPath: campo}, direction: 'ASCENDING'}, {field: {fieldPath: '__name__'}, direction: 'ASCENDING'}], limit: 300}};
    if (cursor) q.structuredQuery.startAt = {values: [{timestampValue: cursor.t}, {referenceValue: cursor.n}], before: false};
    var r = pedir_(base_() + ':runQuery', q) || [], n = 0;
    r.forEach(function (x) {
      if (!x.document) return;
      n++;
      var o = campos_(x.document.fields || {}); o._id = docId_(x.document); out.push(o);
      cursor = {t: x.document.fields[campo].timestampValue, n: x.document.name};
    });
    if (n < 300) break;
  }
  return {docs: out, guardar: function () { if (cursor) props.setProperty(clave, JSON.stringify(cursor)); }};
}

/* ---------------- Hoja ---------------- */
function hoja_(k) {
  var ss = SpreadsheetApp.getActiveSpreadsheet(), p = PESTANAS[k];
  var sh = ss.getSheetByName(p.nombre) || ss.insertSheet(p.nombre);
  if (sh.getMaxColumns() < p.cols.length) sh.insertColumnsAfter(sh.getMaxColumns(), p.cols.length - sh.getMaxColumns());
  sh.getRange(1, 1, 1, p.cols.length).setValues([p.cols]).setFontWeight('bold').setBackground('#2B6A4C').setFontColor('#FFFFFF');
  sh.setFrozenRows(1);
  return sh;
}
function reemplazarTodo_(k, filas) {
  var sh = hoja_(k), n = PESTANAS[k].cols.length, last = sh.getLastRow();
  if (last > 1) sh.getRange(2, 1, last - 1, n).clearContent();
  if (filas.length) sh.getRange(2, 1, filas.length, n).setValues(filas);
}
// Inserta o actualiza filas por su primera columna (ID)
function upsert_(k, filas) {
  if (!filas.length) return;
  var sh = hoja_(k), n = PESTANAS[k].cols.length, last = sh.getLastRow();
  var actuales = last > 1 ? sh.getRange(2, 1, last - 1, n).getValues() : [];
  var pos = {};
  actuales.forEach(function (r, i) { pos[String(r[0])] = i; });
  filas.forEach(function (f) { if (String(f[0]) in pos) actuales[pos[String(f[0])]] = f; else { pos[String(f[0])] = actuales.length; actuales.push(f); } });
  sh.getRange(2, 1, actuales.length, n).setValues(actuales);
}
// Reemplaza las filas de detalle de las solicitudes indicadas
function reemplazarDetalle_(k, ids, filas) {
  var sh = hoja_(k), n = PESTANAS[k].cols.length, last = sh.getLastRow();
  var actuales = last > 1 ? sh.getRange(2, 1, last - 1, n).getValues() : [];
  var quitar = {};
  ids.forEach(function (i) { quitar[i] = true; });
  var todas = actuales.filter(function (r) { return r[0] !== '' && !quitar[String(r[0])]; }).concat(filas);
  if (last > 1) sh.getRange(2, 1, last - 1, n).clearContent();
  if (todas.length) sh.getRange(2, 1, todas.length, n).setValues(todas);
}
var v_ = function (x) { return x === null || x === undefined ? '' : x; };
var r2_ = function (x) { return Math.round(x * 100) / 100; };

/* ---------------- Revisión de montos ----------------
 * Vuelve a calcular cada monto con las tarifas del catálogo:
 *   Por kilómetro: km recorridos × tarifa · Por día: días × tarifa · Por m³ por km (volquete): m³ × km × tarifa.
 * ROJO: el monto guardado no cuadra con el cálculo, o la cantidad de km de la tarifa no es la recorrida.
 * AMARILLO: el monto cuadra, pero se cobró con una tarifa distinta a la vigente (por ejemplo, un servicio
 * cerrado antes de un cambio de tarifa). Revisarlo y, si corresponde, corregirlo en la plataforma.
 */
var ROJO = '#F4CCCC', AMARILLO = '#FFF2CC';
function revisarCargo_(c, t, km) {
  var p = [];
  if (!t || t.pago === undefined) return {m: '', p: ['La tarifa ' + c.t + ' no existe en el catálogo'], grave: true};
  if (c.q === null || c.q === undefined || c.v === null || c.v === undefined) return {m: '', p: [], grave: false};
  var m = t.pago === 'POR_M3_KM' ? r2_(c.q * (km || 0) * c.v) : r2_(c.q * c.v), grave = false;
  if (t.pago === 'POR_KM' && Number(c.q) !== Number(km)) { p.push('Tarifa ' + c.t + ': cobra ' + c.q + ' km pero se recorrieron ' + km); grave = true; }
  if (Number(c.v) !== Number(t.tarifa)) p.push('Tarifa ' + c.t + ': se cobró a ' + c.v + ', el catálogo dice ' + t.tarifa);
  return {m: m, p: p, grave: grave};
}
function revisarSolicitud_(d, tarifas) {
  var cargos = d.cargos || [], hay = d.monto !== null && d.monto !== undefined;
  if (!hay) return {calc: '', texto: '', color: null};
  var total = 0, p = [], grave = false, vistos = {};
  cargos.forEach(function (c) {
    var r = revisarCargo_(c, tarifas[Number(c.t)], d.km);
    if (r.m !== '') total += r.m;
    p = p.concat(r.p); if (r.grave) grave = true;
    if (vistos[c.t]) { p.push('Tarifa ' + c.t + ' repetida'); grave = true; }
    vistos[c.t] = true;
  });
  total = r2_(total);
  if (Math.abs(total - Number(d.monto)) >= 0.015) { p.unshift('El monto guardado (' + d.monto + ') no cuadra con el cálculo (' + total + ')'); grave = true; }
  return {calc: total, texto: p.length ? p.join('. ') : 'OK', color: grave ? ROJO : (p.length ? AMARILLO : null)};
}
// Pinta cada fila según su revisión: rojo si no cuadra, amarillo si es solo una tarifa distinta.
function colorearRevision_(k) {
  var sh = hoja_(k), n = PESTANAS[k].cols.length, last = sh.getLastRow();
  if (last < 2) return;
  var col = n; // la revisión es la última columna
  var valores = sh.getRange(2, col, last - 1, 1).getValues();
  var colores = valores.map(function (r) {
    var t = String(r[0] || ''), c = (t === '' || t === 'OK') ? null : (t.indexOf('[!]') === 0 ? ROJO : AMARILLO);
    var fila = []; for (var i = 0; i < n; i++) fila.push(c); return fila;
  });
  sh.getRange(2, 1, last - 1, n).setBackgrounds(colores);
}
// Recalcula y vuelve a pintar todas las filas ya copiadas (menú Alquilados > Revisar todos los montos).
function revisarTodo() {
  exportarTodo();
}

/* ---------------- Copia ---------------- */
function exportar() {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(5000)) return;
  try {
    var tarifas = {}, centros = {};
    ((leerDoc_('catalogos/tarifas') || {}).items || []).forEach(function (t) { tarifas[Number(t.id)] = t; });
    ((leerDoc_('catalogos/centros') || {}).items || []).forEach(function (c) { centros[Number(c.codigo)] = c.nombre; });

    // Solicitudes cambiadas desde la última copia
    var sol = cambiados_('solicitudes', 'act', 'CURSOR_SOL');
    var filas = [], rep = [], car = [], his = [], ids = [];
    sol.docs.forEach(function (d) {
      ids.push(d._id);
      var cargos = d.cargos || [], km = d.km, rev = revisarSolicitud_(d, tarifas);
      filas.push([d._id, d.n, d.ped, v_(d.creada), v_(d.solE), v_(d.solN), d.sv, d.tipo, d.origen, (d.dest || []).join(' > '), d.reg ? 'SI' : 'NO',
        v_(d.fecha), v_(d.detalle), d.estado, (d.rep || []).map(function (r) { return r.cc + '|' + r.p; }).join('; '), v_(d.distN), v_(d.eq), v_(d.prov),
        v_(d.choferN), v_(d.choferT), v_(d.kmEst), v_(d.km), v_(d.espera), v_(d.obs), v_(d.monto), v_(d.ini), v_(d.fin), v_(d.odoI), v_(d.odoF),
        v_(d.gpsI), v_(d.gpsF), v_(d.aviso), v_(d.act), rev.calc, (rev.color === ROJO ? '[!] ' : '') + rev.texto]);
      var acum = 0, reps = d.rep || [];
      reps.forEach(function (r, i) {
        var m = '';
        if (d.monto !== null && d.monto !== undefined) { m = i === reps.length - 1 ? r2_(d.monto - acum) : r2_(d.monto * r.p / 100); acum = r2_(acum + m); }
        rep.push([d._id, d.n, d.ped, v_(d.fecha), r.cc, centros[Number(r.cc)] || '', r.p, m, d.estado]);
      });
      cargos.forEach(function (c) {
        var t = tarifas[Number(c.t)] || {}, r = revisarCargo_(c, tarifas[Number(c.t)], km);
        var txt = r.p.length ? (r.grave ? '[!] ' : '') + r.p.join('. ') : (r.m === '' ? '' : 'OK');
        car.push([d._id, d.n, v_(d.fecha), v_(d.eq), v_(d.prov), c.t, PAGO[t.pago] || '', v_(t.actividad), v_(c.q), v_(c.v), r.m, d.estado, v_(t.tarifa), txt]);
      });
      (d.hist || []).forEach(function (h) { his.push([d._id, d.n, h.e, h.t ? new Date(h.t) : '', v_(h.un || h.u), v_(h.n)]); });
    });
    if (ids.length) {
      upsert_('solicitudes', filas);
      reemplazarDetalle_('reparto', ids, rep);
      reemplazarDetalle_('cargos', ids, car);
      reemplazarDetalle_('historial', ids, his);
      colorearRevision_('solicitudes');
      colorearRevision_('cargos');
    }
    sol.guardar();

    var ped = cambiados_('pedidos', 'creado', 'CURSOR_PED');
    upsert_('pedidos', ped.docs.map(function (p) { return [p._id, v_(p.creado), v_(p.solE), v_(p.solN), v_(p.cantidad), v_(p.detalle)]; }));
    ped.guardar();

    // Colecciones pequeñas: se copian completas
    reemplazarTodo_('danos', listar_('danos').sort(function (a, b) { return (a.f || 0) - (b.f || 0); }).map(function (d) {
      return [v_(d.f), d.sid, d.n, d.eq, v_(d.prov), v_(d.ch), d.d, v_(d.por || (d.token ? 'Chofer: ' + (d.ch || '') : '')), v_(d.km), v_(d.eqN), v_(d.provN)];
    }));
    reemplazarTodo_('usuarios', listar_('usuarios').map(function (u) { return [u.email, u.nombre, u.rol, u.activo ? 'SI' : 'NO']; }));
    reemplazarTodo_('choferes', ((leerDoc_('catalogos/choferes') || {}).items || []).map(function (c) {
      return [c.id, c.proveedor, c.nombre, "'" + (c.telefono || ''), v_(c.documento), c.activo === false ? 'NO' : 'SI'];
    }));
  } finally {
    lock.releaseLock();
  }
}
