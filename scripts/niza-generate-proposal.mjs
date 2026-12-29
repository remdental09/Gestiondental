import {mkdtempSync,mkdirSync,readFileSync,writeFileSync,rmSync,copyFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {fileURLToPath} from "node:url";
import {spawnSync} from "node:child_process";
import {candidates} from "./niza-budget-candidates.mjs";
import {verifyProposal} from "./niza-verify-proposal.mjs";
const root=fileURLToPath(new URL("../",import.meta.url));
const modules=["niza-budget-status","niza-budget-save","niza-budget-presentation","live-show-phrase","live-hangup",
  "live-diagnostic-trace","live-diagnostics","niza-causal-trace","live-models","niza-budget-diagnostic","niza-operations","niza-operation-voice","niza-edit-signals","niza-sideband","niza-review-gates",
  "android-audio-guard","niza-intent","niza-agenda-words","niza-background","niza-verification","niza-ui-diagnosis","niza-universal-tools","speakdent-map"];

export function installed(id){
  if(!Object.hasOwn(candidates,id))throw Error("Patrón no admitido");
  const {target,edits}=candidates[id];
  const source=readFileSync(join(root,target),"utf8");
  return edits.every(([,to])=>source.includes(to));
}

export function generate(id){
  if(installed(id))return {id,status:"already_present",fixed:false};
  const {target,edits,test}=candidates[id];
  const file="tests/niza-auto-"+id+".test.mjs";
  const temp=mkdtempSync(join(tmpdir(),"niza-candidate-"));
  const base=join(temp,"base"),candidate=join(temp,"candidate");
  try{
    for(const dir of [base,candidate]){
      mkdirSync(join(dir,"lib"),{recursive:true});mkdirSync(join(dir,"tests"));
      for(const m of modules)copyFileSync(join(root,"lib",m+".ts"),join(dir,"lib",m+".ts"));
      writeFileSync(join(dir,file),test);
    }
    let source=readFileSync(join(base,target),"utf8");
    for(const [from,to] of edits){
      if(source.split(from).length!==2)return {id,status:"source_changed",fixed:false};
      source=source.replace(from,()=>to);
    }
    writeFileSync(join(candidate,target),source);
    const result=verifyProposal(base,candidate,file);
    const expected=result.fixed&&result.before.failed===1&&result.before.failedNames?.[0]==="regresion-"+id;
    if(!expected)return {id,...result,status:"not_verified",fixed:false};
    const diff=spawnSync("diff",["-U","2","--label","a/"+target,"--label","b/"+target,join(base,target),join(candidate,target)],{encoding:"utf8",env:{LC_ALL:"C"}});
    if(diff.status!==1||!diff.stdout)return {id,status:"diff_failed",fixed:false};
    return {id,...result,status:"verified_in_isolation",target,patch:diff.stdout,file,test};
  }finally{rmSync(temp,{recursive:true,force:true});}
}
