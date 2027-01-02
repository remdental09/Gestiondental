// Prueba del manejador real sin red, con sesión y RPC ficticios.
const assert=require('node:assert/strict');
const {build}=require('esbuild');
(async()=>{
 const result=await build({entryPoints:['app/api/live/action/route.ts'],bundle:true,platform:'node',format:'cjs',write:false,
 plugins:[{name:'isolated',setup(b){
 b.onResolve({filter:/^(@\/|cloudflare:)/},args=>{
  if(['@/lib/live-patient-sequence','@/lib/live-read-pagination'].includes(args.path))return;
  return {path:args.path,external:true}
 })
 }}]});
 const calls=[];let role='titular',mismatch=false;
 const mock={getChatGPTUser:async()=>({userId:'demo'}),spaceRoleOf:()=>role,
 liveAgendaAuditKind:()=>null,liveSharedAuditKind:()=>null,liveWrites:['save_budget_draft'],
 liveNames:new Set(['list_patient_images','list_patient_payments','list_patient_evolutions','get_evolution']),
 clinicalRpc:async(owner,method,{name,arguments:args})=>{
 assert.equal(owner,'demo');assert.equal(args.patientId,7);calls.push(name);
 return {structuredContent:{patient:{id:7},patientId:mismatch?8:7,found:true,payments:[],images:[],evolutions:[{id:9}],evolution:{id:9,patientId:7,body:'x'.repeat(8000)}}};
 }};
 const mod={exports:{}};
 new Function('require','module','exports',result.outputFiles[0].text)(name=>name.startsWith('node:')?require(name):mock,mod,mod.exports);
 const request=(steps,origin='https://demo.invalid')=>mod.exports.POST(new Request('https://demo.invalid/api/live/action',{method:'POST',headers:{origin},body:JSON.stringify({name:'consult_patient_sequence',args:{patientId:7,steps}})}));
 const steps=['ultima_evolucion','pagos_recientes','imagenes_recientes'];
 assert.equal((await request(steps,'https://other.invalid')).status,403);
 role='asistente';assert.equal((await request(steps)).status,403);role='titular';
 assert.equal((await (await request(['save_budget_draft'])).json()).done,false);
 assert.equal(calls.length,0);
 const response=await request(steps),data=await response.json();
 assert.equal(response.headers.get('cache-control'),'no-store');
 assert.deepEqual(data.completed,steps);assert.equal(data.done,true);
 assert.equal(data.results.ultima_evolucion.body.length,2200);
 assert.equal(calls.filter(x=>x==='get_evolution').length,1);
 for(const name of ['list_patient_images','list_patient_payments','list_patient_evolutions'])
   assert.equal(calls.filter(x=>x===name).length,2);
 mismatch=true;const wrong=await (await request(steps)).json();assert(wrong.blocked&&!wrong.results);
 console.log('OK origen, rol, rechazo de escrituras, paginación, orden, ficha y caché');
})().catch(e=>{console.error(e);process.exitCode=1});
