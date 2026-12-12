import test from "node:test";
import assert from "node:assert/strict";
import {execFile} from "node:child_process";
import {promisify} from "node:util";
import {fileURLToPath} from "node:url";
test("Worker local aislado: D1 batch de emisión y comprobante", {timeout:150000}, async()=>{
 const run=promisify(execFile);
 const {stdout}=await run(process.execPath,[fileURLToPath(new URL("../scripts/run-staging-pharmacology.mjs",import.meta.url))],{timeout:145000,maxBuffer:1024*1024});
 const result=JSON.parse(stdout);
 assert.equal(result.allPassed,true);
 assert.equal(result.outcomes.length,29);
 assert.ok(result.outcomes.every(c=>c.pass===true));
});
