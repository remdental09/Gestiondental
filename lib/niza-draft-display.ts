import { missingDraftView } from "./live-show-phrase.ts";
import { requestsDraftEditor } from "./niza-draft-view-route.ts";
import { normalizeHangUp } from "./live-hangup.ts";

export type DraftTarget = { patientId: number; draftId: string };
type ViewContext = { scope: number; section?: string; tab?: string; turn: number; pause: number; at: number };
type DisplayInput = {
  screen?: number;
  active: DraftTarget | null;
  listed: readonly DraftTarget[];
  choices?: readonly DraftTarget[];
  args: Record<string, unknown>;
  text: string;
  desktopVoice: boolean;
  partial: boolean;
  answered: boolean;
  retry: boolean;
};

function recent(last:ViewContext, context:ViewContext, turns:number) {
  return context.scope === last.scope && context.pause === last.pause &&
    context.section === last.section && context.tab === last.tab &&
    context.turn >= last.turn && context.turn <= last.turn + turns &&
    context.at >= last.at && context.at - last.at <= 30000;
}

// Solo existe en el canal que presentó el editor. Un comentario sobre la
// visibilidad nunca equivale a aceptar una pregunta ni a reanudar una pausa.
export class RecentDraftView {
  private last?: DraftTarget & ViewContext;
  clear() { this.last = undefined; }
  remember(target: DraftTarget, context: ViewContext) {
    this.last = { patientId: target.patientId, draftId: target.draftId, ...context };
  }
  matches(target: DraftTarget | null, context: ViewContext) {
    const last = this.last;
    return !!last && !!target && target.patientId === last.patientId && target.draftId === last.draftId &&
      recent(last,context,1);
  }
}

type Decision =
  | { kind: "show"; target: Partial<DraftTarget>; source: "request" | "retry" | "voice" | "answer" }
  | { kind: "ask" }
  | { kind: "stop"; reason: "patient_mismatch" | "editor_changed" | "several_drafts" | "draft_identity_invalid" | "view_not_requested" };

const validPatient = (id: unknown): id is number => typeof id === "number" && Number.isSafeInteger(id) && id > 0;
const validDraft = (id: unknown): id is string => typeof id === "string" && !!id.trim();

// Tras una consulta ambigua no hay un borrador activo por defecto. Se retienen
// solo los identificadores que respondió el servidor para esa ficha. Una lectura
// sin resultados de otra ficha no selecciona ni reemplaza estas alternativas.
export function draftViewChoices(result:Record<string,unknown>,owner:unknown,at:ViewContext) {
  if (!validPatient(owner) || !Array.isArray(result.drafts) || result.drafts.length < 2) return;
  const targets:DraftTarget[]=[];
  for (const row of result.drafts) {
    if (!row || row.patientId!==owner || !validDraft(row.draftId) ||
        !["draft","editing","ready","error"].includes(row.status)) return;
    targets.push({patientId:owner,draftId:row.draftId});
  }
  if(new Set(targets.map(t=>t.draftId)).size!==targets.length)return;
  return (now:ViewContext)=>recent(at,now,2)?targets:undefined;
}
const otherTarget = /\b(?:otro|otra|anterior|siguiente|guardado|pdf|folio|paciente|agenda|receta|documento|pago|historial|evoluciones?)\b/;
const stopped = /\b(?:no|nunca|jamas|sin|despues|espera\w*|detente|alto|pausa|cancel\w*|olvida\w*|mejor|cuando|si|todavia|luego|tarde|antes|solo|solamente|dejal[oa]|para nada)\b/;
const otherAction = /\b(?:guard\w*|crea\w*|haz\w*|prepar\w*|agreg\w*|anad\w*|modific\w*|cambi\w*|asign\w*|imprim\w*|descart\w*|elimin\w*|envi\w*|mand\w*|cobr\w*|corrig\w*|cierra\w*|cerrar|cuanto|precio|valor|total|dime|lee\w*|consult\w*|busc\w*|dijo|dice|nuevo|nueva)\b/;

/** Un único punto de decisión para show_budget_draft. Devuelve exclusivamente
 * la identidad de la vista. Jamás reenvía argumentos de escritura o de clic. */
export function planDraftView(input: DisplayInput): Decision {
  const { screen, listed, args, text, choices } = input;
  if (Object.keys(args).some(k => k !== "draftId" && k !== "patientId") ||
      args.patientId !== undefined && !validPatient(args.patientId) ||
      args.draftId !== undefined && !validDraft(args.draftId))
    return { kind:"stop", reason:"draft_identity_invalid" };
  const chosen=choices?.find(row=>row.draftId===args.draftId);
  if (choices && (!chosen || !requestsDraftEditor(text,true))) return {kind:"stop",reason:"several_drafts"};
  if (chosen && input.active && (input.active.patientId!==chosen.patientId || input.active.draftId!==chosen.draftId))
    return {kind:"stop",reason:"editor_changed"};
  const active=chosen??input.active;
  if (listed.length > 1 && (!active || args.draftId !== active.draftId)) return { kind:"stop", reason:"several_drafts" };
  if (!screen && !active && !listed.length) return { kind:"stop", reason:"draft_identity_invalid" };
  const row = listed.length === 1 ? listed[0] : listed.find(d => d.draftId === args.draftId);
  if (listed.length && !row) return { kind:"stop", reason:"editor_changed" };
  const patientId = args.patientId ?? active?.patientId ?? row?.patientId ?? screen;
  const draftId = args.draftId ?? active?.draftId ?? row?.draftId;
  if (!validPatient(patientId)) return { kind:"stop", reason:"draft_identity_invalid" };
  if ([screen, active?.patientId, row?.patientId].some(id => id != null && id !== patientId))
    return { kind:"stop", reason:"patient_mismatch" };
  if ([active?.draftId, row?.draftId].some(id => id != null && id !== draftId))
    return { kind:"stop", reason:"editor_changed" };
  const target = draftId ? {patientId, draftId} : {patientId};
  const bound = !!draftId && !!(active || row);
  const words = normalizeHangUp(text.replace(/^\s*sí[,\s]+/iu,""));
  if (missingDraftView(text)) {
    return input.retry && bound ? {kind:"show", target, source:"retry"} : {kind:"stop", reason:"view_not_requested"};
  }
  if (requestsDraftEditor(words, bound || !!screen && !!draftId)) return {kind:"show", target, source:"request"};
  if (otherTarget.test(words)) return { kind:"stop", reason:"view_not_requested" };
  if (input.answered && /^(?:si|si por favor|si claro|si adelante)$/.test(words)) return {kind:"show", target, source:"answer"};
  if (stopped.test(words)) return {kind:"stop", reason:"view_not_requested"};
  if (!words || otherAction.test(words)) return {kind:"stop", reason:"view_not_requested"};
  if (input.answered) return {kind:"show", target, source:"answer"};
  // Live ya eligió la herramienta de vista. En PC con pantalla un fragmento
  // estable puede carecer del verbo. Nunca inferir el destino de ese fragmento.
  if (input.desktopVoice && input.partial && bound &&
      /^(?:(?:niza|nisa|ya|por favor|ahora|el|este|mi) )*(?:borrador(?: del presupuesto)?|presupuesto|cotizacion|en pantalla|verlo|ver)(?: en pantalla| por favor)?$/.test(words))
    return {kind:"show", target, source:"voice"};
  if (/\b(?:muestr\w*|ensen\w*|abr\w*|ver|verlo)\b/.test(words)) return {kind:"stop", reason:"view_not_requested"};
  return {kind:"ask"};
}
