// ALQUILADOS - Lógica de negocio sobre Firestore.
// Las mismas operaciones que antes hacía Apps Script. La seguridad la imponen las reglas de Firestore.
import {
  fs, auth, doc, collection, getDoc, getDocs, setDoc, updateDoc, addDoc, query, where,
  onSnapshot, runTransaction, writeBatch, serverTimestamp, Timestamp
} from './fb.js';
import { ADMIN_INICIAL } from './config.js';

const PAGO_ETIQUETA = { POR_DIA: 'Por día', POR_KM: 'Por kilómetro', POR_M3_KM: 'Por m³ por km' };
const ROLES = ['administrador', 'distribuidor', 'solicitante'];
const ACTIVAS = ['asignada', 'en_camino', 'en_ejecucion'];
const ABIERTAS = ['solicitada', 'asignada', 'en_camino', 'en_ejecucion', 'finalizada', 'observada'];
const TRANSICIONES = {
  solicitada: ['asignada', 'cancelada'],
  asignada: ['en_camino', 'en_ejecucion', 'cancelada'],
  en_camino: ['en_ejecucion', 'cancelada'],
  en_ejecucion: ['finalizada'],
  finalizada: ['verificada', 'observada'],
  observada: ['finalizada']
};
const LIM = { unidades: 20, fechas: 62, destinos: 10, solicitudes: 200, centros: 5 };
const CATALOGOS = ['equipos', 'proveedores', 'servicios', 'centros', 'tarifas', 'lugares', 'distancias', 'choferes', 'config'];

/* ---------------- Utilidades ---------------- */
const r2 = v => Math.round(v * 100) / 100;
const norm = s => String(s == null ? '' : s).trim().toLowerCase();
const texto = (v, max) => String(v == null ? '' : v).trim().slice(0, max || 200);
const num = v => (v === '' || v === null || v === undefined) ? null : Number(v);
const iso = v => !v ? null : (v.toDate ? v.toDate() : new Date(v)).toISOString();
const err = m => { throw new Error(m); };
function nuevoToken() {
  const a = new Uint8Array(16); crypto.getRandomValues(a);
  return Array.from(a, b => b.toString(16).padStart(2, '0')).join('');
}
function nombreDesdeCorreo(email) {
  return String(email).split('@')[0].replace(/[._]+/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
}

/* ---------------- Estado de la sesión ---------------- */
const S = { uid: null, email: '', perfil: null, cat: {}, T: {} };
const ref = (c, id) => doc(fs, c, id);
const staffRol = r => r === 'administrador' || r === 'distribuidor';
function yo() {
  if (!S.perfil) err('Tu sesión no está lista. Recarga la página.');
  return { id: S.uid, email: S.email, nombre: S.perfil.nombre, rol: S.perfil.rol };
}
function exigirPersonal() { const y = yo(); if (!staffRol(y.rol)) err('Solo distribuidores y administradores pueden hacer este cambio.'); return y; }
function exigirAdmin() { const y = yo(); if (y.rol !== 'administrador') err('Solo el administrador puede hacer este cambio.'); return y; }
function entradaHist(e, nota, quien) {
  const y = quien || yo();
  return { e, t: new Date().toISOString(), u: y.id, un: y.nombre, n: nota || '' };
}

/* ---------------- Sesión y perfil ---------------- */
// Devuelve el estado del usuario conectado: sin perfil (debe registrarse), pendiente de activación o listo.
export async function perfilActual() {
  const u = auth().currentUser;
  if (!u) return { estado: 'sin_sesion' };
  S.uid = u.uid; S.email = String(u.email || '').toLowerCase();
  const snap = await getDoc(ref('usuarios', u.uid));
  if (!snap.exists()) {
    return { estado: 'sin_perfil', email: S.email, nombre: u.displayName || nombreDesdeCorreo(S.email), verificado: !!u.emailVerified };
  }
  S.perfil = snap.data();
  if (!S.perfil.activo) return { estado: 'pendiente', email: S.email, nombre: S.perfil.nombre };
  return { estado: 'listo' };
}

export function esAdmin() { return !!S.perfil && S.perfil.rol === 'administrador' && S.perfil.activo === true; }

export async function registrarNombre(nombre) {
  const u = auth().currentUser;
  if (!u) err('Inicia sesión primero.');
  nombre = texto(nombre, 120).replace(/\s+/g, ' ');
  if (nombre.length < 3) err('Escribe tu nombre completo.');
  const email = String(u.email || '').toLowerCase();
  const isa = !!u.emailVerified && /@isa1890\.com$/.test(email);
  const esAdmin = !!u.emailVerified && email === ADMIN_INICIAL;
  const datos = { email: u.email, nombre, rol: esAdmin ? 'administrador' : 'solicitante', activo: esAdmin || isa, creado: serverTimestamp() };
  await setDoc(ref('usuarios', u.uid), datos);
  return perfilActual();
}

export async function cambiarMiNombre(nombre) {
  nombre = texto(nombre, 120).replace(/\s+/g, ' ');
  if (nombre.length < 3) err('Escribe tu nombre completo.');
  await updateDoc(ref('usuarios', S.uid), { nombre });
  S.perfil.nombre = nombre;
  return yo();
}

/* ---------------- Catálogos ---------------- */
async function leerCatalogos() {
  const docs = await Promise.all(CATALOGOS.map(c => getDoc(ref('catalogos', c))));
  CATALOGOS.forEach((c, i) => {
    const d = docs[i].exists() ? docs[i].data() : null;
    S.cat[c] = c === 'config' ? (d || {}) : ((d && d.items) || []);
  });
  S.T = {};
  S.cat.tarifas.forEach(t => { S.T[Number(t.id)] = t; });
  return docs[0].exists();
}

export async function catalogosInstalados() {
  try { return (await getDoc(ref('catalogos', 'equipos'))).exists(); } catch (e) { return false; }
}

// Carga inicial de catálogos (solo el administrador, una vez).
export async function instalarCatalogos(datos) {
  exigirAdmin();
  if (await catalogosInstalados()) err('Los catálogos ya están instalados.');
  const b = writeBatch(fs);
  ['equipos', 'proveedores', 'servicios', 'centros', 'tarifas', 'lugares', 'distancias', 'choferes'].forEach(c => {
    b.set(ref('catalogos', c), { items: datos[c] || [] });
  });
  b.set(ref('catalogos', 'config'), { pais: '505', sinEspera: ['Bus'] });
  const cont = await getDoc(ref('contadores', 'general'));
  if (!cont.exists()) b.set(ref('contadores', 'general'), { sol: 0, ped: 0 });
  await b.commit();
  return true;
}

// Edita un elemento de un catálogo dentro de una transacción.
async function editarCatalogo(c, fn) {
  return runTransaction(fs, async tx => {
    const s = await tx.get(ref('catalogos', c));
    const items = s.exists() ? (s.data().items || []).slice() : [];
    const res = fn(items);
    tx.set(ref('catalogos', c), { items });
    return res;
  });
}

/* ---------------- Datos para la pantalla ---------------- */
function construir() {
  const tipos = [], tipoId = {};
  const tid = n => { n = String(n); if (!(n in tipoId)) { tipoId[n] = tipos.length + 1; tipos.push({ id: tipoId[n], n }); } return tipoId[n]; };
  const provId = {};
  const proveedores = S.cat.proveedores.map((p, i) => { provId[norm(p.proveedor)] = i + 1; return { id: i + 1, n: p.proveedor, sap: p.sap || null, a: p.activo !== false }; });
  const equipos = S.cat.equipos.filter(e => provId[norm(e.proveedor)]).map(e => ({ c: String(e.codigo), p: provId[norm(e.proveedor)], cl: e.clase, t: tid(e.tipo), a: e.activo !== false }));
  const servicios = S.cat.servicios.map(s => ({ c: String(s.codigo), d: s.descripcion, t: tid(s.tipo) }));
  const centros = S.cat.centros.map(c => ({ c: Number(c.codigo), n: c.nombre, a: c.activo !== false }));
  const tarifas = S.cat.tarifas.map(t => ({ id: Number(t.id), t: tid(t.tipo), pago: t.pago, act: t.actividad == null || t.actividad === '' ? null : Number(t.actividad), u: t.unidad, v: Number(t.tarifa), a: t.activo !== false }));
  return { tipos, proveedores, equipos, servicios, centros, tarifas, provId };
}
function choferesCliente(provId, avisos) {
  const out = [];
  S.cat.choferes.forEach(c => {
    const p = provId[norm(c.proveedor)];
    if (!p) { if (avisos) avisos.push('Chofer “' + c.nombre + '”: el proveedor “' + c.proveedor + '” no existe en el catálogo de proveedores.'); return; }
    out.push({ id: c.id, p, n: c.nombre, tel: c.telefono || '', doc: c.documento || '', a: c.activo !== false });
  });
  return out;
}
const lugaresCliente = () => S.cat.lugares.filter(l => l.activo !== false).map(l => ({ n: l.nombre, t: l.tipo || '', u: l.ubicacion || '' }));
const distanciasCliente = () => S.cat.distancias.map(d => ({ o: d.origen, d: d.destino, km: num(d.km), f: d.fuente || 'Maestro' }));
function configCliente() {
  const c = S.cat.config || {};
  return { urlChofer: new URL('chofer.html', location.href).href, pais: String(c.pais || '505').replace(/\D/g, ''), sinEspera: c.sinEspera || ['Bus'] };
}

function montoCargo(c, pago, km) {
  if (c.q == null || c.v == null) return null;
  return pago === 'POR_M3_KM' ? r2(c.q * (km || 0) * c.v) : r2(c.q * c.v);
}

function aCliente(id, d, staff, viajesPorSid) {
  const km = num(d.km);
  const cargos = (d.cargos || []).map(c => { const t = S.T[c.t]; return { t: c.t, q: c.q, v: c.v, m: montoCargo(c, t ? t.pago : 'POR_KM', km) }; });
  return {
    id, n: d.n, ped: d.ped || '', sol: d.sol, solN: d.solN || '', sv: String(d.sv), tipo: d.tipo || '', origen: d.origen,
    dest: d.dest || [], reg: !!d.reg, fecha: iso(d.fecha), detalle: d.detalle || '', estado: d.estado, creada: iso(d.creada),
    rep: d.rep || [], dist: d.dist || null, eq: d.eq || null, chofer: d.chofer || null, choferN: d.choferN || null, choferT: d.choferT || null,
    cargos, kmEst: num(d.kmEst), km, espera: num(d.espera), obs: d.obs || null, monto: num(d.monto),
    token: staff && viajesPorSid && viajesPorSid[id] ? viajesPorSid[id] : '',
    ini: iso(d.ini), fin: iso(d.fin), odoI: num(d.odoI), odoF: num(d.odoF), gpsI: d.gpsI || '', gpsF: d.gpsF || '',
    aviso: d.aviso || '', hist: d.hist || []
  };
}

export async function bootstrap() {
  const y = yo();
  const staff = staffRol(y.rol);
  await leerCatalogos();
  const b = construir(), avisos = [];
  let usuarios = [{ id: y.id, n: y.nombre, email: y.email, rol: y.rol, a: true }];
  if (staff) usuarios = (await getDocs(collection(fs, 'usuarios'))).docs.map(usuarioCliente);
  return {
    yo: { id: y.id, email: y.email, nombre: y.nombre, rol: y.rol, pendiente: false },
    tipos: b.tipos, proveedores: b.proveedores, equipos: b.equipos, servicios: b.servicios, centros: b.centros, tarifas: b.tarifas,
    usuarios, choferes: choferesCliente(b.provId, avisos), lugares: lugaresCliente(), distancias: distanciasCliente(),
    danos: [], avisos, config: configCliente(), solicitudes: []
  };
}
function usuarioCliente(s) { const d = s.data(); return { id: s.id, n: d.nombre, email: String(d.email || '').toLowerCase(), rol: d.rol, a: d.activo === true }; }
function danoCliente(s) {
  const d = s.data();
  return { id: d.sid, f: iso(d.f), n: d.n, eq: d.eq, prov: d.prov || '', ch: d.ch || '', d: d.d, por: d.por || '', km: num(d.km), eqN: d.eqN || '', provN: d.provN || '', _id: s.id };
}

/* ---------------- Tiempo real ---------------- */
// Avisa a la pantalla cada vez que cambian solicitudes, usuarios, choferes, distancias o daños.
export function escuchar(cb) {
  const y = yo(), staff = staffRol(y.rol), quitar = [];
  const sol = { a: new Map(), b: new Map() }, viajes = {}, viajesPorSid = {};
  let usuarios = null, danos = [], choferes = null, distancias = null, t = null;
  const emitir = () => {
    clearTimeout(t);
    t = setTimeout(() => {
      const todas = new Map([...sol.a, ...sol.b]);
      const lista = [...todas.entries()].map(([id, d]) => aCliente(id, d, staff, viajesPorSid)).sort((x, z) => x.n - z.n);
      const b = construir();
      cb({ solicitudes: lista, usuarios, danos, choferes: choferes ? choferesCliente(b.provId, null) : null, distancias: distancias ? distanciasCliente() : null });
    }, 60);
  };
  const enMapa = (m) => snap => { snap.docChanges().forEach(ch => { if (ch.type === 'removed') m.delete(ch.doc.id); else m.set(ch.doc.id, ch.doc.data()); }); emitir(); };
  const fallo = e => console.error('Escucha', e);
  if (staff) {
    quitar.push(onSnapshot(query(collection(fs, 'solicitudes'), where('estado', 'in', ABIERTAS)), enMapa(sol.a), fallo));
    const desde = new Date(); desde.setDate(desde.getDate() - 45);
    quitar.push(onSnapshot(query(collection(fs, 'solicitudes'), where('fecha', '>=', Timestamp.fromDate(desde))), enMapa(sol.b), fallo));
    quitar.push(onSnapshot(collection(fs, 'usuarios'), s => { usuarios = s.docs.map(usuarioCliente); emitir(); }, fallo));
    quitar.push(onSnapshot(collection(fs, 'danos'), s => { danos = s.docs.map(danoCliente); emitir(); }, fallo));
    quitar.push(onSnapshot(query(collection(fs, 'viajes'), where('activo', '==', true)), s => {
      s.docChanges().forEach(ch => {
        const v = ch.doc.data();
        if (ch.type === 'removed') { delete viajes[ch.doc.id]; if (viajesPorSid[v.sid] === ch.doc.id) delete viajesPorSid[v.sid]; }
        else { viajes[ch.doc.id] = v; viajesPorSid[v.sid] = ch.doc.id; sincronizarViaje(ch.doc.id, v).catch(fallo); }
      });
      emitir();
    }, fallo));
    quitar.push(onSnapshot(ref('catalogos', 'choferes'), s => { S.cat.choferes = (s.exists() && s.data().items) || []; choferes = true; emitir(); }, fallo));
    quitar.push(onSnapshot(ref('catalogos', 'distancias'), s => { S.cat.distancias = (s.exists() && s.data().items) || []; distancias = true; emitir(); }, fallo));
  } else {
    quitar.push(onSnapshot(query(collection(fs, 'solicitudes'), where('sol', '==', y.id)), enMapa(sol.a), fallo));
  }
  return () => quitar.forEach(f => f());
}

// Lleva a la solicitud lo que el chofer marcó en su enlace (inicio, fin, daño). Es idempotente.
async function sincronizarViaje(token, v) {
  if (!v.ini && !v.fin && !(v.ndanos > 0)) return;
  await runTransaction(fs, async tx => {
    const r = ref('solicitudes', v.sid), s = await tx.get(r);
    if (!s.exists()) return;
    const d = s.data();
    if (ACTIVAS.indexOf(d.estado) < 0) return;
    const quien = { id: 'chofer:' + (v.chofer || 'sin nombre'), nombre: 'Chofer ' + (v.chofer || '') };
    const cambios = {}, hist = (d.hist || []).slice();
    if (v.ini && !d.ini) {
      Object.assign(cambios, { ini: v.ini, odoI: v.odoI == null ? null : v.odoI, gpsI: v.gpsI || '' });
      if (d.estado !== 'en_ejecucion') cambios.estado = 'en_ejecucion';
      hist.push(entradaHist('en_ejecucion', 'Inicio marcado por el chofer' + (v.odoI != null ? '. Odómetro: ' + v.odoI : '') + (v.gpsI ? '. GPS: ' + v.gpsI : ''), quien));
    }
    if (v.fin && !d.fin) {
      Object.assign(cambios, { fin: v.fin, odoF: v.odoF == null ? null : v.odoF, gpsF: v.gpsF || '', aviso: 'El chofer marcó el fin del recorrido' });
      hist.push(entradaHist('en_ejecucion', 'Fin marcado por el chofer' + (v.odoF != null ? '. Odómetro: ' + v.odoF : '') + (v.gpsF ? '. GPS: ' + v.gpsF : ''), quien));
    }
    if ((v.ndanos || 0) > (d.ndanos || 0)) {
      Object.assign(cambios, { ndanos: v.ndanos, aviso: v.aviso || 'Daño reportado por el chofer' });
      hist.push(entradaHist(cambios.estado || d.estado, String(v.aviso || 'Daño reportado').replace('Daño reportado por el chofer: ', 'Daño reportado: '), quien));
    }
    if (!Object.keys(cambios).length) return;
    cambios.hist = hist; cambios.act = serverTimestamp();
    tx.update(r, cambios);
  });
}

/* ---------------- Reparto, cargos y distancias ---------------- */
function validarReparto(rep) {
  if (!rep || !rep.length) err('Elige al menos un centro de costo.');
  if (rep.length > LIM.centros) err('Máximo ' + LIM.centros + ' centros de costo por solicitud.');
  const activos = {}, vistos = {};
  let suma = 0;
  S.cat.centros.forEach(c => { if (c.activo !== false) activos[Number(c.codigo)] = true; });
  const out = rep.map(r => {
    const cc = Number(r.cc), p = Number(r.p);
    if (!activos[cc]) err('El centro de costo ' + r.cc + ' no existe o está inactivo.');
    if (vistos[cc]) err('Un centro de costo está repetido en el reparto.');
    if (isNaN(p) || p <= 0 || p > 100) err('Cada porcentaje debe estar entre 1 y 100.');
    vistos[cc] = true; suma += p;
    return { cc, p: r2(p) };
  });
  if (Math.abs(suma - 100) > 0.01) err('Los porcentajes deben sumar 100. Ahora suman ' + r2(suma) + '.');
  return out;
}

function validarCargos(cs, tipo, km, conCantidad, previos) {
  if (!cs || !cs.length) err('Elige al menos una tarifa.');
  if (cs.length > 6) err('Elige como máximo 6 tarifas por servicio.');
  const vistos = {}, prev = {};
  (previos || []).forEach(p => { if (p.v != null) prev[p.t] = p.v; });
  return cs.map(c => {
    const t = S.T[Number(c.t)];
    if (!t || (t.activo === false && prev[Number(c.t)] === undefined)) err('Una de las tarifas elegidas no existe o está inactiva.');
    if (String(t.tipo) !== String(tipo)) err('La tarifa elegida no corresponde al tipo ' + tipo + '.');
    if (vistos[t.id]) err('Una tarifa está repetida.');
    vistos[t.id] = true;
    let q = num(c.q);
    if (conCantidad) {
      if (t.pago === 'POR_KM' && (q === null || isNaN(q))) q = km;
      if (q === null || isNaN(q) || q < 0) err('Escribe la cantidad de cada tarifa.');
      if (t.pago === 'POR_DIA' && q < 1) err('Los días deben ser 1 o más.');
      if (t.pago === 'POR_M3_KM' && q <= 0) err('Escribe los metros cúbicos cargados.');
    }
    return { t: Number(t.id), q: conCantidad ? q : null, v: conCantidad ? (prev[t.id] !== undefined ? prev[t.id] : Number(t.tarifa)) : null };
  }).sort((a, b) => a.t - b.t); // ordenadas por número de tarifa: así lo exigen las reglas de Firestore
}

function calcularMonto(cs, km) {
  let total = 0;
  cs.forEach(c => { const t = S.T[c.t]; const m = montoCargo(c, t ? t.pago : 'POR_KM', km); if (m !== null) total += m; });
  return r2(total);
}

function buscarDistancia(a, b) {
  const o = norm(a), d = norm(b);
  if (!o || !d) return null;
  if (o === d) return 0;
  let k = null;
  S.cat.distancias.forEach(x => {
    const xo = norm(x.origen), xd = norm(x.destino), km = num(x.km);
    if (km === null || isNaN(km)) return;
    if ((xo === o && xd === d) || (xo === d && xd === o)) k = km;
  });
  return k;
}

// Recorrido completo: origen > destinos (> origen si regresa). null si falta algún tramo en el maestro.
function calcularRuta(origen, destinos, regreso) {
  const pts = [origen].concat(destinos);
  if (regreso) pts.push(origen);
  let total = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const k = buscarDistancia(pts[i], pts[i + 1]);
    if (k === null) return null;
    total += k;
  }
  return Math.round(total * 100) / 100;
}

function proveedorDeEquipo(codigo) {
  const e = S.cat.equipos.find(x => String(x.codigo) === String(codigo));
  return e ? e.proveedor : null;
}
function buscarEquipo(codigo) {
  const e = S.cat.equipos.find(x => String(x.codigo) === String(codigo));
  if (!e || e.activo === false) err('El equipo elegido no existe o está retirado.');
  return e;
}
function buscarChofer(id, proveedor) {
  const c = S.cat.choferes.find(x => String(x.id) === String(id));
  if (!c || c.activo === false) err('El chofer elegido no existe o está inactivo.');
  if (norm(c.proveedor) !== norm(proveedor)) err('Ese chofer no pertenece al proveedor del equipo.');
  return c;
}
function llevaEspera(tipo) { return (S.cat.config.sinEspera || ['Bus']).indexOf(String(tipo)) < 0; }

/* ---------------- Pedidos ---------------- */
export async function crearPedido(d) {
  const y = yo();
  d = d || {};
  const reparto = validarReparto(d.reparto);
  const servicios = {};
  S.cat.servicios.forEach(s => { servicios[String(s.codigo)] = s; });
  const lineas = d.lineas || [];
  if (!lineas.length) err('Agrega al menos un servicio.');
  let total = 0;
  const prep = lineas.map((l, i) => {
    const nl = 'Servicio ' + (i + 1) + ': ';
    const sv = servicios[String(l.sv)];
    if (!sv) err(nl + 'el servicio elegido no existe.');
    const unidades = Math.floor(Number(l.unidades));
    if (!(unidades >= 1 && unidades <= LIM.unidades)) err(nl + 'la cantidad de unidades debe estar entre 1 y ' + LIM.unidades + '.');
    const origen = texto(l.origen), destinos = (l.destinos || []).map(x => texto(x)).filter(Boolean);
    if (!origen) err(nl + 'indica el origen.');
    if (!destinos.length) err(nl + 'indica al menos un destino.');
    if (destinos.length > LIM.destinos) err(nl + 'máximo ' + LIM.destinos + ' destinos.');
    const fechas = (l.fechas || []).map(f => new Date(f));
    if (!fechas.length) err(nl + 'elige al menos una fecha.');
    if (fechas.length > LIM.fechas) err(nl + 'máximo ' + LIM.fechas + ' fechas.');
    fechas.forEach(f => { if (isNaN(f.getTime())) err(nl + 'una de las fechas no es válida.'); });
    total += unidades * fechas.length;
    return { sv, unidades, origen, destinos, regreso: !!l.regreso, fechas, km: calcularRuta(origen, destinos, !!l.regreso) };
  });
  if (total > LIM.solicitudes) err('El pedido generaría ' + total + ' solicitudes. El máximo es ' + LIM.solicitudes + '.');
  const detalle = texto(d.detalle, 1000);

  return runTransaction(fs, async tx => {
    const cr = ref('contadores', 'general'), c = await tx.get(cr);
    if (!c.exists()) err('Los catálogos todavía no están instalados. Pide al administrador que los instale.');
    let n = c.data().sol;
    const ped = c.data().ped + 1, pid = 'P' + ped, ahora = new Date(), creadas = [];
    prep.forEach(l => l.fechas.forEach(f => {
      for (let u = 0; u < l.unidades; u++) {
        n++;
        const id = 'S' + n;
        const s = {
          id, n, ped: pid, sol: y.id, solN: y.nombre, solE: y.email, sv: String(l.sv.codigo), tipo: String(l.sv.tipo),
          origen: l.origen, dest: l.destinos, reg: l.regreso, fecha: Timestamp.fromDate(f), detalle, estado: 'solicitada',
          rep: reparto, kmEst: l.km, hist: [entradaHist('solicitada', l.unidades > 1 ? 'Unidad ' + (u + 1) + ' de ' + l.unidades : '')],
          creada: serverTimestamp(), act: serverTimestamp()
        };
        tx.set(ref('solicitudes', id), s);
        creadas.push(Object.assign({}, s, { fecha: f, creada: ahora }));
      }
    }));
    tx.update(cr, { sol: n, ped });
    tx.set(ref('pedidos', pid), { id: pid, sol: y.id, solN: y.nombre, solE: y.email, creado: serverTimestamp(), cantidad: creadas.length, detalle });
    return { pedido: pid, solicitudes: creadas.map(s => aCliente(s.id, s, staffRol(y.rol), null)) };
  });
}

/* ---------------- Cambios de estado ---------------- */
async function viajeActivo(sid) {
  if (!staffRol(yo().rol)) return null;
  const q = await getDocs(query(collection(fs, 'viajes'), where('sid', '==', sid), where('activo', '==', true)));
  return q.docs.length ? q.docs[0].id : null;
}
function datosViaje(id, d, eq, chofer) {
  const sv = S.cat.servicios.find(s => String(s.codigo) === String(d.sv));
  return {
    sid: id, n: d.n, servicio: sv ? sv.descripcion : String(d.sv), tipo: d.tipo, origen: d.origen, dest: d.dest || [], reg: !!d.reg,
    fecha: d.fecha, detalle: d.detalle || '', equipo: String(eq.codigo), proveedor: eq.proveedor, chofer: chofer ? chofer.nombre : '',
    kmEst: d.kmEst == null ? null : d.kmEst, activo: true, ini: null, fin: null, odoI: null, odoF: null, gpsI: '', gpsF: '', aviso: '', ndanos: 0,
    creado: serverTimestamp()
  };
}

export async function actualizarSolicitud(id, c, nota) {
  const y = yo(), staff = staffRol(y.rol);
  c = c || {};
  const viejo = staff ? await viajeActivo(id) : null;
  let nuevoTk = null;
  return runTransaction(fs, async tx => {
    const r = ref('solicitudes', id), s = await tx.get(r);
    if (!s.exists()) err('No se encontró la solicitud.');
    const d = s.data(), nuevo = String(c.estado), actual = String(d.estado);
    if (staff && (nuevo === 'asignada' || nuevo === 'finalizada')) await tarifasVigentes(tx);
    if ((TRANSICIONES[actual] || []).indexOf(nuevo) < 0) err('No se puede pasar de “' + actual + '” a “' + nuevo + '”.');
    const admin = y.rol === 'administrador', dueno = d.sol === y.id;
    let ok;
    if (nuevo === 'verificada' || nuevo === 'observada') ok = dueno || admin;
    else if (nuevo === 'cancelada') ok = staff || (dueno && actual === 'solicitada');
    else ok = staff;
    if (!ok) err('No tienes permiso para este cambio.');
    nota = texto(nota, 500);
    const cambios = { estado: nuevo, act: serverTimestamp() };

    if (nuevo === 'asignada') {
      const eq = buscarEquipo(c.eq);
      if (String(eq.tipo) !== String(d.tipo)) err('El equipo no es del tipo solicitado (' + d.tipo + ').');
      const cargos = validarCargos(c.cargos, d.tipo, null, false);
      let ch = null;
      if (c.chofer) { ch = buscarChofer(c.chofer, eq.proveedor); nota = 'Chofer: ' + ch.nombre + ', ' + ch.telefono; }
      const token = nuevoToken(); nuevoTk = token;
      Object.assign(cambios, { eq: String(eq.codigo), prov: eq.proveedor, cargos, dist: y.id, distN: y.nombre,
        chofer: ch ? ch.id : null, choferN: ch ? ch.nombre : null, choferT: ch ? ch.telefono : null });
      tx.set(ref('viajes', token), datosViaje(id, d, eq, ch));
    }
    if (nuevo === 'finalizada') Object.assign(cambios, datosServicio(d, c, true));
    if (nuevo === 'observada') {
      const txt = texto(c.obs, 500);
      if (!txt) err('Escribe qué no coincide.');
      cambios.obs = txt; nota = txt;
    }
    if ((nuevo === 'finalizada' || nuevo === 'cancelada') && viejo) tx.update(ref('viajes', viejo), { activo: false });
    cambios.hist = (d.hist || []).concat([entradaHist(nuevo, nota)]);
    if (!staff) { // el solicitante solo puede tocar estos campos
      Object.keys(cambios).forEach(k => { if (['estado', 'obs', 'hist', 'act'].indexOf(k) < 0) delete cambios[k]; });
    }
    tx.update(r, cambios);
    const tk = nuevo === 'asignada' ? nuevoTk : (viejo && ACTIVAS.indexOf(nuevo) > -1 ? viejo : null);
    return aCliente(id, Object.assign({}, d, cambios), staff, tk ? { [id]: tk } : null);
  });
}

// Kilometraje, espera y cantidades de cada tarifa. Calcula el monto.
function datosServicio(d, c, limpiar) {
  const km = num(c.km), esp = num(c.espera);
  if (km === null || isNaN(km) || km < 0) err('El kilometraje no es válido.');
  const out = {};
  if (llevaEspera(d.tipo)) {
    if (esp === null || isNaN(esp) || esp < 0) err('El tiempo de espera no es válido.');
    out.espera = Math.round(esp);
  } else out.espera = null;
  const cs = validarCargos(c.cargos, d.tipo, km, true, d.cargos || []);
  out.km = km; out.cargos = cs; out.monto = calcularMonto(cs, km);
  if (limpiar) { out.obs = null; out.aviso = ''; }
  return out;
}

// Vuelve a leer las tarifas oficiales dentro de la transacción, para calcular siempre con las vigentes
// aunque el administrador las haya cambiado mientras la página estaba abierta.
async function tarifasVigentes(tx) {
  const s = await tx.get(ref('catalogos', 'tarifas'));
  S.cat.tarifas = (s.exists() && s.data().items) || [];
  S.T = {};
  S.cat.tarifas.forEach(t => { S.T[Number(t.id)] = t; });
}

/* ---------------- Edición por distribuidor o administrador ---------------- */
export async function editarSolicitud(id, c, motivo) {
  const y = exigirPersonal();
  c = c || {}; motivo = texto(motivo, 300);
  return runTransaction(fs, async tx => {
    const r = ref('solicitudes', id), s = await tx.get(r);
    if (!s.exists()) err('No se encontró la solicitud.');
    const d = s.data(), estado = d.estado;
    if (estado === 'cancelada') err('Una solicitud cancelada no se puede editar.');
    if (c.cargos) await tarifasVigentes(tx);
    const cerrada = ['finalizada', 'verificada', 'observada'].indexOf(estado) > -1;
    if (cerrada && !motivo) err('Escribe el motivo del cambio. Queda registrado en el historial.');
    const cambios = {}, que = [];
    if (c.reparto) {
      const rep = validarReparto(c.reparto);
      if (JSON.stringify(rep) !== JSON.stringify(d.rep || [])) { cambios.rep = rep; que.push('centros de costo'); }
    }
    if (cerrada && c.cargos) {
      const ds = datosServicio(d, c, false);
      if (JSON.stringify([ds.km, ds.espera, ds.cargos, ds.monto]) !== JSON.stringify([d.km, d.espera == null ? null : d.espera, d.cargos, d.monto])) {
        Object.assign(cambios, ds); que.push('kilometraje, espera o tarifas');
      }
    }
    if (!que.length) return aCliente(id, d, true, null);
    cambios.hist = (d.hist || []).concat([entradaHist(estado, 'Editada (' + que.join(', ') + ')' + (motivo ? ': ' + motivo : ''))]);
    cambios.act = serverTimestamp();
    tx.update(r, cambios);
    return aCliente(id, Object.assign({}, d, cambios), true, null);
  });
}

export async function cambiarTipo(id, tipo) {
  exigirPersonal();
  tipo = texto(tipo);
  if (!S.cat.equipos.some(e => String(e.tipo) === tipo)) err('Ese tipo de equipo no existe.');
  return runTransaction(fs, async tx => {
    const r = ref('solicitudes', id), s = await tx.get(r), d = s.data();
    if (d.estado !== 'solicitada') err('Solo se puede cambiar el tipo de equipo antes de asignarlo.');
    if (d.tipo === tipo) return aCliente(id, d, true, null);
    const cambios = { tipo, act: serverTimestamp(), hist: (d.hist || []).concat([entradaHist(d.estado, 'Tipo de equipo cambiado de ' + d.tipo + ' a ' + tipo)]) };
    tx.update(r, cambios);
    return aCliente(id, Object.assign({}, d, cambios), true, null);
  });
}

// Pone, cambia o quita el chofer. Genera un enlace nuevo y anula el anterior.
export async function asignarChofer(id, choferId) {
  exigirPersonal();
  const viejo = await viajeActivo(id);
  return runTransaction(fs, async tx => {
    const r = ref('solicitudes', id), s = await tx.get(r), d = s.data();
    if (ACTIVAS.indexOf(d.estado) < 0) err('Solo se puede cambiar el chofer mientras el servicio está asignado o en curso.');
    const eq = buscarEquipo(d.eq);
    let ch = null, nota;
    if (choferId) { ch = buscarChofer(choferId, eq.proveedor); nota = 'Chofer: ' + ch.nombre + ', ' + ch.telefono; } else nota = 'Chofer quitado';
    const token = nuevoToken();
    if (viejo) tx.update(ref('viajes', viejo), { activo: false });
    const v = datosViaje(id, d, eq, ch);
    if (d.ini) { v.ini = d.ini; v.odoI = d.odoI == null ? null : d.odoI; v.gpsI = d.gpsI || ''; }
    tx.set(ref('viajes', token), v);
    const cambios = { chofer: ch ? ch.id : null, choferN: ch ? ch.nombre : null, choferT: ch ? ch.telefono : null,
      act: serverTimestamp(), hist: (d.hist || []).concat([entradaHist(d.estado, nota)]) };
    tx.update(r, cambios);
    return aCliente(id, Object.assign({}, d, cambios), true, { [id]: token });
  });
}

// Registra el daño de la unidad original y la reemplaza (mismo u otro proveedor).
export async function cambiarUnidad(id, c) {
  const y = exigirPersonal();
  c = c || {};
  const viejo = await viajeActivo(id);
  const previos = (await getDocs(query(collection(fs, 'danos'), where('sid', '==', id)))).docs;
  const res = await runTransaction(fs, async tx => {
    const r = ref('solicitudes', id), s = await tx.get(r), d = s.data();
    if (ACTIVAS.indexOf(d.estado) < 0) err('Solo se puede cambiar la unidad mientras el servicio está asignado o en curso.');
    const desc = texto(c.descripcion, 500);
    if (!desc) err('Describe el daño de la unidad.');
    const kmAntes = num(c.km);
    if (kmAntes !== null && (isNaN(kmAntes) || kmAntes < 0)) err('Los km antes del daño no son válidos.');
    const nuevo = buscarEquipo(c.eq);
    if (String(nuevo.codigo) === String(d.eq)) err('Elige un equipo distinto al dañado.');
    if (String(nuevo.tipo) !== String(d.tipo)) err('El equipo de reemplazo debe ser del tipo ' + d.tipo + '.');
    let ch = null;
    if (c.chofer) ch = buscarChofer(c.chofer, nuevo.proveedor);
    const provViejo = proveedorDeEquipo(d.eq) || '';
    const pendiente = previos.find(x => x.data().eq === d.eq && !x.data().eqN);
    if (pendiente) {
      const p = pendiente.data();
      tx.update(ref('danos', pendiente.id), {
        d: p.d + (desc !== p.d ? ' | Distribuidor: ' + desc : ''), km: kmAntes === null ? (p.km == null ? null : p.km) : kmAntes,
        eqN: String(nuevo.codigo), provN: nuevo.proveedor
      });
    } else {
      tx.set(doc(collection(fs, 'danos')), { f: serverTimestamp(), sid: id, n: d.n, eq: d.eq, prov: provViejo, ch: d.choferN || '', d: desc,
        por: y.email, km: kmAntes, eqN: String(nuevo.codigo), provN: nuevo.proveedor });
    }
    const token = nuevoToken();
    if (viejo) tx.update(ref('viajes', viejo), { activo: false });
    const v = datosViaje(id, d, nuevo, ch);
    if (d.ini) { v.ini = d.ini; v.gpsI = d.gpsI || ''; }
    tx.set(ref('viajes', token), v);
    const cambios = {
      eq: String(nuevo.codigo), prov: nuevo.proveedor, chofer: ch ? ch.id : null, choferN: ch ? ch.nombre : null, choferT: ch ? ch.telefono : null,
      odoI: null, odoF: null, fin: null, gpsF: '', aviso: '', act: serverTimestamp(),
      hist: (d.hist || []).concat([entradaHist(d.estado, 'Cambio de unidad por daño: ' + d.eq + ' (' + provViejo + ') por ' + nuevo.codigo + ' (' + nuevo.proveedor + '). Daño: ' + desc +
        (ch ? '. Chofer: ' + ch.nombre + ', ' + ch.telefono : ''))])
    };
    tx.update(r, cambios);
    return aCliente(id, Object.assign({}, d, cambios), true, { [id]: token });
  });
  const danos = (await getDocs(collection(fs, 'danos'))).docs.map(danoCliente);
  return { solicitud: res, danos };
}

export async function recalcularDistancia(id) {
  exigirPersonal();
  const s = await getDoc(ref('solicitudes', id)), d = s.data();
  const km = calcularRuta(d.origen, d.dest || [], !!d.reg);
  if (km === null) err('Falta algún tramo del recorrido en el maestro de distancias. Agrégalo en Catálogos, Distancias, o escribe el kilometraje a mano.');
  await updateDoc(ref('solicitudes', id), { kmEst: km, act: serverTimestamp() });
  return aCliente(id, Object.assign({}, d, { kmEst: km }), true, null);
}

/* ---------------- Catálogos editables ---------------- */
export async function agregarChofer(d) {
  exigirPersonal();
  d = d || {};
  const pv = S.cat.proveedores.find(p => norm(p.proveedor) === norm(d.proveedor));
  if (!pv) err('El proveedor no existe.');
  const nombre = texto(d.nombre, 120), tel = texto(d.telefono, 20), docu = texto(d.documento, 40);
  if (!nombre) err('Escribe el nombre del chofer.');
  if (!/^[0-9+\-\s()]{7,20}$/.test(tel)) err('Escribe un teléfono válido: solo números, espacios, + y -.');
  const nuevo = await editarCatalogo('choferes', items => {
    let max = 0;
    items.forEach(c => {
      const m = /^C(\d+)$/.exec(String(c.id)); if (m && Number(m[1]) > max) max = Number(m[1]);
      if (norm(c.proveedor) === norm(pv.proveedor) && norm(c.nombre) === norm(nombre) && c.activo !== false) err('Ese chofer ya está registrado para este proveedor.');
    });
    const ch = { id: 'C' + (max + 1), proveedor: pv.proveedor, nombre, telefono: tel, documento: docu, activo: true };
    items.push(ch);
    return ch;
  });
  S.cat.choferes = S.cat.choferes.concat([nuevo]);
  const idx = S.cat.proveedores.indexOf(pv) + 1;
  return { id: nuevo.id, p: idx, n: nombre, tel, doc: docu, a: true };
}

export async function guardarDistancia(origen, destino, km) {
  exigirPersonal();
  origen = texto(origen, 120); destino = texto(destino, 120); km = Number(km);
  if (!origen || !destino) err('Indica el origen y el destino.');
  if (norm(origen) === norm(destino)) err('El origen y el destino deben ser distintos.');
  if (isNaN(km) || km <= 0 || km > 5000) err('Escribe los kilómetros (un número mayor que 0).');
  await editarCatalogo('distancias', items => {
    const o = norm(origen), d = norm(destino);
    const x = items.find(i => (norm(i.origen) === o && norm(i.destino) === d) || (norm(i.origen) === d && norm(i.destino) === o));
    if (x) { x.km = km; x.fuente = 'Maestro'; } else items.push({ origen, destino, km, fuente: 'Maestro' });
  });
  S.cat.distancias = (await getDoc(ref('catalogos', 'distancias'))).data().items;
  return distanciasCliente();
}

const EDITABLES = {
  equipos: { clave: 'codigo', campos: ['activo'] },
  proveedores: { clave: 'proveedor', campos: ['sap', 'activo'] },
  centros: { clave: 'codigo', campos: ['activo'] },
  tarifas: { clave: 'id', campos: ['tarifa'] },
  choferes: { clave: 'id', campos: ['nombre', 'telefono', 'documento', 'activo'] }
};

export async function guardarCampo(k, clave, campo, valor) {
  if (k === 'usuarios') return guardarUsuario(clave, campo, valor);
  if (k === 'choferes') exigirPersonal(); else exigirAdmin();
  const cfg = EDITABLES[k];
  if (!cfg || cfg.campos.indexOf(campo) < 0) err('Este campo no se puede editar.');
  if (campo === 'activo') valor = valor === true || valor === 'true';
  if (campo === 'tarifa') { valor = Number(valor); if (isNaN(valor) || valor < 0) err('La tarifa no es válida.'); }
  if (campo === 'sap') valor = texto(valor, 40);
  if (k === 'choferes') {
    if (campo === 'telefono') { valor = texto(valor, 20); if (!/^[0-9+\-\s()]{7,20}$/.test(valor)) err('Escribe un teléfono válido: solo números, espacios, + y -.'); }
    if (campo === 'documento') valor = texto(valor, 40);
    if (campo === 'nombre') { valor = texto(valor, 120); if (!valor) err('Escribe el nombre.'); }
  }
  await editarCatalogo(k, items => {
    const x = items.find(i => norm(i[cfg.clave]) === norm(clave));
    if (!x) err('No se encontró el registro.');
    x[campo] = valor;
  });
  await leerCatalogos();
  return true;
}

async function guardarUsuario(uid, campo, valor) {
  const y = exigirAdmin();
  if (uid === y.id) err('No puedes cambiar tu propio rol o estado. Pídeselo a otro administrador.');
  if (['nombre', 'rol', 'activo'].indexOf(campo) < 0) err('Este campo no se puede editar.');
  if (campo === 'rol' && ROLES.indexOf(valor) < 0) err('Rol no válido.');
  if (campo === 'activo') valor = valor === true || valor === 'true';
  if (campo === 'nombre') { valor = texto(valor, 120); if (valor.length < 3) err('Escribe el nombre completo.'); }
  await updateDoc(ref('usuarios', uid), { [campo]: valor });
  return true;
}

export async function guardarConfig(c) {
  exigirAdmin();
  const pais = String(c.pais || '').replace(/\D/g, '');
  if (!pais || pais.length > 4) err('Escribe el código de país, por ejemplo 505.');
  const sinEspera = String(c.sinEspera || '').split(',').map(s => s.trim()).filter(Boolean);
  await setDoc(ref('catalogos', 'config'), { pais, sinEspera });
  S.cat.config = { pais, sinEspera };
  return configCliente();
}
