import {readFileSync} from "node:fs";
const path=process.argv[2]??"wrangler.lab.jsonc";
const cfg=JSON.parse(readFileSync(path,"utf8"));
if(cfg.name!=="speakdent-lab"||cfg.workers_dev!==false||cfg.preview_urls!==false||cfg.vars?.SPEAKDENT_LAB!=="1")throw Error("Incorrect LAB Worker identity");
if(cfg.d1_databases?.length!==1||cfg.d1_databases[0].binding!=="DB"||cfg.d1_databases[0].database_id!=="cd4fbb57-b80c-463d-8a68-b5421aafc10d")throw Error("Incorrect LAB D1 binding");
if(cfg.r2_buckets?.length!==1||cfg.r2_buckets[0].binding!=="BUCKET"||cfg.r2_buckets[0].bucket_name!=="speakdent-lab-attachments")throw Error("Incorrect LAB R2 binding");
// Wrangler normalizes absent integrations to empty containers (e.g. queues: {producers:[],consumers:[]}).
const hasEntries=value=>value==null?false:Array.isArray(value)?value.length>0:typeof value==="object"?Object.values(value).some(hasEntries):true;
for(const key of ["kv_namespaces","send_email","services","queues","durable_objects","triggers","hyperdrive","workflows","secrets_store_secrets"])if(hasEntries(cfg[key]))throw Error("Forbidden LAB integration: "+key);
if(cfg.routes?.length!==1||cfg.routes[0].pattern!=="staging.speakdent.cl"||cfg.routes[0].custom_domain!==true)throw Error("Incorrect LAB domain");
if(cfg.assets?.run_worker_first!==true)throw Error("LAB assets must pass private Worker");
console.log("LAB bindings and domain verified.");
