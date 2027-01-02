type Data = Record<string, unknown>;

// Solo en memoria. JSON.stringify no envía el detalle al modelo ni al diagnóstico.
export const localBudgetRows = Symbol("budgetRows");
function snapshot(data: Data, scope: number) {
  const items = (data as Data & { [localBudgetRows]?: unknown })[localBudgetRows] ?? data.items;
  const { patientId, draftId, revision, status, title, budgetId } = data;
  if (typeof patientId !== "number" || typeof draftId !== "string" || !draftId ||
      typeof revision !== "string" || !/^\d+$/.test(revision) || !Array.isArray(items) ||
      !["draft","editing","ready"].includes(String(status))) return;
  return { scope, patientId, draftId, revision, title, budgetId, rows: items.map(item => JSON.stringify(item)) };
}
type Snapshot = NonNullable<ReturnType<typeof snapshot>>;
export type BudgetHistory = Snapshot[];

export function rememberBudget(history: BudgetHistory, data: Data, scope: number): BudgetHistory {
  if (data.saved === true || data.discarded === true || data.uncertain || data.verificationFailed) return [];
  if (data.ok !== true) return history;
  const next = snapshot(data, scope);
  if (!next) return data.draftId && data.revision ? [] : history;
  const prior = history.filter(s => s.scope === scope && s.patientId === next.patientId && s.draftId === next.draftId);
  if (prior.length && Number(prior[0].revision) >= Number(next.revision)) return prior;
  return [next, ...prior.slice(0, 5)];
}

// Una revisión anterior solo sirve si conocemos la fila exacta antes y después.
// Nunca reasignar un índice por parecido ni extender un permiso de guardado a otro plan.
export function bindBudgetRevision(history: BudgetHistory, input: Data, scope: number, edit = false) {
  if(input.priceReview===true)return false;
  const latest = history[0];
  if (!latest || latest.scope !== scope || input.patientId !== latest.patientId || input.draftId !== latest.draftId ||
      input.budgetId != null || input.allowUndefinedValues || input.title != null || input.discountPercent != null) return false;
  const rows = edit && input.operation === "update" ? [{index: input.index}] :
    !edit && input.target === "en_curso" && Array.isArray(input.items) ? input.items : [];
  if (!rows.length || !rows.every(r => r && Number.isInteger(r.index) && latest.rows[r.index] != null)) return false;
  // No interpretar etiquetas o ubicaciones contradictorias como un permiso para cambiar de fila.
  if (edit) {
    if (!input.row || typeof input.row !== "object" ||
        !Object.keys(input.row).every(k=>k==="unitPrice" || k==="priceInput")) return false;
  } else if (rows.some(r=>Object.keys(r).some(k=>k!=="index" && k!=="price"))) return false;
  if (input.revision == null || input.revision === "") {
    if (history.some(s=>rows.some(r=>s.rows[r.index] !== undefined && s.rows[r.index] !== latest.rows[r.index]))) return false;
  } else {
    const old = history.find(s => s.revision === String(input.revision));
    if (!old || old.title !== latest.title || old.budgetId !== latest.budgetId ||
        !rows.every(r => old.rows[r.index] === latest.rows[r.index])) return false;
    if (input.save === true && (old.rows.length !== latest.rows.length ||
        old.rows.some((row,i) => row !== latest.rows[i]))) return false;
  }
  input.revision = latest.revision;
  return true;
}

export async function composeWithRevision(history: BudgetHistory, input: Data, scope: number,
  current: () => boolean, send: (body: Data) => Promise<Data>) {
  const bound = bindBudgetRevision(history,input,scope);
  const result = await send(input);
  if (!bound || result.ok !== false || result.reason !== "stale_revision" || result.changed !== false ||
      !result.conflict || result.saved || result.uncertain || !current()) return result;
  const fresh = result.current && typeof result.current==="object" ? result.current as Data : result;
  const next = snapshot(fresh,scope);
  if (!next || next.patientId !== input.patientId || next.draftId !== input.draftId ||
      Number(next.revision) <= Number(input.revision)) return result;
  const retry = {...input};
  if (!bindBudgetRevision([next,...history],retry,scope)) return result;
  return send(retry);
}

// Solo los importes pendientes de esta revisión. El servidor resolvió las piezas y el arancel.
export function reviewedPrices(items:unknown, proposed:Set<unknown>, result:Data) {
  const targets=result.targetsByInput;
  if(!Array.isArray(items)||!Array.isArray(targets)||targets.length!==items.length||result.notAdded||!proposed.size)return;
  const patches:{index:number;price:unknown}[]=[];
  const used=new Set<number>();
  for(const [i,row] of items.entries()){
    if(!Array.isArray(targets[i])||!targets[i].length)return;
    for(const index of targets[i]){
      if(!Number.isSafeInteger(index)||index<0||used.has(index))return;
      used.add(index);
      if(proposed.has(row)){
        if(row.priceIsTotal===true&&targets[i].length!==1)return;
        patches.push({index,price:row.price});
      }
    }
  }
  return patches.length&&patches.length<=40?patches:undefined;
}

// Una respuesta que solo trae el precio nunca crea una prestación.
export function pendingRow(history:BudgetHistory, input:Data, scope:number) {
  const last=history[0];
  if(!last || last.scope!==scope || input.target!=="en_curso" || input.patientId!==last.patientId ||
    input.draftId!==last.draftId || input.budgetId!=null || input.revision!=null&&String(input.revision)!==last.revision ||
    !Array.isArray(input.items)||input.items.length!==1)return;
  const row=input.items[0];
  if(!row||row.price==null||Object.keys(row).some(k=>k!=="price"&&k!=="treatment"))return;
  const rows=last.rows.map(raw=>JSON.parse(raw));
  const matches=rows.flatMap((r,i)=>r?.label?.trim()&&(!row.treatment||String(row.treatment).trim().toLowerCase()===r.label.trim().toLowerCase())?[i]:[]);
  // Respuesta aislada después de varias filas: solo puede completar la única
  // pendiente. Una fila ya valorada nunca es destino de este atajo.
  const pending=matches.filter(i=>!rows[i].amount);
  const index=pending[0];
  if(pending.length!==1||rows[index].unitPrice||rows[index].discountPercent||Number(rows[index].quantity??1)!==1||row.treatment&&matches.length!==1)
    return !row.treatment||matches.some(i=>!rows[i].amount)?"ambiguous":undefined;
  input.revision=last.revision;
  input.items=[{index,price:row.price}];
  return true;
}

// Si llega la prestación con un valor en vez de su índice, resolver una
// corrección de precio sobre la fila existente antes de componer una nueva.
// La ruta habitual por índice no depende de cómo se formuló la orden.
const words=(s:string)=>s.normalize("NFD").replace(/\p{M}/gu,"").toLowerCase().replace(/[^a-z0-9]+/g," ").trim();
export function namedPriceEdit(history:BudgetHistory,input:Data,scope:number,order:string){
  if(input.target!=="en_curso"||input.budgetId!=null||input.priceReview||
    !Array.isArray(input.items)||input.items.length!==1)return;
  const row=input.items[0], text=words(order);
  if(!row||typeof row.treatment!=="string"||!words(row.treatment)||row.price==null||
    Object.keys(row).some(k=>k!=="price"&&k!=="treatment")||
    !/\b(?:corrig\w*|rectific\w*|cambi\w*|ajust\w*|modific\w*|actualiz\w*|edit\w*|ponle|ponelo|asignale|rebaj\w*|baja\w*|sub[ei]\w*)\b/.test(text)||
    /[¿?]|\b(?:agreg\w*|anad\w*|nuev[ao]|otr[ao]|reemplaz\w*|no|nunca|cancel\w*|espera|descuento|total)\b/.test(text))return;
  const last=history[0];
  if(!last||last.scope!==scope||last.patientId!==input.patientId||last.draftId!==input.draftId||
    input.revision!=null&&String(input.revision)!==last.revision)return "edit_target_unclear";
  const label=words(row.treatment);
  if(/\b(?:piezas?|dientes?|caras?|zona|cuadrante|sector|material|etapa|fase|cantidad|porcentaje|fila|indice|numero)\b/.test(text)||
     /\b(?:la|el|las|los|en|del) \d{1,2}\b(?! (?:mil|lucas|pesos|clp)\b)/.test(text)||
     !(" "+text+" ").includes(" "+label+" "))return "edit_target_unclear";
  // No aplicar «control» a «control de implante» si la herramienta recortó el nombre.
  const named=last.rows.map(raw=>JSON.parse(raw)?.label)
    .map(value=>typeof value==="string"?words(value):"");
  const present=named.filter(name=>name&&(" "+text+" ").includes(" "+name+" "));
  if(present.some(name=>!(" "+label+" ").includes(" "+name+" ")))return "edit_target_unclear";
  const matches=named.flatMap((name,index)=>name===label?[index]:[]);
  if(matches.length!==1)return "edit_target_unclear";
  const patch={...input,items:[{index:matches[0],price:row.price}]};
  if(!bindBudgetRevision(history,patch,scope))return "edit_target_unclear";
  Object.assign(input,patch);
  return true;
}
