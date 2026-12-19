import { chileToFdiTooth, isFdiTooth, type ToothNumbering } from "./tooth-numbering.ts";
import { hasBudgetClinicalHistory, preservesBudgetClinicalHistory, budgetItemsProblem, budgetTotals, normalizeBudgetItems, withoutBlankBudgetRows, type BudgetItem } from "./budget-plans.ts";
import { BILLING_UNITS, budgetLineAmount, parseBudgetDecimal, type BillingUnit } from "./budget-pricing.ts";
import { parseZone } from "./treatment-zones.ts";
import { validTariffKey } from "./arancel-smart.ts";
import { appendProtocolRows } from "./budget-protocols.ts";
import { VOICE_CONFIRM_PROPERTY } from "./live-voice-confirm.ts";

export type VoiceTariff = {key:string;label:string;price:number|null;unit:BillingUnit;favorite:boolean};
export const liveBudgetNames = new Set(["print_budget","list_budget_drafts","resume_budget_draft","validate_budget_draft","get_budget_operation_status","search_budget_tariffs","list_patient_budgets","open_budget_draft","show_budget_draft","discard_budget_draft","get_budget_draft","edit_budget_draft","save_budget_draft","list_budget_protocols","apply_budget_protocol","prepare_budget_payment","register_budget_payment","open_payment_receipt_scanner"]);
export const LIVE_BUDGET_INSTRUCTION = "Presupuestos: usa herramientas específicas de Smart Budget. Primero identifica al paciente correcto sin abrir su ficha por iniciativa propia. list_patient_budgets lee planes y totales calculados por SpeakDent; search_budget_tariffs consulta el arancel personal, no inventes precios. El borrador vive en SpeakDent, no en la conversación ni en una ventana: open_budget_draft lo crea o retoma (plan existente por ID o uno nuevo) y devuelve draftId; cada edición queda conservada aunque cambie la pantalla, el canal (voz o texto) o la sesión. Nunca digas que no hay borrador sin consultar list_budget_drafts o get_budget_operation_status. Si una herramienta dice que no encuentra el borrador, consulta list_budget_drafts, retoma el pertinente con resume_budget_draft y sigue; si hay varios (needsChoice), pregunta cuál por paciente o título; nunca uses el de otro paciente. get_budget_draft devuelve la revisión actual. edit_budget_draft cambia solo una prestación indicada, el título o las observaciones, con la revisión exacta; para caras usa row.surfaces con las palabras del profesional (oclusal, mesial…). Si responde conflict=true, usa la revisión que trae y repite solo lo pendiente. Después de agregar una prestación o consultar get_budget_draft, si missingPrices contiene filas, pregunta al profesional cuánto costará la primera prestación sin valor, mencionando su nombre. Cuando responda, usa edit_budget_draft con operation=update, index exacto, unitPrice explícito y revisión actual. Repite para cada fila pendiente. Si indica dejar un valor por definir, respétalo. No inventes precios ni repitas preguntas sobre valores ya informados. No confundas zona anatómica con cantidad de cobro. No dupliques filas al corregir. Los cambios quedan en el borrador persistente, sin abrir ventanas. Pregunta los tratamientos, zonas o cantidades ambiguas y los precios pendientes; espera las respuestas. Cuando esté completo, resume en el chat y espera. Solo si el profesional pide expresamente verlo usa show_budget_draft. Para descartar únicamente el borrador sin guardar usa discard_budget_draft por orden expresa. No abras la ficha, el editor ni el PDF por iniciativa propia. Si pide guardar, usa save_budget_draft; mostrar y guardar son acciones independientes. Para guardar usa save_budget_draft (draftId o patientId; la revisión es opcional) cuando el profesional lo ordene («guárdalo», «termínalo», «déjalo listo», «confirma el presupuesto»): guarda directo, sin «¿lo guardo?»; una consulta de estado no sustituye el guardado. Si el profesional responde solo «sí» y no hay autorización vinculada, pide la confirmación exacta del motor; con el sí posterior repite save_budget_draft usando los mismos argumentos y confirmationId. Lee una sola vez el resultado (folio y total) cuando saved=true y verified=true. Si el precio está por definir, informa cuántas prestaciones y usa allowUndefinedValues=true únicamente si el profesional acepta guardarlo así. Solo saved=true y verified=true confirman el guardado. Si es incierto, no crees otro plan: una sola nueva llamada a save_budget_draft comprueba primero si el folio ya existe y nunca duplica; si sigue incierto, informa y espera. Para plantillas usa list_budget_protocols y apply_budget_protocol con ID exacto y revisión del borrador: agrega solo lo solicitado, sin inventar zonas ni precios. Para PDF guardado, preview_budget_pdf abre la vista real por folio (desde cualquier pantalla; el folio basta) solo si el profesional pidió verlo, también con «muéstramelo» o «ese» si el folio es el que se acaba de consultar o guardar; shown=true significa visible en pantalla; si shown=false informa la causa de reason una vez, sin reintentar en bucle. Con la vista del folio y modo exactos ya lista (shown=true), por orden expresa usa output_budget_pdf con destination=printer para impresión local o destination=pdf para descargar. No pidas otro sí ni uses botones genéricos; solo informa la solicitud de impresión/descarga, no papel impreso. close_budget_preview cierra la vista del folio exacto y anula cualquier autorización de correo pendiente; úsalo antes de abrir otro presupuesto. Si hay un envío incierto, informa el aviso y no reenvíes. Para enviar por correo, usa prepare_budget_email con el folio exacto: no necesita la vista previa ni abrir ventanas. Si el profesional pide ver el PDF, usa preview_budget_pdf; evita abrirlo por iniciativa propia. No busques ni pulses el botón de correo: el diálogo usa send_budget_email. Cuando recibas needsVoiceConfirmation, lee la pregunta y tras el sí llama send_budget_email con arguments y confirmationId. Si cambió el PDF o destinatario, prepara nuevamente. Solo sent=true confirma que el proveedor aceptó el correo; no garantiza recepción. Si previouslyVerified=true, informa que el profesional comprobó un envío anterior; no se envió otra copia. Ante incertidumbre no repitas el envío; la reconciliación y el reenvío deliberado son acciones manuales. Pagos recibidos: puedes registrar abonos reales ya recibidos, no cobrar dinero. Para enlaces y correcciones usa manage_patient_finance. Primero abre la ficha y consulta list_patient_budgets; si hay varios folios con saldo y no se indicó cuál, pregunta. Usa prepare_budget_payment con folio exacto, monto en pesos enteros, medio de pago explícito y fecha (hoy por defecto); no inventes datos. Después register_budget_payment con reviewId exacto, lee su pregunta y solo tras el sí repite con confirmationId. Solo saved=true y verified=true permiten anunciar el registro. Si es incierto, no prepares otro pago ni reintentes: pide revisar la cartola.";

/** Recuperación conservadora si el modelo confunde una orden aislada de abrir con una consulta. */
export function isExplicitNewBudgetRequest(utterance:string):boolean {
 if(/[¿?]/.test(utterance))return false;
 const text=utterance.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[^a-z0-9 ]/g," ").replace(/\s+/g," ").trim().replace(/^niza /,"").replace(/ por favor$/,"");
 return /^(?:(?:necesito|quiero|abre|abreme|crea|creame|haz|hazme|hacer|crear|abrir|vamos a hacer|vamos a crear|vamos a abrir) )?(?:(?:un |otro )?nuevo presupuesto|(?:un )?presupuesto nuevo|otro presupuesto)$/.test(text);
}
const patientId={type:"integer",minimum:1,description:"ID exacto de la ficha abierta"} as const;
const revision={type:"string",description:"Revisión exacta de get_budget_draft"} as const;
const rowProperties={label:{type:"string",description:"Prestación con el material explícito si corresponde, por ejemplo Corona de zirconio"},toothInput:{type:"string",description:"Una pieza literal del profesional sin convertir, por ejemplo 12, Chile 12 o FDI 1.2. Usa este campo para una sola pieza y omite teeth y zone."},priceInput:{type:"string",description:"Monto CLP literal como 250 mil o $250.000, sin unitPrice"},tariffKey:{type:"string",description:"Clave exacta devuelta por search_budget_tariffs; no adivinar"},phase:{type:"string"},quantity:{type:"number",minimum:0.001,maximum:10000},unitPrice:{type:"number",minimum:0,description:"Solo precio unitario indicado explícitamente por el profesional"},billingUnit:{type:"string",enum:[...BILLING_UNITS]},teeth:{type:"array",items:{type:"integer"},description:"Piezas FDI enteras, no numeración chilena"},zone:{type:"string",description:"Clave anatómica exacta, ej. perm:arc-sup o perm:sext-1"},discountPercent:{type:"number",minimum:0,maximum:100},discountAmount:{type:"integer",minimum:0},surfaces:{type:"array",items:{type:"string"},description:"Caras de la pieza dichas por el profesional: mesial, oclusal/incisal, distal, vestibular, palatina/lingual (o M, O, D, V, P)"},area:{type:"string",description:"Detalle libre de dónde se trabaja o material, si no cabe en el nombre"}} as const;
const budgetId={type:"integer",minimum:1,description:"Folio exacto del presupuesto guardado"} as const;
export const liveBudgetFunctions=[
 {type:"function" as const,name:"open_payment_receipt_scanner",strict:false,description:"Abre el formulario de escaneo de comprobantes del folio exacto de la ficha abierta, sin registrar un abono. El profesional usa Fotografiar o Subir archivo; no afirmes que abriste la cámara, porque el navegador exige un gesto humano. No pulses confirmar ni registres el pago.",parameters:{type:"object",properties:{patientId,budgetId},required:["patientId","budgetId"],additionalProperties:false}},
 {type:"function" as const,name:"prepare_budget_payment",strict:false,description:"Prepara un abono recibido, sin guardar. Folio exacto, monto en CLP, medio de pago declarado y, si lo dijo, las prestaciones a las que se aplica (items). Devuelve reviewId, saldo vigente y appliedTo. Para corregir un pago usa manage_patient_finance; anular o retirar un pago lo hace siempre una persona a mano.",parameters:{type:"object",properties:{patientId,budgetId,amount:{type:"integer",minimum:1,maximum:1000000000},method:{type:"string",enum:["efectivo","debito","credito","transferencia","mercadopago","transbank","otro"]},paidOn:{type:"string",description:"YYYY-MM-DD; omitir para hoy en Chile"},concept:{type:"string",description:"Concepto opcional dictado"},items:{type:"array",items:{type:"integer",minimum:0},maxItems:40,description:"Prestaciones del folio a las que se aplica el abono: índices de items de list_patient_budgets con budgetId. Se reparte hasta el saldo de cada una; lo que sobra queda libre. Omitir = abono libre al folio."}},required:["patientId","budgetId","amount","method"],additionalProperties:false}},
 {type:"function" as const,name:"register_budget_payment",strict:false,description:"Registra el abono preparado en el folio exacto (y sus prestaciones, si se indicaron). Primero devuelve pregunta; solo tras el sí repite con confirmationId. No cobra dinero. Para corregir un pago usa manage_patient_finance; anular o retirar un pago lo hace siempre una persona a mano.",parameters:{type:"object",properties:{patientId,reviewId:{type:"string"}},required:["patientId","reviewId"],additionalProperties:false}},
 {type:"function" as const,name:"close_budget_preview",strict:false,description:"Cierra la vista previa del presupuesto exacto sin modificarlo ni enviarlo. Invalida la revisión de correo pendiente. Úsalo antes de abrir otro PDF. No cierra durante un envío ni si hay un envío incierto.",parameters:{type:"object",properties:{patientId,budgetId},required:["patientId","budgetId"],additionalProperties:false}},
 {type:"function" as const,name:"preview_budget_pdf",strict:false,description:"Muestra el PDF real de un presupuesto guardado por folio, solo si el profesional pidió verlo. Funciona desde cualquier pantalla; patientId es opcional si das el folio. mode completo, total o sin valores (por defecto completo). Espera a que el documento esté visible: shown=true solo cuando se ve en pantalla; si no, reason explica la causa.",parameters:{type:"object",properties:{patientId:{type:"integer",minimum:1},budgetId,mode:{type:"string",enum:["detailed","total","no-prices"]}},required:["budgetId"],additionalProperties:false}},
 {type:"function" as const,name:"output_budget_pdf",strict:false,description:"Por orden expresa, imprime en impresora local o solicita descargar el PDF exacto ya abierto y listo por preview_budget_pdf. Conserva modo y folio; no envía correo, no guarda cambios ni cobra. No confirma papel impreso ni descarga completada.",parameters:{type:"object",properties:{patientId,budgetId,mode:{type:"string",enum:["detailed","total","no-prices"]},destination:{type:"string",enum:["printer","pdf"]}},required:["patientId","budgetId","mode","destination"],additionalProperties:false}},
 {type:"function" as const,name:"prepare_budget_email",strict:false,description:"Prepara el destinatario y la versión del PDF del folio exacto sin abrir ventanas ni vista previa. No envía. Devuelve la revisión para send_budget_email.",parameters:{type:"object",properties:{patientId:{type:"integer",minimum:1},budgetId},required:["budgetId"],additionalProperties:false}},
 {type:"function" as const,name:"send_budget_email",strict:false,description:"Envía el PDF revisado al correo registrado. Usa reviewId exacto de prepare_budget_email; la primera llamada solicita el sí hablado, la segunda usa confirmationId. Nunca reintentes si el resultado es incierto.",parameters:{type:"object",properties:{patientId,budgetId,reviewId:{type:"string"}},required:["patientId","budgetId","reviewId"],additionalProperties:false}},
 {type:"function" as const,name:"list_budget_protocols",strict:false,description:"Consulta protocolos personales y ejemplos genéricos. Devuelve ID exacto y prestaciones; no indica tratamientos ni guarda nada.",parameters:{type:"object",properties:{},additionalProperties:false}},
 {type:"function" as const,name:"apply_budget_protocol",strict:false,description:"Agrega al borrador abierto un protocolo expresamente elegido por el profesional. Usa ID exacto de list_budget_protocols y revisión actual. Consulta arancel vigente, no asigna zonas ni guarda.",parameters:{type:"object",properties:{patientId:{type:"integer",minimum:1},draftId:{type:"string"},revision,protocolId:{type:"string"}},required:["revision","protocolId"],additionalProperties:false}},
 {type:"function" as const,name:"search_budget_tariffs",strict:false,description:"Busca prestaciones del arancel personal, incluyendo favoritas y precios vigentes, por nombre o código. Devuelve claves exactas; no modifica nada.",parameters:{type:"object",properties:{query:{type:"string"}},required:["query"],additionalProperties:false}},
 {type:"function" as const,name:"list_patient_budgets",strict:false,description:"Lee presupuestos existentes de la ficha abierta, IDs, estado y totales del motor. Solo consulta; no abre un presupuesto nuevo. budgetId opcional para leer prestaciones de un plan concreto.",parameters:{type:"object",properties:{patientId,budgetId:{type:"integer",minimum:1}},required:["patientId"],additionalProperties:false}},
 {type:"function" as const,name:"open_budget_draft",strict:false,description:"Crea en SpeakDent un borrador persistente de presupuesto (o prepara un plan guardado para editar con budgetId), sin abrir ventanas. Si la ficha ya tiene un borrador sin guardar lo retoma (resumed=true); newDraft=true solo si el profesional pide expresamente otro distinto. Si responde needsChoice, pregunta cuál continuar. El borrador sobrevive a cambios de pantalla, de voz a texto y reinicios.",parameters:{type:"object",properties:{patientId,budgetId:{type:"integer",minimum:1},title:{type:"string"},newDraft:{type:"boolean"}},required:["patientId"],additionalProperties:false}},
 {type:"function" as const,name:"list_budget_drafts",strict:false,description:"Lista los borradores de presupuesto sin guardar del profesional (de todas las fichas o de patientId), con su draftId, paciente, estado y total. Úsalo antes de decir que no existe un borrador o si hay que elegir entre varios.",parameters:{type:"object",properties:{patientId:{type:"integer",minimum:1}},additionalProperties:false}},
 {type:"function" as const,name:"resume_budget_draft",strict:false,description:"Retoma un borrador persistente por draftId (o el único de patientId) desde cualquier pantalla, canal o sesión. Devuelve filas, totales y revisión.",parameters:{type:"object",properties:{patientId:{type:"integer",minimum:1},draftId:{type:"string",description:"draftId exacto del borrador (de open_budget_draft, list_budget_drafts o get_budget_draft)"}},additionalProperties:false}},
 {type:"function" as const,name:"show_budget_draft",strict:false,description:"Muestra el borrador en el editor únicamente cuando el profesional pide verlo expresamente. No guarda ni envía. Al cerrarlo el borrador se conserva.",parameters:{type:"object",properties:{patientId:{type:"integer",minimum:1},draftId:{type:"string",description:"draftId exacto del borrador (de open_budget_draft, list_budget_drafts o get_budget_draft)"}},additionalProperties:false}},
 {type:"function" as const,name:"discard_budget_draft",strict:false,description:"Descarta solo el borrador sin guardar cuando el profesional lo ordena expresamente. No elimina presupuestos guardados.",parameters:{type:"object",properties:{patientId:{type:"integer",minimum:1},draftId:{type:"string",description:"draftId exacto del borrador (de open_budget_draft, list_budget_drafts o get_budget_draft)"}},additionalProperties:false}},
 {type:"function" as const,name:"get_budget_draft",strict:false,description:"Lee el borrador persistente y su revisión (draftId, o el único de patientId, o el único del profesional). Devuelve filas con índice, total calculado y precios faltantes. Úsalo antes de cada edición.",parameters:{type:"object",properties:{patientId:{type:"integer",minimum:1},draftId:{type:"string",description:"draftId exacto del borrador (de open_budget_draft, list_budget_drafts o get_budget_draft)"}},additionalProperties:false}},
 {type:"function" as const,name:"edit_budget_draft",strict:false,description:"Edita el borrador persistente: title, add, update, remove o notes (observaciones). Para update/remove usa index exacto de get_budget_draft (desde 0). Solo envía campos que cambian. Una fila sin precio queda por definir. Cada cambio queda guardado en el borrador (no como presupuesto). Si conflict=true usa la revisión actual que viene en la respuesta.",parameters:{type:"object",properties:{patientId:{type:"integer",minimum:1},draftId:{type:"string",description:"draftId exacto del borrador (de open_budget_draft, list_budget_drafts o get_budget_draft)"},revision,operation:{type:"string",enum:["title","add","update","remove","notes"]},title:{type:"string"},notes:{type:"string"},index:{type:"integer",minimum:0},row:{type:"object",properties:rowProperties,additionalProperties:false}},required:["revision","operation"],additionalProperties:false}},
 {type:"function" as const,name:"validate_budget_draft",strict:false,description:"Comprueba sin escribir si el borrador está listo para guardar: título, prestaciones, totales y precios faltantes.",parameters:{type:"object",properties:{patientId:{type:"integer",minimum:1},draftId:{type:"string",description:"draftId exacto del borrador (de open_budget_draft, list_budget_drafts o get_budget_draft)"},allowUndefinedValues:{type:"boolean"}},additionalProperties:false}},
 {type:"function" as const,name:"save_budget_draft",strict:false,description:"Guarda el borrador persistente como presupuesto definitivo. La orden de guardar ya es la autorización (sin pregunta previa). Idempotente: repetir la orden nunca crea dos folios; si un intento anterior quedó incierto, primero comprueba si el folio existe. Solo saved=true y verified=true confirman (relectura desde la base). allowUndefinedValues=true solo si el profesional acepta prestaciones sin precio.",parameters:{type:"object",properties:{patientId:{type:"integer",minimum:1},draftId:{type:"string",description:"draftId exacto del borrador (de open_budget_draft, list_budget_drafts o get_budget_draft)"},revision,allowUndefinedValues:{type:"boolean"},...VOICE_CONFIRM_PROPERTY},additionalProperties:false}},
 {type:"function" as const,name:"print_budget",strict:false,description:"Solo por orden expresa de imprimir: genera el PDF del presupuesto guardado por folio y lo envía a la impresora de SpeakDent Print emparejada en este equipo, sin abrir la vista previa. Informa printRequested (trabajo en cola), nunca papel impreso. Si unavailable=true, ofrece mostrar el PDF para imprimirlo desde el dispositivo.",parameters:{type:"object",properties:{patientId:{type:"integer",minimum:1},budgetId,mode:{type:"string",enum:["detailed","total","no-prices"]}},required:["budgetId"],additionalProperties:false}},
 {type:"function" as const,name:"get_budget_operation_status",strict:false,description:"Estado real compartido entre voz y texto: borradores abiertos, último presupuesto guardado, consultado, PDF y correo. Consúltalo antes de afirmar que algo existe, se guardó o se envió, y tras un error o reconexión.",parameters:{type:"object",properties:{patientId:{type:"integer",minimum:1}},additionalProperties:false}}
];
const error=(message:string)=>({ok:false as const,changed:false,message});
const record=(v:unknown):Record<string,unknown>|null=>v&&typeof v==="object"&&!Array.isArray(v)?v as Record<string,unknown>:null;
const validTooth=(t:unknown)=>typeof t==="number"&&Number.isInteger(t)&&((Math.floor(t/10)>=1&&Math.floor(t/10)<=4&&t%10>=1&&t%10<=8)||(Math.floor(t/10)>=5&&Math.floor(t/10)<=8&&t%10>=1&&t%10<=5));
export function draftBudgetView(patientId:number,title:string,items:BudgetItem[],revision:string,budgetId:number|null){
 return {ok:true,prepared:true,saved:false,patientId,budgetId,title,revision,items:items.map((item,index)=>({...item,index})),totals:budgetTotals(items),undefinedPrices:items.filter(i=>i.amount===0).length,missingPrices:items.flatMap((item,index)=>item.label.trim()&&item.amount===0?[{index,label:item.label}]:[]),message:"Borrador de la conversación, todavía no guardado."};
}
export function budgetTooth(input: unknown, preference?: ToothNumbering | null) {
 if (typeof input !== "string") return null;
 const match = /^(?:(chile|fdi)\s+)?([a-t]|[1-8][.,][1-8]|[1-9]\d?)$/i.exec(input.trim());
 if (!match) return null;
 const [,prefix,value] = match;
 const system = prefix?.toLowerCase() ?? (/[.,]/.test(value) ? "fdi" : preference);
 if (system === "chile") return chileToFdiTooth(value);
 const tooth = Number(value.replace(/[.,]/,""));
 return system === "fdi" && isFdiTooth(tooth) ? tooth : null;
}

const SURFACE_WORDS:Array<[RegExp,string]>=[[/^(?:m|mesial)$/,"M"],[/^(?:o|i|oclusal|incisal)$/,"O"],[/^(?:d|distal)$/,"D"],[/^(?:v|b|vestibular|bucal)$/,"V"],[/^(?:p|l|palatina|palatino|lingual)$/,"P"]];
/** Caras dictadas («oclusal y mesial», «M, O») a la codificación de SpeakDent (M, O, D, V, P). null si alguna no se entiende. */
export function budgetSurfaces(input:unknown):string[]|null{
 const words=(Array.isArray(input)?input:typeof input==="string"?[input]:null);
 if(!words||!words.every(w=>typeof w==="string"))return null;
 const parts=(words as string[]).flatMap(w=>w.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().split(/[\s,;/+-]+|\by\b/)).map(w=>w.trim()).filter(w=>w&&w!=="y"&&w!=="cara"&&w!=="caras");
 const out=new Set<string>();
 for(const part of parts){const hit=SURFACE_WORDS.find(([re])=>re.test(part));if(!hit)return null;out.add(hit[1]);}
 return ["M","O","D","V","P"].filter(s=>out.has(s));
}
export function budgetPesos(input: unknown) {
 if (typeof input !== "string") return null;
 const match = /^\$?\s*(\d{1,3}(?:\.\d{3})+|\d+)(?:\s+(mil))?(?:\s+(?:pesos|clp))?$/i.exec(input.trim());
 if (!match || match[2] && match[1].includes(".")) return null;
 const amount = Number(match[1].replaceAll(".","")) * (match[2] ? 1000 : 1);
 return Number.isSafeInteger(amount) ? amount : null;
}

/** Deterministic edits. No price inferred from anatomy; preserve status, ID and other fields on update. */
export function editVoiceBudget(title:string,items:BudgetItem[],args:Record<string,unknown>,tariff?:VoiceTariff,numbering?:ToothNumbering|null){
 const op=args.operation;
 if(op==="title"){
  const name=typeof args.title==="string"?args.title.trim().slice(0,180):"";
  return name?{ok:true as const,title:name,items}:error("Falta el título del plan.");
 }
 const index=args.index;
 if(op!=="add"&&(!(typeof index==="number"&&Number.isInteger(index)&&index>=0&&index<items.length)))return error("Usa el índice exacto de la prestación.");
 if(op==="remove"){
  if(items.length===1)return error("El plan necesita al menos una prestación.");
  if(hasBudgetClinicalHistory(items[index as number]))return error("No quites una prestación con historial clínico por voz.");
  return {ok:true as const,title,items:items.filter((_,i)=>i!==index)};
 }
 if(op!=="add"&&op!=="update")return error("Operación no válida.");
 const row=record(args.row);
 if(!row)return error("Faltan los datos de la prestación.");
 const patch={...row};
 if ("toothInput" in patch) {
  const tooth=budgetTooth(patch.toothInput,numbering);
  if (!tooth || "teeth" in patch || "zone" in patch) return error("Indica una sola pieza con su sistema, Chile o FDI.");
  patch.teeth=[tooth];
 }
 if ("priceInput" in patch) {
  const price=budgetPesos(patch.priceInput);
  if (price===null || "unitPrice" in patch) return error("¿Cuál es el precio unitario en pesos?");
  patch.unitPrice=price;
 }
 if("tariffKey" in patch&&(!validTariffKey(patch.tariffKey)||!tariff||tariff.key!==patch.tariffKey))return error("Selecciona una prestación exacta del arancel vigente.");
 const old:BudgetItem=op==="update"?items[index as number]:{label:"",amount:0,phase:"Fase 1",itemId:crypto.randomUUID()};
 const next:BudgetItem={...old};
 if("label" in patch){if(typeof patch.label!=="string"||!patch.label.trim())return error("Falta el nombre de la prestación.");next.label=patch.label.trim().slice(0,180);if(next.label!==old.label){delete next.code;delete next.customTariffId;}}
 if(tariff){next.label=tariff.label;delete next.code;delete next.customTariffId;if(tariff.key.startsWith("catalog:"))next.code=tariff.key.slice(8);else next.customTariffId=Number(tariff.key.slice(7));next.billingUnit=tariff.unit;}
 if(!next.label.trim())return error("Indica la prestación o elige una del arancel.");
 if("phase" in patch){if(typeof patch.phase!=="string")return error("Etapa inválida.");next.phase=patch.phase.trim().slice(0,80)||"Fase 1";}
 if("billingUnit" in patch){if(!BILLING_UNITS.includes(patch.billingUnit as BillingUnit))return error("Unidad de cobro inválida.");next.billingUnit=patch.billingUnit as BillingUnit;}
 if("teeth" in patch){if(!Array.isArray(patch.teeth)||!patch.teeth.every(validTooth))return error("Piezas FDI inválidas.");next.teeth=patch.teeth as number[];delete next.zone;}
 if("zone" in patch){if(typeof patch.zone!=="string"||!parseZone(patch.zone))return error("Zona inválida.");next.zone=patch.zone;if(!("teeth" in patch))delete next.teeth;}
 if("surfaces" in patch){const faces=budgetSurfaces(patch.surfaces);if(!faces)return error("Indica las caras: mesial, oclusal, distal, vestibular o palatina.");if(faces.length)next.surfaces=faces;else delete next.surfaces;}
 if("area" in patch){if(typeof patch.area!=="string")return error("Detalle inválido.");const area=patch.area.trim().slice(0,180);if(area)next.area=area;else delete next.area;}
 if("discountPercent" in patch&&"discountAmount" in patch)return error("Elige un solo tipo de descuento.");
 if("discountPercent" in patch){if(typeof patch.discountPercent!=="number"||!Number.isFinite(patch.discountPercent))return error("Descuento inválido.");next.discountPercent=patch.discountPercent;delete next.discountAmount;}
 if("discountAmount" in patch){if(typeof patch.discountAmount!=="number"||!Number.isSafeInteger(patch.discountAmount))return error("Descuento inválido.");next.discountAmount=patch.discountAmount;delete next.discountPercent;}
 if(op==="add"||tariff||"quantity" in patch||"unitPrice" in patch){
  const quantity="quantity" in patch?parseBudgetDecimal(patch.quantity,3):old.quantity??1;
  const price="unitPrice" in patch?parseBudgetDecimal(patch.unitPrice,2,true):tariff?tariff.price??0:old.unitPrice??old.amount;
  const amount=budgetLineAmount(quantity,price);
  if(amount===null||quantity===null||price===null)return error("Cantidad o precio inválidos.");
  next.quantity=quantity;next.unitPrice=price;next.amount=amount;
 }
 const blank=items.length===1&&!items[0].label.trim()&&items[0].amount===0&&!items[0].zone&&!items[0].teeth?.length;
 const updated=op==="add"?[...(blank?[]:items),next]:items.map((item,i)=>i===index?next:item);
 const problem=budgetItemsProblem(updated,true);
 const normalized=problem?null:normalizeBudgetItems(updated,true);
 if(normalized&&!preservesBudgetClinicalHistory(items,normalized))return error("No cambies la identidad, zona o historial de una prestación realizada o iniciada. Conserva la prestación original; puedes corregir su precio o etapa.");
 return normalized?{ok:true as const,title,items:normalized}:error(problem?.message??"Revisa el plan.");
}

export function prepareVoiceBudgetSave(title:string,items:BudgetItem[],allowUndefinedValues:boolean){
 const name=title.trim().slice(0,180);
 if(!name)return {ok:false as const,message:"Falta el nombre del presupuesto."};
 const rows=withoutBlankBudgetRows(items),problem=budgetItemsProblem(rows,true),normalized=problem?null:normalizeBudgetItems(rows,true);
 if(!normalized)return {ok:false as const,message:problem?.message??"Revisa las prestaciones."};
 const undefinedPrices=normalized.filter(row=>row.amount===0).length;
 if(undefinedPrices&&!allowUndefinedValues)return {ok:false as const,undefinedPrices,message:"Hay "+undefinedPrices+" prestaciones sin precio. Completa los valores o confirma que quieres guardar el borrador con valores por definir."};
 return {ok:true as const,title:name,items:normalized,undefinedPrices,totals:budgetTotals(normalized)};
}

export function applyVoiceProtocol(items:BudgetItem[],rows:unknown){
 const parsed=normalizeBudgetItems(rows,true);
 if(!parsed||!parsed.length)return {ok:false as const,message:"No se pudo obtener el protocolo."};
 // Server supplies newly instantiated pending rows only; never carry over clinical history.
 if(parsed.some(row=>row.doneOn||row.status||row.startedOn||row.teeth?.length||row.zone||row.area||row.discountAmount||row.discountPercent))return {ok:false as const,message:"El protocolo contiene datos no reutilizables."};
 const merged=appendProtocolRows(items,parsed);
 return merged?{ok:true as const,items:merged,totals:budgetTotals(merged),added:parsed.length,undefinedPrices:parsed.filter(row=>row.amount===0).length}:{ok:false as const,message:"El protocolo supera los límites del presupuesto o hay filas inválidas."};
}
