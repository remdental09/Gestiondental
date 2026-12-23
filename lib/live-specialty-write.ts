import { nizaToothLabel } from "./dental-numbering-preference.ts";
import { newCase, normalizeEndo, CASE_TYPES, PULPAL_DX, PERIAPICAL_DX, DIFFICULTY, TESTS, SESSION_STEPS, OUTCOMES, type EndoCase, type EndoData } from "./endodontics.ts";
import { normalizeOrtho, type OrthoData, DIAGNOSIS_FIELDS, HYGIENE } from "./orthodontics.ts";
import { spokenTooth } from "./live-chart.ts";
import { formatFdiTooth } from "./tooth-numbering.ts";
import { cadcamFileName, parseCadcamMeta, type CadcamKind } from "./cadcam.ts";
import { cleanProductFields } from "./biomedical-products.ts";

type Data = Record<string, unknown>;
const object = (v: unknown): Data => v && typeof v === "object" && !Array.isArray(v) ? v as Data : {};
const pick = (v: Data, keys: readonly string[]) => Object.fromEntries(Object.entries(v).filter(([k]) => keys.includes(k)));
const allowed = (v: Data, keys: readonly string[]) => Object.keys(v).every(k => keys.includes(k));
const day = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v + "T12:00:00Z")) && new Date(v + "T12:00:00Z").toISOString().slice(0,10) === v;
function fail(message:string):never { throw new Error(message); }
const text = (v: unknown) => typeof v === "string" ? v.trim() : "";

const validChoice=(value:unknown,choices:readonly string[])=>value===""||typeof value==="string"&&choices.includes(value);
function validateEndoChanges(changes:Data) {
  const choices:Record<string,readonly string[]>={type:CASE_TYPES,pulpal:PULPAL_DX,periapical:PERIAPICAL_DX,difficulty:DIFFICULTY};
  for(const [key,options] of Object.entries(choices))if(changes[key]!==undefined&&!validChoice(changes[key],options))fail("El valor de "+key+" no está en el catálogo endodóntico.");
  if(changes.tests!==undefined){
    const tests=object(changes.tests);
    if(Object.keys(tests).some(key=>{const test=TESTS.find(t=>t.key===key);return !test||!validChoice(tests[key],test.options)}))fail("Revisa las pruebas endodónticas.");
  }
  if(changes.steps!==undefined&&(!Array.isArray(changes.steps)||changes.steps.some(v=>!validChoice(v,SESSION_STEPS))))fail("Selecciona pasos válidos de la sesión.");
  if(changes.pai!==undefined&&(!Number.isInteger(changes.pai)||Number(changes.pai)<1||Number(changes.pai)>5))fail("Revisa el índice PAI.");
  if(changes.symptoms!==undefined&&!validChoice(changes.symptoms,["Asintomático","Sintomático"]))fail("Revisa los síntomas del control.");
  if(changes.outcome!==undefined&&!validChoice(changes.outcome,OUTCOMES))fail("Revisa el resultado del control.");
}

export type SpecialtyDraft = { data: unknown; finished: boolean; summary: string };
/** Build a narrow change against the freshly read document. No inferred clinical findings. */
export function specialtyDraft(area: "endodoncia" | "ortodoncia", raw: unknown, finished: boolean, input: Data, today: string, id: ()=>string): SpecialtyDraft {
  const changes=object(input.changes), op=text(input.operation);
  if (area === "endodoncia") {
    validateEndoChanges(changes);
    const data=normalizeEndo(raw);
    const caseId=text(input.recordId);
    const tooth=input.tooth === undefined ? null : spokenTooth(input.tooth,input.numbering);
    if (input.tooth !== undefined && !tooth) fail("Confirma la pieza y su numeración.");
    if (op==="create") {
      if (!tooth || !day(changes.openedOn ?? today) || !allowed(changes,["openedOn","type","complaint","pain","tests","pulpal","periapical","difficulty","diagnosisNotes","canals","obturation","rx","nextControlDate","closedReason"])) fail("Indica pieza, fecha y campos válidos del caso.");
      const entry={...newCase(id(),tooth,String(changes.openedOn??today)),...changes} as EndoCase;
      const result=normalizeEndo({...data,cases:[...data.cases,entry]});
      if(result.cases.length!==data.cases.length+1) fail("No se pudo validar el caso.");
      return {data:result,finished,summary:`Crear caso de endodoncia, pieza ${nizaToothLabel(tooth)}.`};
    }
    const matches=data.cases.filter(c=>caseId?c.id===caseId:tooth?c.tooth===tooth:false);
    if(matches.length!==1)fail("Identifica un único caso por su ID o pieza.");
    const c=matches[0];
    let next: EndoCase={...c};
    if(op==="delete"){
      return {data:{...data,cases:data.cases.filter(x=>x.id!==c.id)},finished,summary:`Eliminar el caso de endodoncia, pieza ${nizaToothLabel(c.tooth)} y sus registros.`};
    } else if(op==="update"){
      const keys=["type","openedOn","complaint","pain","tests","pulpal","periapical","difficulty","diagnosisNotes","canals","obturation","rx","nextControlDate","closedReason"];
      if(!Object.keys(changes).length||!allowed(changes,keys))fail("Indica los campos que quieres corregir.");
      next={...c,...pick(changes,keys),tests:{...c.tests,...object(changes.tests)},obturation:{...c.obturation,...object(changes.obturation)}} as EndoCase;
    } else if(op==="add_session"||op==="add_control"){
      if(!day(changes.date)||String(changes.date)>today)fail("Indica una fecha de atención válida, no futura.");
      const keys=op==="add_session"?["date","steps","irrigants","medication","temporary","notes"]:["date","pai","symptoms","outcome","notes"];
      if(!allowed(changes,keys))fail("Indica campos válidos del registro.");
      const item={...changes,id:id()};
      if(op==="add_session")next={...c,sessions:[...c.sessions,item as EndoCase["sessions"][number]]};
      else next={...c,followUps:[...c.followUps,item as EndoCase["followUps"][number]]};
    } else if(["update_session","delete_session","update_control","delete_control"].includes(op)){
      const child=text(input.childId), session=op.endsWith("session"), remove=op.startsWith("delete");
      const list=session?c.sessions:c.followUps;
      const keys=session?["date","steps","irrigants","medication","temporary","notes"]:["date","pai","symptoms","outcome","notes"];
      if(!child||!list.some(x=>x.id===child)||!remove&&(!Object.keys(changes).length||!allowed(changes,keys)))fail("Identifica el registro y los campos.");
      if(changes.date!==undefined&&(!day(changes.date)||String(changes.date)>today))fail("Revisa la fecha de atención.");
      if(session)next={...c,sessions:remove?c.sessions.filter(x=>x.id!==child):c.sessions.map(x=>x.id===child?{...x,...changes}:x)};
      else next={...c,followUps:remove?c.followUps.filter(x=>x.id!==child):c.followUps.map(x=>x.id===child?{...x,...changes}:x)};
    } else fail("Operación endodóntica no disponible.");
    const result=normalizeEndo({...data,cases:data.cases.map(x=>x.id===c.id?next:x)});
    const updated=result.cases.find(x=>x.id===c.id);
    if(!updated || op==="add_session"&&updated.sessions.length!==c.sessions.length+1 || op==="add_control"&&updated.followUps.length!==c.followUps.length+1 ||
      op==="update_session"&&updated.sessions.length!==c.sessions.length || op==="update_control"&&updated.followUps.length!==c.followUps.length)fail("Los datos no cumplen el formato del endograma.");
    return {data:result,finished,summary:`${op.startsWith("delete")?"Eliminar registro":op.startsWith("update")?"Corregir registro":op==="add_session"?"Agregar sesión":"Agregar control"} de endodoncia, pieza ${nizaToothLabel(c.tooth)}.`};
  }
  if(changes.hygiene!==undefined&&!validChoice(changes.hygiene,HYGIENE))fail("Revisa el valor de higiene.");
  const data=normalizeOrtho(raw);
  let next:OrthoData={...data};
  let nextFinished=finished;
  if(op==="update_plan"){
    const keys=["startDate","estimatedMonths","plannedControls","xrayType","appliances","otherAppliance","cementationUpper","cementationLower","nextControlDate","objective"];
    if(!Object.keys(changes).length||!allowed(changes,keys))fail("Indica campos válidos del plan.");
    next.plan={...data.plan,...changes};
  } else if(op==="update_diagnosis"){
    if(!Object.keys(changes).length||!allowed(changes,DIAGNOSIS_FIELDS.map(f=>f.key)))fail("Identifica los campos del diagnóstico.");
    next.diagnosis={...data.diagnosis};
    for(const [key,value] of Object.entries(changes)){
      const k=key as keyof OrthoData["diagnosis"];
      next.diagnosis[k]={...data.diagnosis[k],...object(value)};
    }
  } else if(op==="add_control"){
    if(!day(changes.date)||String(changes.date)>today||!allowed(changes,["date","upperArch","lowerArch","aligner","elastics","hygiene","notes"]))fail("Indica los campos y una fecha de control válida, no futura.");
    next.controls=[...data.controls,{...changes,id:id()} as OrthoData["controls"][number]];
  } else if(op==="update_control"){
    const target=text(input.recordId);
    if(!target||!data.controls.some(c=>c.id===target)||!allowed(changes,["date","upperArch","lowerArch","aligner","elastics","hygiene","notes"]))fail("Identifica el control y los campos.");
    if(changes.date!==undefined&&(!day(changes.date)||String(changes.date)>today))fail("Revisa la fecha del control.");
    next.controls=data.controls.map(c=>c.id===target?{...c,...changes}:c);
  } else if(op==="delete_control"){
    const target=text(input.recordId);
    if(!data.controls.some(c=>c.id===target))fail("Identifica el control.");
    next.controls=data.controls.filter(c=>c.id!==target);
  } else if(op==="create_template"){
    if(!day(changes.date)||String(changes.date)>today||!allowed(changes,["date","label","photos"]))fail("Revisa la plantilla y su fecha.");
    next.templates=[{...changes,id:id()} as OrthoData["templates"][number],...data.templates];
  } else if(op==="update_template"||op==="delete_template"){
    const target=text(input.recordId);
    if(!data.templates.some(t=>t.id===target)||!allowed(changes,["date","label","photos"]))fail("Identifica la plantilla.");
    if(changes.date!==undefined&&(!day(changes.date)||String(changes.date)>today))fail("Revisa la fecha de la plantilla.");
    next.templates=op==="delete_template"?data.templates.filter(t=>t.id!==target):data.templates.map(t=>t.id===target?{...t,...changes}:t);
  } else if(op==="finish"||op==="reopen")nextFinished=op==="finish";
  else fail("Operación de ortodoncia no disponible.");
  const normalized=normalizeOrtho(next);
  if(op==="add_control"&&normalized.controls.length!==data.controls.length+1)fail("No se pudo validar el control.");
  if(op==="create_template"&&normalized.templates.length!==data.templates.length+1)fail("No se pudo validar la plantilla.");
  if(op==="update_template"&&normalized.templates.length!==data.templates.length)fail("No se pudo validar la plantilla.");
  return {data:normalized,finished:nextFinished,summary:op==="finish"?"Finalizar el plan de ortodoncia.":op==="reopen"?"Reabrir el plan de ortodoncia.":op==="add_control"?"Agregar control de ortodoncia.":op==="update_control"?"Corregir control de ortodoncia.":op==="delete_control"?"Eliminar control de ortodoncia.":op==="delete_template"?"Eliminar plantilla de fotos de ortodoncia.":op.endsWith("template")?"Modificar plantillas de fotos de ortodoncia.":"Actualizar plan o diagnóstico de ortodoncia."};
}

export const cadcamDraft=(kind:CadcamKind, current:Data, changes:Data)=>{
  const keys=["arch","source","job","software","teeth","status","takenOn","note"];
  if(!Object.keys(changes).length||!allowed(changes,[...keys,"name"]))fail("Indica los metadatos que quieres corregir.");
  if(changes.name!==undefined&&!text(changes.name))fail("Indica un nombre válido.");
  let name=changes.name===undefined?text(current.name):cadcamFileName(changes.name);
  const format=text(current.format);
  if(!current.isFolder&&current.storage!=="enlace"&&format&&!name.toLowerCase().endsWith("."+format.toLowerCase()))name+="."+format;
  return {...parseCadcamMeta(kind,{...pick(current,keys),...changes}),name};
};
export const productDraft=(current:Data, changes:Data,today:string,numbering?:unknown)=>{
  const keys=["category","brand","reference","lot","serial","expiry","manufacturer","tooth","note","placedOn","model","diameter","length","registration","manufactured","gtin","details","code","kind","implantId","stage"];
  if(!Object.keys(changes).length||!allowed(changes,keys))fail("Indica campos válidos del producto.");
  const normalizedChanges={...changes};
  if(changes.tooth!==undefined && changes.tooth!==""){
    const tooth=spokenTooth(changes.tooth,numbering);
    if(!tooth)fail("Confirma la pieza del producto y su numeración.");
    normalizedChanges.tooth=formatFdiTooth(tooth);
  }
  const merged={...pick(current,keys),...normalizedChanges};
  const fields=cleanProductFields(merged,today);
  if(!fields)fail("Revisa categoría y fecha del producto.");
  if (current.placedOn === "" && changes.placedOn === undefined) fields.placedOn = "";
  return {...merged,...fields};
};
