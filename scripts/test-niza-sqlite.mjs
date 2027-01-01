// Node 24, esbuild. Drizzle usa SQLite en memoria sin bindings de producción.
import {DatabaseSync} from 'node:sqlite';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {drizzle} from 'drizzle-orm/sqlite-proxy';
const db=new DatabaseSync(':memory:');
db.exec(`
 CREATE TABLE patients(id INTEGER PRIMARY KEY,owner_id TEXT,name TEXT);
 CREATE TABLE periodontal_exams(id INTEGER PRIMARY KEY,owner_id TEXT,patient_id INTEGER,recorded_at TEXT,teeth TEXT);
 CREATE TABLE tooth_statuses(patient_id INTEGER PRIMARY KEY,owner_id TEXT,data TEXT,updated_at TEXT);
 INSERT INTO patients VALUES(1,'a','Ficha ficticia'),(2,'b','Otra ficha');
`);
const adapter=drizzle(async(sql,params,method)=>{
 const stmt=db.prepare(sql);
 stmt.setReturnArrays(true);
 return {rows:method==='get'?stmt.get(...params):stmt.all(...params)};
});
const built=await build({stdin:{contents:`
 export {savePeriodontalExam} from './app/mcp-periodontal';
 export {readDentalChart} from './app/mcp-chart-read';
 export {setDb} from '@/db';
`,resolveDir:process.cwd()},write:false,bundle:true,platform:'node',format:'esm',
 plugins:[{name:'db-test',setup(b){
  b.onResolve({filter:/^@\/db$/},()=>({path:'db',namespace:'test'}));
  b.onLoad({filter:/.*/,namespace:'test'},()=>({contents:'let db; export const setDb=v=>db=v; export const getDb=()=>db;'}));
 }}]});
const {setDb,savePeriodontalExam,readDentalChart}=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].contents).toString('base64'));
setDb(adapter);
const args={patientId:1,fullName:'Ficha ficticia',teeth:{36:{mobility:'I'}},epb:{1:'2'},confirmed:true};
const identity=async(_owner,_id,name,input)=>name===input.fullName?null:{error:'Identidad distinta'};
try{
 for(const patch of [{confirmed:false},{patientId:2},{fullName:'Distinta'},{epb:{1:'8'}}]){
  assert.equal((await savePeriodontalExam('a',{...args,...patch},identity)).saved,false);
 }
 assert.equal(db.prepare('SELECT COUNT(*) AS n FROM periodontal_exams').get().n,0);
 const saved=await savePeriodontalExam('a',args,identity);
 assert.equal(saved.verified,true);
 assert.equal((await readDentalChart('b',1)).found,false);
 const fresh=await readDentalChart('a',1);
 assert.deepEqual(fresh.periodontalExams,[saved.exam]);
 assert.deepEqual(fresh.periodontalExams[0].teeth,args.teeth);
 assert.deepEqual(fresh.periodontalExams[0].epb,args.epb);
 console.log('OK SQLite · identidad simulada, confirmación, aislamiento, guardado y lectura independiente');
}finally{db.close()}
