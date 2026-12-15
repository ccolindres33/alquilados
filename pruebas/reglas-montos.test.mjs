import { initializeTestEnvironment, assertSucceeds, assertFails } from '@firebase/rules-unit-testing';
import { readFileSync } from 'fs';
import { doc, setDoc, updateDoc } from 'firebase/firestore';
const env = await initializeTestEnvironment({ projectId: 'demo-alq', firestore: { rules: readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8'), host: '127.0.0.1', port: 8085 } });
const tarifas = [
 {id:1,tipo:'Bus',pago:'POR_DIA',actividad:911,tarifa:3516.689},{id:2,tipo:'Bus',pago:'POR_DIA',actividad:987,tarifa:4086.335},
 {id:3,tipo:'Bus',pago:'POR_DIA',tarifa:4765.365},{id:4,tipo:'Bus',pago:'POR_DIA',tarifa:5972.208},{id:5,tipo:'Bus',pago:'POR_DIA',tarifa:6259.946},
 {id:6,tipo:'Bus',pago:'POR_KM',tarifa:36.298344},{id:7,tipo:'Camión 2-4T',pago:'POR_KM',tarifa:15.587302},{id:8,tipo:'Liviano',pago:'POR_KM',tarifa:9.5},
 {id:9,tipo:'Liviano',pago:'POR_KM',tarifa:11.496368},{id:10,tipo:'Volquete',pago:'POR_M3_KM',tarifa:8}];
const r2 = v => Math.round(v*100)/100;
const T = {}; tarifas.forEach(t=>T[t.id]=t);
const monto = (cs, km) => { let tot=0; cs.forEach(c=>{ tot += T[c.t].pago==='POR_M3_KM' ? r2(c.q*km*c.v) : r2(c.q*c.v); }); return r2(tot); };
async function seed(sol) {
  await env.withSecurityRulesDisabled(async ctx => {
    const db = ctx.firestore();
    await setDoc(doc(db,'usuarios/dist'),{email:'d@isa1890.com',nombre:'Dist',rol:'distribuidor',activo:true});
    await setDoc(doc(db,'usuarios/adm'),{email:'a@isa1890.com',nombre:'Adm',rol:'administrador',activo:true});
    await setDoc(doc(db,'catalogos/tarifas'),{items:tarifas});
    await setDoc(doc(db,'solicitudes/s1'), sol);
  });
}
const dist = () => env.authenticatedContext('dist',{email:'d@isa1890.com',email_verified:true}).firestore();
const adm = () => env.authenticatedContext('adm',{email:'a@isa1890.com',email_verified:true}).firestore();
const base = (tipo, extra) => Object.assign({sol:'u1',tipo,estado:'en_ejecucion',hist:[]}, extra||{});
let ok=0, bad=0;
async function caso(nombre, esperado, sol, cambios, db=dist) {
  await seed(sol);
  const p = updateDoc(doc(db(),'solicitudes/s1'), cambios);
  try { await (esperado ? assertSucceeds(p) : assertFails(p)); ok++; console.log('OK  ', nombre); }
  catch(e){ bad++; console.log('FALLA', nombre, e.message.slice(0,200)); }
}
// Volquete
let cs=[{t:10,q:12.5,v:8}];
await caso('volquete correcto 12.5 m3 x 37.3 km x 8', true, base('Volquete',{cargos:[{t:10,q:null,v:null}]}), {estado:'finalizada',km:37.3,cargos:cs,monto:monto(cs,37.3)});
await caso('volquete monto alterado', false, base('Volquete'), {km:37.3,cargos:cs,monto:monto(cs,37.3)+100});
await caso('volquete tarifa 7.5 (no es la del catálogo)', false, base('Volquete'), {km:20,cargos:[{t:10,q:10,v:7.5}],monto:1500});
await caso('volquete vieja con 7.5 guardada se puede corregir', true, base('Volquete',{km:20,cargos:[{t:10,q:10,v:7.5}],monto:1500,estado:'finalizada'}), {km:22,cargos:[{t:10,q:10,v:7.5}],monto:1650});
await caso('volquete 0 m3', false, base('Volquete'), {km:20,cargos:[{t:10,q:0,v:8}],monto:0});
// Bus
let b=[{t:2,q:3,v:4086.335},{t:6,q:123.4,v:36.298344}];
await caso('bus por día + por km correcto', true, base('Bus'), {km:123.4,cargos:b,monto:monto(b,123.4)});
await caso('bus km de la tarifa distinto al recorrido', false, base('Bus'), {km:123.4,cargos:[b[0],{t:6,q:200,v:36.298344}],monto:monto([b[0],{t:6,q:200,v:36.298344}],123.4)});
await caso('bus cargos desordenados', false, base('Bus'), {km:123.4,cargos:[b[1],b[0]],monto:monto(b,123.4)});
await caso('bus tarifa repetida', false, base('Bus'), {km:123.4,cargos:[b[0],b[0]],monto:monto([b[0],b[0]],123.4)});
await caso('tarifa de otro tipo de equipo', false, base('Bus'), {km:10,cargos:[{t:8,q:10,v:9.5}],monto:95});
await caso('monto sin cargos', false, base('Bus'), {monto:500});
await caso('asignar con tarifas sin cantidades', true, base('Bus',{estado:'solicitada'}), {estado:'asignada',eq:'X3B',cargos:[{t:1,q:null,v:null},{t:6,q:null,v:null}]});
await caso('asignar con monto inventado', false, base('Bus',{estado:'solicitada'}), {estado:'asignada',cargos:[{t:1,q:null,v:null}],monto:999});
await caso('cambiar solo el chofer (no toca montos)', true, base('Bus',{cargos:b,km:123.4,monto:monto(b,123.4)}), {choferN:'Otro'});
let l=[{t:9,q:57,v:11.496368}];
await caso('liviano por km', true, base('Liviano'), {km:57,cargos:l,monto:monto(l,57)});
await caso('km entero', true, base('Camión 2-4T'), {km:40,cargos:[{t:7,q:40,v:15.587302}],monto:monto([{t:7,q:40,v:15.587302}],40)});
let b6=[1,2,3,4,5].map(i=>({t:i,q:2,v:T[i].tarifa})).concat([{t:6,q:88.8,v:36.298344}]);
await caso('bus con 6 tarifas', true, base('Bus',{cargos:b6.map(c=>({t:c.t,q:null,v:null}))}), {estado:'finalizada',km:88.8,cargos:b6,monto:monto(b6,88.8),espera:10,obs:null,aviso:'',act:1,hist:[{e:'x'}]});
await caso('7 cargos rechazado', false, base('Bus'), {km:88.8,cargos:b6.concat([{t:7,q:1,v:1}]),monto:1});
// Catálogo
await seed(base('Bus'));
try { await assertFails(setDoc(doc(dist(),'catalogos/tarifas'),{items:[]})); ok++; console.log('OK   distribuidor no puede cambiar tarifas'); } catch(e){bad++;console.log('FALLA distribuidor tarifas');}
try { await assertSucceeds(setDoc(doc(adm(),'catalogos/tarifas'),{items:tarifas})); ok++; console.log('OK   administrador sí puede cambiar tarifas'); } catch(e){bad++;console.log('FALLA admin tarifas',e.message);}
console.log(`\n${ok} bien, ${bad} mal`);
await env.cleanup(); process.exit(bad?1:0);
