import test from "node:test";
import assert from "node:assert/strict";
import { zip, presentationZip } from "./helpers/niza-zip-fixture.mjs";
import { extractNizaOffice } from "../lib/niza-office.ts";

test("respeta el orden de presentación aunque la numeración de archivos cambie",async()=>{
  const bytes=presentationZip([2,1],{1:"Primera por nombre",2:"Primera en pantalla"});
  const result=await extractNizaOffice(bytes,"informe.pptx");
  assert.equal(result.pages,2);
  assert.ok(result.text.indexOf("Primera en pantalla")<result.text.indexOf("Primera por nombre"));
});
test("rechaza relaciones ausentes o externas sin inventar el orden",async()=>{
  const main='<p:presentation><p:sldIdLst><p:sldId id="256" r:id="rId1"/></p:sldIdLst></p:presentation>';
  const rels='<Relationships><Relationship Id="rId1" Type="http://example/slide" Target="https://example.org/x.xml" TargetMode="External"/></Relationships>';
  await assert.rejects(extractNizaOffice(zip([["ppt/presentation.xml",main,true]]),"informe.pptx"));
  await assert.rejects(extractNizaOffice(zip([["ppt/presentation.xml",main,true],["ppt/_rels/presentation.xml.rels",rels,true]]),"informe.pptx"));
});
