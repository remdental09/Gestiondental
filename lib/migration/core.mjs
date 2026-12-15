/**
 * Núcleo de preparación de migraciones v1. Puro, local, sin IA, red ni escrituras.
 * Los adaptadores entregan IDs de origen estables (no nombres ni hashes del texto clínico).
 * Un resultado "reviewable" NO autoriza escribir en una ficha: faltan validadores de dominio,
 * resolución contra el destino, permisos, confirmación y conciliación persistente.
 */

/** @typedef {"patient"|"evolution"|"appointment"|"budget"|"payment"|"tariff"|"odontogram"|"periodontogram"|"attachment"} Kind */
/** @typedef {{file:string,row:number}} Provenance */
/** @typedef {{kind:Kind,id:string,patientId?:string,budgetId?:string,provenance:Provenance,data:Record<string,unknown>}} MigrationRecord */
/** @typedef {{version:1,source:{system:string,dataset:string},records:MigrationRecord[]}} MigrationEnvelope */
/** @typedef {{index:number|null,code:string}} Issue */

export const MIGRATION_VERSION = 1;
export const MAX_RECORDS = 20000;
export const MAX_RECORD_BYTES = 262144;
/** @type {readonly Kind[]} */
export const KINDS = Object.freeze(["patient","tariff","evolution","appointment","budget","odontogram","periodontogram","payment","attachment"]);
const NEEDS_PATIENT = new Set(KINDS.filter(kind => kind !== "patient" && kind !== "tariff"));
const encoder = new TextEncoder();

/** @param {unknown} value @returns {value is Record<string,unknown>} */
function plain(value) {
  return value !== null && typeof value === "object" && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
}
/** IDs opacos: no quitar ceros, no cambiar mayúsculas, no aceptar números de Excel sin conversión explícita.
 * @param {unknown} value @returns {value is string} */
function opaque(value) {
  return typeof value === "string" && value.length > 0 && value.length <= 200 && value.trim() === value && !/[\u0000-\u001f\u007f]/.test(value);
}
/** @param {unknown} value @returns {value is Kind} */
function kindOf(value) { return typeof value === "string" && KINDS.some(kind => kind === value); }

/** JSON estricto y acotado, sin NaN, funciones, fechas implícitas, getters, ciclos o claves peligrosas.
 * @param {unknown} value @param {number} depth @param {{nodes:number,chars:number}} budget @returns {boolean} */
function safeJson(value, depth, budget) {
  if (++budget.nodes > 20000 || depth > 24) return false;
  if (value === null || typeof value === "boolean") return true;
  if (typeof value === "number") return Number.isFinite(value) && (!Number.isInteger(value) || Number.isSafeInteger(value));
  if (typeof value === "string") { budget.chars += value.length; return budget.chars <= MAX_RECORD_BYTES; }
  if (!Array.isArray(value) && !plain(value)) return false;
  const descriptors = Object.getOwnPropertyDescriptors(value);
  for (const key of Reflect.ownKeys(descriptors)) {
    if (typeof key !== "string" || ["__proto__","constructor","prototype"].includes(key)) return false;
    if (Array.isArray(value) && key === "length") continue;
    if (Array.isArray(value) && (!/^(0|[1-9][0-9]*)$/.test(key) || Number(key) >= value.length)) return false;
    budget.chars += key.length;
    if (budget.chars > MAX_RECORD_BYTES) return false;
    const descriptor = descriptors[key];
    if (!descriptor || !("value" in descriptor) || !descriptor.enumerable || !safeJson(descriptor.value, depth+1, budget)) return false;
  }
  return !Array.isArray(value) || Object.keys(value).length === value.length;
}
/** @param {unknown} value */
function boundedJson(value) {
  if (!safeJson(value, 0, {nodes:0,chars:0})) return false;
  return encoder.encode(JSON.stringify(value)).byteLength <= MAX_RECORD_BYTES;
}

/** Identidad de origen sin colisiones por delimitadores; independiente de orden y archivo.
 * No es un identificador de paciente local ni una credencial.
 * @param {{system:string,dataset:string}} source @param {Kind} kind @param {string} id */
export function recordKey(source, kind, id) {
  if (!opaque(source?.system) || !opaque(source?.dataset) || !kindOf(kind) || !opaque(id)) throw new Error("INVALID_SOURCE_KEY");
  return JSON.stringify([MIGRATION_VERSION,source.system,source.dataset,kind,id]);
}

/** @param {unknown} value @returns {value is Provenance} */
function validProvenance(value) {
  return plain(value) && typeof value.file === "string" && value.file.trim().length > 0 && value.file.length <= 1024
    && typeof value.row === "number" && Number.isSafeInteger(value.row) && value.row >= 1;
}
/** @param {unknown} value @returns {value is MigrationRecord} */
function validRecord(value) {
  if (!plain(value) || !boundedJson(value) || !kindOf(value.kind) || !opaque(value.id) || !validProvenance(value.provenance) || !plain(value.data)) return false;
  if (NEEDS_PATIENT.has(value.kind) ? !opaque(value.patientId) : value.patientId !== undefined) return false;
  if (value.budgetId !== undefined && (value.kind !== "payment" || !opaque(value.budgetId))) return false;
  // Los adaptadores convierten moneda a unidades menores enteras. No redondear ni inventar moneda.
  if (value.kind === "payment") {
    const amount = value.data.amountMinor;
    if (typeof amount !== "number" || !Number.isSafeInteger(amount) || amount <= 0 || typeof value.data.currency !== "string" || !/^[A-Z]{3}$/.test(value.data.currency)) return false;
  }
  return true;
}
/** @returns {Record<Kind,{input:number,reviewable:number,blocked:number}>} */
function emptyCounts() {
  return /** @type {Record<Kind,{input:number,reviewable:number,blocked:number}>} */ (Object.fromEntries(KINDS.map(kind => [kind,{input:0,reviewable:0,blocked:0}])));
}

/** Valida un lote autocontenido, sin resolver contra D1. Toda referencia debe existir en el lote.
 * Un ID repetido bloquea TODAS sus ocurrencias aunque el contenido coincida; nunca fusiona.
 * Devuelve solo referencias a índices en el informe para evitar exponer contenido clínico.
 * Entrada procedente de JSON.parse o adaptadores de confianza; no pasar objetos ejecutables.
 * @param {unknown} input */
export function prepareMigration(input) {
  const counts = emptyCounts();
  /** @type {Issue[]} */
  const issues = [];
  /** @type {Array<{index:number,key:string,kind:Kind}>} */
  const ordered = [];
  /** @type {Map<string,number[]>} */
  const byKey = new Map();
  /** @type {Map<number,MigrationRecord>} */
  const records = new Map();
  /** @type {Set<number>} */
  const blocked = new Set();
  const fail = (/** @type {number|null} */ index, /** @type {string} */ code) => {
    issues.push({index,code}); if (index !== null) blocked.add(index);
  };
  if (!plain(input) || input.version !== MIGRATION_VERSION || !plain(input.source) || !opaque(input.source.system) || !opaque(input.source.dataset) || !Array.isArray(input.records) || input.records.length > MAX_RECORDS) {
    fail(null,"INVALID_ENVELOPE");
    return {validEnvelope:false,total:0,reviewable:0,blocked:0,counts,issues,ordered};
  }
  const source = {system:input.source.system,dataset:input.source.dataset};
  const total = input.records.length;
  /** @type {Map<number,Kind>} */
  const inputKinds = new Map();
  for (let index=0; index<total; index++) {
    const row = input.records[index];
    if (plain(row) && kindOf(row.kind)) {
      counts[row.kind].input++; inputKinds.set(index,row.kind);
      // Registrar la identidad aun si otro campo es inválido: no ocultar una colisión.
      if (opaque(row.id)) {
        const key = recordKey(source,row.kind,row.id);
        const group = byKey.get(key);
        if (group) group.push(index); else byKey.set(key,[index]);
      }
    }
    if (!validRecord(row)) { fail(index,"INVALID_RECORD"); continue; }
    records.set(index,row);
  }
  for (const group of byKey.values()) if (group.length > 1) for (const index of group) fail(index,"DUPLICATE_SOURCE_ID");
  /** @param {Kind} kind @param {string} id */
  function resolve(kind,id) {
    const group = byKey.get(recordKey(source,kind,id));
    if (!group || group.length !== 1 || blocked.has(group[0])) return undefined;
    return records.get(group[0]);
  }
  // Primero pacientes y presupuestos; después pagos. Así los bloqueos se propagan.
  for (const kind of KINDS) {
    for (const [index,row] of records) {
      if (row.kind !== kind || blocked.has(index)) continue;
      if (row.patientId && !resolve("patient",row.patientId)) { fail(index,"UNRESOLVED_PATIENT"); continue; }
      if (row.budgetId) {
        const budget = resolve("budget",row.budgetId);
        if (!budget) { fail(index,"UNRESOLVED_BUDGET"); continue; }
        if (budget.patientId !== row.patientId) { fail(index,"BUDGET_PATIENT_MISMATCH"); continue; }
      }
      ordered.push({index,key:recordKey(source,row.kind,row.id),kind:row.kind});
    }
  }
  for (const [index,kind] of inputKinds) {
    if (blocked.has(index)) counts[kind].blocked++; else counts[kind].reviewable++;
  }
  return {validEnvelope:true,total,reviewable:ordered.length,blocked:blocked.size,counts,issues,ordered};
}
