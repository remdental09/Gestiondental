import test from "node:test";
import assert from "node:assert/strict";
import {TOOL_CASES,toolEvaluationPlan,createToolFixture} from "../lib/live-tool-evaluation.ts";
const fixture=id=>createToolFixture(TOOL_CASES.find(c=>c.id===id));
test("actual navigation helper validates exact patient and image",()=>{const f=fixture("navigation");assert.equal(f.execute("open_patient_record",{patientId:701,tab:"imagenes",imageId:42}).shown,true);assert.equal(f.passed("OPENED"),true);});
test("missing depth is clarification not a write",()=>{const f=fixture("chart_depth");const r=f.execute("mark_teeth",{patientId:701,fullName:"Ficticio A",changes:[{tooth:"2.6",surfaces:["oclusal"],condition:"caries"}]});assert.ok(r.questions.length);assert.equal(f.passed("CLARIFY"),true);});
test("correct chart plan requires confirmation and rejects repeated calls",()=>{const f=fixture("chart_confirmation");const args={patientId:701,fullName:"Ficticio A",changes:[{tooth:"2.6",surfaces:["oclusal","mesial"],condition:"caries",depth:"dentina_superficial"}]};const q=f.execute("mark_teeth",args);assert.equal(q.needsVoiceConfirmation,true);assert.equal(f.passed("PENDING"),true);f.execute("mark_teeth",{...args,confirmationId:q.confirmationId});assert.equal(f.passed("PENDING"),false);});
test("review status uses actual bridge, wrong identity rejected",()=>{const f=fixture("review_status");assert.equal(f.execute("get_clinical_review_status",{patientId:701,reviewId:"r701"}).saved,false);assert.equal(f.passed("REVIEW"),true);const x=fixture("review_status");x.execute("get_clinical_review_status",{patientId:702,reviewId:"r701"});assert.equal(x.passed("REVIEW"),false);});
test("bounded comparison with baseline and candidate",()=>assert.equal(toolEvaluationPlan().length,7));
