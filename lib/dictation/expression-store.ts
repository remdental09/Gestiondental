import { expressionProfile, reviewDigest, validSignal, type ExpressionSignal } from "./expression.ts";
import type { GlossaryDb } from "./personal-glossary-store.ts";

const windowMs = 30 * 86400000;
type Receipt = { evolutionId:number; patientId:number; date:string; requestId:string; digest:string; signal:ExpressionSignal };
const positive = (n:unknown) => Number.isSafeInteger(n) && Number(n)>0;
export function validReceipt(body:unknown): body is Receipt {
  if (!body || typeof body !== "object" || Object.keys(body).length !== 6) return false;
  const v = body as Receipt;
  return positive(v.evolutionId) && positive(v.patientId) && typeof v.date === "string" &&
    /^\d{4}-\d{2}-\d{2}$/.test(v.date) && typeof v.requestId === "string" &&
    /^[0-9a-f-]{36}$/i.test(v.requestId) && typeof v.digest === "string" &&
    /^[0-9a-f]{64}$/.test(v.digest) && validSignal(v.signal);
}

// El ámbito se obtiene de la sesión, nunca del informe enviado por el navegador.
const enabled = "COALESCE((SELECT enabled FROM personal_glossary_settings WHERE owner_id=?),1)=1";
const verified = `FROM evolutions e JOIN evolution_authors a
  ON a.evolution_id=e.id AND a.owner_id=e.owner_id
  WHERE e.owner_id=? AND a.author_id=? AND e.id=? AND e.patient_id=?
  AND e.clinical_date=? AND e.request_id=? AND e.status='vigente'
  AND e.recorded_at BETWEEN ? AND ? AND ${enabled}`;

export async function recordExpression(db:GlossaryDb, owner:string, author:string, receipt:Receipt, now=Date.now()) {
  if (!owner || !author || !validReceipt(receipt)) return false;
  const { evolutionId,patientId,date,requestId,digest,signal:s } = receipt;
  const args = [owner,author,evolutionId,patientId,date,requestId,
    new Date(now-15*60000).toISOString(),new Date(now+60000).toISOString(),author];
  const note = await db.prepare(`SELECT e.title,e.body ${verified}`).bind(...args).first<{title:string;body:string}>();
  if (!note || await reviewDigest(note.title,note.body) !== digest) return false;
  // Revalidación atómica frente a anulaciones, cambios, reintentos y desactivación.
  const result = await db.prepare(`INSERT INTO niza_expression_signals
    (evolution_id,owner_id,author_id,at_ms,revised,edited,sensitive,guided,hint)
    SELECT e.id,e.owner_id,a.author_id,?,?,?,?,?,? ${verified} AND e.title=? AND e.body=?
    ON CONFLICT(evolution_id) DO NOTHING RETURNING 1 AS accepted`)
    .bind(now,+s.revised,+s.edited,+s.sensitive,+s.guided,s.hint,...args,note.title,note.body).first<{accepted:number}>();
  if (result?.accepted) await db.prepare("DELETE FROM niza_expression_signals WHERE at_ms < ?").bind(now-windowMs).run();
  return result?.accepted === 1;
}

export async function readExpressionProfile(db:GlossaryDb,owner:string,author:string,now=Date.now()) {
  const {results} = await db.prepare(`SELECT revised,edited,sensitive,guided,hint FROM niza_expression_signals
    WHERE owner_id=? AND author_id=? AND at_ms BETWEEN ? AND ? AND ${enabled}
    ORDER BY at_ms DESC,evolution_id DESC LIMIT 40`).bind(owner,author,now-windowMs,now,author)
    .all<{revised:number;edited:number;sensitive:number;guided:number;hint:ExpressionSignal["hint"]}>();
  return expressionProfile(results.map(r=>({revised:r.revised===1,edited:r.edited===1,sensitive:r.sensitive===1,guided:r.guided===1,hint:r.hint})));
}

export async function forgetExpression(db:GlossaryDb,owner:string,author:string) {
  await db.prepare("DELETE FROM niza_expression_signals WHERE owner_id=? AND author_id=?").bind(owner,author).run();
}

// Proyección MCP cerrada. Solo indicadores agregados del propio espacio, sin leer evoluciones.
export async function expressionMetrics(db:GlossaryDb,owner:string,now=Date.now()) {
  const {results} = await db.prepare(`SELECT COUNT(*) AS samples, SUM(edited OR revised) AS corrected,
    SUM(sensitive) AS sensitive, SUM(guided) AS guided, SUM(guided AND (edited OR revised)) AS guidedCorrected
    FROM niza_expression_signals WHERE owner_id=? AND at_ms BETWEEN ? AND ?`)
    .bind(owner,now-windowMs,now).all<{samples:number;corrected:number;sensitive:number;guided:number;guidedCorrected:number}>();
  const row=results[0];
  if (!row || row.samples < 5) return {status:"insufficient"} as const;
  const {samples,corrected,sensitive,guided,guidedCorrected}=row;
  return {status:"available",days:30,samples,corrected,sensitive,
    ...(guided>=5 && samples-guided>=5 ? {guided,guidedCorrected} : {})} as const;
}
