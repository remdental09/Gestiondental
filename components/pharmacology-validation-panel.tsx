"use client";
import {useState} from "react";
import {PharmacologyRegimenEditor} from "@/components/pharmacology-regimen-editor";
import {VALIDATION_FIELDS,VALIDATION_LABELS,type Candidate,type ReviewEvent,type ReviewDecision} from "@/lib/pharmacology-validation";
type Row={candidate:Candidate;review:ReviewEvent|null};
export function PharmacologyValidationPanel(){
 const [rows,setRows]=useState<Row[]>([]),[loaded,setLoaded]=useState(false),[canReview,setCanReview]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(""),[notice,setNotice]=useState("");
 const [query,setQuery]=useState(""),[filter,setFilter]=useState("all"),[selected,setSelected]=useState(""),[checks,setChecks]=useState<string[]>([]),[scope,setScope]=useState(""),[note,setNote]=useState(""),[evidence,setEvidence]=useState(""),[confirmed,setConfirmed]=useState(false);
 const load=async()=>{
  setBusy(true);setError("");setSelected("");setLoaded(false);setRows([]);setCanReview(false);
  try{const r=await fetch("/api/desarrollador/farmacologia",{cache:"no-store"});const d=await r.json() as {rows?:Row[];canReview?:boolean;error?:string};if(!r.ok||!Array.isArray(d.rows))throw Error(d.error||"No disponible");setRows(d.rows);setCanReview(d.canReview===true);setLoaded(true);}catch(e){setError(e instanceof Error?e.message:"No disponible");}finally{setBusy(false);}
 };
 const choose=(row:Row)=>{setSelected(row.candidate.id);setChecks([]);setScope("");setNote("");setEvidence("");setConfirmed(false);setError("");setNotice("");};
 const active=rows.find(r=>r.candidate.id===selected);
 const save=async(decision:ReviewDecision)=>{
  if(!active||busy)return;
  setBusy(true);setError("");setNotice("");
  try{const r=await fetch("/api/desarrollador/farmacologia",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({id:active.candidate.id,hash:active.candidate.hash,previousId:active.review?.id??0,decision,checks,scope,note,evidence,confirmed})});const d=await r.json() as {recorded?:boolean;error?:string};if(!r.ok||d.recorded!==true)throw Error(d.error||"No se pudo registrar");setNotice("Revisión registrada. Las propuestas de dosis siguen desactivadas.");await load();}catch(e){setError(e instanceof Error?e.message:"No se pudo registrar");}finally{setBusy(false);}
 };
 const visible=rows.filter(r=>(filter==="all"|| (filter==="pending"?!r.review:r.review?.decision===filter))&&r.candidate.drug.principio.toLowerCase().includes(query.trim().toLowerCase()));
 const input="min-h-11 w-full rounded-lg border border-[#ccb7a6] bg-white px-3 py-2 text-sm";
 return <section className="min-w-0 space-y-3 rounded-xl border border-[#ccb7a6] bg-[#f3eae4] p-4" data-testid="pharmacology-validation">
  <h2 className="text-lg font-semibold text-[#2f2940]">Validación farmacológica de Niza</h2>
  <p className="text-sm">Revisión documental de fichas odontológicas, inicialmente en adultos. No autoriza propuestas automáticas ni recetas. No introduzcas datos de pacientes.</p>
  <button type="button" disabled={busy} onClick={()=>void load()} className="min-h-11 rounded-lg bg-[#51366f] px-4 py-2 text-sm text-white disabled:opacity-50">{busy?"Procesando…":loaded?"Actualizar fichas":"Abrir fichas para revisión"}</button>
  {error&&<p role="alert" className="break-words text-sm text-red-800">{error}</p>}
  {notice&&<p role="status" className="text-sm">{notice}</p>}
  {loaded&&<>
    <p className="text-sm">{rows.length} fichas · {rows.filter(r=>r.review?.decision==="reviewed").length} revisiones clínicas registradas · {rows.filter(r=>!r.review).length} pendientes.</p>
    {!canReview&&<p className="text-sm text-amber-900">Puedes solicitar correcciones; para registrar una revisión clínica se requiere inscripción aprobada como cirujano dentista.</p>}
    <label className="block text-sm">Buscar fármaco<input className={input} value={query} onChange={e=>setQuery(e.target.value)}/></label>
    <label className="block text-sm">Estado<select className={input} value={filter} onChange={e=>setFilter(e.target.value)}><option value="all">Todos</option><option value="pending">Pendientes</option><option value="reviewed">Revisión registrada</option><option value="correction_requested">Corrección solicitada</option></select></label>
    <div className="grid gap-2 sm:grid-cols-2">{visible.map(r=><button key={r.candidate.id} type="button" disabled={busy} onClick={()=>choose(r)} aria-pressed={selected===r.candidate.id} className="min-w-0 rounded-lg border border-[#ccb7a6] bg-[#fffbf7] p-3 text-left text-sm break-words"><strong>{r.candidate.drug.principio}</strong> · {r.candidate.drug.via}<p className="text-xs">{r.candidate.source==="sdcep"?"SDCEP":"Núcleo Chile"} · {r.review?.decision==="reviewed"?"Revisión registrada":r.review?"Corrección solicitada":"Pendiente"}</p></button>)}</div>
    {active&&<article className="min-w-0 space-y-3 rounded-xl border border-[#ccb7a6] bg-[#fffbf7] p-3 text-sm">
      <h3 className="text-base font-semibold">{active.candidate.drug.principio} · {active.candidate.drug.via}</h3>
      <p className="text-amber-900 font-medium">Borrador documental; no usar como pauta validada.</p>
      <p>{active.candidate.precheck}</p>
      <a className="break-all text-[#51366f] underline" href={active.candidate.drug.fuente.url} target="_blank" rel="noreferrer">{active.candidate.drug.fuente.titulo}</a>
      <p><strong>Indicación:</strong> {active.candidate.drug.indicacion}</p><p><strong>Presentación:</strong> {active.candidate.drug.forma}</p>
      <dl className="space-y-1">{Object.entries(active.candidate.drug.adulto).map(([k,v])=><div key={k}><dt className="font-medium">{k}</dt><dd className="break-words">{v}</dd></div>)}</dl>
      <p><strong>Contraindicaciones:</strong> {active.candidate.drug.contraindicaciones.join("; ")||"No consignadas; verificar fuente."}</p>
      <p><strong>Precauciones:</strong> {active.candidate.drug.precauciones.join("; ")||"No consignadas; verificar fuente."}</p>
      <details><summary>Contenido pediátrico y casos graves (fuera del alcance de esta aprobación)</summary>{active.candidate.drug.pediatrico.map((b,i)=><p key={i}>{b.edad}: {b.dosis} · {b.frecuencia}</p>)}<p>{active.candidate.drug.grave}</p></details>
      {active.review&&<div className="break-words rounded-lg border p-2"><strong>Última decisión de esta versión:</strong><p>{active.review.reviewer_email} · {new Date(active.review.reviewed_at).toLocaleString("es-CL")}</p><p>{active.review.note}</p><p>{active.review.scope}</p><p>{active.review.evidence}</p></div>}
      {active.review?.decision==="reviewed"&&<PharmacologyRegimenEditor key={active.review.id} candidate={active.candidate} review={active.review} canReview={canReview}/>}
      <fieldset className="space-y-2"><legend className="font-semibold">Cotejo clínico individual (adultos)</legend>{VALIDATION_FIELDS.map(k=><label key={k} className="flex items-start gap-2"><input type="checkbox" checked={checks.includes(k)} onChange={e=>setChecks(old=>e.target.checked?[...old,k]:old.filter(x=>x!==k))}/>{VALIDATION_LABELS[k]}</label>)}</fieldset>
      <label className="block">Alcance exacto revisado (indicación, presentación, población y exclusiones)<textarea className={input} maxLength={1000} value={scope} onChange={e=>setScope(e.target.value)}/></label>
      <label className="block">Enlace HTTPS exacto de evidencia complementaria<input className={input} maxLength={1000} value={evidence} onChange={e=>setEvidence(e.target.value)}/></label>
      <label className="block">Observaciones, discrepancias o fundamento (obligatorio)<textarea className={input} maxLength={2000} value={note} onChange={e=>setNote(e.target.value)}/></label>
      <label className="flex items-start gap-2"><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/>Confirmo que cotejé esta versión y su alcance adulto, sin habilitar prescripción automática.</label>
      <div className="flex flex-wrap gap-2"><button type="button" disabled={busy||!canReview||checks.length!==VALIDATION_FIELDS.length||!scope.trim()||!note.trim()||!evidence.startsWith("https://")||!confirmed} onClick={()=>void save("reviewed")} className="min-h-11 rounded-lg bg-[#51366f] px-3 py-2 text-white disabled:opacity-40">Registrar revisión clínica</button><button type="button" disabled={busy||!note.trim()} onClick={()=>void save("correction_requested")} className="min-h-11 rounded-lg border border-[#ccb7a6] px-3 py-2 disabled:opacity-40">Solicitar corrección</button></div>
      <p className="break-all text-xs">Versión: {active.candidate.hash}</p>
    </article>}
  </>}
 </section>;
}
