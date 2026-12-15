import * as API from './api.js';
import { auth, onAuthStateChanged, GoogleAuthProvider, signInWithPopup, signInWithRedirect, getRedirectResult,
  createUserWithEmailAndPassword, signInWithEmailAndPassword, sendPasswordResetEmail, sendEmailVerification, signOut } from './fb.js';

/* ---------- Constantes ---------- */
var ESTADOS={
  solicitada:{l:'Solicitada',c:'#B7860B'},
  asignada:{l:'Asignada',c:'#2A6F97'},
  en_camino:{l:'En camino',c:'#2A6F97'},
  en_ejecucion:{l:'En ejecución',c:'#1F7A6B'},
  finalizada:{l:'Por verificar',c:'#8A4FB3'},
  verificada:{l:'Verificada',c:'#2B6A4C'},
  observada:{l:'Observada',c:'#B3452B'},
  cancelada:{l:'Cancelada',c:'#7C8A83'}
};
var PAGO={POR_DIA:'Por día',POR_KM:'Por kilómetro',POR_M3_KM:'Por m³ por km'};
var ROLES={administrador:'Administrador',distribuidor:'Distribuidor',solicitante:'Solicitante'};
var COLS=[
  {t:'Por asignar',est:['solicitada'],c:'#B7860B',vacio:'No hay solicitudes esperando equipo.'},
  {t:'Asignadas',est:['asignada','en_camino'],c:'#2A6F97',vacio:'Ningún equipo asignado en espera.'},
  {t:'En ejecución',est:['en_ejecucion'],c:'#1F7A6B',vacio:'No hay servicios en curso.'},
  {t:'Por verificar',est:['finalizada','observada'],c:'#8A4FB3',vacio:'Nada pendiente de verificación.'}
];
var CERRADAS=['verificada','cancelada'];
var ACTIVAS=['asignada','en_camino','en_ejecucion'];
var DIAS=['Lun','Mar','Mié','Jue','Vie','Sáb','Dom'];
var MAX_FECHAS=62;

/* ---------- Utilidades ---------- */
function $(s,r){return (r||document).querySelector(s);}
function $$(s,r){return Array.prototype.slice.call((r||document).querySelectorAll(s));}
function esc(s){return String(s==null?'':s).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];});}
function fmtNum(n,d){if(n==null||isNaN(n))return '—';d=(d==null?2:d);return Number(n).toLocaleString('es',{minimumFractionDigits:d,maximumFractionDigits:d});}
function fmtDT(iso){if(!iso)return '—';return new Date(iso).toLocaleString('es',{weekday:'short',day:'2-digit',month:'short',hour:'2-digit',minute:'2-digit'});}
function fmtD(ymd){var p=ymd.split('-');return new Date(+p[0],+p[1]-1,+p[2]).toLocaleDateString('es',{weekday:'short',day:'2-digit',month:'short'});}
function numSol(n){return 'SOL-'+String(n).padStart(4,'0');}
function ymd(d){var p=function(x){return String(x).padStart(2,'0');};return d.getFullYear()+'-'+p(d.getMonth()+1)+'-'+p(d.getDate());}
function parseYmd(s){var p=String(s||'').split('-');if(p.length!==3)return null;var d=new Date(+p[0],+p[1]-1,+p[2]);return isNaN(d.getTime())?null:d;}
function r2(v){return Math.round(v*100)/100;}
function ruta(s){return [s.origen].concat(s.dest).join(' > ')+(s.reg?' > '+s.origen:'');}

/* ---------- Datos ---------- */
var db=null,X={},ME=null;
var S={view:null,modo:'tablero',filtro:'abiertas',q:'',cat:'equipos',limit:80,modal:null,asRole:null,sig:'',ped:null,rep:{},panel:{}};
var app=document.getElementById('app'),modalRoot=document.getElementById('modal-root'),toastEl=document.getElementById('toast');

/* Llamada a la lógica (api.js). Si falla, muestra el motivo. */
function limpiarError(e){
  var m=String((e&&e.message)?e.message:e).replace(/^(Error|Exception|FirebaseError):\s*/,'');
  if(/permission|insufficient/i.test(m))m='No tienes permiso para esta acción, o el monto no cuadra con las tarifas oficiales (quizá cambiaron: recarga la página e inténtalo de nuevo). Si sigue pasando, avisa al administrador.';
  if(/offline|network|unavailable/i.test(m))m='No hay conexión. Revisa tu internet e intenta de nuevo.';
  return m;
}
function srv(fn,args,ok,fail){
  Promise.resolve().then(function(){return API[fn].apply(null,args||[]);})
    .then(function(r){if(ok)ok(r);},function(e){var m=limpiarError(e);console.error(fn,e);if(fail)fail(m);else toast(m);});
}
function firma(){return '';}
function aplicar(d){db=d;ME=d.yo;reindex();}
var dejarDeEscuchar=null,pendienteRender=false;
function escuchar(){
  if(dejarDeEscuchar)dejarDeEscuchar();
  dejarDeEscuchar=API.escuchar(function(r){
    var abierta=S.modal?JSON.stringify(getSol(S.modal)||null):null;
    db.solicitudes=r.solicitudes;
    if(r.usuarios)db.usuarios=r.usuarios;
    if(r.danos)db.danos=r.danos;
    if(r.choferes)db.choferes=r.choferes;
    if(r.distancias)db.distancias=r.distancias;
    reindex();
    // La ventana abierta solo se redibuja si cambió esa solicitud, para no borrar lo que el usuario está llenando
    if(S.modal&&getSol(S.modal)&&JSON.stringify(getSol(S.modal))!==abierta){rerenderModal();}
    if(S.modal||escribiendo()||S.view==='nueva'){pendienteRender=true;return;}
    renderMain();
  });
}
function recargar(){
  srv('bootstrap',[],function(d){aplicar(d);render();escuchar();},function(m){toast(m);});
}
function reindex(){
  X.tipo=new Map(db.tipos.map(function(t){return [t.id,t];}));
  X.tipoN=new Map(db.tipos.map(function(t){return [t.n,t];}));
  X.prov=new Map(db.proveedores.map(function(p){return [p.id,p];}));
  X.eq=new Map(db.equipos.map(function(e){return [e.c,e];}));
  X.sv=new Map(db.servicios.map(function(s){return [s.c,s];}));
  X.cc=new Map(db.centros.map(function(c){return [c.c,c];}));
  X.tar=new Map(db.tarifas.map(function(t){return [t.id,t];}));
  X.user=new Map(db.usuarios.map(function(u){return [u.id,u];}));
  X.chof=new Map((db.choferes||[]).map(function(c){return [c.id,c];}));
}
function me(){
  var rol=(ME.rol==='administrador'&&S.asRole)?S.asRole:ME.rol;
  return {id:ME.id,n:ME.nombre,rol:rol};
}
function staff(){return me().rol!=='solicitante';}
function uName(id,alt){
  if(!id)return alt||'Sistema';
  if(String(id).indexOf('chofer:')===0)return 'Chofer '+String(id).slice(7);
  var u=X.user.get(id);return u?u.n:(alt||'Usuario');
}
function ccName(c){var x=X.cc.get(+c);return x?x.n:String(c);}
function getSol(id){return db.solicitudes.filter(function(s){return s.id===id;})[0];}
function tipoDe(s){var t=s.tipo?X.tipoN.get(s.tipo):null;return t?t.id:X.sv.get(s.sv).t;}
function llevaEspera(s){return db.config.sinEspera.indexOf(X.tipo.get(tipoDe(s)).n)<0;}
function reemplazar(r){var i=db.solicitudes.findIndex(function(x){return x.id===r.id;});if(i>-1)db.solicitudes[i]=r;else db.solicitudes.push(r);}
function eqInfo(code){var e=X.eq.get(code);if(!e)return null;return {c:e.c,cl:e.cl,prov:X.prov.get(e.p),tipo:X.tipo.get(e.t)};}
function busySet(except){var b=new Set();db.solicitudes.forEach(function(s){if(s.id!==except&&s.eq&&ACTIVAS.indexOf(s.estado)>-1)b.add(s.eq);});return b;}
function tarLabel(t){
  var u=t.u==='Act.'?'día':(t.u==='KM'?'km':'m³ por km');
  return PAGO[t.pago]+(t.act?', actividad '+t.act:'')+': '+fmtNum(t.v,2)+' por '+u;
}
function toast(msg){toastEl.textContent=msg;toastEl.classList.add('show');clearTimeout(toast._t);toast._t=setTimeout(function(){toastEl.classList.remove('show');},3200);}
function repTexto(rep){return rep.map(function(r){return esc(ccName(r.cc))+' ('+fmtNum(r.p,r.p%1?2:0)+'%)';}).join(', ');}

/* ---------- Navegación ---------- */
function navItems(){
  var r=me().rol;
  if(r==='administrador')return [['resumen','Resumen'],['tablero','Solicitudes'],['nueva','Nuevo pedido'],['catalogos','Catálogos'],['usuarios','Usuarios']];
  if(r==='distribuidor')return [['tablero','Solicitudes'],['nueva','Nuevo pedido'],['catalogos','Catálogos']];
  return [['nueva','Nuevo pedido'],['mias','Mis solicitudes']];
}
function header(simple){
  var u=me(),ctl;
  if(!simple&&ME.rol==='administrador'){
    ctl='<label class="who"><span>Ver como</span><select id="role-switch" aria-label="Ver como">'+
      ['administrador','distribuidor','solicitante'].map(function(r){return '<option value="'+r+'"'+(r===u.rol?' selected':'')+'>'+ROLES[r]+'</option>';}).join('')+'</select></label>';
  }else{
    ctl='<div class="who">'+esc(ME.nombre+', '+ROLES[ME.rol].toLowerCase())+'</div>';
  }
  return '<header class="top"><div class="brand"><span class="mark" aria-hidden="true"></span><span class="brand-name">Alquilados</span></div><div class="top-r">'+ctl+'<button class="salir" data-act="salir">Salir</button></div></header>';
}
function render(){
  var items=navItems();
  if(!S.view||!items.some(function(i){return i[0]===S.view;}))S.view=items[0][0];
  S.q='';S.limit=80;
  app.innerHTML=header()+'<div class="shell"><nav class="nav" aria-label="Secciones">'+
    items.map(function(i){return '<button class="item" data-act="nav" data-v="'+i[0]+'"'+(i[0]===S.view?' aria-current="page"':'')+'>'+i[1]+'</button>';}).join('')+
    '<div class="foot"><span>Los cambios se ven al instante en todas las pantallas abiertas.</span></div></nav><main id="main"></main></div>';
  renderMain();
}
function renderMain(){pendienteRender=false;$('#main').innerHTML=V[S.view].html();}
function refreshResults(){var r=$('#results');if(r)r.innerHTML=V[S.view].results();}

/* ---------- Tarjeta de solicitud ---------- */
function ticket(s,showSol){
  var st=ESTADOS[s.estado],sv=X.sv.get(s.sv),E=s.eq?eqInfo(s.eq):null;
  return '<button type="button" class="ticket" style="--c:'+st.c+'" data-act="open" data-id="'+s.id+'">'+
    '<div class="t1"><b>'+numSol(s.n)+'</b><span class="badge" style="--c:'+st.c+'">'+st.l+'</span></div>'+
    '<div class="t2">'+esc(sv.d)+'</div>'+
    '<div class="t3">'+esc(X.tipo.get(tipoDe(s)).n)+(s.ped?', pedido '+esc(s.ped):'')+(showSol?', '+esc(uName(s.sol,s.solN)):'')+'</div>'+
    '<div class="t4">'+esc(ruta(s))+'</div>'+
    '<div class="t5"><span>'+fmtDT(s.fecha)+'</span><span>'+(E?esc(E.c+', '+E.prov.n):'Sin equipo')+'</span></div>'+
    (staff()&&s.aviso?'<div class="t5"><span class="alert">'+esc(s.aviso)+'</span></div>':'')+
    (s.estado==='observada'?'<div class="t5"><span class="alert">Tiene una observación del solicitante</span></div>':'')+
    '</button>';
}
function matchS(s,q){
  if(!q)return true;q=q.toLowerCase();
  var sv=X.sv.get(s.sv),E=s.eq?eqInfo(s.eq):null;
  var hay=[numSol(s.n),s.ped,uName(s.sol,s.solN),s.rep.map(function(r){return ccName(r.cc);}).join(' '),sv.d,ruta(s),E?E.c:'',E?E.prov.n:'',s.choferN||''].join(' ').toLowerCase();
  return hay.indexOf(q)>-1;
}

/* ---------- Vistas ---------- */
var V={};

V.resumen={
  html:function(){
    var cnt=function(k){return db.solicitudes.filter(function(s){return k.indexOf(s.estado)>-1;}).length;};
    var steps=[['Por asignar',['solicitada'],'#B7860B'],['Asignadas',['asignada','en_camino'],'#2A6F97'],['En ejecución',['en_ejecucion'],'#1F7A6B'],['Por verificar',['finalizada','observada'],'#8A4FB3'],['Cerradas',CERRADAS,'#2B6A4C']];
    var ver=db.solicitudes.filter(function(s){return s.estado==='verificada'&&s.monto!=null;});
    var tot=ver.reduce(function(a,s){return a+s.monto;},0);
    var porCC=new Map(),porProv=new Map();
    ver.forEach(function(s){
      s.rep.forEach(function(r){porCC.set(r.cc,(porCC.get(r.cc)||0)+s.monto*r.p/100);});
      var e=X.eq.get(s.eq);if(e)porProv.set(e.p,(porProv.get(e.p)||0)+s.monto);
    });
    var tabla=function(m,label){
      var rows=Array.from(m.entries()).sort(function(a,b){return b[1]-a[1];}).slice(0,10);
      return rows.length?rows.map(function(r){return '<tr><td>'+esc(label(r[0]))+'</td><td class="num">'+fmtNum(r[1])+'</td></tr>';}).join(''):'<tr><td colspan="2" class="empty">Aún no hay servicios verificados.</td></tr>';
    };
    var obs=cnt(['observada']),avisos=db.solicitudes.filter(function(s){return s.aviso&&ACTIVAS.indexOf(s.estado)>-1;}).length;
    var av=(db.avisos&&db.avisos.length)?'<div class="callout warn"><b>Hay datos por corregir en la hoja</b>'+db.avisos.slice(0,5).map(function(a){return '<p>'+esc(a)+'</p>';}).join('')+'</div>':'';
    return '<div class="head"><div><h1>Resumen</h1><p class="muted">Estado actual de las solicitudes y costo de los servicios verificados.</p></div></div>'+
      '<div class="flow">'+steps.map(function(s,i){return '<button data-act="goflow" data-i="'+i+'" style="--c:'+s[2]+'"><b>'+cnt(s[1])+'</b><span>'+s[0]+'</span></button>';}).join('')+'</div>'+
      '<div class="stack-gap">'+av+
      (avisos?'<div class="callout warn"><b>'+avisos+(avisos===1?' servicio con aviso del chofer':' servicios con aviso del chofer')+'</b><p>Daños reportados o recorridos terminados. Revísalos en Solicitudes.</p></div>':'')+
      (obs?'<div class="callout warn"><b>'+obs+(obs===1?' solicitud observada':' solicitudes observadas')+'</b><p>El solicitante no está conforme con el kilometraje o la espera. El distribuidor debe corregir los datos.</p></div>':'')+'</div>'+
      '<p style="margin:18px 0 16px"><span class="muted">Costo verificado acumulado</span> <span class="big">'+fmtNum(tot)+'</span>'+
      '<span class="muted" style="margin-left:18px">Daños registrados</span> <button class="linkbtn" data-act="ir-danos">'+db.danos.length+'</button></p>'+
      '<div class="two"><section><h2>Por centro de costo</h2><div class="scroll"><table><thead><tr><th>Centro de costo</th><th class="num">Monto</th></tr></thead><tbody>'+
      tabla(porCC,ccName)+'</tbody></table></div></section>'+
      '<section><h2>Por proveedor</h2><div class="scroll"><table><thead><tr><th>Proveedor</th><th class="num">Monto</th></tr></thead><tbody>'+
      tabla(porProv,function(k){return X.prov.get(k).n;})+'</tbody></table></div></section></div>';
  },
  results:function(){return '';}
};

V.tablero={
  html:function(){
    return '<div class="head"><h1>Solicitudes</h1><div class="tools">'+
      '<input type="search" class="search" data-input="q" placeholder="Buscar por número, pedido, área, equipo o chofer" value="'+esc(S.q)+'" aria-label="Buscar solicitudes">'+
      '<div class="seg" role="group" aria-label="Vista"><button data-act="modo" data-v="tablero" class="'+(S.modo==='tablero'?'on':'')+'">Tablero</button><button data-act="modo" data-v="lista" class="'+(S.modo==='lista'?'on':'')+'">Lista</button></div></div></div>'+
      (S.modo==='lista'?'<div class="chips">'+[['abiertas','Abiertas'],['cerradas','Cerradas'],['todas','Todas']].map(function(f){return '<button data-act="filtro" data-v="'+f[0]+'" class="'+(S.filtro===f[0]?'on':'')+'">'+f[1]+'</button>';}).join('')+'</div>':'')+
      '<div id="results">'+V.tablero.results()+'</div>';
  },
  results:function(){
    var all=db.solicitudes.filter(function(s){return matchS(s,S.q);});
    if(S.modo==='lista'){
      var rows=all.filter(function(s){var c=CERRADAS.indexOf(s.estado)>-1;return S.filtro==='todas'||(S.filtro==='cerradas'?c:!c);}).sort(function(a,b){return b.n-a.n;});
      return '<div class="scroll"><table><thead><tr><th>N°</th><th>Pedido</th><th>Estado</th><th>Fecha requerida</th><th>Solicitante</th><th>Centros de costo</th><th>Servicio</th><th>Equipo</th><th class="num">Monto</th></tr></thead><tbody>'+
        (rows.length?rows.slice(0,S.limit).map(function(s){var st=ESTADOS[s.estado];
          return '<tr class="click" tabindex="0" data-act="open" data-id="'+s.id+'"><td><b>'+numSol(s.n)+'</b></td><td>'+esc(s.ped)+'</td><td><span class="badge" style="--c:'+st.c+'">'+st.l+'</span></td><td>'+fmtDT(s.fecha)+'</td><td>'+esc(uName(s.sol,s.solN))+'</td><td>'+repTexto(s.rep)+'</td><td>'+esc(X.sv.get(s.sv).d)+'</td><td>'+(s.eq?esc(s.eq):'—')+'</td><td class="num">'+(s.monto!=null?fmtNum(s.monto):'—')+'</td></tr>';}).join(''):'<tr><td colspan="9" class="empty">No hay solicitudes con este filtro.</td></tr>')+
        '</tbody></table></div>'+(rows.length>S.limit?'<div class="more"><span>Mostrando '+S.limit+' de '+rows.length+'</span><button class="btn" data-act="more">Mostrar más</button></div>':'');
    }
    return '<div class="board">'+COLS.map(function(col){
      var rows=all.filter(function(s){return col.est.indexOf(s.estado)>-1;}).sort(function(a,b){return (b.aviso?1:0)-(a.aviso?1:0)||(a.fecha<b.fecha?-1:1);});
      return '<section class="col"><header style="--c:'+col.c+'"><h2>'+col.t+'</h2><span class="n">'+rows.length+'</span></header>'+
        (rows.length?'<div class="stack">'+rows.slice(0,60).map(function(s){return ticket(s,true);}).join('')+(rows.length>60?'<p class="none">Hay '+(rows.length-60)+' más. Usa la búsqueda o la vista Lista.</p>':'')+'</div>':'<p class="none">'+col.vacio+'</p>')+'</section>';
    }).join('')+'</div>';
  }
};

/* ---------- Catálogos ---------- */
function configForm(){
  return '<section class="panel" style="max-width:640px"><h3>Configuración</h3>'+
    '<label class="f">Código de país para WhatsApp<input class="in" id="cfg-pais" inputmode="numeric" value="'+esc(db.config.pais)+'" style="max-width:120px"><small>Se antepone al teléfono del chofer.</small></label>'+
    '<label class="f">Tipos de equipo sin tiempo de espera<input class="in" id="cfg-se" value="'+esc(db.config.sinEspera.join(', '))+'"><small>Separados por coma, escritos igual que en el catálogo de equipos.</small></label>'+
    '<p class="hint">Enlace de la página del chofer: '+esc(db.config.urlChofer)+'</p>'+
    '<p class="err" id="cfg-err"></p><div class="actions"><button class="btn primary" data-act="cfg-guardar">Guardar configuración</button></div></section>';
}
function catTabs(){
  var t=[['equipos','Equipos'],['proveedores','Proveedores'],['servicios','Servicios'],['centros','Centros de costo'],['tarifas','Tarifas'],['choferes','Choferes'],['lugares','Lugares'],['distancias','Distancias']];
  if(staff())t.push(['danos','Daños']);
  if(me().rol==='administrador')t.push(['config','Configuración']);
  return t;
}
function choferForm(){
  return '<section class="panel" style="margin-bottom:16px;max-width:780px"><h3>Agregar chofer</h3><div class="row3">'+
    '<label class="f">Proveedor<div class="cb" data-cb="prov"><input class="in cb-input" id="cf-p" placeholder="Busca el proveedor" autocomplete="off"><input type="hidden" class="cb-val"><div class="cb-list" hidden></div></div></label>'+
    '<label class="f">Nombre del chofer<input class="in" id="cf-n"></label><label class="f">Teléfono<input class="in" id="cf-t" type="tel" inputmode="tel"></label></div>'+
    '<label class="f" style="max-width:260px">Documento (opcional)<input class="in" id="cf-d"></label><p class="err" id="cf-err"></p>'+
    '<div class="actions"><button class="btn primary" data-act="chof-add">Agregar chofer</button></div></section>';
}
function distForm(){
  return '<section class="panel" style="margin-bottom:16px;max-width:780px"><h3>Agregar o corregir una distancia</h3>'+
    '<p class="hint">El maestro tiene prioridad sobre Google Maps. Sirve para registrar la distancia real del plantel a cada plantío.</p><div class="row3">'+
    '<label class="f">Desde<div class="cb" data-cb="lugar"><input class="in cb-input" id="dm-o" placeholder="Plantel o lugar" autocomplete="off"><input type="hidden" class="cb-val"><div class="cb-list" hidden></div></div></label>'+
    '<label class="f">Hasta<div class="cb" data-cb="lugar"><input class="in cb-input" id="dm-d" placeholder="Plantío o lugar" autocomplete="off"><input type="hidden" class="cb-val"><div class="cb-list" hidden></div></div></label>'+
    '<label class="f">Kilómetros<input class="in" id="dm-k" type="number" inputmode="decimal" min="0" step="0.1"></label></div>'+
    '<p class="err" id="dm-err"></p><div class="actions"><button class="btn primary" data-act="dist-add">Guardar distancia</button></div></section>';
}
V.catalogos={
  html:function(){
    var admin=me().rol==='administrador',st=staff();
    var searchable=['equipos','proveedores','centros','choferes','lugares','distancias','danos'].indexOf(S.cat)>-1;
    return '<div class="head"><div><h1>Catálogos</h1><p class="muted">'+(admin?'Puedes activar o desactivar registros, completar códigos SAP, ajustar tarifas y administrar choferes y distancias.':'Puedes administrar choferes y distancias. El resto de los catálogos es de solo lectura.')+'</p></div>'+
      (searchable?'<input type="search" class="search" data-input="q" placeholder="Buscar en '+catTabs().filter(function(t){return t[0]===S.cat;})[0][1].toLowerCase()+'" value="'+esc(S.q)+'" aria-label="Buscar en el catálogo">':'')+'</div>'+
      '<div class="tabs" role="tablist">'+catTabs().map(function(t){return '<button role="tab" data-act="cat" data-v="'+t[0]+'" class="'+(S.cat===t[0]?'on':'')+'">'+t[1]+'</button>';}).join('')+'</div>'+
      (S.cat==='choferes'&&st?choferForm():'')+(S.cat==='distancias'&&st?distForm():'')+(S.cat==='config'?configForm():'<div id="results">'+V.catalogos.results()+'</div>');
  },
  results:function(){
    var admin=me().rol==='administrador',st=staff(),q=S.q.trim().toLowerCase();
    function wrap(head,rows,tot){
      return '<div class="scroll"><table><thead><tr>'+head+'</tr></thead><tbody>'+(rows||'<tr><td colspan="11" class="empty">Sin coincidencias.</td></tr>')+'</tbody></table></div>'+
        (tot>S.limit?'<div class="more"><span>Mostrando '+S.limit+' de '+tot+'</span><button class="btn" data-act="more">Mostrar más</button></div>':'<div class="more"><span>'+tot+(tot===1?' registro':' registros')+'</span></div>');
    }
    var sw=function(edit,id,on,si,no){return admin?'<label class="sw"><input type="checkbox" data-edit="'+edit+'" data-id="'+esc(id)+'"'+(on?' checked':'')+'><span>'+(on?si:no)+'</span></label>':(on?si:no);};
    if(S.cat==='equipos'){
      var f=db.equipos.filter(function(e){if(!q)return true;var p=X.prov.get(e.p);return (e.c+' '+X.tipo.get(e.t).n+' '+e.cl+' '+p.n).toLowerCase().indexOf(q)>-1;});
      return wrap('<th>Código</th><th>Tipo</th><th>Clase</th><th>Proveedor</th><th>Código SAP</th><th>Estado</th>',
        f.slice(0,S.limit).map(function(e){var p=X.prov.get(e.p);
          return '<tr class="'+(e.a?'':'off')+'"><td><b>'+esc(e.c)+'</b></td><td>'+esc(X.tipo.get(e.t).n)+'</td><td>'+e.cl+'</td><td>'+esc(p.n)+'</td><td>'+(p.sap?esc(p.sap):'Sin código')+'</td><td>'+sw('eq-a',e.c,e.a,'Activo','Retirado')+'</td></tr>';}).join(''),f.length);
    }
    if(S.cat==='proveedores'){
      var cntEq={};db.equipos.forEach(function(e){cntEq[e.p]=(cntEq[e.p]||0)+1;});
      var fp=db.proveedores.filter(function(p){return !q||(p.n+' '+(p.sap||'')).toLowerCase().indexOf(q)>-1;});
      return wrap('<th>Proveedor</th><th>Código SAP</th><th class="num">Equipos</th><th>Estado</th>',
        fp.slice(0,S.limit).map(function(p){
          return '<tr class="'+(p.a?'':'off')+'"><td><b>'+esc(p.n)+'</b></td><td>'+(admin?'<input class="cell-in sm" data-edit="prov-sap" data-id="'+p.id+'" value="'+esc(p.sap||'')+'" placeholder="Sin código" aria-label="Código SAP de '+esc(p.n)+'">':(p.sap?esc(p.sap):'Sin código'))+'</td><td class="num">'+(cntEq[p.id]||0)+'</td><td>'+sw('prov-a',p.id,p.a,'Activo','Inactivo')+'</td></tr>';}).join(''),fp.length);
    }
    if(S.cat==='servicios'){
      return wrap('<th>Código</th><th>Descripción</th><th>Tipo de equipo</th>',db.servicios.map(function(s){return '<tr><td><b>'+esc(s.c)+'</b></td><td>'+esc(s.d)+'</td><td>'+esc(X.tipo.get(s.t).n)+'</td></tr>';}).join(''),db.servicios.length);
    }
    if(S.cat==='centros'){
      var fc=db.centros.filter(function(c){return !q||(c.n+' '+c.c).toLowerCase().indexOf(q)>-1;});
      return wrap('<th>Código</th><th>Nombre</th><th>Estado</th>',fc.slice(0,S.limit).map(function(c){
        return '<tr class="'+(c.a?'':'off')+'"><td><b>'+c.c+'</b></td><td>'+esc(c.n)+'</td><td>'+sw('cc-a',c.c,c.a,'Activo','Inactivo')+'</td></tr>';}).join(''),fc.length);
    }
    if(S.cat==='choferes'){
      if(!db.choferes.length)return '<p class="muted">Aún no hay choferes. Agrégalos con el formulario de arriba o pégalos en la pestaña Choferes de la hoja de Google.</p>';
      var fch=db.choferes.filter(function(c){return !q||(c.n+' '+c.tel+' '+c.doc+' '+X.prov.get(c.p).n).toLowerCase().indexOf(q)>-1;});
      return wrap('<th>Proveedor</th><th>Chofer</th><th>Teléfono</th><th>Documento</th><th>Estado</th>',fch.slice(0,S.limit).map(function(c){
        var id=esc(c.id);
        return '<tr class="'+(c.a?'':'off')+'"><td>'+esc(X.prov.get(c.p).n)+'</td><td><b>'+esc(c.n)+'</b></td><td>'+
          (st?'<input class="cell-in" data-edit="chof-tel" data-id="'+id+'" value="'+esc(c.tel)+'" aria-label="Teléfono de '+esc(c.n)+'">':esc(c.tel))+'</td><td>'+
          (st?'<input class="cell-in" data-edit="chof-doc" data-id="'+id+'" value="'+esc(c.doc)+'" placeholder="Sin documento" aria-label="Documento de '+esc(c.n)+'">':esc(c.doc||'Sin documento'))+'</td><td>'+
          (st?'<label class="sw"><input type="checkbox" data-edit="chof-a" data-id="'+id+'"'+(c.a?' checked':'')+'><span>'+(c.a?'Activo':'Inactivo')+'</span></label>':(c.a?'Activo':'Inactivo'))+'</td></tr>';}).join(''),fch.length);
    }
    if(S.cat==='lugares'){
      if(!db.lugares.length)return '<p class="muted">Aún no hay lugares. Agrégalos en la pestaña Lugares de la hoja de Google: nombre, tipo (Plantel, Plantío u Otro) y su dirección o coordenadas.</p>';
      var fl=db.lugares.filter(function(l){return !q||(l.n+' '+l.t+' '+l.u).toLowerCase().indexOf(q)>-1;});
      return wrap('<th>Lugar</th><th>Tipo</th><th>Ubicación</th>',fl.slice(0,S.limit).map(function(l){return '<tr><td><b>'+esc(l.n)+'</b></td><td>'+esc(l.t||'Sin tipo')+'</td><td>'+esc(l.u||'Sin ubicación')+'</td></tr>';}).join(''),fl.length);
    }
    if(S.cat==='distancias'){
      if(!db.distancias.length)return '<p class="muted">Aún no hay distancias. Agrega las del plantel a cada plantío con el formulario de arriba.</p>';
      var fd=db.distancias.filter(function(d){return !q||(d.o+' '+d.d+' '+d.f).toLowerCase().indexOf(q)>-1;}).sort(function(a,b){return (a.f==='Google Maps')-(b.f==='Google Maps')||a.o.localeCompare(b.o);});
      return wrap('<th>Desde</th><th>Hasta</th><th class="num">Km</th><th>Fuente</th>',fd.slice(0,S.limit).map(function(d){return '<tr><td><b>'+esc(d.o)+'</b></td><td>'+esc(d.d)+'</td><td class="num">'+fmtNum(d.km,1)+'</td><td>'+esc(d.f==='Google Maps'?'Google Maps':'Maestro')+'</td></tr>';}).join(''),fd.length);
    }
    if(S.cat==='danos'){
      if(!db.danos.length)return '<p class="muted">No hay daños registrados.</p>';
      var fdn=db.danos.filter(function(d){return !q||(d.eq+' '+d.prov+' '+d.d+' '+d.ch+' '+d.eqN).toLowerCase().indexOf(q)>-1;}).sort(function(a,b){return a.f<b.f?1:-1;});
      return wrap('<th>Fecha</th><th>Solicitud</th><th>Equipo</th><th>Proveedor</th><th>Chofer</th><th>Daño</th><th>Reportó</th><th class="num">Km</th><th>Reemplazo</th>',fdn.slice(0,S.limit).map(function(d){
        return '<tr class="click" tabindex="0" data-act="open" data-id="'+esc(d.id)+'"><td>'+fmtDT(d.f)+'</td><td><b>'+numSol(d.n)+'</b></td><td>'+esc(d.eq)+'</td><td>'+esc(d.prov)+'</td><td>'+esc(d.ch||'—')+'</td><td>'+esc(d.d)+'</td><td>'+esc(uName(d.por.indexOf('Chofer: ')===0?'chofer:'+d.por.slice(8):d.por))+'</td><td class="num">'+(d.km!=null?fmtNum(d.km,1):'—')+'</td><td>'+(d.eqN?esc(d.eqN+', '+d.provN):'<span class="alert">Pendiente</span>')+'</td></tr>';}).join(''),fdn.length);
    }
    return wrap('<th>Tipo de equipo</th><th>Tipo de pago</th><th>Actividad</th><th>Unidad</th><th class="num">Tarifa</th>',db.tarifas.map(function(t){
      return '<tr><td><b>'+esc(X.tipo.get(t.t).n)+'</b></td><td>'+PAGO[t.pago]+'</td><td>'+(t.act||'Sin actividad')+'</td><td>'+esc(t.u)+'</td><td class="num">'+(admin?'<input class="cell-in sm" type="number" step="0.01" min="0" data-edit="tar-v" data-id="'+t.id+'" value="'+t.v+'" aria-label="Tarifa">':fmtNum(t.v,2))+'</td></tr>';}).join(''),db.tarifas.length);
  }
};

V.usuarios={
  html:function(){
    var pend=db.usuarios.filter(function(u){return !u.a;});
    return '<div class="head"><div><h1>Usuarios</h1><p class="muted">Cada persona crea su cuenta al entrar por primera vez. Las cuentas de ISA quedan activas como solicitantes; las demás esperan que las actives aquí.</p></div></div>'+
      (pend.length?'<div class="callout warn" style="margin-bottom:16px"><b>'+pend.length+(pend.length===1?' cuenta espera':' cuentas esperan')+' activación</b><p>Revisa el correo, elige el rol y marca Activo.</p></div>':'')+
      '<div class="scroll"><table><thead><tr><th>Nombre</th><th>Correo</th><th>Rol</th><th>Estado</th></tr></thead><tbody>'+
      db.usuarios.slice().sort(function(a,b){return (a.a?1:0)-(b.a?1:0)||a.n.localeCompare(b.n);}).map(function(u){
        var yo=u.id===ME.id;
        return '<tr class="'+(u.a?'':'off')+'"><td>'+(yo?'<b>'+esc(u.n)+'</b> (tú)':'<input class="cell-in" data-edit="user-n" data-id="'+esc(u.id)+'" value="'+esc(u.n)+'" aria-label="Nombre de '+esc(u.email)+'">')+'</td><td>'+esc(u.email)+'</td><td>'+
          (yo?ROLES[u.rol]:'<select class="cell-in" data-edit="user-rol" data-id="'+esc(u.id)+'" aria-label="Rol de '+esc(u.n)+'">'+Object.keys(ROLES).map(function(r){return '<option value="'+r+'"'+(u.rol===r?' selected':'')+'>'+ROLES[r]+'</option>';}).join('')+'</select>')+'</td>'+
          '<td>'+(yo?'Activo':'<label class="sw"><input type="checkbox" data-edit="user-a" data-id="'+esc(u.id)+'"'+(u.a?' checked':'')+'><span>'+(u.a?'Activo':'Pendiente o inactivo')+'</span></label>')+'</td></tr>';}).join('')+
      '</tbody></table></div>'+
      '<section class="panel" style="margin-top:20px;max-width:640px"><h3>Cómo agregar a alguien</h3><p>Compártele la dirección de esta página. Al entrar con su cuenta de Google o con correo y contraseña, aparecerá en esta lista. Si su correo no es de ISA, actívalo aquí y elige su rol.</p></section>';
  },
  results:function(){return '';}
};

/* ---------- Reparto por centro de costo (editor reutilizable) ---------- */
function repSuma(k){return r2((S.rep[k]||[]).reduce(function(a,r){return a+(parseFloat(r.p)||0);},0));}
function repEditor(k){
  var rows=S.rep[k];
  return '<div class="rep" id="rep-'+k+'">'+rows.map(function(r,i){
    return '<div class="rep-row"><div class="cb" data-cb="cc" data-bind="rep:'+k+':'+i+'"><input class="in cb-input" placeholder="Busca el centro de costo" autocomplete="off" value="'+esc(r.n)+'" aria-label="Centro de costo '+(i+1)+'"><input type="hidden" class="cb-val" value="'+(r.cc||'')+'"><div class="cb-list" hidden></div></div>'+
      '<label class="pct"><input class="in" type="number" min="1" max="100" step="1" inputmode="decimal" data-repp="'+k+':'+i+'" value="'+esc(r.p)+'" aria-label="Porcentaje"><span>%</span></label>'+
      (rows.length>1?'<button type="button" class="x" data-act="rep-quitar" data-k="'+k+'" data-i="'+i+'" aria-label="Quitar centro de costo">×</button>':'<span></span>')+'</div>';
  }).join('')+
  '<div class="rep-foot"><span id="rep-sum-'+k+'" class="'+(Math.abs(repSuma(k)-100)>0.01?'bad':'good')+'">Suman '+fmtNum(repSuma(k),0)+'%</span>'+
  (rows.length<5?'<button type="button" class="btn ghost" data-act="rep-agregar" data-k="'+k+'">Agregar otro centro de costo</button>':'')+'</div></div>';
}
function repRefresh(k){var el=$('#rep-'+k);if(el)el.outerHTML=repEditor(k);}
function repSumUpdate(k){var el=$('#rep-sum-'+k);if(!el)return;var s=repSuma(k);el.textContent='Suman '+fmtNum(s,0)+'%';el.className=Math.abs(s-100)>0.01?'bad':'good';}
function repValidar(k){
  var rows=S.rep[k];
  if(rows.some(function(r){return !r.cc;}))return 'Elige cada centro de costo de la lista.';
  if(Math.abs(repSuma(k)-100)>0.01)return 'Los porcentajes deben sumar 100.';
  return '';
}
function repDatos(k){return S.rep[k].map(function(r){return {cc:r.cc,p:parseFloat(r.p)};});}

/* ---------- Nuevo pedido ---------- */
function lineaNueva(){
  var m=new Date();m.setDate(m.getDate()+1);
  return {sv:db.servicios[0].c,unidades:1,origen:'',dest:[''],reg:true,hora:'07:00',desde:ymd(m),hasta:'',dias:[1,1,1,1,1,1,0],quitadas:[]};
}
function pedidoNuevo(){S.ped={det:'',lineas:[lineaNueva()]};S.rep.ped=[{cc:null,n:'',p:100}];}
function fechasDe(l){
  var d0=parseYmd(l.desde);if(!d0)return [];
  var d1=l.hasta?parseYmd(l.hasta):null;
  if(!d1||d1<=d0)return l.quitadas.indexOf(l.desde)>-1?[]:[l.desde];
  var out=[],d=new Date(d0),n=0;
  while(d<=d1&&n<400&&out.length<=MAX_FECHAS){
    var k=ymd(d);
    if(l.dias[(d.getDay()+6)%7]&&l.quitadas.indexOf(k)<0)out.push(k);
    d.setDate(d.getDate()+1);n++;
  }
  return out;
}
function totalPedido(){return S.ped.lineas.reduce(function(a,l){return a+fechasDe(l).length*(parseInt(l.unidades,10)||0);},0);}
function chipsHtml(i){
  var l=S.ped.lineas[i],fs=fechasDe(l),u=parseInt(l.unidades,10)||0;
  return '<div class="fechas" id="chips-'+i+'">'+
    (fs.length?fs.slice(0,MAX_FECHAS).map(function(f){return '<span class="chip">'+fmtD(f)+(fs.length>1?'<button type="button" data-act="fecha-quitar" data-l="'+i+'" data-d="'+f+'" aria-label="Quitar '+fmtD(f)+'">×</button>':'')+'</span>';}).join(''):'<span class="err">Elige al menos una fecha.</span>')+
    (fs.length>MAX_FECHAS?'<p class="err">Máximo '+MAX_FECHAS+' fechas por servicio. Acorta el rango.</p>':'')+
    '<p class="hint"><b>'+fs.length+(fs.length===1?' fecha':' fechas')+' × '+u+(u===1?' unidad':' unidades')+' = '+(fs.length*u)+(fs.length*u===1?' solicitud':' solicitudes')+'</b>'+(l.quitadas.length?'. <button type="button" class="linkbtn" data-act="fecha-restaurar" data-l="'+i+'">Restaurar fechas quitadas</button>':'')+'</p></div>';
}
function lineaHtml(l,i,n){
  var sv=X.sv.get(l.sv);
  return '<section class="panel linea" data-linea="'+i+'"><div class="linea-h"><h3>Servicio '+(i+1)+'</h3>'+(n>1?'<button type="button" class="btn ghost danger" data-act="linea-quitar" data-l="'+i+'">Quitar este servicio</button>':'')+'</div>'+
    '<label class="f">Servicio<select class="in" data-l="'+i+'" data-f="sv">'+db.servicios.map(function(s){return '<option value="'+s.c+'"'+(s.c===l.sv?' selected':'')+'>'+esc(s.d)+'</option>';}).join('')+'</select><small>Se asignará un equipo de tipo '+esc(X.tipo.get(sv.t).n)+'.</small></label>'+
    '<div class="row2"><label class="f">Unidades por fecha<input class="in" type="number" min="1" max="20" step="1" inputmode="numeric" data-l="'+i+'" data-f="unidades" value="'+esc(l.unidades)+'"><small>Por ejemplo, 3 buses para la misma cuadrilla.</small></label>'+
    '<label class="f">Hora de inicio<input class="in" type="time" data-l="'+i+'" data-f="hora" value="'+esc(l.hora)+'"></label></div>'+
    '<label class="f">Origen<div class="cb" data-cb="lugar" data-bind="orig:'+i+'"><input class="in cb-input" placeholder="Elige el plantel o escribe otro lugar" autocomplete="off" value="'+esc(l.origen)+'"><input type="hidden" class="cb-val"><div class="cb-list" hidden></div></div></label>'+
    '<div class="f"><span>Destinos, en orden</span>'+l.dest.map(function(d,j){
      return '<div class="dest-row"><span class="dest-n">'+(j+1)+'</span><div class="cb" data-cb="lugar" data-bind="dest:'+i+':'+j+'"><input class="in cb-input" placeholder="Plantío o lugar" autocomplete="off" value="'+esc(d)+'" aria-label="Destino '+(j+1)+'"><input type="hidden" class="cb-val"><div class="cb-list" hidden></div></div>'+
        (l.dest.length>1?'<button type="button" class="x" data-act="dest-quitar" data-l="'+i+'" data-j="'+j+'" aria-label="Quitar destino '+(j+1)+'">×</button>':'<span></span>')+'</div>';
    }).join('')+(l.dest.length<10?'<button type="button" class="btn ghost" data-act="dest-agregar" data-l="'+i+'">Agregar otro destino</button>':'')+'</div>'+
    '<label class="sw"><input type="checkbox" data-l="'+i+'" data-f="reg"'+(l.reg?' checked':'')+'><span>Regresa al origen al terminar</span></label>'+
    '<div class="f"><span>Fechas</span><div class="row2"><label class="f">Desde<input class="in" type="date" data-l="'+i+'" data-f="desde" value="'+esc(l.desde)+'"></label>'+
    '<label class="f">Hasta (opcional)<input class="in" type="date" data-l="'+i+'" data-f="hasta" value="'+esc(l.hasta)+'"><small>Déjalo vacío para un solo día.</small></label></div>'+
    '<div class="dias" role="group" aria-label="Días de la semana">'+DIAS.map(function(d,k){return '<label class="dia"><input type="checkbox" data-l="'+i+'" data-f="dia" data-k="'+k+'"'+(l.dias[k]?' checked':'')+'><span>'+d+'</span></label>';}).join('')+'</div>'+
    chipsHtml(i)+'</div></section>';
}
V.nueva={
  html:function(){
    if(!S.ped)pedidoNuevo();
    var n=S.ped.lineas.length;
    return '<div class="narrow"><div class="head"><div><h1>Nuevo pedido</h1><p class="muted">Pide uno o varios servicios, con varias unidades y fechas. El distribuidor asigna cada unidad y se pone en contacto con el proveedor.</p></div></div>'+
      '<div class="form wide">'+
      '<section class="panel"><h3>Centros de costo</h3><p class="hint">Si el servicio se reparte entre varias áreas, agrega cada una con su porcentaje.</p>'+repEditor('ped')+'</section>'+
      S.ped.lineas.map(function(l,i){return lineaHtml(l,i,n);}).join('')+
      '<div class="actions"><button type="button" class="btn" data-act="linea-agregar">Agregar otro servicio</button></div>'+
      '<label class="f">Detalle<small>Cantidad de personas, tipo de carga u otra indicación para el distribuidor.</small><textarea class="in" id="f-det">'+esc(S.ped.det)+'</textarea></label>'+
      '<p class="resumen-ped" id="ped-total">'+textoTotal()+'</p>'+
      '<p class="err" id="f-err"></p><div class="actions"><button class="btn primary" data-act="crear">Enviar pedido</button></div></div></div>';
  },
  results:function(){return '';}
};
function textoTotal(){var t=totalPedido();return 'Este pedido crea <b>'+t+(t===1?' solicitud':' solicitudes')+'</b>.';}
function pedRefreshLinea(i){var el=$('#chips-'+i);if(el)el.outerHTML=chipsHtml(i);var t=$('#ped-total');if(t)t.innerHTML=textoTotal();}

V.mias={
  html:function(){
    var u=me(),mine=db.solicitudes.filter(function(s){return s.sol===u.id;}).sort(function(a,b){return a.fecha<b.fecha?-1:1;});
    var por=mine.filter(function(s){return s.estado==='finalizada';});
    var proc=mine.filter(function(s){return ['solicitada','asignada','en_camino','en_ejecucion','observada'].indexOf(s.estado)>-1;});
    var cer=mine.filter(function(s){return CERRADAS.indexOf(s.estado)>-1;}).reverse();
    var grp=function(t,rows){return rows.length?'<section class="group"><h2>'+t+'</h2><div class="stack">'+rows.map(function(s){return ticket(s,false);}).join('')+'</div></section>':'';};
    return '<div class="narrow"><div class="head"><h1>Mis solicitudes</h1><button class="btn primary" data-act="nav" data-v="nueva">Nuevo pedido</button></div>'+
      (por.length?'<div class="banner">Tienes '+por.length+(por.length===1?' servicio':' servicios')+' por verificar. Confirma el kilometraje y el tiempo de espera.</div>':'')+
      grp('Por verificar',por)+grp('En proceso',proc)+grp('Cerradas',cer)+
      (mine.length?'':'<p class="muted">Todavía no has hecho pedidos. Crea el primero con el botón de arriba.</p>')+'</div>';
  },
  results:function(){return '';}
};

/* ---------- Selector con búsqueda ---------- */
function cbItems(name,q,ctx){
  q=(q||'').trim().toLowerCase();
  if(name==='cc'){
    var f=db.centros.filter(function(c){return c.a&&(!q||c.n.toLowerCase().indexOf(q)>-1||String(c.c).indexOf(q)>-1);});
    return {total:f.length,items:f.slice(0,40).map(function(c){return {v:c.c,l:c.n,s:'Código '+c.c};})};
  }
  if(name==='lugar'){
    var fl=db.lugares.filter(function(l){return !q||l.n.toLowerCase().indexOf(q)>-1;}).sort(function(a,b){return (a.t==='Plantel'?0:1)-(b.t==='Plantel'?0:1)||a.n.localeCompare(b.n);});
    return {total:fl.length,items:fl.slice(0,40).map(function(l){return {v:l.n,l:l.n,s:l.t||l.u};})};
  }
  if(name==='prov'){
    var fp=db.proveedores.filter(function(p){return p.a&&(!q||p.n.toLowerCase().indexOf(q)>-1);});
    return {total:fp.length,items:fp.slice(0,40).map(function(p){return {v:p.id,l:p.n,s:p.sap?'SAP '+p.sap:'Sin código SAP'};})};
  }
  var s=getSol(ctx),tp=tipoDe(s),busy=busySet(s.id);
  var g=db.equipos.filter(function(e){
    if(!e.a||e.t!==tp||!X.prov.get(e.p).a)return false;
    if(name==='eqr'&&e.c===s.eq)return false;
    if(!q)return true;var p=X.prov.get(e.p);return e.c.toLowerCase().indexOf(q)>-1||p.n.toLowerCase().indexOf(q)>-1;
  }).sort(function(a,b){return (busy.has(a.c)?1:0)-(busy.has(b.c)?1:0);});
  return {total:g.length,items:g.slice(0,40).map(function(e){var p=X.prov.get(e.p);return {v:e.c,l:e.c+', '+p.n,s:p.sap?'SAP '+p.sap:'Sin código SAP',badge:busy.has(e.c)?'En servicio':''};})};
}
function cbFilter(cb,clear){
  var input=$('.cb-input',cb),hid=$('.cb-val',cb),list=$('.cb-list',cb);
  if(clear)hid.value='';
  var q=hid.value?'':input.value;
  var r=cbItems(cb.dataset.cb,q,cb.dataset.ctx);
  list.innerHTML=r.items.length?r.items.map(function(i){return '<button type="button" class="cb-opt" data-v="'+esc(i.v)+'" data-l="'+esc(i.l)+'"><span>'+esc(i.l)+'</span><small>'+esc(i.s||'')+'</small>'+(i.badge?'<em>'+esc(i.badge)+'</em>':'')+'</button>';}).join('')+(r.total>r.items.length?'<div class="cb-more">Mostrando '+r.items.length+' de '+r.total+'. Escribe para afinar la búsqueda.</div>':''):'<div class="cb-more">'+(cb.dataset.cb==='lugar'?'No está en la lista. Puedes dejarlo escrito así.':'Sin coincidencias.')+'</div>';
  list.hidden=false;
}
function bindSet(cb,val,label,typed){
  var b=(cb.dataset.bind||'').split(':');
  if(b[0]==='rep'){var row=S.rep[b[1]][+b[2]];row.cc=typed?null:+val;row.n=label;return;}
  if(b[0]==='orig'){S.ped.lineas[+b[1]].origen=label;return;}
  if(b[0]==='dest'){S.ped.lineas[+b[1]].dest[+b[2]]=label;return;}
}
function pickOpt(btn){
  var cb=btn.closest('.cb');
  $('.cb-input',cb).value=btn.dataset.l;$('.cb-val',cb).value=btn.dataset.v;$('.cb-list',cb).hidden=true;
  if(cb.dataset.bind)bindSet(cb,btn.dataset.v,btn.dataset.l,false);
  if(cb.dataset.cb==='eq'){showEqInfo(btn.dataset.v);refreshChofer(btn.dataset.v,'');}
  if(cb.dataset.cb==='eqr'){var e=X.eq.get(btn.dataset.v);var box=$('#d-chofer-box',modalRoot);if(box&&e)box.innerHTML=choferSelect('d-chofer',e.p,'');}
}
function closeCbs(){$$('.cb-list').forEach(function(l){l.hidden=true;});}
function showEqInfo(code){
  var E=eqInfo(code),box=$('#eq-info');if(!E||!box)return;
  var busy=busySet(S.modal).has(code);
  box.innerHTML='<b>'+esc(E.tipo.n)+'</b> de '+esc(E.prov.n)+'. '+(E.prov.sap?'Código SAP '+esc(E.prov.sap)+'.':'El proveedor aún no tiene código SAP.')+(busy?' <span class="alert">Ya está asignado a otro servicio en curso.</span>':'');
}

/* ---------- Ventana de detalle ---------- */
function closeModal(){S.modal=null;modalRoot.innerHTML='';document.documentElement.style.overflow='';if(pendienteRender&&$('#main'))renderMain();}
function abrirModal(id){S.modal=id;S.panel={};renderModal();}
function renderModal(){
  var s=getSol(S.modal);if(!s){closeModal();return;}
  modalRoot.innerHTML=modalHtml(s);
  document.documentElement.style.overflow='hidden';
  var sh=$('.sheet',modalRoot);if(sh&&!S.panel._noFocus)sh.focus();
  S.panel._noFocus=false;
  if($('#fin-form',modalRoot))updateMontoPrev();
}
function rerenderModal(){S.panel._noFocus=true;renderModal();}
function tipoSelect(s){
  var cur=tipoDe(s),conTar={},svt=X.sv.get(s.sv).t;
  db.tarifas.forEach(function(t){if(t.a!==false)conTar[t.t]=true;});
  var opts=db.tipos.filter(function(t){return conTar[t.id]||t.id===cur;}).map(function(t){return '<option value="'+t.id+'"'+(t.id===cur?' selected':'')+'>'+esc(t.n)+'</option>';}).join('');
  return '<label class="f">Tipo de equipo<select class="in" id="f-tipo">'+opts+'</select><small>'+(cur!==svt?'El servicio pide: '+esc(X.tipo.get(svt).n)+'.':'Cámbialo si el servicio necesita otro tipo.')+'</small></label>';
}
function choferSelect(id,provId,cur){
  var list=provId?db.choferes.filter(function(c){return c.a&&c.p===provId;}):[];
  return '<label class="f">Chofer<select class="in" id="'+id+'"'+(provId?'':' disabled')+'>'+
    (provId?'<option value="">Sin chofer por ahora</option>'+list.map(function(c){return '<option value="'+esc(c.id)+'"'+(c.id===cur?' selected':'')+'>'+esc(c.n)+', '+esc(c.tel)+'</option>';}).join(''):'<option value="">Elige primero el equipo</option>')+
    '</select>'+(provId&&!list.length?'<small>Este proveedor aún no tiene choferes registrados.</small>':'')+'</label>';
}
function choferBox(s,eqCode,selId,conGuardar){
  var e=eqCode?X.eq.get(eqCode):null,provId=e?e.p:null;
  var cur=selId!==undefined?selId:(s.chofer||'');
  var dis=provId?'':' disabled';
  return '<div id="chofer-box" class="chofer">'+choferSelect('f-chofer',provId,cur)+
    '<div class="actions"><button type="button" class="btn ghost" data-act="chofer-nuevo"'+dis+'>Agregar chofer nuevo</button>'+(conGuardar?'<button type="button" class="btn primary" data-act="chofer-guardar">Guardar chofer</button>':'')+'</div>'+
    '<div id="new-chofer" class="row3" hidden><label class="f">Nombre<input class="in" id="nc-n"></label><label class="f">Teléfono<input class="in" id="nc-t" type="tel" inputmode="tel"></label><label class="f">Documento (opcional)<input class="in" id="nc-d"></label>'+
    '<div class="actions"><button type="button" class="btn primary" data-act="chofer-crear">Guardar chofer nuevo</button></div></div>'+
    '<p class="err" id="f-err-c"></p></div>';
}
function refreshChofer(eqCode,selId){
  var s=getSol(S.modal),box=$('#chofer-box',modalRoot);if(!s||!box)return;
  box.outerHTML=choferBox(s,eqCode,selId,!!$('[data-act="chofer-guardar"]',box));
}
function enlaceChofer(s){
  if(!s.token||!db.config.urlChofer)return null;
  var url=db.config.urlChofer+(db.config.urlChofer.indexOf('?')>-1?'&':'?')+'t='+s.token;
  var tel=String(s.choferT||'').replace(/\D/g,'');
  if(tel&&!(tel.indexOf(db.config.pais)===0&&tel.length>8))tel=db.config.pais+tel;
  var msg='Hola '+(s.choferN||'')+'. Tienes el servicio '+numSol(s.n)+' el '+fmtDT(s.fecha)+': '+ruta(s)+'. Equipo '+s.eq+'. '+
    'Abre este enlace para marcar el inicio y el fin del recorrido o reportar un daño: '+url;
  return {url:url,wa:tel?'https://wa.me/'+tel+'?text='+encodeURIComponent(msg):null,msg:msg};
}
function choferPanel(s){
  var L=enlaceChofer(s);
  var wa=L?(L.wa?'<a class="btn wa" href="'+esc(L.wa)+'" target="_blank" rel="noopener">Enviar enlace por WhatsApp</a>':'')+'<button type="button" class="btn ghost" data-act="copiar" data-txt="'+esc(L.url)+'">Copiar enlace</button><a class="btn ghost" href="'+esc(L.url)+'" target="_blank" rel="noopener">Abrir página del chofer</a>':
    '<p class="hint">Falta configurar la dirección de la página del chofer en la pestaña Configuración.</p>';
  return '<section class="panel"><h3>Chofer</h3>'+(s.choferN?'<p><b>'+esc(s.choferN)+'</b>, '+esc(s.choferT)+'</p>':'<p class="muted">Todavía no hay chofer asignado.</p>')+
    (s.choferN?'<div class="actions">'+wa+'</div><p class="hint">Con el enlace, el chofer marca el inicio y el fin del recorrido y reporta daños desde su teléfono, sin usuario ni contraseña. Si el chofer no puede, ábrelo tú y márcalo por él.</p>':'')+
    choferBox(s,s.eq,undefined,true)+'</section>';
}
function tarifasDeTipo(s){
  var tp=tipoDe(s),en={};s.cargos.forEach(function(c){en[c.t]=c;});
  return db.tarifas.filter(function(t){return t.t===tp&&(t.a!==false||en[t.id]);});
}
function assignPanel(s){
  var tars=tarifasDeTipo(s);
  return '<section class="panel"><h3>Asignar equipo</h3>'+tipoSelect(s)+
    '<label class="f">Equipo de tipo '+esc(X.tipo.get(tipoDe(s)).n)+'<div class="cb" data-cb="eq" data-ctx="'+s.id+'"><input class="in cb-input" placeholder="Busca por código de equipo o proveedor" autocomplete="off"><input type="hidden" class="cb-val"><div class="cb-list" hidden></div></div></label>'+
    '<p class="hint" id="eq-info"></p>'+choferBox(s,null,'',false)+
    '<div class="f"><span>Tarifas que se pagarán</span><small>Marca una o varias. Por ejemplo, un día de bus más los kilómetros recorridos.</small>'+
    (tars.length?tars.map(function(t,i){return '<label class="sw cargo"><input type="checkbox" data-asig-t="'+t.id+'"'+(tars.length===1?' checked':'')+'><span>'+esc(tarLabel(t))+'</span></label>';}).join(''):'<p class="err">Este tipo de equipo todavía no tiene tarifa. Pide al administrador que la registre.</p>')+'</div>'+
    '<p class="err" id="f-err"></p><div class="actions"><button class="btn accent" data-act="assign">Asignar equipo</button><button class="btn ghost danger" data-act="cancelar">Cancelar solicitud</button></div></section>';
}
function kmSugerido(s){
  if(s.km!=null)return s.km;
  if(s.odoI!=null&&s.odoF!=null)return r2(s.odoF-s.odoI);
  return s.kmEst!=null?s.kmEst:'';
}
function finFields(s){
  var tars=tarifasDeTipo(s),en={};s.cargos.forEach(function(c){en[c.t]=c;});
  var refs=[];
  if(s.kmEst!=null)refs.push('Recorrido planificado: <b>'+fmtNum(s.kmEst,1)+' km</b> ('+esc(ruta(s))+')');
  if(s.odoI!=null&&s.odoF!=null)refs.push('Odómetro del chofer: '+fmtNum(s.odoI,0)+' a '+fmtNum(s.odoF,0)+' = <b>'+fmtNum(s.odoF-s.odoI,1)+' km</b>');
  if(s.ini)refs.push('Inicio: '+fmtDT(s.ini)+(s.fin?'. Fin: '+fmtDT(s.fin):''));
  var html=(refs.length?'<div class="callout">'+refs.map(function(r){return '<p>'+r+'</p>';}).join('')+'</div>':'<div class="callout"><b>No hay distancia calculada</b><p>Escribe el kilometraje a mano o calcula la distancia de nuevo.</p></div>')+
    '<div class="row2"><label class="f">Kilometraje recorrido<input class="in" id="f-km" type="number" inputmode="decimal" min="0" step="0.1" value="'+kmSugerido(s)+'"></label>'+
    (llevaEspera(s)?'<label class="f">Tiempo de espera (minutos)<input class="in" id="f-esp" type="number" inputmode="numeric" min="0" step="1" value="'+(s.espera!=null?s.espera:'')+'"></label>':'<p class="hint" style="align-self:end">Los '+esc(X.tipo.get(tipoDe(s)).n.toLowerCase())+' no registran tiempo de espera.</p>')+'</div>'+
    '<div class="f"><span>Tarifas y cantidades</span>'+tars.map(function(t){
      var c=en[t.id],on=!!c,q=c&&c.q!=null?c.q:'',input;
      if(t.pago==='POR_KM')input='<span class="hint">Usa el kilometraje</span>';
      else if(t.pago==='POR_DIA')input='<label class="qty"><input class="in" type="number" min="1" step="1" inputmode="numeric" data-q="'+t.id+'" value="'+(q===''?1:q)+'"'+(on?'':' disabled')+' aria-label="Días"><span>días</span></label>';
      else input='<label class="qty"><input class="in" type="number" min="0" step="0.1" inputmode="decimal" data-q="'+t.id+'" value="'+q+'"'+(on?'':' disabled')+' aria-label="Metros cúbicos"><span>m³</span></label>';
      return '<div class="cargo-row"><label class="sw"><input type="checkbox" data-cargo-t="'+t.id+'"'+(on?' checked':'')+'><span>'+esc(tarLabel(t))+(c&&c.v!=null&&c.v!==t.v?' <small>(aplicada a '+fmtNum(c.v,2)+')</small>':'')+'</span></label>'+input+'</div>';
    }).join('')+'</div>'+
    '<p>Monto según las tarifas: <b id="monto-prev">—</b></p>';
  return html;
}
function readFin(s){
  var g=function(id){var e=$('#'+id,modalRoot);return e&&e.value!==''?parseFloat(e.value):null;};
  var km=g('f-km'),cargos=[];
  $$('[data-cargo-t]',modalRoot).forEach(function(cb){
    if(!cb.checked)return;
    var t=+cb.dataset.cargoT,qi=$('[data-q="'+t+'"]',modalRoot);
    cargos.push({t:t,q:qi?(qi.value===''?null:parseFloat(qi.value)):null});
  });
  return {km:km,espera:llevaEspera(s)?g('f-esp'):null,cargos:cargos};
}
function updateMontoPrev(){
  var s=getSol(S.modal),el=$('#monto-prev',modalRoot);if(!s||!el)return;
  var v=readFin(s),prev={},total=0,falta=false;
  s.cargos.forEach(function(c){if(c.v!=null)prev[c.t]=c.v;});
  v.cargos.forEach(function(c){
    var t=X.tar.get(c.t),val=prev[c.t]!=null?prev[c.t]:t.v,q=t.pago==='POR_KM'?v.km:c.q;
    if(q==null||v.km==null){falta=true;return;}
    total+=t.pago==='POR_M3_KM'?r2(q*v.km*val):r2(q*val);
  });
  el.textContent=(!v.cargos.length||falta)?'—':fmtNum(total);
}
function finPanel(s,modo){
  var titulo={fin:'Finalizar y registrar datos',reenviar:'Corregir datos del servicio',editar:'Editar datos del servicio'}[modo];
  var boton={fin:'Finalizar servicio',reenviar:'Reenviar al solicitante',editar:'Guardar cambios'}[modo];
  return '<section class="panel" id="fin-form"><h3>'+titulo+'</h3>'+finFields(s)+
    (modo==='editar'?'<div class="f"><span>Centros de costo</span>'+repEditor('mod')+'</div><label class="f">Motivo del cambio<textarea class="in" id="f-motivo" placeholder="Por ejemplo: el proveedor reportó un día adicional"></textarea><small>Queda registrado en el historial.</small></label>':'')+
    '<p class="err" id="f-err"></p><div class="actions"><button class="btn primary" data-act="'+(modo==='editar'?'editar-guardar':'finalizar')+'">'+boton+'</button>'+
    (modo==='editar'?'<button class="btn ghost" data-act="panel" data-p="edit">Cerrar sin guardar</button>':'<button class="btn ghost" data-act="recalc">Calcular distancia de nuevo</button>')+'</div></section>';
}
function repPanel(s){
  if(!S.panel.rep)return '<div class="actions"><button class="btn ghost" data-act="panel" data-p="rep">Cambiar centros de costo</button></div>';
  return '<section class="panel"><h3>Centros de costo</h3>'+repEditor('mod')+'<p class="err" id="f-err-r"></p><div class="actions"><button class="btn primary" data-act="rep-guardar">Guardar centros de costo</button><button class="btn ghost" data-act="panel" data-p="rep">Cancelar</button></div></section>';
}
function danoPanel(s){
  var previos=db.danos.filter(function(d){return d.id===s.id;});
  var lista=previos.length?'<ul class="danos">'+previos.map(function(d){return '<li><b>'+esc(d.eq)+'</b> ('+esc(d.prov)+'), '+fmtDT(d.f)+': '+esc(d.d)+(d.eqN?'. Reemplazo: '+esc(d.eqN):' <span class="alert">Sin reemplazo todavía</span>')+'</li>';}).join('')+'</ul>':'';
  if(!S.panel.dano)return lista+'<div class="actions"><button class="btn ghost danger" data-act="panel" data-p="dano">Reportar daño y cambiar unidad</button></div>';
  return '<section class="panel danger-panel"><h3>Daño de la unidad '+esc(s.eq)+'</h3>'+lista+
    '<p class="hint">Queda registrado el daño de la unidad original. La nueva unidad puede ser del mismo u otro proveedor.</p>'+
    '<label class="f">Qué le pasó a la unidad<textarea class="in" id="d-desc">'+esc(s.aviso.indexOf('Daño reportado por el chofer: ')===0?s.aviso.slice(30):'')+'</textarea></label>'+
    '<label class="f" style="max-width:240px">Km recorridos antes del daño (opcional)<input class="in" id="d-km" type="number" min="0" step="0.1" inputmode="decimal"></label>'+
    '<label class="f">Unidad de reemplazo<div class="cb" data-cb="eqr" data-ctx="'+s.id+'"><input class="in cb-input" placeholder="Busca por código o proveedor" autocomplete="off"><input type="hidden" class="cb-val"><div class="cb-list" hidden></div></div></label>'+
    '<div id="d-chofer-box">'+choferSelect('d-chofer',null,'')+'</div>'+
    '<p class="err" id="f-err-d"></p><div class="actions"><button class="btn danger" data-act="dano-guardar">Registrar daño y cambiar unidad</button><button class="btn ghost" data-act="panel" data-p="dano">Cancelar</button></div></section>';
}
function verifyPanel(s){
  return '<section class="panel"><h3>Verifica el servicio</h3><p>El distribuidor registró estos datos. Confirma que coinciden con lo que ocurrió.</p>'+
    '<dl><dt>Kilometraje</dt><dd>'+fmtNum(s.km,1)+' km</dd>'+(s.kmEst!=null?'<dt>Recorrido planificado</dt><dd>'+fmtNum(s.kmEst,1)+' km</dd>':'')+(s.espera!=null?'<dt>Tiempo de espera</dt><dd>'+s.espera+' min</dd>':'')+'</dl>'+
    '<div class="actions"><button class="btn primary" data-act="verificar">Confirmo que es correcto</button><button class="btn" data-act="obs-open">Tengo una observación</button></div>'+
    '<div id="obs-box" hidden><label class="f">¿Qué no coincide?<textarea class="in" id="f-obs" placeholder="Por ejemplo: el recorrido fue menor a lo registrado"></textarea></label><p class="err" id="f-err"></p><div class="actions"><button class="btn danger" data-act="observar">Enviar observación</button></div></div></section>';
}
function gpsLink(g){return g?'<a href="https://www.google.com/maps?q='+encodeURIComponent(g)+'" target="_blank" rel="noopener">ver en el mapa</a>':'';}
function modalHtml(s){
  var u=me(),st=staff(),est=ESTADOS[s.estado],sv=X.sv.get(s.sv),
      E=s.eq?eqInfo(s.eq):null,action='',tp=X.tipo.get(tipoDe(s)),tpSv=X.tipo.get(sv.t);
  if(st){
    var aviso=s.aviso?'<div class="callout warn"><b>Aviso</b><p>'+esc(s.aviso)+'</p></div>':'';
    if(s.estado==='solicitada')action=assignPanel(s)+repPanel(s);
    else if(s.estado==='asignada')action=aviso+choferPanel(s)+'<div class="actions"><button class="btn primary" data-act="adv" data-e="en_camino">Marcar en camino</button><button class="btn" data-act="adv" data-e="en_ejecucion">Iniciar servicio</button><button class="btn ghost danger" data-act="cancelar">Cancelar solicitud</button></div>'+danoPanel(s)+repPanel(s);
    else if(s.estado==='en_camino')action=aviso+choferPanel(s)+'<div class="actions"><button class="btn primary" data-act="adv" data-e="en_ejecucion">Iniciar servicio</button><button class="btn ghost danger" data-act="cancelar">Cancelar solicitud</button></div>'+danoPanel(s)+repPanel(s);
    else if(s.estado==='en_ejecucion')action=aviso+choferPanel(s)+finPanel(s,'fin')+danoPanel(s)+repPanel(s);
    else if(s.estado==='observada')action='<div class="callout warn"><b>Observación del solicitante</b><p>'+esc(s.obs)+'</p></div>'+finPanel(s,'reenviar');
    else if(s.estado==='finalizada'||s.estado==='verificada'){
      action=(s.estado==='finalizada'?'<p class="muted">Esperando que el solicitante verifique el kilometraje y el tiempo de espera.</p>':'')+
        (S.panel.edit?finPanel(s,'editar'):'<div class="actions"><button class="btn" data-act="panel" data-p="edit">Editar datos de esta solicitud</button></div>');
    }
  }else if(s.sol===u.id){
    if(s.estado==='finalizada')action=verifyPanel(s);
    else if(s.estado==='solicitada')action='<div class="actions"><button class="btn ghost danger" data-act="cancelar">Cancelar solicitud</button></div>';
    else if(s.estado==='observada')action='<p class="muted">Tu observación fue enviada. El distribuidor revisará los datos y te pedirá verificar de nuevo.</p>';
  }
  var marcas=(s.ini||s.fin)?'<section><h3 class="sub">Marcas del chofer</h3><dl>'+
    (s.ini?'<dt>Inicio</dt><dd>'+fmtDT(s.ini)+(s.odoI!=null?', odómetro '+fmtNum(s.odoI,0):'')+(s.gpsI?', '+gpsLink(s.gpsI):'')+'</dd>':'')+
    (s.fin?'<dt>Fin</dt><dd>'+fmtDT(s.fin)+(s.odoF!=null?', odómetro '+fmtNum(s.odoF,0):'')+(s.gpsF?', '+gpsLink(s.gpsF):'')+'</dd>':'')+'</dl></section>':'';
  var exec=(s.km!=null)?'<section><h3 class="sub">Ejecución</h3><dl><dt>Kilometraje</dt><dd>'+fmtNum(s.km,1)+' km</dd>'+(s.espera!=null?'<dt>Tiempo de espera</dt><dd>'+s.espera+' min</dd>':'')+
    s.cargos.map(function(c){var t=X.tar.get(c.t);return '<dt>'+esc(t?PAGO[t.pago]+(t.act?' '+t.act:''):'Tarifa '+c.t)+'</dt><dd>'+(t&&t.pago==='POR_KM'?fmtNum(s.km,1)+' km':fmtNum(c.q,t&&t.pago==='POR_DIA'?0:1)+(t&&t.pago==='POR_DIA'?' días':' m³'))+' × '+fmtNum(c.v,2)+' = '+fmtNum(c.m)+'</dd>';}).join('')+
    '<dt>Monto</dt><dd><span class="big">'+fmtNum(s.monto)+'</span></dd>'+
    (s.rep.length>1&&s.monto!=null?'<dt>Reparto</dt><dd>'+s.rep.map(function(r){return esc(ccName(r.cc))+': '+fmtNum(s.monto*r.p/100);}).join('<br>')+'</dd>':'')+'</dl></section>':'';
  return '<div class="overlay"><div class="sheet" role="dialog" aria-modal="true" aria-label="Detalle de la solicitud" tabindex="-1">'+
    '<header><div class="ttl"><h2>'+numSol(s.n)+'</h2><span class="badge" style="--c:'+est.c+'">'+est.l+'</span>'+(s.ped?'<span class="muted">Pedido '+esc(s.ped)+'</span>':'')+'</div><button class="x" data-act="close" aria-label="Cerrar">×</button></header>'+
    '<div class="body"><section><dl><dt>Servicio</dt><dd>'+esc(sv.d)+'</dd><dt>Tipo de equipo</dt><dd>'+esc(tp.n)+(tp.id!==tpSv.id?' (pedido: '+esc(tpSv.n)+')':'')+'</dd>'+
    '<dt>'+(s.rep.length>1?'Centros de costo':'Centro de costo')+'</dt><dd>'+repTexto(s.rep)+'</dd><dt>Solicitante</dt><dd>'+esc(uName(s.sol,s.solN))+'</dd>'+
    '<dt>Recorrido</dt><dd>'+esc(ruta(s))+'</dd>'+(s.kmEst!=null?'<dt>Km planificados</dt><dd>'+fmtNum(s.kmEst,1)+' km</dd>':'')+
    '<dt>Fecha requerida</dt><dd>'+fmtDT(s.fecha)+'</dd>'+(s.detalle?'<dt>Detalle</dt><dd>'+esc(s.detalle)+'</dd>':'')+'</dl></section>'+
    (E?'<section><h3 class="sub">Asignación</h3><dl><dt>Equipo</dt><dd>'+esc(E.c)+', '+esc(E.tipo.n)+'</dd><dt>Proveedor</dt><dd>'+esc(E.prov.n)+'</dd><dt>Código SAP</dt><dd>'+(E.prov.sap?esc(E.prov.sap):'Sin código')+'</dd>'+(s.choferN?'<dt>Chofer</dt><dd>'+esc(s.choferN)+', '+esc(s.choferT)+'</dd>':'')+
      (s.cargos.length&&s.km==null?'<dt>Tarifas</dt><dd>'+s.cargos.map(function(c){var t=X.tar.get(c.t);return t?esc(tarLabel(t)):'';}).join('<br>')+'</dd>':'')+'</dl></section>':'')+
    marcas+exec+action+
    '<section><h3 class="sub">Historial</h3><ul class="timeline">'+s.hist.map(function(h){var c=ESTADOS[h.e]||{l:h.e,c:'#555'};return '<li style="--c:'+c.c+'"><i></i><div><b>'+c.l+'</b> <small>'+fmtDT(h.t)+', '+esc(uName(h.u,h.un))+'</small>'+(h.n?'<div class="hint">'+esc(h.n)+'</div>':'')+'</div></li>';}).join('')+'</ul></section></div></div></div>';
}

/* ---------- Acciones ---------- */
function setErr(m,id){var e=$('#'+(id||'f-err'),modalRoot)||$('#'+(id||'f-err'));if(e)e.textContent=m;}
function guardarSol(fn,args,msg,errId){
  srv(fn,args,function(r){
    if(r&&r.danos){db.danos=r.danos;r=r.solicitud;}
    reemplazar(r);S.panel={};renderMain();if(S.modal===r.id)rerenderModal();toast(msg);
  },function(m){setErr(m,errId);});
}
function cambiarTipoUI(v){
  var s=getSol(S.modal),tp=X.tipo.get(+v);if(!s||!tp)return;
  guardarSol('cambiarTipo',[s.id,tp.n],'Tipo de equipo actualizado');
}
function act(a,el){
  var s;
  switch(a){
    case 'salir':if(dejarDeEscuchar)dejarDeEscuchar();signOut(auth()).then(function(){location.reload();});break;
    case 'cfg-guardar':
      srv('guardarConfig',[{pais:$('#cfg-pais').value,sinEspera:$('#cfg-se').value}],function(c){db.config=c;toast('Configuración guardada');},function(m){$('#cfg-err').textContent=m;});
      break;
    case 'nav':S.view=el.dataset.v;render();break;
    case 'goflow':S.view='tablero';S.modo='lista';S.filtro=(+el.dataset.i===4)?'cerradas':'abiertas';render();break;
    case 'ir-danos':S.view='catalogos';S.cat='danos';render();break;
    case 'modo':S.modo=el.dataset.v;renderMain();break;
    case 'filtro':S.filtro=el.dataset.v;renderMain();break;
    case 'cat':S.cat=el.dataset.v;S.q='';S.limit=80;renderMain();break;
    case 'more':S.limit+=80;refreshResults();break;
    case 'open':abrirModal(el.dataset.id);break;
    case 'close':closeModal();break;
    case 'panel':
      var p=el.dataset.p;S.panel[p]=!S.panel[p];
      s=getSol(S.modal);
      if((p==='rep'||p==='edit')&&S.panel[p])S.rep.mod=s.rep.map(function(r){return {cc:r.cc,n:ccName(r.cc),p:r.p};});
      rerenderModal();break;
    case 'copiar':
      var txt=el.dataset.txt;
      try{navigator.clipboard.writeText(txt).then(function(){toast('Enlace copiado');},function(){window.prompt('Copia el enlace:',txt);});}catch(e){window.prompt('Copia el enlace:',txt);}
      break;
    /* Reparto */
    case 'rep-agregar':
      var k=el.dataset.k,falta=Math.max(0,r2(100-repSuma(k)));S.rep[k].push({cc:null,n:'',p:falta||''});repRefresh(k);break;
    case 'rep-quitar':S.rep[el.dataset.k].splice(+el.dataset.i,1);repRefresh(el.dataset.k);break;
    case 'rep-guardar':
      s=getSol(S.modal);var er=repValidar('mod');if(er)return setErr(er,'f-err-r');
      guardarSol('editarSolicitud',[s.id,{reparto:repDatos('mod')},''],'Centros de costo guardados','f-err-r');break;
    /* Pedido */
    case 'linea-agregar':S.ped.det=$('#f-det').value;var nl=lineaNueva(),pr=S.ped.lineas[S.ped.lineas.length-1];nl.origen=pr.origen;nl.desde=pr.desde;nl.hasta=pr.hasta;nl.hora=pr.hora;S.ped.lineas.push(nl);renderMain();break;
    case 'linea-quitar':S.ped.det=$('#f-det').value;S.ped.lineas.splice(+el.dataset.l,1);renderMain();break;
    case 'dest-agregar':S.ped.det=$('#f-det').value;S.ped.lineas[+el.dataset.l].dest.push('');renderMain();break;
    case 'dest-quitar':S.ped.det=$('#f-det').value;S.ped.lineas[+el.dataset.l].dest.splice(+el.dataset.j,1);renderMain();break;
    case 'fecha-quitar':S.ped.lineas[+el.dataset.l].quitadas.push(el.dataset.d);pedRefreshLinea(+el.dataset.l);break;
    case 'fecha-restaurar':S.ped.lineas[+el.dataset.l].quitadas=[];pedRefreshLinea(+el.dataset.l);break;
    case 'crear':
      S.ped.det=$('#f-det').value;
      var e1=repValidar('ped');if(e1)return setErr(e1);
      var lineas=[],msgErr='';
      S.ped.lineas.forEach(function(l,i){
        if(msgErr)return;
        var nl='Servicio '+(i+1)+': ',fs=fechasDe(l),dest=l.dest.map(function(d){return d.trim();}).filter(String);
        if(!l.origen.trim())msgErr=nl+'indica el origen.';
        else if(!dest.length)msgErr=nl+'indica al menos un destino.';
        else if(!fs.length)msgErr=nl+'elige al menos una fecha.';
        else if(fs.length>MAX_FECHAS)msgErr=nl+'máximo '+MAX_FECHAS+' fechas.';
        else if(!(+l.unidades>=1&&+l.unidades<=20))msgErr=nl+'las unidades deben estar entre 1 y 20.';
        var hm=(l.hora||'07:00').split(':');
        lineas.push({sv:l.sv,unidades:+l.unidades,origen:l.origen.trim(),destinos:dest,regreso:l.reg,
          fechas:fs.map(function(f){var d=parseYmd(f);d.setHours(+hm[0]||0,+hm[1]||0,0,0);return d.toISOString();})});
      });
      if(msgErr)return setErr(msgErr);
      if(totalPedido()>200)return setErr('El pedido generaría más de 200 solicitudes. Divídelo en varios pedidos.');
      el.disabled=true;setErr('');
      srv('crearPedido',[{reparto:repDatos('ped'),detalle:S.ped.det,lineas:lineas}],function(r){
        r.solicitudes.forEach(function(x){if(!getSol(x.id))db.solicitudes.push(x);});S.ped=null;
        S.view=staff()?'tablero':'mias';render();toast('Pedido '+r.pedido+' enviado: '+r.solicitudes.length+(r.solicitudes.length===1?' solicitud':' solicitudes'));
      },function(m){el.disabled=false;setErr(m);});
      break;
    /* Choferes */
    case 'chofer-nuevo':$('#new-chofer',modalRoot).hidden=false;break;
    case 'chofer-crear':
      s=getSol(S.modal);
      var eqc=($('.cb[data-cb="eq"] .cb-val',modalRoot)||{}).value||s.eq,e0=eqc?X.eq.get(eqc):null;
      if(!e0)return setErr('Elige primero el equipo.','f-err-c');
      srv('agregarChofer',[{proveedor:X.prov.get(e0.p).n,nombre:$('#nc-n',modalRoot).value,telefono:$('#nc-t',modalRoot).value,documento:$('#nc-d',modalRoot).value}],function(c){
        db.choferes.push(c);reindex();refreshChofer(eqc,c.id);toast('Chofer agregado');
      },function(m){setErr(m,'f-err-c');});
      break;
    case 'chofer-guardar':
      s=getSol(S.modal);var cv=$('#f-chofer',modalRoot).value;
      guardarSol('asignarChofer',[s.id,cv],cv?'Chofer guardado. Envíale el enlace nuevo.':'Chofer quitado','f-err-c');break;
    case 'chof-add':
      var pv=$('.cb[data-cb="prov"] .cb-val').value;
      if(!pv){$('#cf-err').textContent='Elige el proveedor de la lista.';return;}
      srv('agregarChofer',[{proveedor:X.prov.get(+pv).n,nombre:$('#cf-n').value,telefono:$('#cf-t').value,documento:$('#cf-d').value}],function(c){
        db.choferes.push(c);reindex();renderMain();toast('Chofer agregado');
      },function(m){$('#cf-err').textContent=m;});
      break;
    case 'dist-add':
      srv('guardarDistancia',[$('#dm-o').value,$('#dm-d').value,$('#dm-k').value],function(list){
        db.distancias=list;renderMain();toast('Distancia guardada en el maestro');
      },function(m){$('#dm-err').textContent=m;});
      break;
    /* Flujo de la solicitud */
    case 'recalc':
      s=getSol(S.modal);var cur=readFin(s);
      srv('recalcularDistancia',[s.id],function(r){reemplazar(r);rerenderModal();var k2=$('#f-km',modalRoot);if(k2&&cur.km!=null)k2.value=cur.km;toast('Distancia calculada: '+fmtNum(r.kmEst,1)+' km');},function(m){setErr(m);});
      break;
    case 'assign':
      s=getSol(S.modal);
      var code=$('.cb[data-cb="eq"] .cb-val',modalRoot).value;
      var ts=$$('[data-asig-t]',modalRoot).filter(function(c){return c.checked;}).map(function(c){return {t:+c.dataset.asigT};});
      if(!code)return setErr('Elige un equipo de la lista.');
      if(!ts.length)return setErr('Marca al menos una tarifa.');
      var chSel=$('#f-chofer',modalRoot);
      guardarSol('actualizarSolicitud',[s.id,{estado:'asignada',eq:code,cargos:ts,chofer:chSel?chSel.value:''},''],'Equipo asignado');
      break;
    case 'adv':
      s=getSol(S.modal);var ne=el.dataset.e;
      guardarSol('actualizarSolicitud',[s.id,{estado:ne},''],ne==='en_camino'?'Marcada en camino':'Servicio iniciado');
      break;
    case 'finalizar':
      s=getSol(S.modal);var v=readFin(s);
      if(v.km==null||v.km<0)return setErr('Escribe el kilometraje recorrido (puede ser 0).');
      if(llevaEspera(s)&&(v.espera==null||v.espera<0))return setErr('Escribe el tiempo de espera en minutos (puede ser 0).');
      if(!v.cargos.length)return setErr('Marca al menos una tarifa.');
      guardarSol('actualizarSolicitud',[s.id,{estado:'finalizada',km:v.km,espera:v.espera,cargos:v.cargos},s.estado==='observada'?'Datos corregidos por el distribuidor':''],s.estado==='observada'?'Datos reenviados al solicitante':'Servicio finalizado');
      break;
    case 'editar-guardar':
      s=getSol(S.modal);var ve=readFin(s),erm=repValidar('mod');
      if(erm)return setErr(erm);
      if(ve.km==null||ve.km<0)return setErr('Escribe el kilometraje recorrido.');
      if(!ve.cargos.length)return setErr('Marca al menos una tarifa.');
      var mot=$('#f-motivo',modalRoot).value.trim();
      if(!mot)return setErr('Escribe el motivo del cambio.');
      guardarSol('editarSolicitud',[s.id,{km:ve.km,espera:ve.espera,cargos:ve.cargos,reparto:repDatos('mod')},mot],'Cambios guardados');
      break;
    case 'dano-guardar':
      s=getSol(S.modal);
      var nq=$('.cb[data-cb="eqr"] .cb-val',modalRoot).value,dd=$('#d-desc',modalRoot).value.trim(),dk=$('#d-km',modalRoot).value,dch=$('#d-chofer',modalRoot);
      if(!dd)return setErr('Describe el daño de la unidad.','f-err-d');
      if(!nq)return setErr('Elige la unidad de reemplazo.','f-err-d');
      guardarSol('cambiarUnidad',[s.id,{descripcion:dd,km:dk===''?null:dk,eq:nq,chofer:dch?dch.value:''}],'Daño registrado y unidad cambiada','f-err-d');
      break;
    case 'obs-open':$('#obs-box',modalRoot).hidden=false;break;
    case 'verificar':s=getSol(S.modal);guardarSol('actualizarSolicitud',[s.id,{estado:'verificada'},''],'Servicio verificado');break;
    case 'observar':
      s=getSol(S.modal);var txt2=($('#f-obs',modalRoot).value||'').trim();
      if(!txt2)return setErr('Cuéntanos qué no coincide para que el distribuidor lo corrija.');
      guardarSol('actualizarSolicitud',[s.id,{estado:'observada',obs:txt2},''],'Observación enviada');break;
    case 'cancelar':s=getSol(S.modal);guardarSol('actualizarSolicitud',[s.id,{estado:'cancelada'},''],'Solicitud cancelada');break;
  }
}
function applyEdit(t){
  var k=t.dataset.edit,id=t.dataset.id,call=null,msg='Cambio guardado',p;
  if(k==='eq-a'){X.eq.get(id).a=t.checked;call=['equipos',id,'activo',t.checked];}
  else if(k==='prov-a'){p=X.prov.get(+id);p.a=t.checked;call=['proveedores',p.n,'activo',t.checked];}
  else if(k==='cc-a'){X.cc.get(+id).a=t.checked;call=['centros',id,'activo',t.checked];}
  else if(k==='prov-sap'){p=X.prov.get(+id);p.sap=t.value.trim()||null;call=['proveedores',p.n,'sap',t.value.trim()];}
  else if(k==='tar-v'){var v=parseFloat(t.value);if(isNaN(v)||v<0){t.value=X.tar.get(+id).v;return;}X.tar.get(+id).v=v;call=['tarifas',id,'tarifa',v];msg='Tarifa actualizada. Aplica a los servicios que se finalicen desde ahora.';}
  else if(k==='chof-tel'){X.chof.get(id).tel=t.value.trim();call=['choferes',id,'telefono',t.value.trim()];}
  else if(k==='chof-doc'){X.chof.get(id).doc=t.value.trim();call=['choferes',id,'documento',t.value.trim()];}
  else if(k==='chof-a'){X.chof.get(id).a=t.checked;call=['choferes',id,'activo',t.checked];}
  else if(k==='user-rol'){call=['usuarios',id,'rol',t.value];}
  else if(k==='user-a'){call=['usuarios',id,'activo',t.checked];}
  else if(k==='user-n'){X.user.get(id).n=t.value.trim();call=['usuarios',id,'nombre',t.value.trim()];}
  if(!call)return;
  srv('guardarCampo',call,function(){
    toast(msg);
    if(['prov-sap','tar-v','chof-tel','chof-doc','user-n','user-rol','user-a'].indexOf(k)<0)refreshResults();
  },function(m){toast(m);recargar();});
}

/* ---------- Eventos ---------- */
document.addEventListener('click',function(e){
  var opt=e.target.closest('.cb-opt');if(opt){pickOpt(opt);return;}
  if(!e.target.closest('.cb'))closeCbs();
  if(e.target.classList&&e.target.classList.contains('overlay')){closeModal();return;}
  var el=e.target.closest('[data-act]');if(el)act(el.dataset.act,el);
});
document.addEventListener('keydown',function(e){
  if(e.key==='Escape'){if(S.modal)closeModal();closeCbs();}
  if(e.key==='Enter'){
    var tr=e.target.closest&&e.target.closest('tr[data-act="open"]');if(tr)act('open',tr);
  }
});
document.addEventListener('input',function(e){
  var t=e.target;
  if(t.matches&&t.matches('[data-input="q"]')){S.q=t.value;S.limit=80;refreshResults();return;}
  if(t.classList&&t.classList.contains('cb-input')){var cb=t.closest('.cb');cbFilter(cb,true);if(cb.dataset.bind)bindSet(cb,null,t.value,true);if(cb.dataset.bind&&cb.dataset.bind.indexOf('rep')===0)repSumUpdate(cb.dataset.bind.split(':')[1]);return;}
  if(t.dataset&&t.dataset.repp){var rp=t.dataset.repp.split(':');S.rep[rp[0]][+rp[1]].p=t.value;repSumUpdate(rp[0]);return;}
  if(t.dataset&&t.dataset.l!==undefined&&t.dataset.f){
    var l=S.ped.lineas[+t.dataset.l],f=t.dataset.f;
    if(f==='unidades'||f==='hora'||f==='desde'||f==='hasta'){l[f]=t.value;if(f==='desde'||f==='hasta')l.quitadas=[];pedRefreshLinea(+t.dataset.l);}
    return;
  }
  if(t.closest&&t.closest('#fin-form'))updateMontoPrev();
});
document.addEventListener('focusin',function(e){if(e.target.classList&&e.target.classList.contains('cb-input'))cbFilter(e.target.closest('.cb'),false);});
document.addEventListener('change',function(e){
  var t=e.target;
  if(t.id==='role-switch'){S.asRole=t.value;S.view=null;closeModal();render();return;}
  if(t.id==='f-tipo'){cambiarTipoUI(t.value);return;}
  if(t.dataset&&t.dataset.l!==undefined&&t.dataset.f){
    var l=S.ped.lineas[+t.dataset.l],f=t.dataset.f;
    if(f==='sv'){l.sv=t.value;S.ped.det=$('#f-det').value;renderMain();return;}
    if(f==='reg'){l.reg=t.checked;return;}
    if(f==='dia'){l.dias[+t.dataset.k]=t.checked?1:0;pedRefreshLinea(+t.dataset.l);return;}
    if(f==='desde'||f==='hasta'){l[f]=t.value;l.quitadas=[];pedRefreshLinea(+t.dataset.l);return;}
    return;
  }
  if(t.dataset&&t.dataset.cargoT){var qi=$('[data-q="'+t.dataset.cargoT+'"]',modalRoot);if(qi)qi.disabled=!t.checked;updateMontoPrev();return;}
  if(t.dataset&&t.dataset.edit)applyEdit(t);
});

function escribiendo(){var a=document.activeElement;return !!a&&/^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName);}

/* ---------- Sesión: entrar, registrarse, esperar activación ---------- */
var ERRORES_AUTH={
  'auth/invalid-email':'El correo no es válido.',
  'auth/missing-password':'Escribe la contraseña.',
  'auth/weak-password':'La contraseña debe tener al menos 6 caracteres.',
  'auth/email-already-in-use':'Ese correo ya tiene cuenta. Usa Entrar.',
  'auth/invalid-credential':'Correo o contraseña incorrectos.',
  'auth/wrong-password':'Correo o contraseña incorrectos.',
  'auth/user-not-found':'No hay una cuenta con ese correo. Usa Crear cuenta.',
  'auth/too-many-requests':'Demasiados intentos. Espera unos minutos e intenta de nuevo.',
  'auth/popup-closed-by-user':'Se cerró la ventana de Google antes de terminar.',
  'auth/network-request-failed':'No hay conexión. Revisa tu internet.',
  'auth/unauthorized-domain':'Este sitio no está autorizado en Firebase. El administrador debe agregarlo en Authentication, Configuración, Dominios autorizados.'
};
function errAuth(e){return ERRORES_AUTH[e&&e.code]||limpiarError(e);}
function pantalla(html){app.innerHTML='<header class="top"><div class="brand"><span class="mark" aria-hidden="true"></span><span class="brand-name">Alquilados</span></div></header><main class="welcome"><section class="panel">'+html+'</section></main>';}
function pantallaLogin(msg){
  pantalla('<h1>Entrar</h1><p class="muted">Solicitud y control de equipos alquilados.</p>'+
    '<button class="btn primary google" data-act="g">Entrar con Google</button>'+
    '<div class="sep"><span>o con tu correo</span></div>'+
    '<label class="f">Correo<input class="in" id="l-e" type="email" autocomplete="email"></label>'+
    '<label class="f">Contraseña<input class="in" id="l-p" type="password" autocomplete="current-password"></label>'+
    '<p class="err" id="l-err">'+esc(msg||'')+'</p>'+
    '<div class="actions"><button class="btn primary" data-act="l-entrar">Entrar</button><button class="btn" data-act="l-crear">Crear cuenta</button></div>'+
    '<button class="linkbtn" data-act="l-olvido">Olvidé mi contraseña</button>');
}
function pantallaRegistro(p){
  pantalla('<h1>Bienvenido a Alquilados</h1><p>Es tu primera vez aquí. Confirma tu nombre completo para registrarte con <b>'+esc(p.email)+'</b>.</p>'+
    '<label class="f">Nombre completo<input class="in" id="w-n" autocomplete="name" maxlength="120" value="'+esc(p.nombre||'')+'"></label>'+
    (/@isa1890\.com$/i.test(p.email)?'':'<p class="hint">Como tu correo no es de ISA, un administrador debe activar tu cuenta después de registrarte.</p>')+
    '<p class="err" id="w-err"></p><div class="actions"><button class="btn primary" data-act="w-ok">Registrarme</button><button class="btn ghost" data-act="salir">Salir</button></div>');
  var i=$('#w-n');if(i)i.focus();
}
function pantallaVerificar(p){
  pantalla('<h1>Verifica tu correo</h1><p>Te enviamos un correo a <b>'+esc(p.email)+'</b> con un enlace para confirmar que es tuyo. Ábrelo y después pulsa <b>Ya lo verifiqué</b>.</p>'+
    '<p class="err" id="v-err"></p><div class="actions"><button class="btn primary" data-act="v-ok">Ya lo verifiqué</button><button class="btn" data-act="v-reenviar">Reenviar el correo</button><button class="btn ghost" data-act="salir">Salir</button></div>');
}
function pantallaPendiente(p){
  pantalla('<h1>Cuenta en revisión</h1><p>Tu cuenta <b>'+esc(p.email)+'</b> quedó registrada. Un administrador debe activarla y asignarte un rol. Te avisarán cuando esté lista.</p>'+
    '<div class="actions"><button class="btn primary" data-act="reintentar">Volver a intentar</button><button class="btn ghost" data-act="salir">Salir</button></div>');
}
function pantallaInstalar(esAdmin){
  pantalla(esAdmin?'<h1>Instalar catálogos</h1><p>La base de datos está vacía. Esto carga los equipos, proveedores, servicios, centros de costo, tarifas, lugares y el maestro de distancias. Solo se hace una vez.</p>'+
    '<p class="err" id="i-err"></p><div class="actions"><button class="btn primary" data-act="instalar">Instalar catálogos</button><button class="btn ghost" data-act="salir">Salir</button></div>':
    '<h1>La plataforma aún no está lista</h1><p>El administrador todavía no ha cargado los catálogos. Intenta más tarde.</p><div class="actions"><button class="btn ghost" data-act="salir">Salir</button></div>');
}
function continuar(){
  app.innerHTML='<div class="loading"><b>Cargando…</b></div>';
  API.perfilActual().then(function(p){
    var u=auth().currentUser;
    if(p.estado==='sin_perfil'){
      var conClave=u.providerData.some(function(x){return x.providerId==='password';});
      if(conClave&&!u.emailVerified){pantallaVerificar(p);return;}
      pantallaRegistro(p);return;
    }
    if(p.estado==='pendiente'){pantallaPendiente(p);return;}
    return API.catalogosInstalados().then(function(ok){
      if(!ok){pantallaInstalar(API.esAdmin());return;}
      recargar();
    });
  }).catch(function(e){
    app.innerHTML='<div class="loading"><b>No se pudo abrir la aplicación</b><span>'+esc(limpiarError(e))+'</span></div>';
  });
}
function actSesion(a,el){
  var err=function(id,m){var e=$('#'+id);if(e)e.textContent=m;};
  switch(a){
    case 'g':
      var prov=new GoogleAuthProvider();prov.setCustomParameters({prompt:'select_account'});
      signInWithPopup(auth(),prov).catch(function(e){
        if(e&&(e.code==='auth/popup-blocked'||e.code==='auth/operation-not-supported-in-this-environment'))return signInWithRedirect(auth(),prov);
        err('l-err',errAuth(e));
      });
      return true;
    case 'l-entrar':
      signInWithEmailAndPassword(auth(),$('#l-e').value.trim(),$('#l-p').value).catch(function(e){err('l-err',errAuth(e));});
      return true;
    case 'l-crear':
      createUserWithEmailAndPassword(auth(),$('#l-e').value.trim(),$('#l-p').value)
        .then(function(c){return sendEmailVerification(c.user);}).catch(function(e){err('l-err',errAuth(e));});
      return true;
    case 'l-olvido':
      var em=$('#l-e').value.trim();
      if(!em){err('l-err','Escribe tu correo arriba y vuelve a pulsar Olvidé mi contraseña.');return true;}
      sendPasswordResetEmail(auth(),em).then(function(){err('l-err','Te enviamos un correo para cambiar la contraseña.');},function(e){err('l-err',errAuth(e));});
      return true;
    case 'v-reenviar':
      sendEmailVerification(auth().currentUser).then(function(){err('v-err','Correo reenviado.');},function(e){err('v-err',errAuth(e));});
      return true;
    case 'v-ok':
      var u=auth().currentUser;
      u.reload().then(function(){return u.getIdToken(true);}).then(function(){
        if(!auth().currentUser.emailVerified){err('v-err','Todavía no aparece verificado. Abre el enlace del correo y vuelve a intentar.');return;}
        continuar();
      });
      return true;
    case 'w-ok':
      el.disabled=true;
      API.registrarNombre($('#w-n').value).then(function(){continuar();},function(e){el.disabled=false;err('w-err',limpiarError(e));});
      return true;
    case 'reintentar':continuar();return true;
    case 'instalar':
      el.disabled=true;el.textContent='Instalando…';
      import('./datos-iniciales.js').then(function(m){return API.instalarCatalogos(m.default);})
        .then(function(){toast('Catálogos instalados');continuar();},function(e){el.disabled=false;el.textContent='Instalar catálogos';err('i-err',limpiarError(e));});
      return true;
  }
  return false;
}
document.addEventListener('click',function(e){
  var el=e.target.closest&&e.target.closest('[data-act]');
  if(el&&['g','l-entrar','l-crear','l-olvido','v-reenviar','v-ok','w-ok','reintentar','instalar'].indexOf(el.dataset.act)>-1){e.stopImmediatePropagation();actSesion(el.dataset.act,el);}
},true);
document.addEventListener('keydown',function(e){
  if(e.key!=='Enter')return;
  if(e.target.id==='l-p')actSesion('l-entrar');
  if(e.target.id==='w-n')actSesion('w-ok',$('[data-act="w-ok"]'));
});

app.innerHTML='<div class="loading"><b>Cargando…</b></div>';
getRedirectResult(auth()).catch(function(e){pantallaLogin(errAuth(e));});
onAuthStateChanged(auth(),function(u){
  if(dejarDeEscuchar){dejarDeEscuchar();dejarDeEscuchar=null;}
  if(!u){pantallaLogin();return;}
  continuar();
});
