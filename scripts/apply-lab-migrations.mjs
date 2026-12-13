#!/usr/bin/env node
// Never use the production baseline or production configuration on this database.
import {readdirSync,readFileSync,mkdtempSync,writeFileSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {spawnSync} from "node:child_process";
import {DatabaseSync} from "node:sqlite";
const root=new URL("../drizzle/",import.meta.url);
const files=readdirSync(root).filter(f=>/^\d{4}_.+\.sql$/.test(f)).sort();
const mode=process.argv.includes("--remote");
const marker="speakdent-lab-isolated-v1";
const statements=f=>readFileSync(new URL(f,root),"utf8");
const local=new DatabaseSync(":memory:");
try{
  // D1 uses SQLite. Fail before attempting any remote change if the full fresh schema cannot be built.
  for(const file of files){try{local.exec(statements(file));}catch(e){throw Error("LAB clean schema failed at "+file+": "+e.message);}}
  for(const name of ["patients","budgets","payments","clinical_images","payment_schedules","auth_sessions"]){
    if(!local.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?").get(name))throw Error("Missing LAB table: "+name);
  }
  console.log("Fresh LAB SQLite schema validated: "+files.length+" migrations.");
}finally{local.close();}
if(!mode)process.exit(0);
const run=(args)=>{
  const r=spawnSync("pnpm",["exec","wrangler","d1","execute","speakdent-lab","--remote","--yes","--config","wrangler.lab.jsonc","--json",...args],{encoding:"utf8"});
  if(r.status!==0)throw Error("LAB migration command failed: "+r.stderr.slice(0,800));
  // Wrangler file imports print progress before/around the result, even with --json.
  // File status is checked above; verify the migration ledger with a separate JSON query.
  if(args[0]==="--file")return;
  return JSON.parse(r.stdout);
};
const config=JSON.parse(readFileSync("wrangler.lab.jsonc","utf8"));
if(config.name!=="speakdent-lab"||config.d1_databases.length!==1||config.d1_databases[0].database_id!=="cd4fbb57-b80c-463d-8a68-b5421aafc10d")throw Error("Wrong LAB database configuration");
const rows=run(["--command","SELECT marker FROM _speakdent_lab_guard"])[0]?.results??[];
if(rows.length!==1||rows[0].marker!==marker)throw Error("No isolated database marker; abort");
run(["--command","CREATE TABLE IF NOT EXISTS _gd_migrations (name TEXT PRIMARY KEY, applied_at TEXT NOT NULL)"]);
const applied=new Set((run(["--command","SELECT name FROM _gd_migrations"])[0]?.results??[]).map(x=>x.name));
const dir=mkdtempSync(join(tmpdir(),"speakdent-lab-migrations-"));
try{
  for(const f of files){
    if(applied.has(f))continue;
    console.log("LAB applying "+f);
    const sql=statements(f)+"\n;\nINSERT INTO _gd_migrations(name,applied_at) VALUES ('"+f.replace(/'/g,"''")+"','"+new Date().toISOString()+"');\n";
    const target=join(dir,f);writeFileSync(target,sql);
    // The marker travels with the SQL import; do not mark a migration separately if the import fails.
    run(["--file",target]);
    const check=run(["--command","SELECT name FROM _gd_migrations WHERE name='"+f.replace(/'/g,"''")+"'"])[0]?.results??[];
    if(check.length!==1||check[0].name!==f)throw Error("LAB migration ledger not confirmed: "+f);
  }
}finally{rmSync(dir,{recursive:true,force:true});}
console.log("LAB migrations complete.");
