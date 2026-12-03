import { fs, doc, collection, getDoc, updateDoc, addDoc, serverTimestamp, increment } from './fb.js';

var TOKEN=(new URLSearchParams(location.search).get('t')||'').toLowerCase();
if(!/^[a-f0-9]{32}$/.test(TOKEN))TOKEN='';
var app=document.getElementById('app'),V=null;
function esc(s){return String(s==null?'':s).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];});}
function fdt(i){return i?new Date(i).toLocaleString('es',{weekday:'long',day:'2-digit',month:'long',hour:'2-digit',minute:'2-digit'}):'';}
function hora(i){return i?new Date(i).toLocaleTimeString('es',{hour:'2-digit',minute:'2-digit'}):'';}
function num(n){return n==null?'':Number(n).toLocaleString('es',{maximumFractionDigits:1});}
// Operaciones del chofer sobre Firestore. Las reglas solo le permiten estas tres marcas, una vez cada una.
var REF=TOKEN?doc(fs,'viajes',TOKEN):null,RAW=null;
function vista(d){
  var ts=function(x){return x&&x.toDate?x.toDate().toISOString():(x||null);};
  return {n:d.n,servicio:d.servicio,tipo:d.tipo,origen:d.origen,dest:d.dest||[],reg:!!d.reg,fecha:ts(d.fecha),detalle:d.detalle||'',
    equipo:d.equipo,proveedor:d.proveedor||'',chofer:d.chofer||'',ini:ts(d.ini),fin:ts(d.fin),odoI:d.odoI==null?null:d.odoI,odoF:d.odoF==null?null:d.odoF,
    kmEst:d.kmEst==null?null:d.kmEst,activa:d.activo===true};
}
function leer(){return getDoc(REF).then(function(s){if(!s.exists())throw new Error('Este enlace ya no es válido. Pide uno nuevo al distribuidor.');RAW=s.data();return vista(RAW);});}
function gps(g){return g?Number(g.lat).toFixed(6)+','+Number(g.lng).toFixed(6):'';}
function numero(o){if(o===''||o==null)return null;var n=Number(o);if(isNaN(n)||n<0)throw new Error('El odómetro no es válido.');return n;}
function call(fn,args,ok,fail){
  var p;
  try{
    if(fn==='choferVer')p=leer();
    else if(fn==='choferIniciar'){var o=numero(args[1].odo);p=updateDoc(REF,{ini:serverTimestamp(),odoI:o,gpsI:gps(args[1].gps)}).then(leer);}
    else if(fn==='choferFinalizar'){
      var f=numero(args[1].odo);
      if(f!=null&&RAW&&RAW.odoI!=null&&f<RAW.odoI)throw new Error('El odómetro final no puede ser menor que el inicial ('+RAW.odoI+').');
      p=updateDoc(REF,{fin:serverTimestamp(),odoF:f,gpsF:gps(args[1].gps),aviso:'El chofer marcó el fin del recorrido'}).then(leer);
    }
    else if(fn==='choferDano'){
      var d=String(args[1]).trim().slice(0,500);
      p=addDoc(collection(fs,'danos'),{token:TOKEN,f:serverTimestamp(),sid:RAW.sid,n:RAW.n,eq:RAW.equipo,prov:RAW.proveedor||'',ch:RAW.chofer||'',d:d,
          por:'Chofer: '+(RAW.chofer||'sin nombre'),km:null,eqN:'',provN:''})
        .then(function(){return updateDoc(REF,{aviso:('Daño reportado por el chofer: '+d).slice(0,600),ndanos:increment(1)});}).then(leer);
    }
  }catch(e){fail(e.message);return;}
  p.then(ok,function(e){
    var m=String(e&&e.message||e);
    if(/permission|insufficient/i.test(m))m='No se pudo guardar. Puede que el servicio ya haya cambiado: recarga la página.';
    if(/offline|network|unavailable/i.test(m))m='No hay conexión. Revisa que tengas datos o wifi e intenta de nuevo.';
    fail(m);
  });
}
// La ubicación es opcional: si el teléfono no la da en 8 segundos, se sigue sin ella
function ubicacion(cb){
  if(!navigator.geolocation){cb(null);return;}
  var hecho=false,fin=function(v){if(!hecho){hecho=true;cb(v);}};
  setTimeout(function(){fin(null);},8000);
  try{navigator.geolocation.getCurrentPosition(function(p){fin({lat:p.coords.latitude,lng:p.coords.longitude});},function(){fin(null);},{enableHighAccuracy:true,timeout:7000,maximumAge:60000});}catch(e){fin(null);}
}
function render(){
  var v=V;
  var ruta='<ol><li>'+esc(v.origen)+' <span class="muted">(salida)</span></li>'+v.dest.map(function(d){return '<li>'+esc(d)+'</li>';}).join('')+(v.reg?'<li>'+esc(v.origen)+' <span class="muted">(regreso)</span></li>':'')+'</ol>';
  var accion;
  if(!v.activa){
    accion='<section class="card ok"><h2>Servicio cerrado</h2><p>Este servicio ya fue finalizado por el distribuidor. Gracias.</p></section>';
  }else if(!v.ini){
    accion='<section class="card"><h2>Al salir</h2><label>Odómetro al iniciar (opcional)<input id="odo" type="number" inputmode="numeric" min="0" step="1"></label>'+
      '<p class="err" id="err"></p><button class="go" data-a="iniciar">Iniciar recorrido</button></section>';
  }else if(!v.fin){
    accion='<section class="card ok"><p>Recorrido iniciado a las <b>'+hora(v.ini)+'</b>'+(v.odoI!=null?', odómetro '+num(v.odoI):'')+'.</p></section>'+
      '<section class="card"><h2>Al terminar</h2><label>Odómetro al terminar (opcional)<input id="odo" type="number" inputmode="numeric" min="0" step="1"></label>'+
      '<p class="err" id="err"></p><button class="stop" data-a="finalizar">Terminar recorrido</button></section>';
  }else{
    accion='<section class="card ok"><h2>Recorrido terminado</h2><p>Inicio a las <b>'+hora(v.ini)+'</b> y fin a las <b>'+hora(v.fin)+'</b>.'+
      (v.odoI!=null&&v.odoF!=null?' Recorriste <b>'+num(v.odoF-v.odoI)+' km</b> según el odómetro.':'')+'</p><p class="muted">El distribuidor revisará los datos.</p></section>';
  }
  var dano=v.activa?'<section class="card"><h2>¿La unidad tuvo un daño?</h2><p class="muted">Avisa al distribuidor para que envíe otra unidad.</p>'+
    '<label>Qué pasó<textarea id="dano" placeholder="Por ejemplo: se reventó una llanta en el km 12"></textarea></label><p class="err" id="err-d"></p>'+
    '<button class="bad" data-a="dano">Reportar daño</button></section>':'';
  app.innerHTML='<div><p class="muted">Servicio '+('SOL-'+String(v.n).padStart(4,'0'))+'</p><h1>'+esc(v.servicio)+'</h1></div>'+
    '<section class="card"><dl><dt>Fecha</dt><dd>'+esc(fdt(v.fecha))+'</dd><dt>Equipo</dt><dd>'+esc(v.equipo)+', '+esc(v.tipo)+'</dd><dt>Proveedor</dt><dd>'+esc(v.proveedor)+'</dd>'+
    (v.chofer?'<dt>Chofer</dt><dd>'+esc(v.chofer)+'</dd>':'')+(v.kmEst!=null?'<dt>Recorrido</dt><dd>'+num(v.kmEst)+' km aprox.</dd>':'')+'</dl>'+
    '<div><p class="muted">Ruta</p>'+ruta+'</div>'+(v.detalle?'<p><span class="muted">Indicaciones:</span> '+esc(v.detalle)+'</p>':'')+'</section>'+accion+dano;
}
function enviar(a,btn){
  var err=document.getElementById(a==='dano'?'err-d':'err');
  if(a==='dano'){
    var t=document.getElementById('dano').value.trim();
    if(!t){err.textContent='Describe el daño.';return;}
    btn.disabled=true;btn.textContent='Enviando…';
    call('choferDano',[TOKEN,t],function(v){V=v;render();var c=document.createElement('section');c.className='card ok';c.innerHTML='<p><b>Daño reportado.</b> El distribuidor ya recibió el aviso.</p>';app.insertBefore(c,app.children[1]);},function(m){btn.disabled=false;btn.textContent='Reportar daño';err.textContent=m;});
    return;
  }
  var o=document.getElementById('odo').value;
  btn.disabled=true;btn.textContent='Guardando…';
  ubicacion(function(g){
    call(a==='iniciar'?'choferIniciar':'choferFinalizar',[TOKEN,{odo:o===''?null:o,gps:g}],function(v){V=v;render();},function(m){btn.disabled=false;btn.textContent=a==='iniciar'?'Iniciar recorrido':'Terminar recorrido';err.textContent=m;});
  });
}
document.addEventListener('click',function(e){var b=e.target.closest('[data-a]');if(b)enviar(b.dataset.a,b);});
if(!TOKEN){app.innerHTML='<div class="loading"><b>Este enlace no es válido</b><span class="muted">Pide uno nuevo al distribuidor.</span></div>';}
else call('choferVer',[TOKEN],function(v){V=v;render();},function(m){app.innerHTML='<div class="loading"><b>No se pudo abrir el servicio</b><span class="muted">'+esc(m)+'</span></div>';});

